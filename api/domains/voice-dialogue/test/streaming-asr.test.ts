import { expect, test } from "bun:test";
import {
	createSettingsVoiceFixture,
	ready,
	until,
	wav,
} from "./settings-voice.fixture";
import type { Capture, VoiceTurn } from "../contracts";
import type { AsrStream } from "../../inference";
const { setup } = createSettingsVoiceFixture();
function owner(): Capture {
	return {
		sessionId: crypto.randomUUID(),
		generation: 1,
		sequence: 1,
		utteranceId: crypto.randomUUID(),
	};
}
const packet = new Uint8Array(640);
async function snapshot(reader: ReadableStreamDefaultReader<Uint8Array>) {
	const { value } = await reader.read();
	return JSON.parse(
		new TextDecoder().decode(value).split("data: ")[1]!,
	) as VoiceTurn;
}

test("volatile full text reaches current and late subscribers, only the accepted receipt commits once", async () => {
	let calls = 0,
		rest = 0,
		answers = 0;
	const h = await setup(undefined, {
		status: ready,
		transcribe: async () => {
			rest++;
			return "二重";
		},
		transcribeStream: async (input, signal, options) => {
			calls++;
			expect(options?.asrLanguage).toBe("ja");
			await input.read(signal);
			input.update("三十", "partial");
			await input.read(signal);
			input.update("三十分です。", "correction");
			const next = await input.read(signal);
			expect(next?.byteLength).toBe(640);
			input.update("三十分です。", "segment");
			while (await input.read(signal)) signal.throwIfAborted();
			return "三十分です。続きです。";
		},
		answer: async () => {
			answers++;
			return "了解しました。";
		},
		speak: async () => wav(),
	});
	const input = owner(),
		id = input.utteranceId;
	h.voice.start(input.sessionId, 1);
	let heard = 0;
	h.voice.onInput(() => heard++);
	await h.voice.openCapture(input);
	expect(heard).toBe(0);
	const abort = new AbortController();
	const reader = h.voice.inputEvents(id, abort.signal).getReader();
	expect((await snapshot(reader)).text).toBeNull();
	h.voice.appendCapture(input, 0, packet);
	expect(await snapshot(reader)).toMatchObject({
		text: "三十",
		revision: 0,
		asrRevision: 1,
		status: "recognizing",
	});
	h.voice.appendCapture(input, 320, packet);
	expect((await snapshot(reader)).text).toBe("三十分です。");
	const late = h.voice.inputEvents(id, abort.signal).getReader();
	expect(await snapshot(late)).toMatchObject({
		text: "三十分です。",
		asrRevision: 2,
	});
	expect(h.voice.get(id)?.text).toBeNull();
	await expect(h.voice.commit(id, 0)).rejects.toThrow("voice_input_not_ready");
	expect(answers).toBe(0);
	expect(await h.voice.openCapture(input)).toMatchObject({
		status: "recognizing",
	});
	await h.voice.accept(input.sessionId, 1, 1, id, wav());
	h.voice.appendCapture(input, 640, packet);
	for (const pending of [reader, late])
		expect(await snapshot(pending)).toMatchObject({
			status: "recognizing",
			text: "三十分です。",
			asrRevision: 3,
			revision: 0,
		});
	expect(heard).toBe(1);
	expect(answers).toBe(0);
	await expect(h.voice.commit(id, 0)).rejects.toThrow("voice_input_not_ready");
	h.voice.appendCapture(input, 960, null);
	const turn = await snapshot(reader);
	expect(turn).toMatchObject({
		text: "三十分です。続きです。",
		revision: 1,
		status: "input_ready",
	});
	expect((await snapshot(late)).text).toBe(turn.text);
	expect([calls, rest, answers]).toEqual([1, 0, 0]);
	await Promise.all([
		h.voice.commit(id, turn.revision),
		h.voice.commit(id, turn.revision),
	]);
	await until(() => !!answers);
	expect(answers).toBe(1);
	expect(h.dialogue.list("main")).toHaveLength(1);
	const proof = h.store.read((db) =>
		db
			.query("SELECT asr_adoption FROM voice_turns WHERE utterance_id=?")
			.get(id),
	) as { asr_adoption: string };
	expect(JSON.parse(proof.asr_adoption)).toMatchObject({
		attemptId: expect.any(String),
		requestId: expect.any(String),
	});
	abort.abort();
});

