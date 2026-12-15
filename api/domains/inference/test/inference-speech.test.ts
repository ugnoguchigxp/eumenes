import { type Sample } from "../../attitude-dataset";
import { emotionSchema, hostDelivery } from "../../delivery";
import { afterEach, expect, spyOn, test } from "bun:test";
import {
	ATTITUDE_MODEL,
	cleanup,
	setup,
	wav,
	freshSignal,
	judged,
	cloudSpeech,
} from "./inference.fixture";
import { settle, waitFor } from "../../../infrastructure/wait-for";
afterEach(async () => {
	for (const close of cleanup.splice(0)) await close();
});
test("judge absence preserves the immutable manual baseline for every phrase", async () => {
	const adjustments: Array<number | undefined> = [];
	const h = await setup({
		localSpeech: async (_text, _signal, options) => {
			adjustments.push(options?.intonationScale);
			return wav();
		},
	});
	const s = h.settings.get();
	s.larm.autoIntonation = true;
	s.larm.intonationScale = 1.1;
	await h.settings.apply({
		requestId: crypto.randomUUID(),
		expectedRevision: s.revision,
		settings: s,
		keys: [],
	});
	const id = await h.store.write((db) =>
		h.inference.captureInTransaction(
			db,
			"question-phrase",
			"tts",
			Date.now() + 10000,
		),
	);
	const newer = h.settings.get();
	newer.larm.intonationScale = 1.9;
	newer.larm.autoIntonation = false;
	await h.settings.apply({
		requestId: crypto.randomUUID(),
		expectedRevision: newer.revision,
		settings: newer,
		keys: [],
	});
	await h.inference.executeRequest(
		id,
		"確認しますか？",
		new AbortController().signal,
	);
	await h.inference.speak(
		"ありがとうございます！",
		new AbortController().signal,
	);
	expect(adjustments).toEqual([undefined, undefined]);
});
test("Laya judges the spoken text and carries one decision with bounded immutable voice settings", async () => {
	const states: unknown[] = [],
		parameters: Array<import("../../larm").LarmCallOptions | undefined> = [];
	const h = await setup({
		speechText: (text) => text.replace("SAAA", "サー"),
		judge: async (state) => {
			states.push(state);
			return judged;
		},
		localSpeech: async (_text, _signal, options) => {
			parameters.push(options);
			return wav();
		},
	});
	const s = h.settings.get();
	s.larm.autoIntonation = true;
	s.larm.speed = 1.1;
	s.larm.pitchScale = 0.01;
	s.larm.intonationScale = 1.2;
	await h.settings.apply({
		requestId: crypto.randomUUID(),
		expectedRevision: s.revision,
		settings: s,
		keys: [],
	});
	const id = await h.store.write((db) =>
		h.inference.captureInTransaction(db, "delivery", "tts", Date.now() + 10000),
	);
	const changed = h.settings.get();
	changed.larm.speed = 1.8;
	changed.larm.autoIntonation = false;
	await h.settings.apply({
		requestId: crypto.randomUUID(),
		expectedRevision: changed.revision,
		settings: changed,
		keys: [],
	});
	const receipt = await h.inference.executeRequest(
		id,
		"こんにちはSAAA！",
		freshSignal(),
	);
	expect(states).toEqual([
		{ response: "こんにちはサー！", current_chunk: "こんにちはサー！" },
	]);
	expect(receipt.delivery).toMatchObject({
		motion: "agreeing",
		tone: "bright",
		source: "system-one",
		confidence: 0.8,
	});
	expect(parameters[0]?.speed).toBeCloseTo(1.15);
	expect(parameters[0]?.pitchScale).toBeCloseTo(0.04);
	expect(parameters[0]?.intonationScale).toBeCloseTo(1.5);
	await h.inference.speak("手動設定", freshSignal());
	expect(parameters[1]).not.toHaveProperty("speed");
	expect(parameters[1]).not.toHaveProperty("pitchScale");
	expect(parameters[1]).not.toHaveProperty("intonationScale");
	const beforeReplay = new Set(
		h.inference.usage().map((attempt) => attempt.id),
	);
	const replay = await h.inference.speakWithDelivery(
		"もう一度こんにちは！",
		freshSignal(),
	);
	expect(replay.wav).toEqual(wav());
	expect(replay.delivery).toMatchObject({
		motion: "agreeing",
		source: "system-one",
	});
	const replayAttempts = h.inference
		.usage()
		.filter((attempt) => !beforeReplay.has(attempt.id));
	expect(replayAttempts).toHaveLength(1);
	expect(replayAttempts[0]?.accepted).toBe(1);
});
test("decision timeout keeps manual voice, fences late results and cancellation prevents synthesis", async () => {
	let resolve!: (value: unknown) => void;
	let judging: AbortSignal | undefined;
	const parameters: unknown[] = [];
	const h = await setup({
		decisionMs: 10,
		judge: async (_state, _q, signal) => {
			judging = signal;
			return new Promise((r) => {
				resolve = r;
			});
		},
		localSpeech: async (_text, _signal, options) => {
			parameters.push(options);
			return wav();
		},
	});
	const s = h.settings.get();
	s.larm.autoIntonation = true;
	await h.settings.apply({
		requestId: crypto.randomUUID(),
		expectedRevision: s.revision,
		settings: s,
		keys: [],
	});
	const id = await h.store.write((db) =>
		h.inference.captureInTransaction(db, "timeout", "tts", Date.now() + 10000),
	);
	const receipt = await h.inference.executeRequest(
		id,
		"やった！",
		freshSignal(),
	);
	expect(receipt.delivery).toMatchObject({
		source: "fallback",
		reason: "timeout",
		motion: "neutral",
	});
	expect(parameters[0]).not.toHaveProperty("intonationScale");
	expect(judging?.aborted).toBe(true);
	resolve(judged);
	await settle();
	expect(receipt.delivery?.source).toBe("fallback");
	const next = await h.store.write((db) =>
		h.inference.captureInTransaction(db, "cancel", "tts", Date.now() + 10000),
	);
	const abort = new AbortController();
	const pending = h.inference.executeRequest(
		next,
		"こんにちは。",
		abort.signal,
	);
	await waitFor(() => judging !== undefined && !judging.aborted);
	abort.abort();
	await expect(pending).rejects.toThrow();
	resolve(judged);
	expect(parameters).toHaveLength(1);
	expect(h.calls).toHaveLength(0);
});
test("speech text is rewritten for the local provider and for cloud speech", async () => {
	const local: string[] = [];
	const h = await setup({
		speechText: (text) => text.replace("SAAA", "サー"),
		localSpeech: async (text) => {
			local.push(text);
			return wav();
		},
	});
	await h.inference.speak("SAAAです", new AbortController().signal);
	expect(local).toEqual(["サーです"]);
	const cloud = await setup({
		speechText: (text) => text.replace("SAAA", "サー"),
	});
	await cloudSpeech(cloud);
	await cloud.inference.speak("SAAAです", new AbortController().signal);
	expect(JSON.parse(cloud.payloads.at(-1) as string).input).toBe("サーです");
});
test("speak with an override synthesizes with unsaved voice settings without changing saved ones", async () => {
	let observed: import("../../larm").LarmCallOptions | undefined;
	const h = await setup({
		localSpeech: async (_text, _signal, options) => {
			observed = options;
			return wav();
		},
	});
	const before = h.settings.get().larm;
	await h.inference.speak("サンプル", new AbortController().signal, {
		voice: "Zundamon",
		style: "normal",
		speed: 1.4,
	});
	expect(observed?.speechOverride).toMatchObject({
		voice: "Zundamon",
		style: "normal",
		speed: 1.4,
	});
	expect(h.settings.get().larm).toEqual(before);
});
test("an English sample uses the draft voice and keeps the saved settings", async () => {
	let observed: import("../../larm").LarmCallOptions | undefined;
	const h = await setup({
		localSpeech: async (_text, _signal, options) => {
			observed = options;
			return wav();
		},
	});
	const before = h.settings.get();
	expect(
		await h.inference.speak("Listen to this sample.", freshSignal(), {
			voice: "Zundamon",
			style: "normal",
			speed: 1.4,
			pitchScale: 0.03,
			intonationScale: 1.2,
		}),
	).toEqual(wav());
	expect(observed?.speechOverride).toMatchObject({
		voice: "Zundamon",
		style: "normal",
		speed: 1.4,
		pitchScale: 0.03,
		intonationScale: 1.2,
	});
	expect(h.settings.get()).toEqual(before);
	expect(h.seen).toHaveLength(1);
	expect(
		h.inference.usage().some((r) => r.purpose === "tts" && r.accepted),
	).toBe(true);
});
test("a sample shares the existing port through unrelated saves", async () => {
	let finish!: (bytes: Uint8Array) => void;
	let entered = false;
	const h = await setup({
		localSpeech: async () => {
			entered = true;
			return new Promise((resolve) => {
				finish = resolve;
			});
		},
	});
	const close = spyOn(h.port, "close");
	const sample = h.inference
		.speak("試聴です。", freshSignal(), { voice: "Zundamon", speed: 1.1 })
		.catch((e) => e);
	await waitFor(() => entered);
	const unrelated = h.settings.get();
	unrelated.general.agentName = "changed-name";
	await h.settings.apply({
		requestId: crypto.randomUUID(),
		expectedRevision: unrelated.revision,
		settings: unrelated,
		keys: [],
	});
	expect(close).not.toHaveBeenCalled();
	finish(wav());
	expect(await sample).toEqual(wav());
	expect(
		h.inference.usage().filter((r) => r.purpose === "tts" && r.accepted),
	).toHaveLength(1);
});
test("Ruri dataset captures real-turn receipt adoption once; a technical collection request does not delay answer or TTS", async () => {
	let calls = 0;
	const h = await setup({
		dataset: true,
		local: async () => "手順を説明します。",
		localSpeech: async () => wav(),
		judge: async () => {
			calls++;
			return {
				model: ATTITUDE_MODEL,
				answers: {
					emotion: {
						type: "choice",
						choice: "none",
						confidence: 0.9,
						answer_confidence: 0.9,
						logits: Object.fromEntries(
							emotionSchema.options.map((k) => [k, k === "none" ? 3 : 0]),
						),
						probabilities: Object.fromEntries(
							emotionSchema.options.map((k) => [k, k === "none" ? 0.9 : 0.02]),
						),
					},
				},
			};
		},
	});
	await h.dataset!.setEnabled(true);
	const id = await h.store.write((db) =>
		h.inference.captureInTransaction(db, "real-run", "llm", Date.now() + 10000),
	);
	const preparation = {
		collection: {
			conversationId: "conversation",
			turnId: "real-run",
			granularity: "answer" as const,
			chunkOrder: null,
		},
	};
	const receipt = await h.inference.executeStream(
		id,
		[{ role: "user", content: "設定方法は？" }],
		freshSignal(),
		() => {},
		preparation,
	);
	expect(receipt.delivery!.source).toBe("scored");
	expect(calls).toBe(1);
	await h.dataset!.drain();
	expect(h.dataset!.status().successful).toBe(1);
	await h.store.write((db) => h.inference.acceptInTransaction(db, receipt));
	const audio = await h.inference.speakWithDelivery(
		"手順を説明します。",
		freshSignal(),
		{ delivery: receipt.delivery, collection: preparation.collection },
	);
	expect(audio.wav.length).toBeGreaterThan(0);
	expect(calls).toBe(1);

	await h.dataset!.drain();
	const sample = h.dataset!.get(
		h.dataset!.list()[0]!.sample_id,
		false,
	) as Sample;
	expect(sample.user_utterance).toBe("設定方法は？");
	expect(sample.adopted?.source).toBe("scored");
	expect(sample.adopted?.voice_application).toBe("preset");
	expect(sample.adopted?.tone).toBe("natural");
	expect(sample.primary_label).toBeNull();
});
test("the dataset records the delivery from the exact answer attempt that was accepted", async () => {
	const h = await setup({
		dataset: true,
		local: async () => "手順を説明します。",
		judge: async () => judged,
	});
	const dataset = h.dataset!;
	await dataset.setEnabled(true);
	const request = await h.store.write((db) =>
		h.inference.captureInTransaction(db, "run", "llm", Date.now() + 10000),
	);
	const collection = {
		conversationId: "conversation",
		turnId: "run",
		granularity: "answer" as const,
		chunkOrder: null,
	};
	const execute = () =>
		h.inference.executeStream(
			request,
			[{ role: "user", content: "設定方法は？" }],
			freshSignal(),
			() => {},
			{ collection },
		);
	const first = await execute();
	const later = await execute();
	expect(first.delivery?.id).toBeDefined();
	expect(later.delivery?.id).toBeDefined();
	expect(first.delivery!.id).not.toBe(later.delivery!.id);
	const adopt = spyOn(dataset, "adopt");
	try {
		expect(
			await h.store.write((db) => h.inference.acceptInTransaction(db, first)),
		).toBe(true);
		await dataset.drain();
		expect(adopt).toHaveBeenCalledTimes(1);
		expect(adopt).toHaveBeenCalledWith(collection, first.delivery, undefined);
	} finally {
		adopt.mockRestore();
	}
});
test("a host delivery holds for a single clause without a judge call; a judged chunk still asks", async () => {
	let calls = 0;
	const h = await setup({
		localSpeech: async () => wav(),
		judge: async () => {
			calls++;
			return {
				model: ATTITUDE_MODEL,
				answers: {
					emotion: {
						type: "choice",
						choice: "joy",
						confidence: 0.9,
						answer_confidence: 0.9,
					},
				},
			};
		},
	});
	const own = hostDelivery("wry");
	const hosted = await h.inference.speakWithDelivery(
		"また雨か。",
		freshSignal(),
		{
			delivery: own,
			deliveryScope: "chunk",
		},
	);
	expect(hosted.delivery).toEqual(own);
	expect(calls).toBe(0);
	const judged = await h.inference.speakWithDelivery(
		"また雨か。",
		freshSignal(),
		{
			deliveryScope: "chunk",
		},
	);
	expect(calls).toBe(1);
	expect(judged.delivery?.source).not.toBe("host");
});
test("every clause uses the dictionary and ordinary speech delivery once", async () => {
	const spoken: string[] = [];
	const prepared: string[] = [];
	const decisions: string[] = [];
	const h = await setup({
		speechText: (text) => {
			prepared.push(text);
			return text
				.replace(/\bAPI\b/gi, "エーピーアイ")
				.replace("waiting", "your patience");
		},
		judge: async (state) => {
			decisions.push(state.current_chunk!);
			return judged;
		},
		localSpeech: async (text, _signal, options) => {
			spoken.push(text);
			expect(options?.intonationScale).toBeGreaterThan(0);
			return wav();
		},
	});
	const inputs = [
		"Open the api settings.",
		"APIを確認します。",
		"Open the settings.",
		"ここで Open the settings を押します。",
		"Thank you for waiting.",
	];
	for (const text of inputs)
		expect(await h.inference.speak(text, freshSignal())).toEqual(wav());
	expect(prepared).toEqual(inputs);
	expect(spoken).toEqual([
		"Open the エーピーアイ settings.",
		"エーピーアイを確認します。",
		"Open the settings.",
		"ここで Open the settings を押します。",
		"Thank you for your patience.",
	]);
	expect(decisions).toEqual(spoken);
	expect(h.calls).toEqual([]);
	expect(
		h.inference.usage().filter((r) => r.purpose === "tts" && r.accepted),
	).toHaveLength(inputs.length);
});

