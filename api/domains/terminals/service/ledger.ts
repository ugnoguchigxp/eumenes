import type { Database } from "bun:sqlite";
import { getLogger } from "../../../infrastructure/logger";
import type {
	EnqueueRequest,
	RequestState,
	SessionOwner,
	TerminalEvent,
	TerminalEventKind,
	TerminalRequestFinished,
	TerminalRequestView,
	RequestReason,
} from "../contracts";
import { boundedTerminalReport } from "./hooks";
import * as repository from "../repository";
import {
	enqueueRequestSchema,
	requestDigest,
	toFinished,
	toView,
} from "./requests";
import type { Inflight, Outcome, Runtime, Session } from "./types";

const log = getLogger("terminals");

/** States a request can still leave. */
const OPEN_STATES: readonly RequestState[] = [
	"queued",
	"sending",
	"delivered",
	"started",
];

/** How long and how many final requests are kept. */
const RETAIN_MS = 30 * 24 * 60 * 60 * 1000;
const RETAIN_FINAL_ROWS = 2000;

type FinishedListener = (tx: Database, event: TerminalRequestFinished) => void;
type WaitingListener = (
	tx: Database,
	event: { attemptId: string; owner: SessionOwner },
) => void;

/**
 * Every change of a saved request. Final states are written in one writer transaction together
 * with the in-transaction listeners, so a listener's own writes commit or roll back with them.
 */
function recordRequestOutcomeEvents(
	recordEventIn: (
		tx: Database,
		input: Omit<repository.NewTerminalEvent, "createdAt"> & {
			createdAt?: string;
		},
	) => TerminalEvent | null,
	tx: Database,
	id: string,
	row: NonNullable<ReturnType<typeof repository.get>>,
	event: TerminalRequestFinished,
	outcome: Outcome,
	settledSteers: repository.RequestRow[],
	at: string,
) {
	if (
		row.owner !== "direct" ||
		!row.terminalSessionId ||
		row.terminalRun === null ||
		row.terminalRun === undefined
	)
		return;
	const kind: TerminalEventKind | null =
		outcome.state === "completed"
			? "completed"
			: outcome.state === "interrupted" ||
				  outcome.state === "unknown" ||
				  outcome.state === "ended"
				? "stopped"
				: null;
	if (kind) {
		recordEventIn(tx, {
			id: `req:${id}:${kind}`,
			conversationId: row.conversationId ?? null,
			terminalSessionId: row.terminalSessionId,
			terminalRun: row.terminalRun,
			kind,
			source: "request",
			attemptId: id,
			promptId: row.promptId ?? null,
			reason: outcome.reason ?? null,
			summary: outcome.report ?? null,
			files: event.files,
			createdAt: at,
		});
	}
	for (const child of settledSteers) {
		if (child.state === "unknown" && child.reason === "steer_unconfirmed") {
			recordEventIn(tx, {
				id: `steer:${child.id}:unconfirmed`,
				conversationId: child.conversationId ?? row.conversationId ?? null,
				terminalSessionId: row.terminalSessionId,
				terminalRun: row.terminalRun,
				kind: "stopped",
				source: "queued_steer",
				attemptId: id,
				steerRequestId: child.id,
				reason: "steer_unconfirmed",
				summary: child.prompt,
				createdAt: at,
			});
		}
	}
}

function recordDirectStartEvent(
	recordEventIn: (
		tx: Database,
		input: Omit<repository.NewTerminalEvent, "createdAt"> & {
			createdAt?: string;
		},
	) => TerminalEvent | null,
	tx: Database,
	id: string,
	promptId: string,
	at: string,
) {
	const row = repository.get(tx, id);
	if (
		row?.owner !== "direct" ||
		!row.terminalSessionId ||
		row.terminalRun === null ||
		row.terminalRun === undefined
	)
		return;
	recordEventIn(tx, {
		id: `req:${id}:started`,
		conversationId: row.conversationId ?? null,
		terminalSessionId: row.terminalSessionId,
		terminalRun: row.terminalRun,
		kind: "started",
		source: "request",
		attemptId: id,
		promptId,
		summary: row.prompt,
		createdAt: at,
	});
}

