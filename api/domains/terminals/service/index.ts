import { getLogger } from "../../../infrastructure/logger";
import type { Database } from "bun:sqlite";
import {
	type EnqueueRequest,
	type SessionMode,
	type SessionOwner,
	TERMINAL_REQUEST_FINAL,
	type TerminalActivity,
	type TerminalRequestView,
	type TerminalSessionsView,
	type RequestReason,
	type TerminalSessionView,
	type TerminalStateSnapshot,
	type TerminalStatus,
} from "../contracts";
import { createDispatcher } from "./dispatcher";
import {
	createHookEvents,
	createTranscriptInterruptPoller,
} from "./hook-events";
import { type HookPayload, hookBaseUrl, sameToken } from "./hooks";
import { createLedger, type Ledger } from "./ledger";
import { createTerminalLifecycle } from "./lifecycle";
import * as repository from "../repository";
import { toView } from "./requests";
import { createTerminalSteering } from "./steering";
import type { SteerHookMessage } from "./steer-hook";
import {
	activityStale,
	createSessions,
	sessionView,
	workspaceIdentity,
} from "./sessions";
import { createWorkspaceSessions, releaseDirectWorkspace } from "./workspace";
import type { Runtime, Session, TerminalSize, TerminalsOptions } from "./types";
import { createWatchPanes } from "./watch-panes";

const log = getLogger("terminals");

function defaultCommand(): readonly string[] | null {
	const path = Bun.which("claude");
	return path ? [path] : null;
}

/**
 * Claude Code sessions (PTYs) and the queue of requests for them. Requests are saved in
 * SQLite and sent by the dispatcher after commit. Terminal input and output stay out of the log.
 */
function directSessions(sessions: ReturnType<typeof createSessions>) {
	// Last live direct session for each conversation, or its last ended session.
	const byId = new Map<string, Session>();
	for (const session of sessions.all()) {
		if (session.owner !== "direct" || session.conversationId === undefined)
			continue;
		const previous = byId.get(session.conversationId);
		if (!previous || sessions.isLive(session) || !sessions.isLive(previous))
			byId.set(session.conversationId, session);
	}
	return byId;
}

/** The exact projection used by the agenda to detect a change across all its conversations. */
function buildConversationVersions(
	sessions: ReturnType<typeof createSessions>,
	tx: Database,
	ids: readonly string[],
) {
	const versions = new Map<
		string,
		{ alive: boolean; activity: TerminalActivity | null; seq: number }
	>();
	if (!ids.length) return versions;
	const direct = directSessions(sessions);
	for (const { id, seq } of repository.eventHeads(tx, ids)) {
		const session = direct.get(id);
		const alive = Boolean(session && sessions.isLive(session));
		if (alive || seq !== null)
			versions.set(id, {
				alive,
				activity: alive && session ? session.activity : null,
				seq: seq ?? 0,
			});
	}
	return versions;
}

function buildConversationState(
	sessions: ReturnType<typeof createSessions>,
	ledger: Ledger,
	tx: Database,
	conversationId: string,
	limit: number,
): TerminalStateSnapshot | null {
	const session = directSessions(sessions).get(conversationId);
	const alive = Boolean(session && sessions.isLive(session));
	const recentEvents = ledger.recentEvents(tx, conversationId, limit);
	if (!alive && recentEvents.length === 0) return null;
	return {
		sessionId: session?.id ?? null,
		run: session?.run ?? null,
		alive,
		activity: alive && session ? session.activity : null,
		pendingPermission:
			alive && session?.activity === "waiting" ? "waiting" : null,
		activePrompt: alive
			? (session?.inflight?.prompt.slice(0, 200) ??
				session?.manualFlight?.prompt.slice(0, 200) ??
				null)
			: null,
		recentEvents,
	};
}

