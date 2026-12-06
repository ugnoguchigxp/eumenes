import { getLogger } from "../../../infrastructure/logger";
import { type Listener, outputStream } from "../../../infrastructure/pty";
import type {
	SessionMode,
	SessionOwner,
	TerminalSessionView,
} from "../contracts";
import { removeHookSettings } from "./hooks";
import type { SessionSnapshot } from "./host-protocol";
import type { Ledger } from "./ledger";
import { createSessionLaunches, type Launch, snapshot } from "./session-launch";
import type {
	Inflight,
	ManualInflight,
	Pty,
	Runtime,
	Session,
	TerminalSize,
} from "./types";

export { workspaceIdentity } from "./session-launch";

const log = getLogger("terminals");

/** Size of a session started without a screen (from the conversation) until a pane fits it. */
export const DEFAULT_TERMINAL_SIZE: TerminalSize = { cols: 120, rows: 32 };
/** Exited sessions kept in the list so their last output can be read. */
const KEPT_EXITED = 8;
/** Bracketed paste keeps a multi-line request one input instead of a line per Enter. */
const PASTE_START = "\x1b[200~";
const PASTE_END = "\x1b[201~";

export function sessionView(s: Session): TerminalSessionView {
	const live = s.status === "running";
	return {
		id: s.id,
		title: s.title,
		owner: s.owner,
		mode: s.mode,
		status: s.status,
		run: s.run,
		...(live ? { activity: s.activity } : {}),
		...(live && s.inflight ? { task: s.inflight.task } : {}),
		...(s.exitCode !== undefined ? { exitCode: s.exitCode } : {}),
		startedAt: s.startedAt,
		...(s.endedAt ? { endedAt: s.endedAt } : {}),
	};
}

/** A turn the person started (no request of ours) counts as running for this long after its last hook. */
const MANUAL_TURN_MS = 30 * 60 * 1000;
/**
 * `working` / `waiting` with no request on the PTY and no hook for `MANUAL_TURN_MS`: the turn was
 * most likely interrupted (Esc sends no hook), so it no longer holds back the Kanban queue.
 */
export const activityStale = (s: Session, nowMs: number) =>
	(s.activity === "working" || s.activity === "waiting") &&
	!s.inflight &&
	nowMs - s.lastHookAtMs >= MANUAL_TURN_MS;

/**
 * Another live PTY holds the Kanban session's Claude conversation: a second process on it would
 * write into the same history.
 */
const conversationBusy = (list: Session[], session: Session) =>
	session.owner.startsWith("kanban:") &&
	list.some(
		(s) =>
			s !== session &&
			s.status === "running" &&
			s.claudeSessionId === session.claudeSessionId,
	);

export function createEntry(init: {
	id?: string;
	title: string;
	owner: SessionOwner;
	mode: SessionMode;
	cwd: string | undefined;
	conversationId?: string;
	manualFlight?: ManualInflight;
	transcriptPath?: string;
	transcriptOffset?: number;
	lastInterruptedAttemptId?: string;
}): Session {
	return {
		id: init.id ?? crypto.randomUUID(),
		title: init.title,
		status: "exited",
		run: 0,
		pty: undefined as unknown as Pty,
		size: { ...DEFAULT_TERMINAL_SIZE },
		activity: "idle",
		owner: init.owner,
		mode: init.mode,
		claudeSessionId: "",
		hookSessionId: "",
		lastHookAtMs: 0,
		cwd: init.cwd,
		resumed: false,
		sessionStarted: false,
		promptChecked: false,
		startedAt: "",
		startedAtMs: 0,
		lastInputAtMs: 0,
		lastUsedAtMs: 0,
		pendingManualInputs: 0,
		manualInputSeen: false,
		conversationId: init.conversationId,
		manualFlight: init.manualFlight
			? { ...init.manualFlight, files: [...init.manualFlight.files] }
			: undefined,
		transcriptPath: init.transcriptPath,
		transcriptOffset: init.transcriptOffset,
		lastInterruptedAttemptId: init.lastInterruptedAttemptId,
		closing: false,
		stopping: false,
		exit: Promise.resolve(),
		exitDone: () => {},
		backlog: [],
		backlogSize: 0,
		listeners: new Set<Listener>(),
	};
}

