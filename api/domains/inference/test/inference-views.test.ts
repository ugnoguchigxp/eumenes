import { afterEach, expect, expectTypeOf, test } from "bun:test";
import {
	agentInference,
	backgroundInference,
	cancellablePlanningInference,
	decisionInference,
	dialogueInference,
	inferenceQueries,
	ocrInference,
	planningInference,
	voiceInference,
	type AgentInference,
	type AnswerInference,
	type DialogueInference,
	type ExecutionInference,
	type InferenceService,
	type Messages,
	type OcrInference,
} from "..";
import { cleanup, freshSignal, messages, setup } from "./inference.fixture";

afterEach(async () => {
	for (const close of cleanup.splice(0)) await close();
});

test("the host supplies complete views without exposing speech or shutdown to planning, answers or HTTP", async () => {
	expectTypeOf<InferenceService>().toExtend<
		Required<OcrInference & AgentInference & DialogueInference>
	>();
	expectTypeOf<keyof AnswerInference>().toEqualTypeOf<
		"answer" | "executeStream"
	>();
	expectTypeOf<
		Parameters<NonNullable<DialogueInference["executeRequest"]>>[1]
	>().toEqualTypeOf<Messages>();
	expectTypeOf<keyof ExecutionInference>().toEqualTypeOf<
		| "captureUserControlInTransaction"
		| "executeStream"
		| "acceptInTransaction"
		| "savedLlmContextWindow"
		| "releaseTaskSession"
		| "cancelRequestsInTransaction"
	>();
	const { inference } = await setup();
	const planning = planningInference(inference);
	const ocr = ocrInference(inference);
	const agent = agentInference(inference);
	const dialogue = dialogueInference(inference);
	const http = inferenceQueries(inference);
	for (const view of [
		planning,
		ocr,
		agent,
		dialogue,
		http,
		backgroundInference(inference),
		decisionInference(inference),
		cancellablePlanningInference(inference),
	]) {
		for (const operation of [
			"close",
			"recover",
			"speak",
			"transcribe",
			"prepareVoice",
			"captureSpeechChunkInTransaction",
		])
			expect(view).not.toHaveProperty(operation);
	}
	expect(Object.keys(planning).sort()).toEqual([
		"acceptInTransaction",
		"captureUserControlInTransaction",
		"executeControl",
	]);
	expect(Object.keys(ocr).sort()).toEqual(
		[
			...Object.keys(planning),
			"connect",
			"status",
			"cancelRequestsInTransaction",
			"flushCancelledRequests",
		].sort(),
	);
	expect(ocr.status()).toEqual(inference.status());
	expect(http).not.toHaveProperty("executeStream");
	expect(http).not.toHaveProperty("captureInTransaction");
	expect(http).not.toHaveProperty("acceptInTransaction");
	expect(dialogue).not.toHaveProperty("isPlaybackScreen");
	expect(agent).not.toHaveProperty("answer");
	expect(agent).not.toHaveProperty("snapshotInTransaction");
	expect(agentInference({}).executeStream).toBeUndefined();
	expect(decisionInference({}).executeControl).toBeUndefined();
});

test("a voice turn and a dialogue stream share one request, publish before completion and reject late adoption", async () => {
	const more = Promise.withResolvers<void>();
	const sent = Promise.withResolvers<void>();
	const fragments: string[] = [];
	const h = await setup({
		localStream: async (_messages, _signal, delta) => {
			delta("first,");
			sent.resolve();
			await more.promise;
			delta("last.");
			return "first,last.";
		},
	});
	const { turns } = voiceInference(h.inference);
	const dialogue = dialogueInference(h.inference);
	const id = await h.store.write((db) => {
		const deadline = Date.now() + 30000;
		const captured = turns.captureInTransaction!(db, "turn", "llm", deadline);
		dialogue.bindInTransaction(db, "turn", "run", deadline);
		expect(dialogue.requestFor(db, "run", "llm")).toBe(captured);
		return captured;
	});
	const pending = dialogue.executeStream(
		id,
		messages,
		freshSignal(),
		(delta) => {
			fragments.push(delta);
		},
	);
	try {
		await sent.promise;
		expect(fragments).toEqual(["first,"]);
	} finally {
		more.resolve();
	}
	const receipt = await pending;
	expect(fragments).toEqual(["first,", "last."]);
	expect(receipt.requestId).toBe(id);
	await dialogue.cancelSubject("run");
	expect(
		await h.store.write((db) => dialogue.acceptInTransaction(db, receipt)),
	).toBe(false);
	expect(h.inference.usage().some((row) => row.accepted)).toBe(false);
});