function scheduleInterruptPolls(
	rt: Runtime,
	sessions: ReturnType<typeof createSessions>,
	pollTranscriptInterrupt: (session: Session) => Promise<boolean>,
	session: Session,
	timers: WeakMap<Session, ReturnType<typeof setTimeout>[]>,
) {
	if (!session.transcriptPath || session.owner !== "direct") return;
	const runAtInput = session.run;
	for (const previous of timers.get(session) ?? []) clearTimeout(previous);
	timers.set(
		session,
		[150, 500, 1200].map((delayMs) => {
			const timer = setTimeout(() => {
				if (
					rt.closing ||
					session.run !== runAtInput ||
					!sessions.isLive(session)
				)
					return;
				void pollTranscriptInterrupt(session);
			}, delayMs);
			timer.unref?.();
			return timer;
		}),
	);
}

function serializeObservations() {
	const observations = new WeakMap<Session, Promise<unknown>>();
	return function observe<T>(session: Session, operation: () => Promise<T>) {
		const previous = observations.get(session) ?? Promise.resolve();
		const current = previous.then(operation, operation);
		observations.set(session, current);
		const clear = () => {
			if (observations.get(session) === current) observations.delete(session);
		};
		void current.then(clear, clear);
		return current;
	};
}

function trackingFailure(
	ledger: Ledger,
	terminate: (session: Session) => Promise<boolean>,
) {
	/**
	 * The run's hooks do not arrive: the PTY is ended, and only once its exit is confirmed the
	 * request is `unknown (tracking_lost)`. An exit that cannot be confirmed leaves
	 * `unknown (stop_unconfirmed)`, which pauses Kanban like a stop that did not work.
	 */
	return (session: Session) => {
		session.stopping = true;
		session.closing = true;
		const flight = session.inflight;
		void (async () => {
			log.warn("terminals.tracking_lost", { sessionId: session.id });
			const confirmed = await terminate(session);
			if (!flight) return;
			try {
				await ledger.finalize(
					flight.id,
					{
						state: "unknown",
						reason: confirmed ? "tracking_lost" : "stop_unconfirmed",
					},
					session,
				);
			} catch {
				log.warn("terminals.finish_save_failed", { attemptId: flight.id });
			}
		})();
	};
}

