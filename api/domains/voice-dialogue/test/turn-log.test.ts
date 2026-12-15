import { afterEach, expect, test } from "bun:test";
import { configureLogging, getLogger } from "../../../infrastructure/logger";
import {
	createSettingsVoiceFixture,
	ready,
	until,
	wav,
} from "./settings-voice.fixture";

const { setup } = createSettingsVoiceFixture();
afterEach(() => configureLogging({ level: "silent" }));

function capture(level: "debug" | "info" = "info") {
	const events: Record<string, unknown>[] = [];
	configureLogging({
		level,
		destination: {
			write(line) {
				events.push(JSON.parse(line));
			},
		},
	});
	return events;
}
const packet = new Uint8Array(640);
const params = () => ({
	utteranceId: crypto.randomUUID(),
	sessionId: crypto.randomUUID(),
	generation: 1,
	sequence: 1,
});
const local = {
	status: ready,
	transcribe: async () => "非公開の入力",
	answer: async () => "一つ目の回答です。二つ目の回答です。",
	speak: async () => wav(),
};

test("one INFO after the last accepted report across streamed recognition, queue and speech", async () => {
	const { voice } = await setup(undefined, {
		...local,
		async transcribeStream(input, signal) {
			while (await input.read(signal))
				input.update("非公開の途中結果", "partial");
			return "非公開の入力";
		},
	});
	const input = params(),
		id = input.utteranceId;
	const events = capture();
	voice.start(input.sessionId, 1);
	await voice.openCapture(input);
	for (let i = 0; i < 30; i++) voice.appendCapture(input, i * 320, packet);
	voice.appendCapture(input, 9600, null);
	await until(() => voice.get(id)?.status === "input_ready");
	const { revision } = voice.get(id)!;
	await voice.commit(id, revision);
	await voice.commit(id, revision);
	await until(() => voice.get(id)?.status === "ready");
	const { runId, audioChunks } = voice.get(id)!;
	expect(audioChunks).toHaveLength(2);
	const info = () => events.filter((e) => e.level === "info");
	expect(info().map((e) => e.event)).toEqual([]);
	await voice.played(id, 0, true, undefined, { playbackMs: 300 });
	await voice.played(id, 0, true, undefined, { playbackMs: 999 });
	expect(info()).toHaveLength(0);
	await voice.played(id, 1, true, undefined, { playbackMs: 510, gapMs: 20 });
	await voice.played(id, 1, true, undefined, { playbackMs: 510 });
	await voice.cancel(id);
	await voice.stop(input.sessionId, 1);
	expect(info().map((e) => e.event)).toEqual(["voice.turn_summary"]);
	expect(info()[0]).toMatchObject({
		utteranceId: id,
		sessionId: input.sessionId,
		runId,
		jobId: expect.any(String),
		status: "played",
		mode: "stream",
		audioMs: 600,
		asrMs: expect.any(Number),
		llmMs: expect.any(Number),
		ttsMs: expect.any(Number),
		gapMs: 20,
		playbackMs: 810,
		count: 2,
		playedCount: 2,
	});
	expect(JSON.stringify(events)).not.toMatch(
		/非公開|一つ目|二つ目|debugComponents/,
	);
});

test("WAV merge, interrupt and repeated cancellation leave one summary and keep internal events at DEBUG", async () => {
	const { voice } = await setup(undefined, local);
	const { sessionId, utteranceId: id } = params(),
		previous = crypto.randomUUID();
	const events = capture("debug");
	voice.start(sessionId, 1);
	await voice.accept(sessionId, 1, 1, previous, wav());
	await until(() => voice.get(previous)?.status === "input_ready");
	await voice.accept(sessionId, 1, 2, id, wav());
	await until(() => voice.get(id)?.status === "input_ready");
	expect(voice.get(previous)?.status).toBe("merged");
	await voice.commit(id, voice.get(id)!.revision, undefined, undefined, false, {
		audioMs: 2100,
		preRollMs: 100,
		trailMs: 1400,
		endToSegmentMs: 1400,
		encodeMs: 1,
		uploadMs: 3,
		uploadToShownMs: 120,
	});
	await until(() => voice.get(id)?.status === "ready");
	await voice.played(id, 0, true, undefined, { playbackMs: 400 });
	await voice.cancel(id, "interrupted");
	await voice.cancel(id);
	expect(events.filter((e) => e.level === "info").map((e) => e.event)).toEqual([
		"voice.turn_summary",
	]);
	expect(events.find((e) => e.event === "voice.turn_summary")).toMatchObject({
		utteranceId: id,
		mode: "wav",
		reason: "interrupted",
		status: "cancelled",
		audioMs: 2100,
		playedCount: 1,
		playbackMs: 400,
	});
	for (const event of [
		"voice.input_prepared",
		"queue.execution_started",
		"queue.settled",
		"voice.clause_confirmed",
		"voice.playback_report_accepted",
		"inference.attempt_started",
		"dialogue.generation_started",
	])
		expect(events.find((e) => e.event === event)).toMatchObject({
			level: "debug",
		});
	expect(JSON.stringify(events)).not.toMatch(
		/非公開|一つ目|二つ目|debugComponents/,
	);
});

