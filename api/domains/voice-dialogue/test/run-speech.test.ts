import { commitReportInTransaction } from "../../dialogue";
import type { LarmCallOptions } from "../../larm";
import type { RunPcm } from "../contracts";
import { expect, test, spyOn } from "bun:test";
import { configureLogging } from "../../../infrastructure/logger";
import { Hono } from "hono";
import { createContinuityService } from "../../continuity";
import {
	createSettingsVoiceFixture,
	until,
	wav,
} from "./settings-voice.fixture";
import { registerVoiceDialogue } from "..";
import { errorStatus, type RunSpeechEvent } from "../contracts";
import { voiceDialogueClient } from "../../../../client/voice-dialogue";
import { settle } from "../../../infrastructure/wait-for";
const { setup } = createSettingsVoiceFixture();

async function fixture(
	speak: (
		text: string,
		signal: AbortSignal,
		options?: LarmCallOptions,
	) => Promise<Uint8Array> = async () => wav(),
	cloud = false,
	adoption?: { complete: boolean },
	pcm?: (value: RunPcm) => void,
) {
	let delta: ((text: string) => void) | undefined;
	let resolve!: (text: string) => void;
	let generations = 0;
	let text = "";
	const h = await setup(
		undefined,
		{
			answerStream: async (_messages, _signal, push) => {
				delta = push;
				text = "";
				generations++;
				return new Promise<string>((done) => {
					resolve = done;
				});
			},
			...(cloud ? {} : { speak }),
		},
		adoption
			? {
					replyInputInTransaction: () => ({
						sources: [],
						complete: adoption.complete,
					}),
				}
			: undefined,
	);
	const screenId = crypto.randomUUID();
	h.inference.screenPresence(screenId, 1, true, Date.now(), {
		gestureAgeMs: 0,
	});
	const run = await h.dialogue.submit({
		requestId: crypto.randomUUID(),
		conversationId: "main",
		text: "返事をお願いします。",
	});
	await until(() => !!delta);
	const app = new Hono();
	app.onError((error) =>
		Response.json(
			{ error: error.message },
			{ status: errorStatus[error.message as keyof typeof errorStatus] ?? 500 },
		),
	);
	registerVoiceDialogue(app, h.voice);
	const client = voiceDialogueClient({
		identity: "fixture",
		call: async (path, init) => {
			const response = await app.request(path, init);
			if (!response.ok)
				throw new Error(((await response.json()) as { error: string }).error);
			return response;
		},
	});
	const frames: RunSpeechEvent[] = [];
	const abort = new AbortController();
	const watching = client.watchRunSpeech(
		run.id,
		screenId,
		abort.signal,
		(value) => frames.push(value),
		pcm,
	);
	watching.catch(() => {});
	await until(() => frames.some((f) => f.type === "generation"));
	const audio = () =>
		frames.filter(
			(f): f is Extract<RunSpeechEvent, { type: "audio" }> =>
				f.type === "audio",
		);
	return {
		h,
		run,
		screenId,
		app,
		client,
		frames,
		abort,
		watching,
		audio,
		generations: () => generations,
		push(value: string) {
			text += value;
			delta!(value);
		},
		finish() {
			resolve(text);
		},
		async played(index: number, audible = true, playbackMs?: number) {
			const chunk = audio().find((f) => f.index === index)!;
			return client.runSpeechPlayed(run.id, chunk.sessionId, {
				screenId,
				generationId: chunk.generationId,
				index,
				audible,
				playbackMs,
			});
		},
	};
}

test("standalone automatic speech emits one summary even with duplicate acknowledgement", async () => {
	const f = await fixture();
	const lines: string[] = [];
	configureLogging({
		level: "info",
		destination: {
			write(line) {
				lines.push(line);
			},
		},
	});
	try {
		f.push("最初。次。");
		f.finish();
		await until(() => f.audio().length === 2);
		await f.played(0, true, 230);
		await f.played(0, true, 999);
		await f.played(1, true, 410);
		await f.watching;
		const events = lines
			.map((l) => JSON.parse(l))
			.filter(
				(e) =>
					e.level === "info" &&
					(e.component === "voice-dialogue" || e.purpose === "tts"),
			);
		expect(events.map((e) => e.event)).toEqual(["voice.speech_summary"]);
		expect(events[0]).toMatchObject({
			status: "played",
			runId: f.run.id,
			playedCount: 2,
			count: 2,
			playbackMs: 640,
			ttsMs: expect.any(Number),
		});
	} finally {
		configureLogging({ level: "silent" });
		f.abort.abort();
		f.finish();
		await f.watching.catch(() => {});
	}
});