test.each(["larm_inference_500", "larm_inference_429"])(
	"failed clauses use one LARM attempt with no other voice or cloud retry (%s)",
	async (code) => {
		const spoken: string[] = [];
		const h = await setup({
			localSpeech: async (text) => {
				spoken.push(text);
				throw new Error(code);
			},
		});
		const inputs = [
			"Thank you for waiting.",
			"今日は晴れです。",
			"ここで Open the settings を押します。",
		];
		for (const text of inputs)
			await expect(h.inference.speak(text, freshSignal())).rejects.toThrow(
				code,
			);
		expect(spoken).toEqual(inputs);
		expect(h.calls).toEqual([]);
	},
);

test("the delivery judge reads the spoken turns only: a kept tool call and its result are not talk", async () => {
	const states: Array<Record<string, string>> = [];
	const h = await setup({
		local: async () => "どういたしまして。",
		judge: async (state) => {
			states.push(state as Record<string, string>);
			return judged;
		},
	});
	const id = await h.store.write((db) =>
		h.inference.captureInTransaction(
			db,
			"kept-tools",
			"llm",
			Date.now() + 10000,
		),
	);
	await h.inference.executeStream(
		id,
		[
			{ role: "system", content: "S" },
			{ role: "user", content: "曲を作って" },
			{
				role: "assistant",
				content: "",
				tool_calls: [
					{
						id: "u2-1",
						type: "function",
						function: { name: "find_toolchain", arguments: "{}" },
					},
				],
			},
			{ role: "tool", content: '{"candidates":[]}', tool_call_id: "u2-1" },
			{ role: "assistant", content: "作りますね。" },
			{ role: "user", content: "ありがとう" },
		],
		freshSignal(),
		() => {},
		{
			collection: {
				conversationId: "conversation",
				turnId: "kept-tools",
				granularity: "answer" as const,
				chunkOrder: null,
			},
		},
	);
	expect(JSON.parse(states[0]!.conversation!)).toEqual([
		{ role: "user", text: "曲を作って" },
		{ role: "assistant", text: "作りますね。" },
		{ role: "user", text: "ありがとう" },
	]);
});

