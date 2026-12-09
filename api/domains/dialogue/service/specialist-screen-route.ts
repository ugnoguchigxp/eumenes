import type { Database } from "bun:sqlite";
import {
	isSystemPrompt,
	type Run,
	type RunViewing,
	type ScreenObservation,
	type SpecialistSet,
} from "../contracts";
import {
	insertSessionEvent,
	liveSession,
	parkedSessions,
	patchSession,
	type SessionRecord,
} from "../repository";
import type { DialogueDeps } from "./context";
import { forwardQueuedToMain } from "./specialist-commands";
import {
	cancelSessionRuns,
	endOrMarkClosing,
	expiryAfter,
	sessionExpired,
} from "./specialist-core";
import { addressedSession } from "./specialist-intake";
import { openSessionInTransaction } from "./specialist-start";

type Cancelled = { flush: string[]; runs: string[] };

/** The session toolchain whose screen this is, when its binding follows the screen (`session.screenBound`). */
export function screenBoundSet(
	deps: DialogueDeps,
	db: Database,
	artifactRevisionId: string,
): SpecialistSet | null {
	const toolchains = deps.toolchains;
	if (!deps.specialist || !toolchains?.sessionSetInTransaction) return null;
	for (const entry of toolchains.catalogInTransaction(db)) {
		if (
			entry.runtime.execution !== "session" ||
			entry.runtime.binding?.artifactRevisionId !== artifactRevisionId
		)
			continue;
		try {
			const set = toolchains.sessionSetInTransaction(db, entry.revisionId);
			if (set.screenBound) return set;
		} catch {
			// An unavailable toolchain takes nothing.
		}
	}
	return null;
}

/**
 * Who takes an utterance by the screen it was sent from (spec dedicated-agents-shared-memory 2026-12-09 §4.4),
 * applied before the conversation's addressee is read: a ready screen of a screen-bound toolchain resumes or
 * opens its session (another active one is suspended, its draft kept), any other screen (or none) suspends an
 * active screen-bound session so the main agent answers. Only the screen observed at send time counts; an
 * utterance without one (CLI, Live voice, an old client) keeps the conversation's addressee as it is.
 * Returns the session it opened (the caller records the hand-over once the run exists) and what it withdrew.
 */
export function routeByScreen(
	deps: DialogueDeps,
	db: Database,
	input: { conversationId: string; viewing?: RunViewing },
	now: string,
): { opened: SessionRecord | null; cancelled: Cancelled } {
	const cancelled: Cancelled = { flush: [], runs: [] };
	const nothing = { opened: null, cancelled };
	const port = deps.specialist;
	if (!port || input.viewing?.screen === undefined) return nothing;
	const screen: ScreenObservation | null = input.viewing.screen;
	const set = screen
		? screenBoundSet(deps, db, screen.artifactRevisionId)
		: null;
	// The screen is still loading (or failed): it decides nothing.
	if (set && screen?.phase !== "ready") return nothing;
	const absorb = (more: Cancelled) => {
		cancelled.flush.push(...more.flush);
		cancelled.runs.push(...more.runs);
	};
	let live = liveSession(db, input.conversationId);
	if (live?.closeBlockedReason || live?.state === "closing") return nothing;
	if (live && sessionExpired(live, now)) {
		const ended = endOrMarkClosing(deps, db, live, "expired");
		absorb(ended);
		if (ended.state === "closing") return nothing;
		live = null;
	}
	const active = live?.state === "active" ? live : null;
	if (!set) {
		// Away from a screen-bound session's screen: it waits, suspended, and the main agent answers.
		if (active && sessionSetOf(deps, db, active)?.screenBound)
			suspend(deps, db, active, now, absorb);
		return { opened: null, cancelled };
	}
	const shown =
		input.viewing &&
		"artifactRevisionId" in input.viewing &&
		input.viewing.artifactRevisionId === set.artifactRevisionId
			? input.viewing.targetRef
			: null;
	const resolvedTarget = () =>
		shown !== null &&
		port
			.targetChoicesInTransaction(db, set, shown)
			.some((choice) => choice.ref === shown)
			? shown
			: null;
	// Fail before matching or changing any work. In particular a null target cannot take an existing session.
	if (set.screenTargetRequired && resolvedTarget() === null)
		throw new Error("addressee_changed");
	// A screen showing a draft matches any session of its toolchain; a saved item, the session on that item.
	const matches = (session: SessionRecord) =>
		session.toolchainId === set.toolchainId &&
		(shown === null ||
			port.workStateInTransaction(db, session.adapterRef, session.workRef)
				?.savedRef === shown);
	if (active && matches(active)) return nothing;
	if (active) suspend(deps, db, active, now, absorb);
	const waiting = parkedSessions(
		db,
		input.conversationId,
		set.toolchainId,
	).find((session) => !sessionExpired(session, now) && matches(session));
	if (waiting) {
		patchSession(
			db,
			waiting.id,
			{
				state: "active",
				epoch: waiting.epoch + 1,
				expiresAt: expiryAfter(now),
				pendingSwitch: null,
				bump: true,
			},
			now,
		);
		return { opened: null, cancelled };
	}
	// Opened without asking the main agent: on the saved item the screen shows (one the adapter issues), or empty.
	const target = set.screenTargetRequired ? shown : resolvedTarget();
	const opened = openSessionInTransaction(
		deps,
		db,
		set,
		input.conversationId,
		target,
	);
	return { opened, cancelled };
}

