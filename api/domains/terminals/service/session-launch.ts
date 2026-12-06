import { getLogger } from "../../../infrastructure/logger";
import { appendBacklog, bunSpawnPty } from "../../../infrastructure/pty";
import {
	claudeArguments,
	newHookToken,
	removeHookSettings,
	writeHookSettings,
} from "./hooks";
import type { SessionSnapshot } from "./host-protocol";
import type {
	Inflight,
	Pty,
	Runtime,
	Session,
	TerminalSize,
	TerminalWorkspaceIdentity,
} from "./types";

const log = getLogger("terminals");

/** How a run is started: a new conversation or a resumed one, with an optional first request. */
export type Launch = {
	size: TerminalSize;
	claude: { resume: boolean; id: string };
	prompt?: string;
	inflight?: Inflight;
};

export function workspaceIdentity(
	session: Session,
	run = session.run,
): TerminalWorkspaceIdentity {
	return { sessionId: session.id, owner: session.owner, cwd: session.cwd, run };
}

export function snapshot(s: Session): SessionSnapshot {
	return {
		id: s.id,
		title: s.title,
		owner: s.owner,
		mode: s.mode,
		cwd: s.cwd,
		run: s.run,
		size: s.size,
		status: s.status,
		startedAt: s.startedAt,
		startedAtMs: s.startedAtMs,
		exitCode: s.exitCode,
		endedAt: s.endedAt,
		activity: s.activity,
		claudeSessionId: s.claudeSessionId,
		hookSessionId: s.hookSessionId,
		resumed: s.resumed,
		sessionStarted: s.sessionStarted,
		steerSupported: s.steerSupported,
		promptChecked: s.promptChecked,
		lastHookAtMs: s.lastHookAtMs,
		lastInputAtMs: s.lastInputAtMs,
		lastUsedAtMs: s.lastUsedAtMs,
		manualInputSeen: s.manualInputSeen,
		inflight: s.inflight,
		manualFlight: s.manualFlight
			? { ...s.manualFlight, files: [...s.manualFlight.files] }
			: undefined,
		conversationId: s.conversationId,
		transcriptPath: s.transcriptPath,
		transcriptOffset: s.transcriptOffset,
		lastInterruptedAttemptId: s.lastInterruptedAttemptId,
		closing: s.closing,
		stopping: s.stopping,
	};
}

