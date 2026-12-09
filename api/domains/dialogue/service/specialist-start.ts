import type { Database } from "bun:sqlite";
import { systemContext } from "../../../infrastructure/system-context";
import { getLogger } from "../../../infrastructure/logger";
import type { Run, SpecialistSet } from "../contracts";
import {
	insertSession,
	insertSessionEvent,
	linkAnswer,
	liveSession,
	parkedSessions,
	patchSession,
	setRunSession,
	type SessionRecord,
} from "../repository";
import { GENERATE_KIND, SPECIALIST_KIND, type DialogueDeps } from "./context";
import { viewingTargetOf } from "./specialist-context";
import { observeTurnIntake } from "./specialist-turn-observer";
import {
	recordSessionMessagesInTransaction,
	deferFlush,
	endOrMarkClosing,
	expiryAfter,
	extendRunForToolchain,
	safeCode,
	sessionExpired,
} from "./specialist-core";

const log = getLogger("dialogue");
const SWITCH_NOTE = systemContext(
	"dialogue.contexts.generation-prepare.specialist-switch",
	{},
);

export type StartResult = { ok: true } | { ok: false; code: string };
const refuse = (code: string): StartResult => ({ ok: false, code });

/** What the conversation hands a session toolchain: the request, and the saved item to open (spec 6.8). */
export type SessionStart = {
	revisionId: string;
	request: string;
	/** A host-issued saved item to start from. */
	target?: string;
	/** The user confirmed dropping the unsaved work of another target. */
	resolveUnsaved?: "discard";
	references?: import("../../tool-runtime").ExecutionReference[];
	handoffFrom?: string;
};

/** Queue the specialist's turn; a toolchain with its own run time gets it from here. */
export function enqueueTurn(
	deps: DialogueDeps,
	tx: Database,
	handed: Run,
	set: SpecialistSet,
	sessionId: string,
	epoch: number,
	request: string,
	recordHandover = true,
	handoff?: Pick<
		Extract<import("../repository").SessionEvent, { kind: "handover" }>,
		"references" | "previousSessionId"
	>,
) {
	const run = extendRunForToolchain(deps, tx, handed, set);
	const { job } = deps.queue.enqueueInTransaction(tx, {
		scope: "dialogue",
		kind: SPECIALIST_KIND,
		dedupeKey: `specialist-turn:${run.id}:${sessionId}:${epoch}`,
		payload: { runId: run.id, epoch, request: request.slice(0, 8000) },
		subjectRef: run.id,
		lane: "interactive",
		resourceKey: "inference.llm",
		maxAttempts: 1,
		concurrencyKey: `conversation:${run.conversationId}`,
		deadlineAtMs: Date.parse(run.deadlineAt!),
	});
	linkAnswer(tx, run.id, job.id);
	// The hand-over's request stays in the session record even when this turn fails.
	if (recordHandover)
		insertSessionEvent(
			tx,
			sessionId,
			{
				kind: "handover",
				runId: run.id,
				request: request.slice(0, 8000),
				...handoff,
			},
			deps.clock(),
		);
}

/** The main agent asks the user whether to drop the unsaved work: the switch has not happened. */
function askToResolve(
	deps: DialogueDeps,
	tx: Database,
	run: Run,
	live: SessionRecord,
	label: string,
	incoming: { title: string; targetRef: string | null },
) {
	const note = `${SWITCH_NOTE}\n今の作業: ${live.title}「${label}」\n切替先: ${incoming.title}${incoming.targetRef ? `（target ${incoming.targetRef}）` : ""}`;
	const { job } = deps.queue.enqueueInTransaction(tx, {
		scope: "dialogue",
		kind: GENERATE_KIND,
		dedupeKey: `toolchain-answer:${run.id}`,
		payload: { runId: run.id, commandNote: note },
		subjectRef: run.id,
		lane: "interactive",
		resourceKey: "inference.llm",
		maxAttempts: 1,
		concurrencyKey: `conversation:${run.conversationId}`,
		deadlineAtMs: Date.parse(run.deadlineAt!),
	});
	linkAnswer(tx, run.id, job.id);
}

/** Take the work for this run's turn and address the session to it. */
function addressTurn(
	deps: DialogueDeps,
	tx: Database,
	run: Run,
	session: SessionRecord,
	epoch = session.epoch,
) {
	setRunSession(tx, run.id, session.id);
	deps.specialist!.beginTurnInTransaction(
		tx,
		session.adapterRef,
		session.workRef,
		run.id,
	);
	recordSessionMessagesInTransaction(tx, session, "input", [
		run.inputMessageId,
	]);
	observeTurnIntake(deps, tx, run, session, epoch);
	patchSession(tx, session.id, { activeRunId: run.id }, deps.clock());
}

/**
 * The conversation chose a session toolchain: hand the run to its specialist (a new session, or the
 * suspended work of the same target resumed), or, when a different unsaved work stands in the way, have the
 * main agent ask the user first. Either way the run continues as a queued job; the caller queues the run.
 * Nothing is left half done when it refuses.
 */