test("speech resumed during correction preserves the next PCM and sends both complete transcripts to the LLM once", async () => {
	const waiting = Promise.withResolvers<void>();
	const done = Promise.withResolvers<string>();
	const recordings: number[][] = [];
	const prompts: string[] = [];
	const h = await setup(undefined, {
		status: ready,
		transcribeStream: async (source, signal) => {
			const bytes: number[] = [];
			recordings.push(bytes);
			for (;;) {
				const part = await source.read(signal);
				if (!part) break;
				bytes.push(...part);
			}
			if (recordings.length === 1) {
				source.update("駅まで", "correction");
				waiting.resolve();
				return done.promise;
			}
			return "そこで待ちます。";
		},
		answer: async (messages) => {
			prompts.push(messages.findLast((m) => m.role === "user")!.content);
			return "わかりました。";
		},
		speak: async () => wav(),
	});
	const first = owner();
	const second = { ...first, sequence: 2, utteranceId: crypto.randomUUID() };
	h.voice.start(first.sessionId, 1);
	await h.voice.openCapture(first);
	h.voice.appendCapture(first, 0, new Uint8Array([1, 2]));
	h.voice.appendCapture(first, 1, null);
	await waiting.promise;
	await expect(h.voice.commit(first.utteranceId, 0)).rejects.toThrow(
		"voice_input_not_ready",
	);
	await h.voice.openCapture(second);
	h.voice.appendCapture(second, 0, new Uint8Array([3, 4]));
	h.voice.appendCapture(second, 1, new Uint8Array([5, 6]));
	h.voice.appendCapture(second, 2, null);
	expect(recordings).toEqual([[1, 2]]);
	expect(prompts).toHaveLength(0);
	done.resolve("駅まで歩いて行きます。");
	const id = second.utteranceId;
	await until(() => h.voice.get(id)?.status === "input_ready");
	expect(recordings).toEqual([
		[1, 2],
		[3, 4, 5, 6],
	]);
	expect(h.voice.get(first.utteranceId)?.status).toBe("merged");
	const turn = h.voice.get(id)!;
	const expected = "駅まで歩いて行きます。\nそこで待ちます。";
	expect(turn.text).toBe(expected);
	await h.voice.commit(id, turn.revision);
	await until(() => h.voice.get(id)?.status === "ready");
	expect(prompts).toHaveLength(1);
	expect(prompts[0]).toContain(expected);
	expect(h.conversation.get("main").messages.map((m) => m.text)).toEqual([
		expected,
		"わかりました。",
	]);
});

for (const reason of [
	"larm_asr_timeout",
	"larm_asr_disconnected",
	"larm_asr_uncorrected",
	"empty",
])
	test(`a correction followed by ${reason} cannot become a conversation input`, async () => {
		const h = await setup(undefined, {
			status: ready,
			transcribeStream: async (source, signal) => {
				while (await source.read(signal)) signal.throwIfAborted();
				source.update("途中", "correction");
				if (reason === "empty") return "";
				throw new Error(reason);
			},
		});
		const input = owner(),
			id = input.utteranceId;
		h.voice.start(input.sessionId, 1);
		await h.voice.openCapture(input);
		h.voice.appendCapture(input, 0, packet);
		h.voice.appendCapture(input, 320, null);
		await until(() => h.voice.get(id)?.status !== "recognizing");
		const turn = h.voice.get(id)!;
		expect(turn.status).toBe(reason === "empty" ? "completed" : "failed");
		expect(turn.text).toBe(reason === "empty" ? "" : null);
		await expect(h.voice.commit(id, turn.revision)).rejects.toThrow(
			"voice_input_not_ready",
		);
		expect(h.calls).toHaveLength(0);
		expect(h.dialogue.list("main")).toHaveLength(0);
	});

