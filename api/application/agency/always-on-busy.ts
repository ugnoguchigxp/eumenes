import { toErrorCode } from "../../infrastructure/error-code";
import { getLogger } from "../../infrastructure/logger";
import { createAgencyActivity } from "./always-on-activity";
import { createAgendaHearing } from "./always-on-heard";
import type { AgendaScope } from "./always-on-scope";
import type { AgencyHostDeps } from "./host-types";

const log = getLogger("agency");

/** A read made once for the synchronous run of calls that asks for it again and again; the next run reads anew. */
function perBurst<T>(read: () => T) {
	let held: { value: T } | null = null;
	return () => {
		if (held) return held.value;
		const value = read();
		held = { value };
		queueMicrotask(() => {
			held = null;
		});
		return value;
	};
}

/**
 * What the host reads of the user's attention: the screens' reports (`activity`), when the agent's words were heard
 * (`hearing`), and whether a conversation's agent must wait (the user is answered, typing or read to there) or is paused (a
 * Collaboration session runs there). Which conversations run a reply and which wait for a session are each read once
 * for the synchronous run of calls that asks of every scope (a sync of the busy state, the arming of the steps).
 */
export function createAgendaAttention(ctx: {
	deps: AgencyHostDeps;
	now(): number;
	setTimer(fn: () => void, ms: number): unknown;
	clearTimer(id: unknown): void;
	/** The busy state may have changed (a screen's report, the end of a reading). */
	wake(): void;
}) {
	const { deps, now, setTimer, clearTimer, wake } = ctx;
	const activity = createAgencyActivity({
		now,
		changed: wake,
		setTimer,
		clearTimer,
	});
	// When the agent's words count as said: at the end of their reading on a screen of the conversation.
	const hearing = createAgendaHearing({
		now,
		attended: (id) => activity.attended(id),
		playing: (id) => activity.playing(id),
		setTimer,
		clearTimer,
		wake,
		failed: (c, error) =>
			log.warn("agency.heard_failed", {
				subjectId: c.id,
				reason: toErrorCode(error, "heard_failed"),
			}),
	});
	const running = perBurst(() =>
		deps.store.read((db) => deps.busyConversations(db)),
	);
	const pausedNow = perBurst(() =>
		deps.store.read(
			(db) => deps.pausedConversations?.(db) ?? new Set<string>(),
		),
	);
	return {
		activity,
		hearing,
		paused: (c: AgendaScope) => pausedNow().has(c.id),
		busy: (c: AgendaScope) =>
			// Its last words are still being read aloud.
			c.unheard.length > 0 ||
			activity.busy(c.id) ||
			deps.inference.foregroundBusy() ||
			running().has(c.id),
	};
}