function recordDirectWaitingEvent(
	recordEventIn: (
		tx: Database,
		input: Omit<repository.NewTerminalEvent, "createdAt"> & {
			createdAt?: string;
		},
	) => TerminalEvent | null,
	tx: Database,
	flight: Inflight,
) {
	if (flight.owner !== "direct") return;
	const row = repository.get(tx, flight.id);
	if (
		!row?.terminalSessionId ||
		row.terminalRun === null ||
		row.terminalRun === undefined
	)
		return;
	recordEventIn(tx, {
		id: `req:${flight.id}:waiting:${flight.promptId ?? "none"}`,
		conversationId: row.conversationId ?? null,
		terminalSessionId: row.terminalSessionId,
		terminalRun: row.terminalRun,
		kind: "waiting",
		source: "request",
		attemptId: flight.id,
		promptId: flight.promptId ?? null,
	});
}

function insertTerminalEvent(
	rt: Runtime,
	tx: Database,
	input: Omit<repository.NewTerminalEvent, "createdAt"> & {
		createdAt?: string;
	},
	eventListeners: Set<(tx: Database, event: TerminalEvent) => void>,
	eventCommittedListeners: Set<(event: TerminalEvent) => void>,
	uncommittedEvents: TerminalEvent[],
): TerminalEvent | null {
	const summary =
		input.summary !== undefined && input.summary !== null
			? boundedTerminalReport(input.summary)
			: null;
	const event = repository.insertEvent(tx, {
		...input,
		summary,
		createdAt: input.createdAt ?? rt.nowIso(),
	});
	if (!event) return null;
	log.info("terminals.event_recorded", {
		eventId: event.id,
		seq: event.seq,
		sessionId: event.terminalSessionId,
		kind: event.kind,
		source: event.source,
		...(event.reason ? { reason: event.reason } : {}),
		...(event.attemptId ? { attemptId: event.attemptId } : {}),
		fileCount: event.files.length,
	});
	for (const listener of eventListeners) listener(tx, event);
	if (eventCommittedListeners.size > 0) uncommittedEvents.push(event);
	return event;
}

function enqueueRequestInTransaction(
	rt: Runtime,
	tx: Database,
	input: EnqueueRequest,
	uncommittedQueueChanges: Set<string>,
): TerminalRequestView {
	const parsed = enqueueRequestSchema.safeParse(input);
	if (!parsed.success) {
		if (
			parsed.error.issues.some((i) => i.message === "terminal_prompt_invalid")
		)
			throw new Error("terminal_prompt_invalid");
		throw parsed.error;
	}
	if (
		rt.options.workspace &&
		!rt.options.workspace.acceptsOwner(parsed.data.owner)
	)
		throw new Error("terminal_request_invalid");
	const request = {
		...parsed.data,
		...(parsed.data.owner.startsWith("kanban:")
			? { exclusiveGroup: "kanban" as const }
			: {}),
	} as EnqueueRequest;
	const digest = requestDigest(request);
	const saved = repository.get(tx, request.attemptId);
	if (saved) {
		if (saved.digest !== digest) throw new Error("terminal_request_conflict");
		return toView(saved);
	}
	if (!rt.trackable()) throw new Error("terminal_tracking_unavailable");
	if (!rt.projects(request.projectId))
		throw new Error("terminal_project_unknown");
	const at = rt.nowIso();
	repository.insert(tx, {
		id: request.attemptId,
		digest,
		owner: request.owner,
		target: request.target,
		mode: request.mode,
		projectId: request.projectId,
		task: request.task,
		prompt: request.prompt,
		origin: request.origin,
		conversationId: request.conversationId,
		claudeSessionId:
			request.claudeSessionId ??
			(request.target === "new" ? crypto.randomUUID() : undefined),
		exclusiveGroup: request.exclusiveGroup,
		createdAt: at,
	});
	if (
		(request.origin === "conversation" || request.origin === "execution") &&
		request.target === "current"
	)
		uncommittedQueueChanges.add(request.attemptId);
	return toView(repository.get(tx, request.attemptId)!);
}