function directEntry(
	rt: Runtime,
	request: { title?: string; conversationId?: string } & TerminalSize,
	id: string | undefined,
	ops: {
		liveCount: () => number;
		nextTitle: () => string;
	},
): Session {
	if (!rt.resolveCommand()) throw new Error("terminal_unavailable");
	if (ops.liveCount() >= rt.limit) throw new Error("terminal_limit_reached");
	return createEntry({
		id,
		title: request.title ?? ops.nextTitle(),
		owner: "direct",
		mode: "work",
		cwd: rt.options.cwd,
		conversationId: request.conversationId,
	});
}

/** Terminates a run: SIGTERM, SIGKILL after a while; true when the exit was seen in time. */
async function terminate(
	session: Session,
	killAfterMs: number,
	stopConfirmMs: number,
): Promise<boolean> {
	session.stopping = true;
	const pty = session.pty;
	async function signal(value: "SIGTERM" | "SIGKILL") {
		try {
			await pty.kill(value);
		} catch {
			// The host's exit event, including a concurrent exit, is the confirmation.
		}
	}
	void signal("SIGTERM");
	const kill = setTimeout(() => {
		if (session.pty === pty && session.status === "running")
			void signal("SIGKILL");
	}, killAfterMs);
	let give!: ReturnType<typeof setTimeout>;
	const timeout = new Promise<boolean>((resolve) => {
		give = setTimeout(() => resolve(false), stopConfirmMs);
	});
	const confirmed = await Promise.race([
		session.exit.then(() => true),
		timeout,
	]);
	clearTimeout(kill);
	clearTimeout(give);
	// A late exit is an ordinary end of the run.
	if (!confirmed) session.stopping = false;
	return confirmed;
}

/**
 * The PTY side: sessions, their processes and screens. Which request goes where is the
 * sender's decision (`dispatcher.ts`); what a hook means is `hook-events.ts`.
 */
async function finalizeExitFlights(ledger: Ledger, session: Session) {
	const flight = session.inflight;
	const manualFlight = session.manualFlight;
	session.manualFlight = undefined;
	session.lastInterruptedAttemptId = undefined;
	// While `sending` the sender owns the request; `stop` owns it while it waits for this exit.
	if (flight && flight.phase !== "sending" && !session.stopping) {
		const resumeFailed = session.resumed && !session.sessionStarted;
		try {
			await ledger.finalize(
				flight.id,
				{
					state: "ended",
					reason: resumeFailed ? "resume_failed" : "session_ended",
				},
				session,
			);
		} catch {
			log.warn("terminals.finish_save_failed", { attemptId: flight.id });
		}
	} else if (manualFlight && session.owner === "direct" && !session.stopping) {
		try {
			await ledger.recordEvent({
				id: `exit-manual:${session.id}:${session.run}:${manualFlight.promptId}`,
				conversationId: session.conversationId ?? null,
				terminalSessionId: session.id,
				terminalRun: session.run,
				kind: "stopped",
				source: "manual",
				attemptId: manualFlight.supersededAttemptId ?? null,
				promptId: manualFlight.promptId,
				reason: "session_ended",
				files: manualFlight.files,
			});
		} catch {
			log.warn("terminals.finish_save_failed", {
				attemptId: manualFlight.promptId,
			});
		}
	}
}