test("typed reply streams completed clauses before adoption and flushes its tail once", async () => {
	const calls: string[] = [];
	const f = await fixture(async (text) => {
		calls.push(text);
		return wav();
	});
	try {
		f.push("最初");
		await settle();
		expect(calls).toEqual([]);
		f.push("、");
		await until(() => f.audio().length === 1);
		expect(calls).toEqual(["最初、"]);
		expect(f.h.dialogue.get(f.run.id)?.status).toBe("running");
		expect(f.h.dialogue.answerText(f.run.id)).toBeNull();
		f.push("次。末尾");
		await until(() => f.audio().length === 2);
		await f.played(0);
		f.finish();
		await until(() => f.audio().length === 3);
		expect(calls).toEqual(["最初、", "次。", "末尾"]);
		await f.played(1);
		await f.played(2);
		await f.watching;
		expect(f.frames.at(-1)?.type).toBe("finished");
		expect(f.h.dialogue.get(f.run.id)?.status).toBe("completed");
		expect(f.h.dialogue.answerText(f.run.id)).toBe("最初、次。末尾");
		expect(() =>
			f.h.voice.claimSpeech(f.screenId, `run:${f.run.id}:answer`),
		).toThrow("speech_already_claimed");
	} finally {
		f.abort.abort();
		f.finish();
		await f.watching.catch(() => {});
	}
});

test("typed speech prefetches three clauses and makes room only after playback is acknowledged", async () => {
	const calls: string[] = [];
	const f = await fixture(async (text) => {
		calls.push(text);
		return wav();
	});
	try {
		f.push("一。二。三。四。");
		f.finish();
		await until(() => f.audio().length === 3);
		await settle();
		expect(calls).toEqual(["一。", "二。", "三。"]);
		await f.played(0);
		await until(() => f.audio().length === 4);
		expect(calls).toEqual(["一。", "二。", "三。", "四。"]);
		await f.played(1);
		await f.played(2);
		await f.played(3);
		await f.watching;
	} finally {
		f.abort.abort();
		f.finish();
		await f.watching.catch(() => {});
	}
});

test("cancelling the reply aborts pending synthesis and never publishes its late audio", async () => {
	let signal: AbortSignal | undefined;
	let release!: (bytes: Uint8Array) => void;
	const pending = new Promise<Uint8Array>((done) => {
		release = done;
	});
	const f = await fixture(async (_text, abort) => {
		signal = abort;
		return pending;
	});
	try {
		f.push("取り消します。");
		await until(() => !!signal);
		await f.h.dialogue.cancel(f.run.id);
		await f.watching.catch(() => {});
		expect(signal!.aborted).toBe(true);
		release(wav());
		await settle();
		expect(f.audio()).toEqual([]);
		expect(f.frames.at(-1)?.type).toBe("error");
	} finally {
		release(wav());
		f.abort.abort();
		f.finish();
		await f.watching.catch(() => {});
	}
});

test("another screen, duplicate reader and another generation cannot consume a typed reply", async () => {
	const f = await fixture();
	try {
		const request = (screenId: string) =>
			f.app.request(`/api/voice/runs/${f.run.id}/speech`, {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ screenId }),
			});
		expect((await request(crypto.randomUUID())).status).toBe(409);
		expect((await request(f.screenId)).status).toBe(409);
		f.push("ひとつ。");
		await until(() => f.audio().length === 1);
		const chunk = f.audio()[0]!;
		await expect(
			f.h.voice.runSpeechPlayed(f.run.id, chunk.sessionId, {
				screenId: f.screenId,
				generationId: crypto.randomUUID(),
				index: 0,
				audible: true,
			}),
		).rejects.toThrow("speech_session_stale");
		f.finish();
		await until(() => f.h.dialogue.get(f.run.id)?.status === "completed");
		await f.played(0);
		await f.watching;
	} finally {
		f.abort.abort();
		f.finish();
		await f.watching.catch(() => {});
	}
});

