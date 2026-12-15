import { expect, test } from "bun:test";
import { registerVoiceDialogue } from "..";
import { createApp } from "../../../application/app";
import {
	createSettingsVoiceFixture,
	ready,
	say,
	until,
	wav,
} from "./settings-voice.fixture";
const { setup } = createSettingsVoiceFixture();

test("mixed clauses stay intact for bounded automatic speech and replay", async () => {
	const mixed = "ここで Open the door を選びます。";
	const clauses = [
		"最初です、",
		mixed,
		"次です、",
		"Close the door,",
		"最後です、",
		"Thank you.",
	];
	const source = clauses.join(" ");
	const spoken: string[] = [];
	const h = await setup(undefined, {
		status: ready,
		transcribe: async () => "質問",
		answer: async () => source,
		speak: async (text) => {
			spoken.push(text);
			return wav();
		},
	});
	const value = h.settings.get();
	for (const p of ["llm", "asr", "tts"] as const)
		value.routes[p].mode = "larm-only";
	await h.settings.apply({
		requestId: crypto.randomUUID(),
		expectedRevision: value.revision,
		settings: value,
		keys: [],
	});
	const session = crypto.randomUUID(),
		id = crypto.randomUUID();
	h.voice.start(session, 1);
	await say(h, session, id);
	await until(() => h.voice.get(id)?.audioChunks.length === 3);
	expect(spoken).toEqual(clauses.slice(0, 3));
	for (const index of clauses.keys()) {
		await until(() => !!h.voice.takeAudio(id, index));
		await h.voice.played(id, index);
	}
	await until(() => h.voice.get(id)?.status === "played");
	expect(spoken).toEqual(clauses);
	const run = h.dialogue.list("main")[0]!;
	expect(h.voice.replaySentences(source)).toEqual(clauses);
	const signal = new AbortController().signal;
	await expect(
		h.voice.replaySpeech("Open the door", signal, run.id),
	).rejects.toThrow("replay_text_invalid");
	await h.voice.replaySpeech(mixed, signal, run.id);
	expect(spoken).toEqual([...clauses, mixed]);
	expect(h.calls).toEqual([]);
});

test("English text is spoken once per punctuation clause without a separate voice", async () => {
	const source = "First, Second, Third.";
	const spoken: string[] = [];
	const h = await setup(undefined, {
		status: ready,
		transcribe: async () => "質問",
		answer: async () => source,
		speak: async (text) => {
			spoken.push(text);
			return wav();
		},
	});
	const session = crypto.randomUUID(),
		id = crypto.randomUUID();
	h.voice.start(session, 1);
	await say(h, session, id);
	await until(() => h.voice.get(id)?.status === "ready");
	expect(h.voice.get(id)?.audioChunks).toHaveLength(3);
	expect(spoken).toEqual(["First,", "Second,", "Third."]);
	expect(h.conversation.get("main").messages.at(-1)?.text).toBe(source);
	expect(h.calls).toEqual([]);
});

test("sample HTTP route executes inference with the draft voice without persisting it", async () => {
	const overrides: unknown[] = [];
	const h = await setup(undefined, {
		speak: async (_text, _signal, options) => {
			overrides.push(options?.speechOverride);
			return wav();
		},
	});
	const settings = h.settings.get();
	settings.routes.tts.mode = "larm-only";
	await h.settings.apply({
		requestId: crypto.randomUUID(),
		expectedRevision: settings.revision,
		settings,
		keys: [],
	});
	const before = h.settings.get();
	const token = "sample-http-fixture-token-32-bytes";
	const app = createApp({
		token,
		origin: "http://127.0.0.1:5173",
		modules: [{ mount: (app) => registerVoiceDialogue(app, h.voice) }],
	});
	const response = await app.request("/api/voice/sample", {
		method: "POST",
		headers: {
			Authorization: "Bearer " + token,
			"Content-Type": "application/json",
		},
		body: JSON.stringify({
			voice: "unsaved-voice",
			speed: 1.1,
			style: "draft-style",
		}),
	});
	expect(response.status).toBe(200);
	expect(response.headers.get("Content-Type")).toBe("audio/wav");
	expect(new Uint8Array(await response.arrayBuffer())).toEqual(wav());
	expect(overrides).toEqual([
		{ voice: "unsaved-voice", speed: 1.1, style: "draft-style" },
	]);
	expect(h.settings.get()).toEqual(before);
	expect(
		h.inference.usage().some((r) => r.purpose === "tts" && r.accepted),
	).toBe(true);
});

test("a committed utterance carries the saved item on screen to its run, like a typed message", async () => {
	const h = await setup(undefined, {
		status: ready,
		transcribe: async () => "この写真について教えて",
		answer: async () => "確認します。",
		speak: async () => wav(),
	});
	// This fixture's schema has no run viewing column; the dialogue's own tests cover how it is kept.
	const received: unknown[] = [];
	const submitVoice = h.dialogue.submitVoice;
	h.dialogue.submitVoice = (input, ...rest) => {
		const { viewing, ...plain } = input;
		received.push(viewing);
		return submitVoice(plain, ...rest);
	};
	const session = crypto.randomUUID(),
		id = crypto.randomUUID();
	h.voice.start(session, 1);
	await h.voice.accept(session, 1, 1, id, wav());
	await until(() => h.voice.get(id)!.status === "input_ready");
	const viewing = {
		artifactRevisionId: "artifact:object-recognition.workspace@2",
		targetRef: crypto.randomUUID(),
		screen: {
			artifactRevisionId: "artifact:object-recognition.workspace@2",
			sessionId: session,
			sequence: 1,
			observedAt: new Date().toISOString(),
			phase: "ready" as const,
			selection: "selected" as const,
		},
	};
	await h.voice.commit(id, h.voice.get(id)!.revision, viewing);
	await until(() => !!h.voice.get(id)!.runId);
	expect(received).toEqual([viewing]);
});