export function startSpecialistSession(
	deps: DialogueDeps,
	tx: Database,
	run: Run,
	chosen: SessionStart,
): StartResult {
	const port = deps.specialist;
	const sessionSet = deps.toolchains?.sessionSetInTransaction;
	if (!port || !sessionSet) return refuse("specialist_unavailable");
	let set: SpecialistSet;
	try {
		set = sessionSet.call(deps.toolchains, tx, chosen.revisionId);
	} catch {
		return refuse("toolchain_unavailable");
	}
	const target = chosen.target ?? null;
	if (
		target !== null &&
		!port
			.targetChoicesInTransaction(tx, set, viewingTargetOf(tx, run.id, set))
			.some((c) => c.ref === target)
	)
		return refuse("target_not_found");
	const savepoint = "dialogue_specialist_start";
	tx.exec(`SAVEPOINT ${savepoint}`);
	try {
		const result = start(deps, tx, run, chosen, set, target);
		if (!result.ok) {
			tx.exec(`ROLLBACK TO ${savepoint}`);
		}
		tx.exec(`RELEASE ${savepoint}`);
		return result;
	} catch (error) {
		tx.exec(`ROLLBACK TO ${savepoint}`);
		tx.exec(`RELEASE ${savepoint}`);
		const code = safeCode(error, "specialist_start_failed");
		log.warn("dialogue.specialist_start_failed", { reason: code });
		return refuse(code);
	}
}

function start(
	deps: DialogueDeps,
	tx: Database,
	run: Run,
	chosen: SessionStart,
	set: SpecialistSet,
	target: string | null,
): StartResult {
	const port = deps.specialist!;
	const now = deps.clock();
	const resume = (session: SessionRecord) => {
		const epoch =
			session.state === "suspended" ? session.epoch + 1 : session.epoch;
		patchSession(
			tx,
			session.id,
			{
				state: "active",
				epoch,
				expiresAt: expiryAfter(now),
				pendingSwitch: null,
				bump: session.state === "suspended" || session.pendingSwitch !== null,
			},
			now,
		);
		addressTurn(deps, tx, run, session, epoch);
		enqueueTurn(
			deps,
			tx,
			run,
			port.setInTransaction(tx, session.toolchainRevisionId),
			session.id,
			epoch,
			chosen.request,
			true,
			{
				references: chosen.references,
				previousSessionId: chosen.handoffFrom,
			},
		);
		return { ok: true } as const;
	};
	let live = liveSession(tx, run.conversationId);
	if (live?.closeBlockedReason) return refuse("specialist_closing");
	if (live && sessionExpired(live, now)) {
		const ended = endOrMarkClosing(deps, tx, live, "expired");
		deferFlush(deps, ended);
		if (ended.state === "closing") return refuse("specialist_closing");
		live = null;
	}
	if (live?.state === "closing") return refuse("specialist_closing");
	if (live) {
		const work = port.workStateInTransaction(tx, live.adapterRef, live.workRef);
		const same =
			live.toolchainId === set.toolchainId &&
			(work?.savedRef ?? null) === target;
		if (same) {
			return resume(live);
		}
		const dirty = work?.dirty ?? false;
		const park =
			(set.agent.conversationHandoff || chosen.handoffFrom) &&
			dirty &&
			live.state === "suspended";
		if (dirty && work && !park) {
			const pending = live.pendingSwitch;
			const confirmed =
				chosen.resolveUnsaved === "discard" &&
				pending?.toolchainId === set.toolchainId &&
				pending.targetRef === target &&
				pending.workRevision === work.revision;
			if (!confirmed) {
				// The user decides: the work stays as it is, and a changed work needs a new decision.
				patchSession(
					tx,
					live.id,
					{
						pendingSwitch: {
							toolchainId: set.toolchainId,
							targetRef: target,
							workRevision: work.revision,
						},
						label: work.label,
						bump: true,
					},
					now,
				);
				askToResolve(deps, tx, run, live, work.label, {
					title: set.title,
					targetRef: target,
				});
				return { ok: true };
			}
		}
		if (!park) {
			const switched = endOrMarkClosing(
				deps,
				tx,
				live,
				dirty ? "discarded" : "closed",
			);
			deferFlush(deps, switched);
			if (switched.state === "closing") return refuse("specialist_closing");
		}
	}
	const parked = parkedSessions(tx, run.conversationId, set.toolchainId).find(
		(session) =>
			!sessionExpired(session, now) &&
			port.workStateInTransaction(tx, session.adapterRef, session.workRef)
				?.savedRef === target,
	);
	if (parked) return resume(parked);
	const session = openSessionInTransaction(
		deps,
		tx,
		set,
		run.conversationId,
		target,
	);
	addressTurn(deps, tx, run, session);
	enqueueTurn(
		deps,
		tx,
		run,
		set,
		session.id,
		session.epoch,
		chosen.request,
		true,
		{
			references: chosen.references,
			previousSessionId:
				chosen.handoffFrom ??
				(set.agent.conversationHandoff ? live?.id : undefined),
		},
	);
	return { ok: true };
}

/** A new active session of this set on the conversation, its work opened from the target (or empty). */
export function openSessionInTransaction(
	deps: DialogueDeps,
	tx: Database,
	set: SpecialistSet,
	conversationId: string,
	target: string | null,
): SessionRecord {
	const now = deps.clock();
	const sessionId = deps.id();
	const work = deps.specialist!.openWorkInTransaction(tx, set, {
		sessionId,
		targetRef: target,
	});
	const session: SessionRecord = {
		id: sessionId,
		conversationId,
		toolchainId: set.toolchainId,
		toolchainRevisionId: set.toolchainRevisionId,
		title: set.title,
		bindingRevisionId: set.bindingRevisionId,
		packageRevisionId: set.packageRevisionId,
		artifactRevisionId: set.artifactRevisionId,
		adapterRef: set.adapterRef,
		workRef: work.workRef,
		state: "active",
		endReason: null,
		closingReason: null,
		closeBlockedReason: null,
		closeBlockedAt: null,
		closeFailures: 0,
		revision: 0,
		epoch: 1,
		activeRunId: null,
		pendingSwitch: null,
		label: work.label,
		reported: false,
		report: null,
		expiresAt: expiryAfter(now),
		createdAt: now,
		updatedAt: now,
	};
	insertSession(tx, session);
	return session;
}
