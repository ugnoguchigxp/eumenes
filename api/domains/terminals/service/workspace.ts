import { getLogger } from "../../../infrastructure/logger";
import type { TerminalSessionView } from "../contracts";
import type {
	Runtime,
	Session,
	TerminalSize,
	TerminalWorkspaceIdentity,
} from "./types";
import { sessionView, workspaceIdentity, type Sessions } from "./sessions";

const log = getLogger("terminals");

/** A launch failed or an exit was observed. Check for a new run again in the writer. */
export async function releaseDirectWorkspace(
	rt: Runtime,
	identity: TerminalWorkspaceIdentity,
	session = rt.sessions.get(identity.sessionId),
) {
	if (identity.owner !== "direct") return;
	try {
		await rt.options.workspace?.releaseDirect(identity, () => {
			const current = rt.sessions.get(identity.sessionId) ?? session;
			return current?.status !== "running";
		});
	} catch {
		log.warn("terminals.workspace_release_failed", {
			sessionId: identity.sessionId,
		});
	}
}

/** Authorization is awaited before PTY IO; pending input also prevents an idle handoff. */
export function createWorkspaceSessions(rt: Runtime, sessions: Sessions) {
	let startingDirect: Promise<TerminalSessionView> | null = null;
	const restarting = new Map<string, Promise<TerminalSessionView>>();

	async function launch(
		identity: TerminalWorkspaceIdentity,
		start: () => Promise<Session>,
		existing?: Session,
	) {
		await rt.options.workspace?.reserveDirect(identity);
		try {
			return sessionView(await start());
		} catch (error) {
			await releaseDirectWorkspace(rt, identity, existing);
			throw error;
		}
	}

	return {
		async startGuarded(
			request: { title?: string; conversationId?: string } & TerminalSize,
		) {
			if (!rt.resolveCommand()) throw new Error("terminal_unavailable");
			const live = sessions
				.all()
				.findLast(
					(s) => s.owner === "direct" && sessions.isLive(s) && !s.closing,
				);
			if (live) return sessionView(live);
			if (startingDirect) return startingDirect;
			const id = crypto.randomUUID();
			const promise = launch(
				{ sessionId: id, owner: "direct", cwd: rt.options.cwd, run: 1 },
				() => sessions.openManaged(request, id),
			).finally(() => {
				if (startingDirect === promise) startingDirect = null;
			});
			startingDirect = promise;
			return promise;
		},
		async restartGuarded(id: string, size: TerminalSize) {
			if (!rt.resolveCommand()) throw new Error("terminal_unavailable");
			const session = sessions.find(id);
			if (
				rt.options.workspace &&
				!rt.options.workspace.acceptsOwner(session.owner)
			)
				throw new Error("terminal_unavailable");
			const active = restarting.get(id);
			if (active) return active;
			if (sessions.isLive(session)) throw new Error("terminal_running");
			const promise = launch(
				workspaceIdentity(session, session.run + 1),
				() => sessions.restartManaged(id, size),
				session,
			).finally(() => {
				restarting.delete(id);
			});
			restarting.set(id, promise);
			return promise;
		},
		async inputGuarded(id: string, data: string) {
			const session = sessions.find(id);
			if (!sessions.isLive(session) || session.closing)
				throw new Error("terminal_not_running");
			const pty = session.pty;
			const run = session.run;
			session.pendingManualInputs++;
			try {
				await rt.options.workspace?.assertInput(workspaceIdentity(session));
				if (session.pty !== pty || session.run !== run || session.closing)
					throw new Error("terminal_workspace_releasing");
				await sessions.input(id, data);
			} finally {
				session.pendingManualInputs--;
			}
		},
		workspaceSessions: () =>
			sessions
				.all()
				.filter(sessions.isLive)
				.map((session) => ({
					...workspaceIdentity(session),
					activity: session.activity,
					inflight: !!session.inflight,
					closing: session.closing,
					pendingInput: session.pendingManualInputs > 0,
					manualInputSeen: session.manualInputSeen,
				})),
		async closeIdleForHandoff(id: string) {
			const session = sessions.find(id);
			if (
				session.owner === "direct" ||
				session.activity !== "idle" ||
				session.inflight ||
				session.closing ||
				session.pendingManualInputs > 0 ||
				session.manualInputSeen ||
				!sessions.isLive(session)
			)
				return false;
			session.closing = true;
			return sessions.terminate(session);
		},
	};
}
