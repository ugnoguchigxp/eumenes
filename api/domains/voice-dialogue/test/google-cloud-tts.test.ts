import { expect, test } from "bun:test";
import { Hono } from "hono";
import { voiceDialogueClient } from "../../../../client/voice-dialogue";
import { googleCloudTts } from "../../settings/contracts";
import type { LarmPort } from "../../larm";
import { registerVoiceDialogue } from "..";
import type { RunSpeechEvent } from "../contracts";
import {
	createSettingsVoiceFixture,
	until,
	wav,
} from "./settings-voice.fixture";

const { setup } = createSettingsVoiceFixture({
	[googleCloudTts.envRef]: "fixture-key",
});

async function fixture(
	transport: "websocket" | "http",
	answer: Partial<LarmPort>,
) {
	const requests: string[] = [];
	let localCalls = 0;
	const h = await setup(
		async (url, init) => {
			expect(String(url)).toBe(`${googleCloudTts.baseUrl}/text:synthesize`);
			expect(init?.method).toBe("POST");
			expect(new Headers(init?.headers).get("x-goog-api-key")).toBe(
				"fixture-key",
			);
			const body = JSON.parse(String(init?.body));
			expect(body.voice.name).toBe("fixture-voice");
			requests.push(body.input.text);
			return Response.json({
				audioContent: Buffer.from(wav()).toString("base64"),
			});
		},
		{
			...answer,
			transcribe: async () => "質問",
			speak: async () => {
				localCalls++;
				throw new Error("unexpected_local_speech");
			},
		},
	);
	const settings = h.settings.get();
	const connection = settings.connections.find(
		(c) => c.kind === googleCloudTts.kind,
	)!;
	const id = crypto.randomUUID();
	settings.resources.push({
		id,
		purpose: "tts",
		connectionId: connection.id,
		model: "fixture-voice",
		voice: "fixture-voice",
		language: googleCloudTts.language,
		contextWindow: null,
	});
	settings.routes.tts = {
		...settings.routes.tts,
		mode: "cloud-only",
		cloudAllowed: true,
		fallbackId: id,
	};
	settings.larm.speechTransport = transport;
	await h.settings.apply({
		requestId: crypto.randomUUID(),
		expectedRevision: settings.revision,
		settings,
		keys: [],
	});
	const screenId = crypto.randomUUID();
	h.inference.screenPresence(screenId, 1, true, Date.now(), {
		gestureAgeMs: 0,
		voiceSession: true,
	});
	const app = new Hono();
	registerVoiceDialogue(app, h.voice);
	const client = voiceDialogueClient({
		identity: "fixture",
		call: (path, init) => Promise.resolve(app.request(path, init)),
	});
	return { h, client, screenId, requests, localCalls: () => localCalls };
}

test("a Google voice turn makes its REST WAV available without waiting for a PCM subscriber", async () => {
	const f = await fixture("websocket", { answer: async () => "最初。" });
	const { h, client, screenId } = f;
	const sessionId = crypto.randomUUID();
	const id = crypto.randomUUID();
	h.voice.start(sessionId, 1, screenId);
	await h.voice.accept(sessionId, 1, 1, id, wav());
	await until(() => h.voice.get(id)?.status === "input_ready");
	await client.voiceCommit(
		id,
		h.voice.get(id)!.revision,
		undefined,
		undefined,
		screenId,
		true,
	);
	await until(() => h.voice.get(id)?.status === "ready");
	const owner = {
		sessionId,
		screenId,
		generation: 1,
		audioGeneration: h.voice.get(id)!.audioGeneration!,
	};
	expect(await client.voiceAudio(id, 0, undefined, owner)).toEqual(wav());
	await client.voicePlayed(id, 0, { audible: true }, undefined, owner);
	expect(h.voice.get(id)?.status).toBe("played");
	expect(f.requests).toEqual(["最初。"]);
	expect(f.localCalls()).toBe(0);
	expect(h.settings.get().larm.speechTransport).toBe("websocket");
});

test("a PCM-capable chat receives one Google WAV before the answer finishes, with no PCM replay", async () => {
	const answer = Promise.withResolvers<string>();
	let push: ((text: string) => void) | undefined;
	const f = await fixture("http", {
		answerStream: async (_messages, _signal, delta) => {
			push = delta;
			return answer.promise;
		},
	});
	const { h, client, screenId } = f;
	const run = await h.dialogue.submit({
		requestId: crypto.randomUUID(),
		conversationId: "main",
		text: "質問",
	});
	await until(() => !!push);
	const abort = new AbortController();
	const events: RunSpeechEvent[] = [];
	let pcm = 0;
	const watching = client.watchRunSpeech(
		run.id,
		screenId,
		abort.signal,
		(event) => events.push(event),
		() => {
			pcm++;
		},
	);
	try {
		await until(() => events.some((e) => e.type === "generation"));
		push!("最初、");
		await until(() => events.some((e) => e.type === "audio"));
		const audio = events.find((e) => e.type === "audio")!;
		expect(audio.wav).toBe(Buffer.from(wav()).toString("base64"));
		expect(h.dialogue.get(run.id)?.status).toBe("running");
		answer.resolve("最初、");
		await client.runSpeechPlayed(run.id, audio.sessionId, {
			screenId,
			generationId: audio.generationId,
			index: audio.index,
			audible: true,
		});
		await watching;
		expect(events.filter((e) => e.type === "audio")).toHaveLength(1);
		expect(events.at(-1)?.type).toBe("finished");
		expect(pcm).toBe(0);
		expect(f.requests).toEqual(["最初、"]);
		expect(f.localCalls()).toBe(0);
	} finally {
		answer.resolve("最初、");
		abort.abort();
		await watching.catch(() => {});
	}
});