test("owner, offsets, size bound and generation are checked and cancelled results cannot be adopted", async () => {
	let late: AsrStream | undefined;
	const result = Promise.withResolvers<string>();
	const h = await setup(undefined, {
		status: ready,
		transcribeStream: async (input) => {
			late = input;
			return result.promise;
		},
	});
	const input = { ...owner(), screenId: crypto.randomUUID() };
	h.voice.start(input.sessionId, 1, input.screenId);
	await expect(
		h.voice.openCapture({ ...input, screenId: crypto.randomUUID() }),
	).rejects.toThrow("not_playback_screen");
	await h.voice.openCapture(input);
	await until(() => !!late);
	const append = (offset: number, b: Uint8Array | null) =>
		h.voice.appendCapture(input, offset, b);
	expect(() => append(1, packet)).toThrow("voice_pcm_out_of_order");
	expect(() => append(0, new Uint8Array(3))).toThrow("voice_pcm_invalid");
	expect(() => append(0, new Uint8Array(1_920_002))).toThrow(
		"voice_pcm_invalid",
	);
	append(0, packet);
	expect(() => append(0, packet)).toThrow("voice_pcm_out_of_order");
	expect(() => append(319, null)).toThrow("voice_pcm_out_of_order");
	h.voice.start(input.sessionId, 2, input.screenId);
	expect(() => append(320, null)).toThrow("voice_session_inactive");
	expect(() => late!.update("旧世代", "partial")).toThrow();
	result.resolve("旧世代");
	await until(() => h.voice.get(input.utteranceId)?.status === "cancelled");
	expect(h.voice.get(input.utteranceId)?.text).toBeNull();
	expect(h.dialogue.list("main")).toHaveLength(0);
});

test("REST ASR waits for the single streaming lane, synthesis proceeds independently, cancellation frees ASR", async () => {
	const calls: string[] = [];
	const h = await setup(undefined, {
		status: ready,
		transcribeStream: async (input, signal) => {
			calls.push("stream");
			await input.read(signal);
			return "無効";
		},
		transcribe: async () => {
			calls.push("wav");
			return "次";
		},
		speak: async () => {
			calls.push("tts");
			return wav();
		},
	});
	const input = owner();
	h.voice.start(input.sessionId, 1);
	await h.voice.openCapture(input);
	await until(() => calls.length === 1);
	const signal = AbortSignal.timeout(5000);
	const next = h.inference.transcribe(wav(), signal);
	await h.inference.speak("確認", signal);
	expect(calls).toEqual(["stream", "tts"]);
	await h.voice.cancel(input.utteranceId);
	expect(await next).toBe("次");
	expect(calls).toEqual(["stream", "tts", "wav"]);
	expect(h.voice.get(input.utteranceId)?.text).toBeNull();
});
for (const route of ["cloud-only", "en"])
	test(`${route} retains the existing WAV admission`, async () => {
		const h = await setup();
		const settings = h.settings.get();
		if (route === "en") settings.general.asrLanguages = ["en"];
		else settings.routes.asr.mode = "cloud-only";
		await h.settings.apply({
			requestId: crypto.randomUUID(),
			expectedRevision: settings.revision,
			settings,
			keys: [],
		});
		const input = owner();
		h.voice.start(input.sessionId, 1);
		expect(await h.voice.openCapture(input)).toBeNull();
		expect(h.voice.get(input.utteranceId)).toBeNull();
		await h.voice.accept(input.sessionId, 1, 1, input.utteranceId, wav());
		await until(() => h.voice.get(input.utteranceId)?.status === "input_ready");
		expect(
			h.calls.filter((url) => url.endsWith("audio/transcriptions")),
		).toHaveLength(1);
	});
for (const consume of [true, false])
	test(`saved cloud fallback is only available before accepting PCM (consume=${consume})`, async () => {
		const h = await setup(undefined, {
			status: ready,
			transcribeStream: async (source, signal) => {
				if (consume) await source.read(signal);
				throw new Error("larm_inference_503");
			},
		});
		const input = owner();
		h.voice.start(input.sessionId, 1);
		await h.voice.openCapture(input);
		h.voice.appendCapture(input, 0, packet);
		h.voice.appendCapture(input, 320, null);
		await until(() => h.voice.get(input.utteranceId)?.status !== "recognizing");
		expect(h.voice.get(input.utteranceId)?.status).toBe(
			consume ? "failed" : "input_ready",
		);
		expect(
			h.calls.filter((url) => url.endsWith("audio/transcriptions")),
		).toHaveLength(consume ? 0 : 1);
	});

