import { expect, test } from "bun:test";
import { Hono } from "hono";
import type { VoiceDialogueService } from "..";
import { registerVoiceDialogue } from "../controller";
import { configureLogging } from "../../../infrastructure/logger";

const sessionId = "4f996733-ddda-4b2f-85fb-173a61159e80";
const utteranceId = "7cd03a9c-af76-4506-9bd6-d536574ac83f";
const headers = {
	"Content-Type": "audio/wav",
	"X-Session-Id": sessionId,
	"X-Generation": "1",
	"X-Sequence": "1",
	"X-Utterance-Id": utteranceId,
};

test("bounded audio stream rejects oversized upload before ASR", async () => {
	let accepted = 0;
	const app = new Hono();
	registerVoiceDialogue(app, {
		available: () => true,
		accept: async () => {
			accepted++;
			return { status: "recognizing" };
		},
	} as unknown as VoiceDialogueService);
	const body = new ReadableStream<Uint8Array>({
		start(controller) {
			controller.enqueue(new Uint8Array(3_000_000));
			controller.enqueue(new Uint8Array(1_000_001));
			controller.close();
		},
	});
	const request = new Request("http://localhost/api/voice/turns", {
		method: "POST",
		headers,
		body,
		duplex: "half",
	} as RequestInit);
	const response = await app.request(request);
	expect(response.status).toBe(413);
	expect(await response.json()).toEqual({ error: "audio_too_large" });
	expect(accepted).toBe(0);
});

test("valid bounded WAV reaches voice service once", async () => {
	let accepted = 0;
	const app = new Hono();
	registerVoiceDialogue(app, {
		available: () => true,
		accept: async (
			session: string,
			generation: number,
			sequence: number,
			utterance: string,
			wav: Uint8Array,
		) => {
			accepted++;
			expect([session, generation, sequence, utterance]).toEqual([
				sessionId,
				1,
				1,
				utteranceId,
			]);
			expect(wav.length).toBe(44);
			return { status: "recognizing" };
		},
	} as unknown as VoiceDialogueService);
	const wav = new Uint8Array(44);
	wav.set(new TextEncoder().encode("RIFF"), 0);
	wav.set(new TextEncoder().encode("WAVE"), 8);
	const response = await app.request("/api/voice/turns", {
		method: "POST",
		headers,
		body: wav,
	});
	expect(response.status).toBe(202);
	expect(accepted).toBe(1);
});

test("a replay the screen abandons is a cancellation, not a TTS failure", async () => {
	const lines: string[] = [];
	configureLogging({
		level: "debug",
		destination: { write: (line) => void lines.push(line) },
	});
	try {
		const app = new Hono();
		registerVoiceDialogue(app, {
			available: () => true,
			replaySpeech: (_text: string, signal: AbortSignal) =>
				new Promise((_resolve, reject) => {
					signal.addEventListener("abort", () => reject(signal.reason), {
						once: true,
					});
				}),
		} as unknown as VoiceDialogueService);
		const screen = new AbortController();
		const pending = app.request(
			new Request("http://localhost/api/voice/replay/audio", {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ text: "よかったですね。" }),
				signal: screen.signal,
			}),
		);
		await new Promise((resolve) => setTimeout(resolve, 0));
		screen.abort();
		expect((await pending).status).toBe(499);
		const events = lines.map((line) => JSON.parse(line));
		expect(events.some((e) => e.event === "voice.replay_failed")).toBe(false);
		expect(
			events.find((e) => e.event === "voice.replay_cancelled"),
		).toMatchObject({ level: "info", reason: "cancelled" });
	} finally {
		configureLogging({ level: "silent" });
	}
});

test("a sample the settings screen abandons is a cancellation, not a TTS failure", async () => {
	const lines: string[] = [];
	configureLogging({
		level: "debug",
		destination: { write: (line) => void lines.push(line) },
	});
	try {
		const app = new Hono();
		registerVoiceDialogue(app, {
			available: () => true,
			sampleAudio: (_input: unknown, signal: AbortSignal) =>
				new Promise((_resolve, reject) => {
					signal.addEventListener("abort", () => reject(signal.reason), {
						once: true,
					});
				}),
		} as unknown as VoiceDialogueService);
		const screen = new AbortController();
		const pending = app.request(
			new Request("http://localhost/api/voice/sample", {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ speed: 1 }),
				signal: screen.signal,
			}),
		);
		await new Promise((resolve) => setTimeout(resolve, 0));
		screen.abort();
		expect((await pending).status).toBe(499);
		const events = lines.map((line) => JSON.parse(line));
		expect(events.some((e) => e.event === "voice.sample_failed")).toBe(false);
		expect(
			events.find((e) => e.event === "voice.sample_cancelled"),
		).toMatchObject({ level: "info", reason: "cancelled" });
	} finally {
		configureLogging({ level: "silent" });
	}
});

