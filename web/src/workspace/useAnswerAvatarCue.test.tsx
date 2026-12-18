import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import type { Message } from "../../../api/domains/conversation/contracts";
import type { AvatarCue } from "../domains/avatar";
import { useAnswerAvatarCue, useReplyEmotion } from "./useAnswerAvatarCue";

function answer(
	id: string,
	emotionConfidence = 0.9,
	runId: string | null = null,
	emotion: "joy" | "apologetic" = "joy",
): Message {
	return {
		id,
		role: "assistant",
		text: "よかったですね。",
		conversationId: "main",
		createdAt: "2026-11-12T00:00:00Z",
		runId,
		delivery: {
			id: crypto.randomUUID(),
			version: 2,
			emotion,
			emotionConfidence,
			motion: "joyful",
			tone: "bright",
			source: "system-one",
			confidence: emotionConfidence,
			latencyMs: 10,
		},
	};
}

afterEach(() => {
	cleanup();
	vi.useRealTimers();
});

test("expresses a new answer once and expires through a history refresh", () => {
	vi.useFakeTimers();
	const old = answer("history");
	const next = answer("new");
	const { result, rerender } = renderHook(
		({ messages }) => useAnswerAvatarCue(messages, false),
		{ initialProps: { messages: [old] } },
	);
	expect(result.current).toBeNull();
	rerender({ messages: [old, next] });
	expect(result.current).toMatchObject({
		key: "message:new",
		emotion: "joy",
		motion: "joyful",
	});
	act(() => vi.advanceTimersByTime(2000));
	rerender({ messages: [old, { ...next }] });
	expect(result.current?.emotion).toBe("joy");
	act(() => vi.advanceTimersByTime(700));
	expect(result.current).toBeNull();
	rerender({ messages: [old] });
	rerender({ messages: [old, next] });
	expect(result.current).toBeNull();
});

test("playback takes precedence without replaying deferred or uncertain messages", () => {
	const old = answer("history");
	const { result, rerender } = renderHook(
		({ messages, blocked }) => useAnswerAvatarCue(messages, blocked),
		{ initialProps: { messages: [old], blocked: false } },
	);
	const visible = [old, answer("new")];
	rerender({ messages: visible, blocked: false });
	expect(result.current?.motion).toBe("joyful");
	rerender({ messages: visible, blocked: true });
	expect(result.current).toBeNull();
	const duringPlayback = [...visible, answer("during-playback")];
	rerender({ messages: duringPlayback, blocked: true });
	rerender({ messages: duringPlayback, blocked: false });
	expect(result.current).toBeNull();
	const uncertain = [...duringPlayback, answer("uncertain", 0.2)];
	rerender({ messages: uncertain, blocked: false });
	expect(result.current).toBeNull();
});

const clause: AvatarCue = {
	key: "stream:run-1:0",
	motion: "speaking",
	emotion: "warmth",
	tone: "soft",
	gestureKey: "run:run-1",
	runId: "run-1",
	speaking: true,
};

function reading(cue: AvatarCue | null, messages: Message[]) {
	return renderHook(({ playing, list }) => useReplyEmotion(list, playing), {
		initialProps: { playing: cue, list: messages },
	});
}

test("the answer of the playing run replaces only the emotion of the clause", () => {
	const old = answer("history", 0.9, "run-0");
	const { result, rerender } = reading(clause, [old]);
	expect(result.current).toBe(clause);
	const next = answer("reply", 0.9, "run-1", "apologetic");
	rerender({ playing: clause, list: [old, next] });
	expect(result.current).toEqual({ ...clause, emotion: "apologetic" });
	const nextClause = { ...clause, key: "stream:run-1:1", emotion: undefined };
	rerender({ playing: nextClause, list: [old, next] });
	expect(result.current).toEqual({ ...nextClause, emotion: "apologetic" });
});

test("an answer of another run, without a run, or without a trusted emotion keeps the clause", () => {
	const old = answer("history");
	const { result, rerender } = reading(clause, [old]);
	for (const next of [
		answer("other", 0.9, "run-2", "apologetic"),
		answer("spontaneous", 0.9, null, "apologetic"),
		answer("uncertain", 0.2, "run-1", "apologetic"),
	]) {
		rerender({ playing: clause, list: [old, next] });
		expect(result.current).toBe(clause);
	}
});

test("an answer already in the history never replaces the clause", () => {
	const past = answer("past", 0.9, "run-1", "apologetic");
	const { result, rerender } = reading(clause, [past]);
	expect(result.current).toBe(clause);
	rerender({ playing: clause, list: [past, { ...past }] });
	expect(result.current).toBe(clause);
});

test("an answer that arrives before the first clause is applied when it plays", () => {
	const old = answer("history");
	const { result, rerender } = reading(null, [old]);
	rerender({ playing: null, list: [old, answer("reply", 0.9, "run-1")] });
	rerender({ playing: clause, list: [old, answer("reply", 0.9, "run-1")] });
	expect(result.current?.emotion).toBe("joy");
	expect(result.current?.gestureKey).toBe("run:run-1");
});

test("an answer that arrives after the reading is still expressed for a moment as before", () => {
	vi.useFakeTimers();
	const old = answer("history");
	const { result, rerender } = renderHook(
		({ messages, blocked }) => useAnswerAvatarCue(messages, blocked),
		{ initialProps: { messages: [old], blocked: true } },
	);
	rerender({ messages: [old], blocked: false });
	expect(result.current).toBeNull();
	rerender({ messages: [old, answer("late", 0.9, "run-1")], blocked: false });
	expect(result.current).toMatchObject({ key: "message:late", emotion: "joy" });
	act(() => vi.advanceTimersByTime(2700));
	expect(result.current).toBeNull();
});
