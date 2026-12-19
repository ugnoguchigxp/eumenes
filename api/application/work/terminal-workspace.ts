import { realpathSync } from "node:fs";
import { uptime } from "node:os";
import type { SqliteStore } from "../../infrastructure/sqlite";
import { getLogger } from "../../infrastructure/logger";
import {
	readWorkspaceGuard,
	readWorkspaceGuards,
	reserveWorkspaceInTransaction,
	beginWorkspaceReleaseInTransaction,
	finishWorkspaceReleaseInTransaction,
} from "../../domains/kanban";
import {
	latestDirectTerminalActivityInTransaction,
	observeDirectReservation,
	eraseDirectReservation,
	type TerminalWorkspaceIdentity,
	type TerminalWorkspacePort,
	createTerminals,
	terminalHostClient,
} from "../../domains/terminals";
import { ordinaryClaudeWorkspaceRef } from "./claude-code-task-adapter";

export function createApplicationTerminals(
	store: SqliteStore,
	hooks?: { baseUrl: string; publish: () => void; socket?: string },
) {
	const cwd = realpathSync(process.cwd());
	return createTerminals({
		store,
		cwd,
		hookBaseUrl: hooks?.baseUrl,
		host: hooks?.socket ? terminalHostClient(hooks.socket) : undefined,
		onChange: hooks?.publish,
		workspace: createTerminalWorkspacePort({
			store,
			executorId: "claude-code",
			workspaceRef(path) {
				try {
					return realpathSync(path ?? cwd) === cwd
						? ordinaryClaudeWorkspaceRef
						: null;
				} catch {
					return null;
				}
			},
		}),
	});
}

const log = getLogger("terminals");

const owner = (identity: TerminalWorkspaceIdentity) =>
	identity.owner === "direct" ? `direct:${identity.sessionId}` : identity.owner;

/** Run at startup. A direct PTY's ID is local to the backend that created it. */
async function recoverDirectTerminalWorkspace(
	store: SqliteStore,
	workspaceRef: string,
	hostBootedAtMs: number,
) {
	const released = await store.write((tx) => {
		const guard = readWorkspaceGuards(tx, workspaceRef).find(
			(holder) =>
				holder.executorId === "claude-code" &&
				holder.mode === "exclusive" &&
				holder.ownerRef.startsWith("direct:"),
		);
		if (guard?.state !== "held") return;
		const sessionId = guard.ownerRef.slice("direct:".length);
		const observedAt = latestDirectTerminalActivityInTransaction(
			tx,
			sessionId,
			workspaceRef,
		);
		// The OS reboot ended the backend and its in-memory PTY. A server restart
		// on the same OS boot, or missing session evidence, does not prove an exit.
		if (!observedAt || !(Date.parse(observedAt) < hostBootedAtMs)) return;
		if (
			beginWorkspaceReleaseInTransaction(tx, guard) &&
			finishWorkspaceReleaseInTransaction(tx, guard, true)
		) {
			eraseDirectReservation(tx, sessionId, workspaceRef);
			return sessionId;
		}
	});
	if (released)
		log.info("terminals.workspace_recovered", {
			sessionId: released,
			reason: "host_reboot_confirmed",
		});
}

/** Physical cwd registration is host data, not a path the UI or model supplies. */
export function createTerminalWorkspacePort(options: {
	store: SqliteStore;
	executorId: string;
	workspaceRef: (cwd: string | undefined) => string | null;
	hostBootedAtMs?: number;
}): TerminalWorkspacePort {
	function ref(identity: TerminalWorkspaceIdentity) {
		const value = options.workspaceRef(identity.cwd);
		if (!value) throw new Error("terminal_workspace_unregistered");
		return value;
	}
	const acceptsOwner = (owner: string) => owner === "direct";
	const allowed = (identity: TerminalWorkspaceIdentity) =>
		acceptsOwner(identity.owner) &&
		options.store.readSnapshot((tx) => {
			const guards = readWorkspaceGuards(tx, ref(identity));
			const guard = guards[0];
			return (
				guards.length === 1 &&
				!!guard &&
				guard.mode === "exclusive" &&
				guard.state === "held" &&
				guard.ownerRef === owner(identity) &&
				guard.executorId === options.executorId
			);
		});
	return {
		acceptsOwner,
		async recoverDirect(cwd) {
			const workspaceRef = options.workspaceRef(cwd);
			if (!workspaceRef || options.executorId !== "claude-code") return;
			// Leave one second for the host uptime's whole-second precision.
			const hostBootedAtMs =
				options.hostBootedAtMs ?? Date.now() - (uptime() + 1) * 1000;
			await recoverDirectTerminalWorkspace(
				options.store,
				workspaceRef,
				hostBootedAtMs,
			);
		},
		reserveDirect: (identity) =>
			options.store.write((tx) => {
				if (!acceptsOwner(identity.owner))
					throw new Error("terminal_unavailable");
				const workspaceRef = ref(identity);
				const held = readWorkspaceGuard(tx, workspaceRef, {
					ownerRef: owner(identity),
					executorId: options.executorId,
				});
				if (
					!reserveWorkspaceInTransaction(tx, {
						workspaceRef,
						ownerRef: owner(identity),
						executorId: options.executorId,
						epoch: held?.epoch ?? crypto.randomUUID(),
						state: "held",
					})
				)
					throw new Error("terminal_workspace_busy");
				observeDirectReservation(
					tx,
					identity.sessionId,
					workspaceRef,
					new Date().toISOString(),
				);
			}),
		releaseDirect: (identity, isInactive) =>
			options.store.write(
				(tx) => {
					if (identity.owner !== "direct" || !isInactive()) return;
					const workspaceRef = ref(identity);
					const guard = readWorkspaceGuard(tx, workspaceRef, {
						ownerRef: owner(identity),
						executorId: options.executorId,
					});
					if (
						guard?.ownerRef === owner(identity) &&
						guard.executorId === options.executorId &&
						beginWorkspaceReleaseInTransaction(tx, guard) &&
						finishWorkspaceReleaseInTransaction(tx, guard, true)
					)
						eraseDirectReservation(tx, identity.sessionId, workspaceRef);
				},
				{ reserved: true },
			),
		assertLaunch: (identity) => {
			if (!allowed(identity)) throw new Error("terminal_workspace_busy");
		},
		assertInput: async (identity) => {
			if (!allowed(identity)) throw new Error("terminal_workspace_releasing");
		},
		reserveSending: (tx, identity) => {
			if (!acceptsOwner(identity.owner)) return false;
			const workspaceRef = ref(identity);
			const held = readWorkspaceGuard(tx, workspaceRef, {
				ownerRef: owner(identity),
				executorId: options.executorId,
			});
			const reserved = reserveWorkspaceInTransaction(tx, {
				workspaceRef,
				ownerRef: owner(identity),
				executorId: options.executorId,
				epoch: held?.epoch ?? crypto.randomUUID(),
				state: "held",
			});
			if (reserved)
				observeDirectReservation(
					tx,
					identity.sessionId,
					workspaceRef,
					new Date().toISOString(),
				);
			return reserved;
		},
	};
}