function flushCommittedEntries(
	rt: Runtime,
	uncommittedQueueChanges: Set<string>,
	uncommitted: TerminalRequestFinished[],
	committed: Set<(event: TerminalRequestFinished) => void>,
	uncommittedEvents: TerminalEvent[],
	eventCommittedListeners: Set<(event: TerminalEvent) => void>,
) {
	const store = rt.options.store;
	if (!store) return;
	if (uncommittedQueueChanges.size > 0) {
		const ids = [...uncommittedQueueChanges];
		uncommittedQueueChanges.clear();
		const changed = store.read((tx) =>
			ids.some((id) => repository.get(tx, id)?.owner === "direct"),
		);
		if (changed) rt.changed();
	}
	if (uncommitted.length > 0) {
		const events = uncommitted.splice(0, uncommitted.length);
		for (const event of events) {
			const row = store.read((db) => repository.get(db, event.attemptId));
			if (row?.state !== event.state) continue;
			for (const listener of committed) listener(event);
		}
	}
	if (uncommittedEvents.length > 0) {
		const termEvents = uncommittedEvents.splice(0, uncommittedEvents.length);
		for (const event of termEvents) {
			const exists = store.read(
				(db) =>
					db
						.query("SELECT 1 FROM terminal_events WHERE seq = ? AND id = ?")
						.get(event.seq, event.id) !== null,
			);
			if (!exists) continue;
			for (const listener of eventCommittedListeners) listener(event);
		}
	}
}

function observeLedgerRollback(
	rt: Runtime,
	uncommitted: TerminalRequestFinished[],
	uncommittedEvents: TerminalEvent[],
	uncommittedQueueChanges: Set<string>,
) {
	type BufferPosition = {
		name: string;
		events: number;
		finished: number;
		queued: string[];
	};
	const checkpoints: BufferPosition[] = [];
	const resetTo = (position?: BufferPosition) => {
		uncommittedEvents.length = position?.events ?? 0;
		uncommitted.length = position?.finished ?? 0;
		uncommittedQueueChanges.clear();
		for (const id of position?.queued ?? []) uncommittedQueueChanges.add(id);
	};
	return rt.options.store?.onTransaction?.({
		begin: () => {
			checkpoints.length = 0;
		},
		savepoint(name) {
			checkpoints.push({
				name,
				events: uncommittedEvents.length,
				finished: uncommitted.length,
				queued: [...uncommittedQueueChanges],
			});
		},
		release(name) {
			const index = checkpoints.findLastIndex((point) => point.name === name);
			if (index >= 0) checkpoints.length = index;
		},
		rollbackTo(name) {
			const index = checkpoints.findLastIndex((point) => point.name === name);
			if (index < 0) return;
			resetTo(checkpoints[index]);
			checkpoints.length = index + 1;
		},
		commit: () => {
			checkpoints.length = 0;
		},
		rollback() {
			checkpoints.length = 0;
			resetTo();
		},
	});
}

function markRequestSending(
	rt: Runtime,
	tx: Database,
	id: string,
	sessionId: string,
	run: number,
) {
	const row = repository.get(tx, id);
	if (row?.state !== "queued" || row.steerTargetId) return false;
	if (
		rt.options.workspace &&
		!rt.options.workspace.reserveSending(tx, {
			sessionId,
			owner: row.owner,
			cwd: rt.projects(row.projectId)?.cwd,
			run,
		})
	)
		return false;
	return repository.transition(
		tx,
		id,
		["queued"],
		{ state: "sending", terminalSessionId: sessionId, terminalRun: run },
		rt.nowIso(),
	);
}

