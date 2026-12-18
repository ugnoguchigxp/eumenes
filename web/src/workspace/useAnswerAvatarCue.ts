import { useEffect, useMemo, useRef, useState } from "react";
import type { Message } from "../../../api/domains/conversation/contracts";
import { deliveryAvatarCue, type AvatarCue } from "../domains/avatar";

const answerExpressionMs = 2600;
const repliesKept = 8;

export function useAnswerAvatarCue(
	messages: readonly Message[] | undefined,
	blocked: boolean,
) {
	const seen = useRef<Set<string> | null>(null);
	const [cue, setCue] = useState<AvatarCue | null>(null);
	const latest = messages?.findLast(
		(message) => message.presentation !== "artifact",
	);
	useEffect(() => {
		if (!messages) return;
		const fresh = seen.current && latest && !seen.current.has(latest.id);
		seen.current ??= new Set();
		for (const { id } of messages) seen.current.add(id);
		if (blocked || (fresh && latest.role !== "assistant")) {
			setCue(null);
			return;
		}
		if (fresh) {
			const key = `message:${latest.id}`;
			const next = deliveryAvatarCue(key, latest.delivery);
			setCue(next.emotion ? { ...next, gestureKey: key } : null);
		}
	}, [blocked, latest, messages]);
	useEffect(() => {
		if (!cue) return;
		const timer = setTimeout(() => setCue(null), answerExpressionMs);
		return () => clearTimeout(timer);
	}, [cue]);
	return !blocked && cue?.key === `message:${latest?.id}` ? cue : null;
}

type Reply = { runId: string; emotion: NonNullable<AvatarCue["emotion"]> };
type Tracked = {
	messages: readonly Message[] | undefined;
	seen: ReadonlySet<string> | null;
	replies: readonly Reply[];
};

/** The answers of a run that arrived since the messages that were seen last, newest last. */
function arrivals(messages: readonly Message[], seen: ReadonlySet<string>) {
	const arrived: Reply[] = [];
	// Newest first, up to the last message that was already there.
	for (let i = messages.length - 1; i >= 0; i--) {
		const message = messages[i]!;
		if (seen.has(message.id)) break;
		if (message.role !== "assistant" || !message.runId) continue;
		const { emotion } = deliveryAvatarCue(
			`message:${message.id}`,
			message.delivery,
		);
		if (emotion) arrived.unshift({ runId: message.runId, emotion });
	}
	return arrived;
}

/**
 * The clause being read, with the emotion of the answer of the same run (accepted delivery
 * metadata only) in place of the clause's own from the moment the answer arrives. Everything
 * else of the cue stays the clause's. An answer of another run or of no run, one without an
 * accepted emotion and one already in the history change nothing.
 */
export function useReplyEmotion(
	messages: readonly Message[] | undefined,
	playing: AvatarCue | null,
) {
	const [tracked, setTracked] = useState<Tracked>({
		messages: undefined,
		seen: null,
		replies: [],
	});
	if (messages && messages !== tracked.messages) {
		const arrived = tracked.seen ? arrivals(messages, tracked.seen) : [];
		setTracked({
			messages,
			seen: new Set([...(tracked.seen ?? []), ...messages.map(({ id }) => id)]),
			replies: [
				...tracked.replies.filter(({ runId }) =>
					arrived.every((reply) => reply.runId !== runId),
				),
				...arrived,
			].slice(-repliesKept),
		});
	}
	const emotion = playing?.runId
		? tracked.replies.find(({ runId }) => runId === playing.runId)?.emotion
		: undefined;
	return useMemo(
		() => (playing && emotion ? { ...playing, emotion } : playing),
		[playing, emotion],
	);
}