test("replay failure logs and returns a code, never the raw message", async () => {
	const lines: string[] = [];
	configureLogging({
		level: "debug",
		destination: { write: (line) => void lines.push(line) },
	});
	try {
		const app = new Hono();
		registerVoiceDialogue(app, {
			available: () => true,
			replaySpeech: async () => {
				throw new Error("http://192.168.0.2/secret failed");
			},
		} as unknown as VoiceDialogueService);
		const response = await app.request("/api/voice/replay/audio", {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({ text: "よかったですね。" }),
		});
		expect(response.status).toBe(502);
		expect(await response.json()).toEqual({ error: "replay_failed" });
		const entry = lines
			.map((line) => JSON.parse(line))
			.find((e) => e.event === "voice.replay_failed");
		expect(entry?.reason).toBe("replay_failed");
		expect(lines.join("\n")).not.toContain("192.168.0.2");
	} finally {
		configureLogging({ level: "silent" });
	}
});

test("a commit's browser timing is logged as numbers, and unknown timing fields are refused", async () => {
	const lines: string[] = [];
	configureLogging({
		level: "info",
		destination: { write: (line) => void lines.push(line) },
	});
	try {
		const commits: unknown[] = [];
		const app = new Hono();
		registerVoiceDialogue(app, {
			available: () => true,
			commit: async (...args: unknown[]) => {
				commits.push(args);
				return { status: "responding" };
			},
		} as unknown as VoiceDialogueService);
		const timing = {
			audioMs: 2800,
			preRollMs: 1000,
			trailMs: 1500,
			endToSegmentMs: 1520,
			encodeMs: 4,
			uploadMs: 21,
			uploadToShownMs: 2900,
		};
		const commit = (body: unknown) =>
			app.request(`/api/voice/turns/${utteranceId}/commit`, {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify(body),
			});
		expect((await commit({ revision: 2, timing })).status).toBe(202);
		const entry = lines
			.map((line) => JSON.parse(line))
			.find((e) => e.event === "voice.input_timing");
		expect(entry).toMatchObject({ utteranceId, ...timing });
		expect(
			(await commit({ revision: 2, timing: { ...timing, text: "はい" } }))
				.status,
		).toBe(400);
		expect(commits).toHaveLength(1);
	} finally {
		configureLogging({ level: "silent" });
	}
});

test("a played report's chunk gap is logged as numbers; a report without one still counts", async () => {
	const lines: string[] = [];
	configureLogging({
		level: "info",
		destination: { write: (line) => void lines.push(line) },
	});
	try {
		const reported: unknown[] = [];
		const app = new Hono();
		registerVoiceDialogue(app, {
			available: () => true,
			played: async (...args: unknown[]) => {
				reported.push(args);
				return { status: "synthesizing" };
			},
		} as unknown as VoiceDialogueService);
		const report = (index: number, body: unknown) =>
			app.request(`/api/voice/turns/${utteranceId}/played?index=${index}`, {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify(body),
			});
		expect((await report(0, {})).status).toBe(200);
		expect((await report(1, { gapMs: 40, fetchLateMs: 0 })).status).toBe(200);
		expect((await report(2, { gapMs: 40, text: "続き" })).status).toBe(400);
		const gaps = lines
			.map((line) => JSON.parse(line))
			.filter((e) => e.event === "voice.chunk_gap");
		expect(gaps).toHaveLength(1);
		expect(gaps[0]).toMatchObject({
			utteranceId,
			chunkIndex: 1,
			gapMs: 40,
			fetchLateMs: 0,
		});
		expect(reported).toHaveLength(2);
	} finally {
		configureLogging({ level: "silent" });
	}
});

test("Live prevents legacy ASR and TTS requests before any body or provider operation is processed", async () => {
	let requests = 0;
	const app = new Hono();
	registerVoiceDialogue(app, {
		available: () => false,
		accept: async () => {
			requests++;
		},
		replaySpeech: async () => {
			requests++;
		},
		start: () => {
			requests++;
		},
		stop: async () => {
			requests++;
		},
	} as unknown as VoiceDialogueService);
	for (const path of [
		"/api/voice/sessions",
		"/api/voice/turns",
		"/api/voice/replay/audio",
		"/api/voice/sample",
	]) {
		const response = await app.request(path, {
			method: "POST",
			body: "invalid fixture body",
		});
		expect(response.status).toBe(409);
		expect(await response.json()).toEqual({
			error: "live_legacy_voice_disabled",
		});
	}
	expect(requests).toBe(0);
});