test("disconnect discards unplayed audio without cancelling the conversation", async () => {
	const f = await fixture();
	const heard = spyOn(f.h.dialogue, "recordHeardInTransaction");
	try {
		f.push("一。二。三。");
		await until(() => f.audio().length === 3);
		await f.played(1);
		await f.played(0);
		await f.played(0); // A duplicate must neither add words nor free an extra slot.
		f.abort.abort();
		await f.watching.catch(() => {});
		expect(f.h.dialogue.get(f.run.id)?.status).toBe("running");
		f.finish();
		await until(() => f.h.dialogue.get(f.run.id)?.status === "completed");
		await until(() => heard.mock.calls.length === 1);
		expect(heard.mock.calls[0]!.slice(1)).toEqual([
			f.run.id,
			"partial",
			"一。二。",
		]);
		// Typed adoption already delivered the whole visible text. Speech receipts must not retract it.
		expect(deliveredFields(f)).toEqual([
			expect.objectContaining({ heard: "full" }),
		]);
	} finally {
		f.abort.abort();
		f.finish();
		await f.watching.catch(() => {});
	}
});

test("playback ownership loss closes the stream even with no new text or database writes", async () => {
	const f = await fixture();
	try {
		f.push("待機する音声。");
		await until(() => f.audio().length === 1);
		f.h.inference.screenPresence(f.screenId, 2, false, Date.now(), {
			leaving: true,
		});
		await until(() => f.frames.at(-1)?.type === "error");
		await f.watching.catch(() => {});
		await expect(f.played(0)).rejects.toThrow("speech_session_stale");
	} finally {
		f.abort.abort();
		f.finish();
		await f.watching.catch(() => {});
	}
});

test("revoking TTS settings invalidates audio already waiting for playback", async () => {
	const f = await fixture(undefined, true);
	try {
		f.push("待機する音声。");
		await until(() => f.audio().length === 1);
		const settings = f.h.settings.get();
		settings.routes.tts.cloudAllowed = false;
		settings.routes.tts.mode = "larm-only";
		await f.h.settings.apply({
			requestId: crypto.randomUUID(),
			expectedRevision: settings.revision,
			settings,
			keys: [],
		});
		await until(() => f.frames.at(-1)?.type === "error");
		await f.watching.catch(() => {});
		await expect(f.played(0)).rejects.toThrow("speech_session_stale");
	} finally {
		f.abort.abort();
		f.finish();
		await f.watching.catch(() => {});
	}
});

test("one failed clause is skipped without a retry, and all failed clauses close only speech", async () => {
	for (const all of [false, true]) {
		const calls: string[] = [];
		const f = await fixture(async (text) => {
			calls.push(text);
			if (all || text === "一。") throw new Error("tts_failed");
			return wav();
		});
		try {
			f.push("一。二。");
			f.finish();
			if (!all) {
				await until(() => f.audio().length === 1);
				expect(f.audio()[0]!.index).toBe(1);
				await f.played(1);
			}
			await f.watching.catch(() => {});
			expect(calls).toEqual(["一。", "二。"]);
			expect(f.frames.at(-1)?.type).toBe(all ? "error" : "finished");
			expect(f.h.dialogue.get(f.run.id)?.status).toBe("completed");
		} finally {
			f.abort.abort();
			f.finish();
			await f.watching.catch(() => {});
		}
	}
});

function deliveredFields(f: Awaited<ReturnType<typeof fixture>>) {
	return f.h.store
		.read((db) => createContinuityService().events.logInTransaction(db, "main"))
		.filter((event) => event.type === "delivered")
		.map((event) => JSON.parse(event.text ?? "{}"));
}

test("adoption retry replaces the generation, discards unplayed old audio and rejects its late receipt", async () => {
	const adoption = { complete: false };
	const f = await fixture(undefined, false, adoption);
	let stopQueuedWatch: (() => void) | undefined;
	try {
		f.push("古い一。古い二。");
		await until(() => f.audio().length === 2);
		const old = f.audio()[1]!;
		await f.played(0);
		let queuedReceipt: Promise<unknown> | undefined;
		stopQueuedWatch = f.h.store.onCommit(() => {
			if (f.h.dialogue.get(f.run.id)?.status !== "queued") return;
			stopQueuedWatch?.();
			queuedReceipt = f.h.voice
				.runSpeechPlayed(f.run.id, old.sessionId, {
					screenId: f.screenId,
					generationId: old.generationId,
					index: old.index,
					audible: true,
				})
				.catch((error: unknown) => error);
		});
		f.finish();
		await until(() => queuedReceipt !== undefined);
		expect(await queuedReceipt).toMatchObject({
			message: "speech_session_stale",
		});
		await until(() => f.generations() === 2);
		adoption.complete = true;
		f.push("新しい回答。");
		await until(() => f.audio().length === 3);
		const next = f.audio()[2]!;
		const generations = f.frames.filter((frame) => frame.type === "generation");
		expect(generations).toHaveLength(3);
		expect(generations[1]!.generationId).not.toBe(old.generationId);
		expect(generations[1]!.generationId).not.toBe(next.generationId);
		expect(next.generationId).not.toBe(old.generationId);
		expect(next.index).toBeGreaterThan(old.index);
		await expect(f.played(old.index)).rejects.toThrow("speech_session_stale");
		f.finish();
		await f.played(next.index);
		await f.watching;
		expect(f.h.dialogue.answerText(f.run.id)).toBe("新しい回答。");
	} finally {
		stopQueuedWatch?.();
		f.abort.abort();
		f.finish();
		await f.watching.catch(() => {});
	}
});