test("empty and explicitly cancelled input each terminate once without a run", async () => {
	const { voice } = await setup(undefined, {
		...local,
		transcribe: async () => "",
	});
	const { sessionId, utteranceId: id } = params(),
		next = crypto.randomUUID();
	const events = capture();
	voice.start(sessionId, 1);
	await voice.accept(sessionId, 1, 1, id, wav());
	await until(() => voice.get(id)?.status === "completed");
	await voice.openCapture({
		sessionId,
		generation: 1,
		utteranceId: next,
		sequence: 2,
	});
	await voice.cancel(next);
	await voice.cancel(next);
	expect(
		events
			.filter((e) => e.level === "info")
			.map((e) => [e.utteranceId, e.reason, e.runId]),
	).toEqual([
		[id, "empty_transcript", undefined],
		[next, "cancel_requested", undefined],
	]);
});

test("an ASR failure is visible immediately, omits raw text and closes its summary once", async () => {
	const { voice } = await setup(undefined, {
		...local,
		transcribe: async () => {
			getLogger("larm").warn("fixture.connection_lost");
			throw new Error("PRIVATE PROVIDER TEXT");
		},
	});
	const { sessionId, utteranceId: id } = params();
	const events = capture();
	voice.start(sessionId, 1);
	await voice.accept(sessionId, 1, 1, id, wav());
	await until(() => voice.get(id)?.status === "failed");
	expect(events.find((e) => e.event === "fixture.connection_lost")?.level).toBe(
		"warn",
	);
	const error = events.findIndex(
		(e) => e.event === "voice.input_preparation_failed" && e.level === "error",
	);
	expect(error).toBeGreaterThanOrEqual(0);
	expect(
		events.findIndex((e) => e.event === "voice.turn_summary"),
	).toBeGreaterThan(error);
	expect(events.filter((e) => e.event === "voice.turn_summary")).toHaveLength(
		1,
	);
	expect(events.at(-1)).toMatchObject({ status: "failed", utteranceId: id });
	expect(JSON.stringify(events)).not.toContain("PRIVATE PROVIDER TEXT");
});

test("accepted playback before the answer is final stays silent until adoption", async () => {
	const source = Promise.withResolvers<string>();
	let push: ((text: string) => void) | undefined;
	const { voice } = await setup(undefined, {
		...local,
		answerStream: async (_messages, _abort, delta) => {
			push = delta;
			return source.promise;
		},
	});
	const { sessionId, utteranceId: id } = params();
	const events = capture();
	voice.start(sessionId, 1);
	await voice.accept(sessionId, 1, 1, id, wav());
	await until(() => voice.get(id)?.status === "input_ready");
	await voice.commit(id, voice.get(id)!.revision);
	await until(() => !!push);
	try {
		push!("一。二。");
		await until(() => voice.get(id)?.audioChunks.length === 2);
		await voice.played(id, 0);
		await voice.played(id, 1);
		expect(voice.get(id)?.status).toBe("responding");
		expect(
			events
				.filter((e) => e.level === "info")
				.map((e) => [e.event, e.component, e.phase]),
		).toEqual([]);
	} finally {
		source.resolve("一。二。");
	}
	await until(() => voice.get(id)?.status === "played");
	const summary = events.filter((e) => e.level === "info");
	expect(summary).toHaveLength(1);
	expect(summary[0]).toMatchObject({
		event: "voice.turn_summary",
		status: "played",
		count: 2,
		playedCount: 2,
	});
	expect(summary[0]).not.toHaveProperty("playbackMs");
});

test("a microphone with automatic reading off completes at adoption", async () => {
	const { voice, settings } = await setup(undefined, local);
	const value = settings.get();
	value.voice.autoSpeak = false;
	await settings.apply({
		requestId: crypto.randomUUID(),
		expectedRevision: value.revision,
		settings: value,
		keys: [],
	});
	const { sessionId, utteranceId: id } = params();
	const events = capture();
	voice.start(sessionId, 1);
	await voice.accept(sessionId, 1, 1, id, wav());
	await until(() => voice.get(id)?.status === "input_ready");
	await voice.commit(id, voice.get(id)!.revision);
	await until(() => voice.get(id)?.status === "completed");
	const summary = events.filter((e) => e.level === "info");
	expect(summary).toHaveLength(1);
	expect(summary[0]).toMatchObject({
		event: "voice.turn_summary",
		status: "completed",
		reason: "auto_speak_disabled",
		count: 0,
		playedCount: 0,
		llmMs: expect.any(Number),
	});
	expect(summary[0]).not.toHaveProperty("ttsMs");
});