export function createTerminals(options: TerminalsOptions = {}) {
	let detectedCommand: readonly string[] | null =
		options.command === undefined ? defaultCommand() : options.command;
	const resolveCommand = (): readonly string[] | null => {
		if (options.command !== undefined) return options.command;
		if (detectedCommand === null) detectedCommand = defaultCommand();
		return detectedCommand;
	};
	const clock = options.now ?? (() => new Date());
	const baseUrl = hookBaseUrl(options.hookBaseUrl);
	if (options.hookBaseUrl && !baseUrl)
		log.warn("terminals.hooks_disabled", { reason: "hook_url_invalid" });
	const curl = options.curl === undefined ? Bun.which("curl") : options.curl;
	let revision = 0;
	const rt: Runtime = {
		options,
		sessions: new Map<string, Session>(),
		closing: false,
		recovered: false,
		resolveCommand,
		baseUrl,
		projects:
			options.projects ??
			((projectId) =>
				projectId === "eumenes" ? { cwd: options.cwd ?? process.cwd() } : null),
		limit: options.limit ?? 4,
		sent: 0,
		now: () => clock().getTime(),
		nowIso: () => clock().toISOString(),
		changed() {
			revision += 1;
			options.onChange?.();
		},
		kick: () => {
			if (rt.recovered && !rt.closing) dispatcher.kick();
		},
		/** Requests can be tracked: hooks reach this server, `curl` exists, and they are saved. */
		trackable: () =>
			resolveCommand() !== null &&
			(baseUrl !== undefined || options.host !== undefined) &&
			curl !== null &&
			options.store !== undefined,
	};
	const ledger = createLedger(rt);
	const trackingLost = trackingFailure(ledger, (session) =>
		sessions.terminate(session),
	);
	const sessions = createSessions(rt, ledger, trackingLost, (session) =>
		releaseDirectWorkspace(rt, workspaceIdentity(session), session),
	);
	const dispatcher = createDispatcher(rt, ledger, sessions);
	const handleHook = createHookEvents(rt, ledger, trackingLost);
	const poll = createTranscriptInterruptPoller(rt, ledger);
	const observe = serializeObservations();
	const applyHook: typeof handleHook = (session, payload) =>
		observe(session, () => handleHook(session, payload));
	const pollTranscriptInterrupt = (session: Session) =>
		observe(session, () => poll(session));
	const steering = createTerminalSteering(rt, ledger);
	const interruptTimers = new WeakMap<
		Session,
		ReturnType<typeof setTimeout>[]
	>();
	rt.onInterruptInput = (session) =>
		scheduleInterruptPolls(
			rt,
			sessions,
			pollTranscriptInterrupt,
			session,
			interruptTimers,
		);
	const lifecycle = createTerminalLifecycle(
		rt,
		ledger,
		sessions,
		dispatcher,
		applyHook,
		steering,
		pollTranscriptInterrupt,
	);

	function verifyHook(id: string, token: string) {
		const session = sessions.find(id);
		if (
			!sessions.isLive(session) ||
			!session.hookToken ||
			!sameToken(token, session.hookToken)
		)
			throw new Error("terminal_hook_forbidden");
		return session;
	}
	const openRequest = (db: Database, id: string) => {
		const row = ledger.request(db, id);
		if (!row) return null;
		const session = sessions.all().find((s) => s.inflight?.id === id);
		const view = toView(row, session?.inflight?.files ?? row.files);
		return session?.hookSessionId === session?.claudeSessionId && session
			? { ...view, claudeSessionId: session.claudeSessionId }
			: view;
	};

	function list(): TerminalSessionsView {
		return {
			available: resolveCommand() !== null,
			revision,
			limit: rt.limit,
			requests: rt.sent,
			sessions: sessions.all().map(sessionView),
		};
	}
	const panes = createWatchPanes({
		store: options.store,
		resize: sessions.resize,
	});

	return {
		...createWorkspaceSessions(rt, sessions),
		...lifecycle,
		hosted: !!options.host,
		available: () => resolveCommand() !== null,
		/** Requests can be tracked and saved on this host. */
		trackable: rt.trackable,
		list,
		requestQueue: steering.list,
		reserveSteer: steering.reserve,
		reserveCorrectionInTransaction: steering.reserveCorrectionInTransaction,
		steerHook: (id: string, token: string, message: SteerHookMessage) =>
			steering.hook(verifyHook(id, token), message),
		configureWatch: panes.configureWatch,
		start: (
			request: { title?: string; conversationId?: string } & TerminalSize,
		): TerminalSessionView => sessionView(sessions.open(request)),
		restart: (id: string, size: TerminalSize): TerminalSessionView =>
			sessionView(sessions.restart(id, size)),
		input: sessions.input,
		resize: panes.resize,
		/**
		 * The session's output as server-sent events (see `outputStream`), up to
		 * `streamsPerSession` watchers at once.
		 */
		stream: sessions.stream,
		output: sessions.output,
		watchStream: panes.watchStream,
		/** Checks a hook's token for the session's current run before its body is read. */
		verifyHook: (id: string, token: string) => void verifyHook(id, token),
		/**
		 * One Claude Code hook of a session's current run, authenticated by that run's token.
		 * Throws when a final state could not be saved (the host answers 503).
		 */
		async hook(id: string, token: string, payload: HookPayload) {
			await applyHook(verifyHook(id, token), payload);
		},

		/** Saves a request inside the caller's writer transaction; nothing is sent before commit. */
		enqueueInTransaction: (tx: Database, request: EnqueueRequest) =>
			ledger.enqueue(tx, request),
		/** Cancels a request that was not sent yet; false when it already was (or is unknown). */
		cancelQueuedInTransaction: (
			tx: Database,
			attemptId: string,
			reason?: RequestReason,
		) => ledger.cancelQueued(tx, attemptId, reason),
		requestInTransaction: (
			tx: Database,
			attemptId: string,
		): TerminalRequestView | null => openRequest(tx, attemptId),
		/**
		 * Ends the PTY of a request that was sent: SIGTERM, SIGKILL after 5 s, and once the exit
		 * is seen within 10 s the request becomes `unknown (stopped_by_person)` and the answer is
		 * `stopped`. When the exit cannot be confirmed nothing is written (`unconfirmed`). A
		 * request that was already final answers `final` and is not touched. While the request
		 * is being handed over (`sending`, the PTY not registered yet) it waits for that to end.
		 * A request that was not sent yet throws `terminal_not_running` (cancel it instead).
		 */
		async stop(
			attemptId: string,
		): Promise<"stopped" | "unconfirmed" | "final"> {
			const store = options.store;
			if (!store) throw new Error("terminal_tracking_unavailable");
			for (;;) {
				const row = store.read((db) => repository.get(db, attemptId));
				if (!row) throw new Error("terminal_not_found");
				if (TERMINAL_REQUEST_FINAL.has(row.state)) return "final";
				if (row.steerTargetId) throw new Error("terminal_not_running");
				const handover = dispatcher.sending(attemptId);
				if (handover) {
					await handover;
					continue;
				}
				if (row.state === "queued") throw new Error("terminal_not_running");
				const session = sessions
					.all()
					.find((s) => s.inflight?.id === attemptId && sessions.isLive(s));
				if (!session) {
					// Sent by an earlier process or the run is gone: nothing can still be carrying it.
					const done = await ledger.finalize(attemptId, {
						state: "unknown",
						reason: "stopped_by_person",
					});
					return done ? "stopped" : "final";
				}
				if (!(await sessions.terminate(session))) return "unconfirmed";
				await ledger.finalize(
					attemptId,
					{ state: "unknown", reason: "stopped_by_person" },
					session,
				);
				return "stopped";
			}
		},
		onFinishedInTransaction: ledger.onFinished,
		/**
		 * Final states after their transaction committed (the in-transaction listeners run before
		 * that and may still be rolled back); for notices that must not be sent early.
		 */
		onFinishedCommitted: ledger.onFinishedCommitted,
		onWaitingInTransaction: ledger.onWaiting,
		onEventInTransaction: ledger.onEvent,
		onEventCommitted: ledger.onEventCommitted,
		preservedOnClose: () => Boolean(rt.preservedOnClose),
		reconnectedHost: () => Boolean(rt.reconnectedHost),
		recentEventsInTransaction: (
			tx: Database,
			conversationId: string,
			limit = 5,
		) => ledger.recentEvents(tx, conversationId, limit),
		eventsAfterInTransaction: (
			tx: Database,
			conversationId: string,
			afterSeq: number,
			limit = 50,
		) => ledger.eventsAfter(tx, conversationId, afterSeq, limit),
		purgeConversationEventsInTransaction: (
			tx: Database,
			conversationId: string,
		) => ledger.purgeConversationEvents(tx, conversationId),
		conversationStateInTransaction: (
			tx: Database,
			conversationId: string,
			limit = 5,
		): TerminalStateSnapshot | null =>
			buildConversationState(sessions, ledger, tx, conversationId, limit),
		conversationVersionsInTransaction: (tx: Database, ids: readonly string[]) =>
			buildConversationVersions(sessions, tx, ids),
		/** Sessions as the board shows them. */
		activities(): Array<{
			terminalSessionId: string;
			owner: SessionOwner;
			mode: SessionMode;
			claudeSessionId?: string;
			status: TerminalStatus;
			activity: TerminalActivity;
			/**
			 * `working` / `waiting` with no request on the PTY and no hook for 30 min (a turn the
			 * person interrupted with Esc): it no longer holds back the Kanban queue.
			 */
			stale?: true;
		}> {
			return sessions.all().map((s) => ({
				terminalSessionId: s.id,
				owner: s.owner,
				mode: s.mode,
				claudeSessionId: s.claudeSessionId,
				status: s.status,
				activity: s.status === "running" ? s.activity : "idle",
				...(s.status === "running" && activityStale(s, rt.now())
					? { stale: true as const }
					: {}),
			}));
		},
		/** Retention (call from a maintenance interval inside a writer transaction); returns rows deleted. */
		pruneInTransaction: (tx: Database, now: Date = new Date(rt.now())) =>
			ledger.prune(tx, now),
		/** A hook body was too large to read: logged with the request it would have belonged to. */
		hookTooLarge(id: string) {
			const attemptId = rt.sessions.get(id)?.inflight?.id;
			log.warn("terminals.hook_too_large", {
				attemptId: attemptId ?? "none",
			});
		},
		/** Resolves once the sender has nothing more to do right now. */
		settled: () => dispatcher.settled(),
	};
}
export type TerminalsService = ReturnType<typeof createTerminals>;