test("a failed receipt writer never consumes or records a clause", async () => {
	const f = await fixture();
	try {
		f.push("一。二。三。四。");
		await until(() => f.audio().length === 3);
		const write = spyOn(f.h.store, "write").mockRejectedValueOnce(
			new Error("writer_busy"),
		);
		try {
			await expect(f.played(0)).rejects.toThrow("writer_busy");
		} finally {
			write.mockRestore();
		}
		await settle();
		expect(f.audio()).toHaveLength(3);
		await f.played(0);
		await until(() => f.audio().length === 4);
		f.finish();
		await f.played(1);
		await f.played(2);
		await f.played(3);
		await f.watching;
	} finally {
		f.abort.abort();
		f.finish();
		await f.watching.catch(() => {});
	}
});

test("negotiated typed speech publishes the first bytes before acceptance, a single receipt per segment, no WAV replay", async () => {
	const pending = Promise.withResolvers<void>();
	const frames: RunPcm[] = [];
	const calls: string[] = [];
	const f = await fixture(
		async (text, _signal, options) => {
			calls.push(text);
			const pcm = options?.pcm;
			if (!pcm) throw new Error("missing_pcm");
			pcm.sent?.();
			pcm.write(Uint8Array.of(0, 1));
			await pending.promise;
			pcm.write(Uint8Array.of(2, 3));
			return new Uint8Array();
		},
		false,
		undefined,
		(frame) => frames.push(frame),
	);
	try {
		f.push("一");
		await settle();
		expect(calls).toEqual([]);
		f.push("、");
		await until(() => frames.length === 1);
		const { generationId, sessionId } = frames[0]!;
		const played = (index: number) =>
			f.client.runSpeechPlayed(f.run.id, sessionId, {
				screenId: f.screenId,
				generationId,
				index,
				audible: true,
			});
		expect(frames[0]!.frame).toMatchObject({
			phase: "begin",
			index: 0,
			offset: 0,
		});
		await expect(played(0)).rejects.toThrow("speech_session_stale");
		f.push("二。");
		await settle();
		expect(calls).toEqual(["一、"]);
		pending.resolve();
		await until(() => frames.length === 6);
		expect(f.h.dialogue.get(f.run.id)?.status).toBe("running");
		expect(calls).toEqual(["一、", "二。"]);
		expect(frames.map((f) => [f.frame.phase, f.frame.offset])).toEqual([
			["begin", 0],
			["data", 2],
			["end", 4],
			["begin", 0],
			["data", 2],
			["end", 4],
		]);
		expect(new Set(frames.map((f) => f.frame.requestId)).size).toBe(2);
		expect(f.audio()).toHaveLength(0);
		f.finish();
		await played(0);
		await played(1);
		await f.watching;
		expect(f.frames.at(-1)?.type).toBe("finished");
	} finally {
		pending.resolve();
		f.finish();
		f.abort.abort();
	}
});

test("the adopted streamed answer has its own playback acknowledgement even when text arrived first", async () => {
	const f = await fixture(async () => wav());
	try {
		f.push("一、二。");
		f.finish();
		await until(
			() =>
				f.audio().length === 2 && !!f.h.dialogue.get(f.run.id)?.answerMessageId,
		);
		const answer = f.h.dialogue.get(f.run.id)!.answerMessageId!;
		await f.h.store.write((db) =>
			commitReportInTransaction(
				db,
				{
					conversationId: "main",
					scope: "scope",
					ref: { requestId: "ask", resultRef: "note:a", resultRevision: "2" },
				},
				answer,
			),
		);
		const status = () => f.h.dialogue.reportStatus("main", answer, f.screenId);
		await f.played(0);
		expect(status()?.audio).toBe("unconfirmed");
		await f.played(1);
		await f.watching;
		await until(() => status()?.audio === "ended");
		expect(status()).toMatchObject({ position: 2, seq: 1, displayed: false });
	} finally {
		f.abort.abort();
		f.finish();
		await f.watching.catch(() => {});
	}
});