test("the negotiated transport applies to all text and WAV can be restored explicitly", async () => {
	const calls: Array<[string, string]> = [];
	const h = await setup({
		speechText: (text) => text.replace(/\bAPI\b/g, "エーピーアイ"),
		localSpeech: async (text, _signal, options) => {
			calls.push([text, options?.pcm?.transport ?? "wav"]);
			if (!options?.pcm) return wav();
			options.pcm.sent?.();
			options.pcm.write(Uint8Array.of(1, 2));
			return new Uint8Array();
		},
	});
	const frames: number[] = [];
	const speak = (text: string) =>
		h.inference.speakWithDelivery(
			text,
			freshSignal(),
			undefined,
			(_id, bytes) => frames.push(...bytes),
		);
	await speak("APIを開く、");
	await speak("open the menu.");
	for (const speechTransport of ["http", "wav"] as const) {
		const settings = h.settings.get();
		settings.larm.speechTransport = speechTransport;
		await h.settings.apply({
			requestId: crypto.randomUUID(),
			expectedRevision: settings.revision,
			settings,
			keys: [],
		});
		await speak("次は Open the menu です。");
	}
	expect(calls).toEqual([
		["エーピーアイを開く、", "websocket"],
		["open the menu.", "websocket"],
		["次は Open the menu です。", "http"],
		["次は Open the menu です。", "wav"],
	]);
	expect(frames).toEqual([1, 2, 1, 2, 1, 2]);
});