export function createSessionLaunches(
	rt: Runtime,
	trackingLost: (session: Session) => void,
	onExit: (
		session: Session,
		pty: Session["pty"],
		settingsPath: string | undefined,
		code: number | null,
	) => Promise<void>,
) {
	const { options } = rt;
	const spawn = options.spawn ?? bunSpawnPty(options.cwd);
	const backlogBytes = options.backlogBytes ?? 512 * 1024;
	const trackingMs = options.trackingMs ?? 10_000;
	const launching = new Map<string, Promise<void>>();
	const isLive = (session: Session) => session.status === "running";

	function nextRun(session: Session, spec: Launch): SessionSnapshot {
		if (rt.closing) throw new Error("terminal_unavailable");
		options.workspace?.assertLaunch(
			workspaceIdentity(session, session.run + 1),
		);
		const startedAtMs = rt.now();
		return {
			...snapshot(session),
			run: session.run + 1,
			size: { cols: spec.size.cols, rows: spec.size.rows },
			startedAt: rt.nowIso(),
			startedAtMs,
			lastUsedAtMs: startedAtMs,
			lastHookAtMs: startedAtMs,
			status: "running",
			activity: spec.prompt ? "working" : "idle",
			claudeSessionId: spec.claude.id,
			hookSessionId: spec.claude.id,
			resumed: spec.claude.resume,
			sessionStarted: false,
			steerSupported: false,
			promptChecked: false,
			closing: false,
			stopping: false,
			inflight: spec.inflight,
			manualFlight: undefined,
			transcriptPath: undefined,
			transcriptOffset: undefined,
			lastInterruptedAttemptId: undefined,
			exitCode: undefined,
			endedAt: undefined,
		};
	}

	function track(session: Session) {
		clearTimeout(session.trackingTimer);
		if (
			(session.hookToken || options.host) &&
			isLive(session) &&
			session.inflight &&
			!session.sessionStarted
		) {
			const run = session.run;
			session.trackingTimer = setTimeout(
				() => {
					if (session.run === run && isLive(session) && !session.sessionStarted)
						trackingLost(session);
				},
				Math.max(0, session.startedAtMs + trackingMs - rt.now()),
			);
			session.trackingTimer.unref?.();
		}
	}

	function attach(
		session: Session,
		state: SessionSnapshot,
		pty: Session["pty"],
	) {
		Object.assign(session, state);
		session.backlog = [];
		session.backlogSize = 0;
		session.pty = pty;
		session.exit = new Promise<void>((resolve) => {
			session.exitDone = resolve;
		});
		if (!isLive(session)) session.exitDone();
		rt.sessions.set(session.id, session);
	}

	/** Starts a run in the API for standalone deployments and existing local callers. */
	function launch(session: Session, spec: Launch) {
		const state = nextRun(session, spec);
		const command = rt.resolveCommand();
		if (!command) throw new Error("terminal_unavailable");
		const token = rt.baseUrl ? newHookToken() : undefined;
		state.steerSupported =
			!!token && state.owner === "direct" && state.mode === "work";
		const denyGitWrites =
			session.owner.startsWith("kanban:") && session.mode === "work";
		const settingsPath = token
			? writeHookSettings(
					rt.baseUrl!,
					session.id,
					token,
					denyGitWrites,
					undefined,
					state.steerSupported,
				)
			: undefined;
		let pty: Pty;
		try {
			removeHookSettings(session.settingsPath);
			pty = spawn({
				command: claudeArguments(
					command,
					spec.claude,
					settingsPath,
					spec.prompt,
				),
				size: { cols: spec.size.cols, rows: spec.size.rows },
				cwd: session.cwd,
				onData(bytes) {
					if (session.pty !== pty) return;
					const copy = appendBacklog(session, bytes, backlogBytes);
					for (const listener of session.listeners) listener.data(copy);
				},
			});
		} catch (error) {
			removeHookSettings(settingsPath);
			throw error;
		}
		attach(session, state, pty);
		session.settingsPath = settingsPath;
		session.hookToken = token;
		track(session);
		void pty.exited
			.then((code) => onExit(session, pty, settingsPath, code))
			.catch(() => {
				// No unhandled rejection; waiting stops (`stop`) must not hang on a failed handler.
				log.warn("terminals.exit_handler_failed", { sessionId: session.id });
				session.exitDone();
			});
		rt.changed();
	}

	function attachHosted(session: Session, state: SessionSnapshot) {
		const host = options.host!;
		const { id, run } = state;
		attach(session, state, {
			write: (data) => host.input(id, run, { kind: "write", data }),
			resize: (size) => host.input(id, run, { kind: "resize", size }),
			kill: (signal) => host.input(id, run, { kind: "stop", signal }),
			close() {},
		});
	}

	async function launchManaged(session: Session, spec: Launch) {
		const host = options.host;
		if (!host) return launch(session, spec);
		const state = nextRun(session, spec);
		const pending = (async () => {
			const started = await host.start(state, spec.prompt);
			state.steerSupported = started?.steerSupported ?? false;
			attachHosted(session, state);
			track(session);
			rt.changed();
		})();
		launching.set(session.id, pending);
		try {
			await pending;
		} finally {
			launching.delete(session.id);
		}
	}

	return {
		launch,
		launchManaged,
		attachHosted,
		track,
		launching: (id: string) => launching.get(id)?.catch(() => {}),
		trackingMs,
	};
}
