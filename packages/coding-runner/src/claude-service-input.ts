import type { ClaudeEngineInput, runClaudeExecution } from "./claude-engine";
import type {
	ClaudeLease,
	ClaudeObservation,
	ClaudeStart,
} from "./claude-contracts";
import type { hostBoot } from "./claude-host-boot";
import {
	supervisedTools,
	verificationUnavailable,
} from "./claude-supervised-tools";

export type Receipt = {
	engine?: "codex";
	spec: Pick<
		ClaudeStart,
		"id" | "workId" | "readOnly" | "generation" | "supervised" | "projectRun"
	> & { deadline?: number };
	digest: string;
	observation: ClaudeObservation;
	sessionId?: string;
	answers?: Record<string, { digest: string; applied: boolean }>;
	presentations?: Record<string, number>;
	boot?: ReturnType<typeof hostBoot>;
	recovery?: "process_exit" | "host_reboot";
	inputDigest?: string;
	/** The Claude CLI process of the execution, once spawned. */
	processId?: number;
	/** The recovery and stop authority of a private execution, without its code scope. */
	privateLease?: ClaudeLease;
	privateAuthorityDigest?: string;
};

/** Whether no process, and no process group, has this id any more (EPERM: one exists). */
export function processGone(pid: number) {
	for (const target of [pid, -pid]) {
		try {
			process.kill(target, 0);
			return false;
		} catch (error) {
			if ((error as NodeJS.ErrnoException).code !== "ESRCH") return false;
		}
	}
	return true;
}

export function persistedStopProof(
	saved: Receipt,
	boot: ReturnType<typeof hostBoot>,
): Receipt["recovery"] {
	if (
		boot &&
		saved.boot &&
		boot.host === saved.boot.host &&
		boot.boot !== saved.boot.boot
	)
		return "host_reboot";
	if (saved.processId !== undefined)
		return saved.engine !== "codex" && processGone(saved.processId)
			? "process_exit"
			: undefined;
	if (saved.observation.resultSubtype && !saved.observation.eventCount)
		return "process_exit";
	return undefined;
}

export type StopTombstone = {
	stopped: true;
	supervised?: ClaudeStart["supervised"];
	privateAuthorityDigest?: string;
	projectRun?: ClaudeStart["projectRun"];
	privateLease?: ClaudeLease;
};

export type Active = {
	receipt: Receipt;
	controller: AbortController;
	answer?: {
		id: string;
		send(value: string | null): void;
		expires(at: number): void;
	};
	done: Promise<void>;
	toolApprovals: Map<string, (approved: boolean) => void>;
};

export type Prepare = (
	spec: ClaudeStart,
	sessionId?: string,
) => Omit<ClaudeEngineInput, "onSession" | "onEvidence" | "ask">;

export type Engine = typeof runClaudeExecution;

const readTools = new Set(["Read", "Glob", "Grep"]);
export const workTools = new Set([...readTools, "Write", "Edit", "Bash"]);
const verifyTools = new Set([...readTools, "Bash"]);

export function effectiveInput(
	input: ReturnType<Prepare>,
	spec: ClaudeStart,
	workspace: string,
	sessionId?: string,
	priorInputDigest?: string,
): ReturnType<Prepare> {
	const authority = spec.supervised?.authorization;
	const permitted =
		authority?.mode === "verify"
			? verifyTools
			: spec.readOnly
				? readTools
				: workTools;
	if (!authority && input.tools.some((tool) => !permitted.has(tool)))
		throw new Error("claude_tools_out_of_scope");
	if (
		!authority &&
		input.tools.includes("Bash") &&
		(!input.sandbox?.enabled ||
			!input.sandbox.failIfUnavailable ||
			input.sandbox.allowUnsandboxedCommands !== false)
	)
		throw new Error("claude_shell_isolation_required");
	const scope =
		spec.supervised &&
		supervisedTools(
			{ ...spec, supervised: spec.supervised },
			workspace,
			priorInputDigest,
			input.protectedPaths,
		);
	if (authority?.checks.length && !input.tools.includes("Bash")) {
		scope?.cleanup?.();
		throw new Error(verificationUnavailable);
	}
	return {
		...input,
		...(scope
			? {
					supervisedTools: scope,
					tools: input.tools.filter(
						(tool) =>
							permitted.has(tool) &&
							(tool !== "Bash" || !!scope.commands.length),
					),
					deferredQuestions: true,
					// The hook rewrites every approved Bash call to a fail-closed OS wrapper.
					sandbox: undefined,
					projectInstructions: [
						input.projectInstructions,
						"Follow the registered tool scope below. The workspace reference names the registration. Use the physical working directory and the listed absolute paths for tool arguments.",
						"Read within a listed readable directory or open a listed file directly. When only files are listed, use their exact absolute paths instead of searching the checkout root.",
						...(authority?.worksRuntime && input.engine !== "codex"
							? [
									"For Works, open files with Read and edit only the listed source paths. Do not install packages or use Git. After the final edit run BOTH of the exact registered verification commands below, one Bash call per command, and report their results.",
								]
							: []),
						JSON.stringify({
							workspaceRef: authority?.workspaceRef,
							workingDirectory: workspace,
							readablePaths: scope.readablePaths,
							writablePaths: scope.writablePaths,
						}),
						...(input.engine === "codex"
							? []
							: scope.commands.map(
									(command) => `Approved verification Bash command: ${command}`,
								)),
					].join("\n"),
				}
			: {}),
		sessionId,
		instruction: spec.instruction,
		deadline: spec.deadline,
		maxTurns: spec.maxTurns,
	};
}