/** The hand-over of a session the screen opened: the user's own words, from the screen. */
export function recordScreenHandover(
	deps: DialogueDeps,
	db: Database,
	session: SessionRecord,
	runId: string,
	text: string,
) {
	insertSessionEvent(
		db,
		session.id,
		{
			kind: "handover",
			runId,
			request: text.slice(0, 8000),
			source: "screen",
		},
		deps.clock(),
	);
}

function sessionSetOf(
	deps: DialogueDeps,
	db: Database,
	session: SessionRecord,
): SpecialistSet | null {
	try {
		return deps.specialist!.setInTransaction(db, session.toolchainRevisionId);
	} catch {
		return null;
	}
}

/**
 * The session waits, suspended whether or not its work is saved (its course is kept for when the user comes
 * back): utterances queued behind its turn go to the main agent, and the turn in flight is withdrawn, as a
 * return does.
 */
function suspend(
	deps: DialogueDeps,
	db: Database,
	session: SessionRecord,
	now: string,
	absorb: (more: Cancelled) => void,
) {
	forwardQueuedToMain(deps, db, session, "suspended");
	absorb(cancelSessionRuns(deps, db, session.id));
	const work = deps.specialist!.workStateInTransaction(
		db,
		session.adapterRef,
		session.workRef,
	);
	patchSession(
		db,
		session.id,
		{
			state: "suspended",
			activeRunId: null,
			label: work?.label ?? session.label,
			pendingSwitch: null,
			bump: true,
		},
		now,
	);
}

/**
 * Who listens to an utterance the user sent: a screen-bound toolchain's screen decides first (§4.4), then the
 * conversation's live session. A system prompt or a screen's pinned submit is the main agent's.
 * `opened` is the session the screen opened for it (its hand-over is recorded); `cancelled` is aborted after the commit.
 */
export function listenerOf(
	deps: DialogueDeps,
	db: Database,
	input: {
		conversationId: string;
		viewing?: RunViewing;
		sourceKind: Run["sourceKind"];
		toolchainId?: string;
	},
	now: string,
): {
	session: SessionRecord | null;
	opened: SessionRecord | null;
	cancelled: Cancelled;
} {
	if (isSystemPrompt(input.sourceKind) || input.toolchainId)
		return { session: null, opened: null, cancelled: { flush: [], runs: [] } };
	const routed = routeByScreen(deps, db, input, now);
	const { session, cancelled } = addressedSession(
		deps,
		db,
		input.conversationId,
		now,
	);
	return {
		session,
		opened: routed.opened,
		cancelled: {
			flush: [...routed.cancelled.flush, ...cancelled.flush],
			runs: [...routed.cancelled.runs, ...cancelled.runs],
		},
	};
}