test("a provider result before the recording has ended cannot create an input receipt", async () => {
	const h = await setup(undefined, {
		status: ready,
		transcribeStream: async (input, signal) => {
			await input.read(signal);
			return "未確定";
		},
	});
	const input = owner();
	h.voice.start(input.sessionId, 1);
	await h.voice.openCapture(input);
	h.voice.appendCapture(input, 0, packet);
	await until(() => h.voice.get(input.utteranceId)?.status === "failed");
	expect(h.voice.get(input.utteranceId)?.text).toBeNull();
	expect(h.dialogue.list("main")).toHaveLength(0);
});

test("revoking the inference subject during capture fences the next correction and the final result", async () => {
	const started = Promise.withResolvers<AsrStream>();
	const h = await setup(undefined, {
		status: ready,
		transcribeStream: async (input, signal) => {
			await input.read(signal);
			input.update("途中", "partial");
			started.resolve(input);
			while (await input.read(signal)) signal.throwIfAborted();
			return "失効後";
		},
	});
	const input = owner();
	h.voice.start(input.sessionId, 1);
	await h.voice.openCapture(input);
	h.voice.appendCapture(input, 0, packet);
	const source = await started.promise;
	await h.inference.cancelSubject(input.utteranceId);
	expect(() => source.update("失効後", "correction")).toThrow();
	await until(() => h.voice.get(input.utteranceId)?.status !== "recognizing");
	expect(h.voice.get(input.utteranceId)?.text).toBeNull();
	expect(h.calls).toHaveLength(0);
	expect(h.dialogue.list("main")).toHaveLength(0);
});

test("revoking cloud permission while the permitted fallback is recording prevents any upload", async () => {
	const failed = Promise.withResolvers<void>();
	const h = await setup(undefined, {
		status: ready,
		transcribeStream: async () => {
			failed.resolve();
			throw new Error("larm_inference_503");
		},
	});
	const input = owner();
	h.voice.start(input.sessionId, 1);
	await h.voice.openCapture(input);
	h.voice.appendCapture(input, 0, packet);
	await failed.promise;
	await Bun.sleep(0);
	const settings = h.settings.get();
	settings.routes.asr.cloudAllowed = false;
	await h.settings.apply({
		requestId: crypto.randomUUID(),
		expectedRevision: settings.revision,
		settings,
		keys: [],
	});
	await until(() => h.voice.get(input.utteranceId)?.status === "failed");
	expect(h.voice.get(input.utteranceId)?.text).toBeNull();
	expect(h.calls).toHaveLength(0);
	expect(h.dialogue.list("main")).toHaveLength(0);
});

test("changing route selects WAV for the next utterance, without resending an existing local capture", async () => {
	const started = Promise.withResolvers<void>();
	const h = await setup(undefined, {
		status: ready,
		transcribeStream: async (input, signal) => {
			await input.read(signal);
			started.resolve();
			while (await input.read(signal)) signal.throwIfAborted();
			return "継続";
		},
	});
	const input = owner();
	h.voice.start(input.sessionId, 1);
	await h.voice.openCapture(input);
	h.voice.appendCapture(input, 0, packet);
	await started.promise;
	const settings = h.settings.get();
	settings.routes.asr.mode = "cloud-only";
	await h.settings.apply({
		requestId: crypto.randomUUID(),
		expectedRevision: settings.revision,
		settings,
		keys: [],
	});
	h.voice.appendCapture(input, 320, null);
	await until(() => h.voice.get(input.utteranceId)?.status === "input_ready");
	expect(h.voice.get(input.utteranceId)?.text).toBe("継続");
	expect(
		await h.voice.openCapture({
			...input,
			utteranceId: crypto.randomUUID(),
			sequence: 2,
		}),
	).toBeNull();
	expect(h.calls).toHaveLength(0);
});
