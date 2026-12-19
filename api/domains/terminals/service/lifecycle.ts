import type { createDispatcher } from "./dispatcher";
import type { createHookEvents } from "./hook-events";
import { connectTerminalHostEvents } from "./host-events";
import type { Ledger } from "./ledger";
import { workspaceIdentity } from "./session-launch";
import type { Sessions } from "./sessions";
import type { Runtime, Session } from "./types";
import type { createTerminalSteering } from "./steering";
import { releaseDirectWorkspace } from "./workspace";

export function createTerminalLifecycle(
	rt: Runtime,
	ledger: Ledger,
	sessions: Sessions,
	dispatcher: ReturnType<typeof createDispatcher>,
	applyHook: ReturnType<typeof createHookEvents>,
	steering: ReturnType<typeof createTerminalSteering>,
	pollTranscriptInterrupt?: (session: Session) => Promise<boolean>,
) {
	const { options } = rt;
	let shutdown: Promise<void> | undefined;
	const hostEvents =
		options.host &&
		connectTerminalHostEvents(options.host, async (event) => {
			await sessions.launching(event.id);
			const session = rt.sessions.get(event.id);
			if (session?.run !== event.run) return;
			if (event.kind === "steer")
				return { steer: await steering.hook(session, event.message) };
			if (event.kind === "exit") await sessions.hostExit(session, event.code);
			else if (sessions.isLive(session))
				await applyHook(session, event.payload);
			return { snapshot: sessions.snapshot(session) };
		});

	const unsubscribe = options.store?.onCommit(() => {
		ledger.flushCommitted();
		rt.kick();
	});
	const sweep = options.store
		? setInterval(() => {
				void ledger.retryUnsaved();
				if (pollTranscriptInterrupt) {
					for (const session of sessions.all()) {
						if (session.owner === "direct" && session.transcriptPath)
							void pollTranscriptInterrupt(session);
					}
				}
				rt.kick();
			}, options.sweepMs ?? 5000)
		: undefined;
	sweep?.unref?.();

	return {
		/** Reconcile the live PTYs and their retained events before dispatching more work. */
		async recover() {
			// Consult the saved PTY observation before ledger recovery updates its timestamp.
			if (options.workspace) await options.workspace.recoverDirect(options.cwd);
			const hosted = options.host ? await options.host.list() : undefined;
			if (hosted) {
				sessions.restore(hosted.sessions);
				rt.sent = hosted.sent;
				if (hosted.checkpointed) rt.reconnectedHost = true;
			}
			await ledger.recover(
				hosted &&
					((row) => {
						if (row.state === "queued") return hosted.checkpointed;
						const session =
							row.terminalSessionId && rt.sessions.get(row.terminalSessionId);
						return !!(
							session &&
							session.run === row.terminalRun &&
							session.inflight?.id === row.id
						);
					}),
			);
			if (hostEvents) await hostEvents.recover();
			if (pollTranscriptInterrupt) {
				for (const session of sessions.all()) {
					if (
						session.owner === "direct" &&
						sessions.isLive(session) &&
						session.transcriptPath
					) {
						await pollTranscriptInterrupt(session);
					}
				}
			}
			if (hosted) sessions.trackRestored();
			rt.recovered = true;
			hostEvents?.start();
			rt.kick();
		},
		/** When guarded, wait for direct PTY exits before clearing the in-memory sessions. */
		closeAll() {
			if (rt.closing) return shutdown;
			rt.closing = true;
			clearInterval(sweep);
			unsubscribe?.();
			ledger.stopObserving?.();
			if (!options.workspace && !options.host) return sessions.closeAll();
			shutdown = (async () => {
				await dispatcher.settled();
				if (options.host && (await options.host.preserving())) {
					rt.preservedOnClose = true;
					await hostEvents?.close();
					await options.host.checkpoint(
						sessions.all().map(sessions.snapshot),
						rt.sent,
					);
					sessions.disconnect();
					return;
				}
				try {
					const direct = sessions.all().filter((s) => s.owner === "direct");
					await Promise.all(
						direct.map(async (session) => {
							if (
								sessions.isLive(session) &&
								!(await sessions.terminate(session))
							)
								return;
							await releaseDirectWorkspace(
								rt,
								workspaceIdentity(session),
								session,
							);
						}),
					);
				} finally {
					sessions.closeAll();
					await hostEvents?.close();
				}
			})();
			return shutdown;
		},
	};
}