export function createSessions(
	rt: Runtime,
	ledger: Ledger,
	trackingLost: (session: Session) => void,
	releaseWorkspace: (session: Session) => Promise<void>,
) {
	const { options } = rt;
	const submitDelayMs = options.submitDelayMs ?? 150;
	const killAfterMs = options.killAfterMs ?? 5_000;
	const stopConfirmMs = options.stopConfirmMs ?? 10_000;
	const { launch, launchManaged, attachHosted, track, launching, trackingMs } =
		createSessionLaunches(rt, trackingLost, onExit);
	let opened = 0;

	const nextTitle = () => `Claude Code ${++opened}`;
	const find = (id: string) => {
		const session = rt.sessions.get(id);
		if (!session) throw new Error("terminal_not_found");
		return session;
	};
	const all = () => [...rt.sessions.values()];
	const isLive = (s: Session) => s.status === "running";
	const liveCount = () => all().filter(isLive).length;
	const endListeners = (session: Session) => {
		for (const listener of session.listeners) listener.end();
		session.listeners.clear();
	};

	/** Drops the oldest exited sessions beyond the ones kept for reading. */
	function prune() {
		const exited = all()
			.filter((s) => s.status === "exited")
			.sort((a, b) => (a.endedAt ?? "").localeCompare(b.endedAt ?? ""));
		for (const old of exited.slice(
			0,
			Math.max(0, exited.length - KEPT_EXITED),
		)) {
			removeHookSettings(old.settingsPath);
			endListeners(old);
			rt.sessions.delete(old.id);
		}
	}

	async function onExit(
		session: Session,
		pty: Session["pty"],
		settingsPath: string | undefined,
		code: number | null,
	) {
		if (session.pty !== pty || rt.sessions.get(session.id) !== session) return;
		// Releasing resources must never keep the session "running": a failure is logged and the exit is still recorded.
		try {
			pty.close();
			removeHookSettings(settingsPath);
		} catch {
			log.warn("terminals.release_failed", { sessionId: session.id });
		}
		clearTimeout(session.trackingTimer);
		clearTimeout(session.wakeTimer);
		session.status = "exited";
		session.exitCode = code;
		session.endedAt = rt.nowIso();
		session.closing = false;
		const released = releaseWorkspace(session);
		endListeners(session);
		session.exitDone();
		log.info("terminals.exited", {
			sessionId: session.id,
			exitCode: code ?? -1,
		});
		await finalizeExitFlights(ledger, session);
		await released;
		prune();
		rt.changed();
		rt.kick();
	}

	function openedDirect(session: Session) {
		prune();
		log.info("terminals.started", {
			sessionId: session.id,
			count: liveCount(),
		});
		return session;
	}

	const directLaunch = (size: TerminalSize): Launch => ({
		size,
		claude: { resume: false, id: crypto.randomUUID() },
	});

	function restartTarget(id: string) {
		const session = find(id);
		if (isLive(session)) throw new Error("terminal_running");
		if (liveCount() >= rt.limit) throw new Error("terminal_limit_reached");
		if (conversationBusy(all(), session))
			throw new Error("terminal_conversation_busy");
		return session;
	}

	const restartLaunch = (session: Session, size: TerminalSize): Launch =>
		session.owner.startsWith("kanban:")
			? { size, claude: { resume: true, id: session.claudeSessionId } }
			: directLaunch(size);

	return {
		find,
		all,
		isLive,
		liveCount,
		launch: launchManaged,
		launching,
		nextTitle,
		terminate: (session: Session) =>
			terminate(session, killAfterMs, stopConfirmMs),
		trackingMs,

		/** Opens a session for the screen (no request): a fresh conversation, nothing sent. */
		open(
			request: { title?: string; conversationId?: string } & TerminalSize,
			id?: string,
		) {
			const entry = directEntry(rt, request, id, { liveCount, nextTitle });
			launch(entry, directLaunch(request));
			return openedDirect(entry);
		},
		async openManaged(
			request: { title?: string; conversationId?: string } & TerminalSize,
			id: string,
		) {
			const entry = directEntry(rt, request, id, { liveCount, nextTitle });
			await launchManaged(entry, directLaunch(request));
			return openedDirect(entry);
		},

		/** Restarts an exited session; a Kanban card's conversation is resumed, not replaced. */
		restart(id: string, size: TerminalSize): Session {
			const session = restartTarget(id);
			launch(session, restartLaunch(session, size));
			return session;
		},
		async restartManaged(id: string, size: TerminalSize) {
			const session = restartTarget(id);
			await launchManaged(session, restartLaunch(session, size));
			return session;
		},

		/** Types a request into a running session and presses Enter once the paste landed. */
		async paste(session: Session, attempt: Inflight) {
			const pty = session.pty;
			// A raw ESC could end the bracketed paste early; requests are refused at enqueue, this is the last guard.
			const data = `${PASTE_START}${attempt.prompt.replaceAll("\x1b", "")}${PASTE_END}`;
			if (options.host)
				return options.host.input(session.id, session.run, {
					kind: "paste",
					data,
					attempt,
					delayMs: submitDelayMs,
				});
			await pty.write(data);
			const enter = setTimeout(() => {
				if (session.pty === pty && isLive(session)) pty.write("\r");
			}, submitDelayMs);
			enter.unref?.();
		},

		input(id: string, data: string) {
			const session = find(id);
			if (!isLive(session)) throw new Error("terminal_not_running");
			if (session.closing) throw new Error("terminal_workspace_releasing");
			session.manualInputSeen = true;
			session.lastInputAtMs = rt.now();
			session.lastUsedAtMs = session.lastInputAtMs;
			const written = session.pty.write(data);
			if (data.includes("\x1b") || data.includes("\x03"))
				rt.onInterruptInput?.(session);
			// A request waiting for the quiet time after typing is looked at again then.
			// One pending wake-up per PTY, however many keystrokes arrive.
			clearTimeout(session.wakeTimer);
			session.wakeTimer = setTimeout(
				rt.kick,
				(options.manualInputWaitMs ?? 3000) + 20,
			);
			session.wakeTimer.unref?.();
			return written;
		},

		resize(id: string, size: TerminalSize) {
			const session = find(id);
			if (!isLive(session)) return;
			session.size = { cols: size.cols, rows: size.rows };
			try {
				void Promise.resolve(session.pty.resize(size)).catch(() => {});
			} catch {
				// PTY may have closed between status check and resize.
			}
		},

		stream(id: string, signal: AbortSignal): Response {
			const session = find(id);
			if (session.listeners.size >= (options.streamsPerSession ?? 4))
				throw new Error("terminal_stream_capacity");
			return outputStream(session, signal, options.heartbeatMs ?? 15_000);
		},
		output(id: string, signal: AbortSignal) {
			return options.host?.output(id, find(id).run, signal);
		},
		restore(states: SessionSnapshot[]) {
			for (const state of states) {
				attachHosted(createEntry(state), state);
				const numbered = /^Claude Code (\d+)$/.exec(state.title)?.[1];
				if (numbered) opened = Math.max(opened, Number(numbered));
			}
		},
		trackRestored() {
			for (const session of all()) track(session);
		},
		hostExit(session: Session, code: number | null) {
			if (isLive(session)) return onExit(session, session.pty, undefined, code);
		},
		snapshot,
		disconnect() {
			for (const session of all()) {
				clearTimeout(session.trackingTimer);
				clearTimeout(session.wakeTimer);
				endListeners(session);
			}
		},

		/** Ends a run on the host's own initiative (evicted, replaced by another mode). */
		close(session: Session) {
			session.closing = true;
			void Promise.resolve(session.pty.kill()).catch(() => {});
		},

		/**
		 * The idle Kanban session unused for the longest time, which can be closed to make room
		 * (its conversation stays on disk). Sessions of the conversation are never closed.
		 */
		evictable(): Session | undefined {
			return all()
				.filter(
					(s) =>
						isLive(s) &&
						!s.closing &&
						s.owner.startsWith("kanban:") &&
						s.activity === "idle" &&
						!s.inflight &&
						(!rt.options.workspace ||
							(!s.manualInputSeen && s.pendingManualInputs === 0)),
				)
				.sort((a, b) => a.lastUsedAtMs - b.lastUsedAtMs)[0];
		},

		closeAll() {
			for (const session of rt.sessions.values()) {
				clearTimeout(session.trackingTimer);
				clearTimeout(session.wakeTimer);
				if (isLive(session))
					void Promise.resolve(session.pty.kill()).catch(() => {});
				else session.pty.close();
				removeHookSettings(session.settingsPath);
				endListeners(session);
			}
			rt.sessions.clear();
		},
	};
}
export type Sessions = ReturnType<typeof createSessions>;