export function createLedger(rt: Runtime) {
	const finished = new Set<FinishedListener>();
	const waiting = new Set<WaitingListener>();
	const committed = new Set<(event: TerminalRequestFinished) => void>();
	const eventListeners = new Set<
		(tx: Database, event: TerminalEvent) => void
	>();
	const eventCommittedListeners = new Set<(event: TerminalEvent) => void>();
	/** Final states written in a transaction that has not been seen to commit yet. */
	let uncommitted: TerminalRequestFinished[] = [];
	let uncommittedEvents: TerminalEvent[] = [];
	const uncommittedQueueChanges = new Set<string>();
	const stopObserving = observeLedgerRollback(
		rt,
		uncommitted,
		uncommittedEvents,
		uncommittedQueueChanges,
	);
	/** Final states whose save failed: tried once more by the next hook or sweep. */
	const unsaved = new Map<string, { outcome: Outcome; session?: Session }>();
	const store = () => {
		const value = rt.options.store;
		if (!value) throw new Error("terminal_tracking_unavailable");
		return value;
	};

	const recordEventIn = (
		tx: Database,
		input: Omit<repository.NewTerminalEvent, "createdAt"> & {
			createdAt?: string;
		},
	): TerminalEvent | null =>
		insertTerminalEvent(
			rt,
			tx,
			input,
			eventListeners,
			eventCommittedListeners,
			uncommittedEvents,
		);

	function finalizeIn(
		tx: Database,
		id: string,
		outcome: Outcome,
		files?: readonly string[],
	): TerminalRequestFinished | null {
		const at = rt.nowIso();
		const moved = repository.transition(
			tx,
			id,
			OPEN_STATES,
			{
				state: outcome.state,
				reason: outcome.reason,
				lastReport: outcome.report
					? boundedTerminalReport(outcome.report)
					: undefined,
				files,
			},
			at,
		);
		if (!moved) return null;
		const settledSteers = repository.settleSteers(tx, id, outcome, at);
		const row = repository.get(tx, id)!;
		const event = toFinished(row);
		for (const listener of finished) listener(tx, event);
		if (committed.size > 0) uncommitted.push(event);
		recordRequestOutcomeEvents(
			recordEventIn,
			tx,
			id,
			row,
			event,
			outcome,
			settledSteers,
			at,
		);
		return event;
	}

	async function attempt(id: string, outcome: Outcome, session?: Session) {
		const flight = session?.inflight?.id === id ? session.inflight : undefined;
		const event = await store().write((tx) =>
			finalizeIn(tx, id, outcome, flight?.files),
		);
		if (flight && session?.inflight === flight) {
			delete session.inflight;
			session.lastUsedAtMs = rt.now();
		}
		rt.changed();
		rt.kick();
		return event !== null;
	}

	return {
		stopObserving,
		enqueue: (tx: Database, input: EnqueueRequest): TerminalRequestView =>
			enqueueRequestInTransaction(rt, tx, input, uncommittedQueueChanges),

		/** queued -> sending, only while still queued; false when it was cancelled first. */
		markSending: (id: string, sessionId: string, run: number) =>
			store().write((tx) => markRequestSending(rt, tx, id, sessionId, run)),

		/** sending -> delivered; a request that already started stays as it is. */
		markDelivered: (id: string) =>
			store().write((tx) =>
				repository.transition(
					tx,
					id,
					["sending"],
					{ state: "delivered" },
					rt.nowIso(),
				),
			),

		markStarted: (id: string, promptId: string) =>
			store().write((tx) => {
				const at = rt.nowIso();
				const moved = repository.transition(
					tx,
					id,
					["sending", "delivered"],
					{ state: "started", promptId },
					at,
				);
				if (moved) recordDirectStartEvent(recordEventIn, tx, id, promptId, at);
				return moved;
			}),

		/**
		 * Writes the final state and calls the finished listeners in one transaction. Returns
		 * whether this call made the request final (false: it already was). A failed save is
		 * kept for one more try and thrown.
		 */
		async finalize(id: string, outcome: Outcome, session?: Session) {
			try {
				const done = await attempt(id, outcome, session);
				unsaved.delete(id);
				return done;
			} catch (error) {
				unsaved.set(id, { outcome, session });
				throw error;
			}
		},

		/** The one more try of final states that could not be saved. */
		async retryUnsaved() {
			for (const [id, entry] of unsaved) {
				unsaved.delete(id);
				try {
					await attempt(id, entry.outcome, entry.session);
				} catch {
					log.warn("terminals.finish_save_failed", { attemptId: id });
				}
			}
		},

		/** A request waits for the person's permission: the listeners hear it once. */
		async notifyWaiting(flight: Inflight) {
			if (waiting.size === 0 && flight.owner !== "direct") return;
			if (!rt.options.store) return;
			await store().write((tx) => {
				for (const listener of waiting)
					listener(tx, { attemptId: flight.id, owner: flight.owner });
				recordDirectWaitingEvent(recordEventIn, tx, flight);
			});
		},

		/** Startup: nothing sent before the restart is known to have arrived or finished. */
		async recover(
			continues?: (row: ReturnType<typeof repository.open>[number]) => boolean,
		) {
			if (!rt.options.store) return;
			await rt.options.store.write((tx) => {
				for (const row of repository.open(tx)) {
					// A steer follows its parent; finalizing the parent settles its linked rows.
					// Leave retired owners' requests intact for recovery, including unsent work.
					if (
						rt.options.workspace &&
						!rt.options.workspace.acceptsOwner(row.owner)
					)
						continue;
					if (row.steerTargetId) continue;
					if (continues?.(row)) continue;
					finalizeIn(
						tx,
						row.id,
						row.state === "queued"
							? { state: "cancelled", reason: "restarted" }
							: { state: "unknown", reason: "restarted" },
					);
				}
			});
			rt.changed();
		},

		cancelQueued(
			tx: Database,
			id: string,
			reason: RequestReason = "cancelled_by_person",
		): boolean {
			const cancelled = repository.transition(
				tx,
				id,
				["queued"],
				{ state: "cancelled", reason },
				rt.nowIso(),
			);
			if (cancelled) uncommittedQueueChanges.add(id);
			return cancelled;
		},

		request: (tx: Database, id: string) => repository.get(tx, id),

		recordEventIn,

		async recordEvent(
			input: Omit<repository.NewTerminalEvent, "createdAt"> & {
				createdAt?: string;
			},
		): Promise<TerminalEvent | null> {
			if (!rt.options.store) return null;
			return store().write((tx) => recordEventIn(tx, input));
		},

		recentEvents: (tx: Database, conversationId: string, limit: number) =>
			repository.recentEvents(tx, conversationId, limit),

		eventsAfter: (
			tx: Database,
			conversationId: string,
			afterSeq: number,
			limit: number,
		) => repository.eventsAfter(tx, conversationId, afterSeq, limit),

		purgeConversationEvents: (tx: Database, conversationId: string) =>
			repository.purgeConversationEvents(tx, conversationId),

		/**
		 * Retention: final requests older than 30 days are deleted, and at most the newest 2000
		 * final ones are kept. Open requests stay. Returns the number of deleted rows.
		 */
		prune(tx: Database, now: Date): number {
			const cutoff = new Date(now.getTime() - RETAIN_MS).toISOString();
			return (
				repository.pruneFinal(tx, cutoff, RETAIN_FINAL_ROWS) +
				repository.pruneEvents(tx, cutoff, RETAIN_FINAL_ROWS)
			);
		},

		/**
		 * Tells the after-commit listeners about final states, once the transaction that wrote them
		 * committed (call from the store's commit notification). A state that was rolled back
		 * is not reported: the request is read again and must still be in that state.
		 */
		flushCommitted: () =>
			flushCommittedEntries(
				rt,
				uncommittedQueueChanges,
				uncommitted,
				committed,
				uncommittedEvents,
				eventCommittedListeners,
			),

		onFinished: (listener: FinishedListener) => (
			finished.add(listener),
			() => void finished.delete(listener)
		),
		onFinishedCommitted: (
			listener: (event: TerminalRequestFinished) => void,
		) => (committed.add(listener), () => void committed.delete(listener)),
		onEvent: (listener: (tx: Database, event: TerminalEvent) => void) => (
			eventListeners.add(listener),
			() => void eventListeners.delete(listener)
		),
		onEventCommitted: (listener: (event: TerminalEvent) => void) => (
			eventCommittedListeners.add(listener),
			() => void eventCommittedListeners.delete(listener)
		),
		onWaiting: (listener: WaitingListener) => (
			waiting.add(listener),
			() => void waiting.delete(listener)
		),
	};
}
export type Ledger = ReturnType<typeof createLedger>;
