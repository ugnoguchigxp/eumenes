import { supervisedTools } from "../../../packages/coding-runner/src/claude-supervised-tools";
import type { ClaudeStart } from "../../../packages/coding-runner/src/claude-contracts";
import type { ProjectPlan } from "../../domains/projects";
import { sha256Hex } from "../../infrastructure/digest";
import { projectWorkingFiles, type TurnEvidence } from "./session-files";
import { abortable, startSessionProcess } from "./session-process";
import type { ProjectSessionPool } from "./session-pool";
import type { TaskObservation } from "./execution";

type Start = ClaudeStart & {
	supervised: NonNullable<ClaudeStart["supervised"]>;
};
type Reference = NonNullable<ProjectPlan["preparation"]>;
const stopped = (id: string, stop: boolean): TaskObservation => ({
	executionId: id,
	seq: 2,
	state: stop ? "stopped" : "unknown",
	managedExecutionStopped: stop,
});

async function verify(
	scope: ReturnType<typeof supervisedTools>,
	workspace: string,
	authorized: () => boolean,
	signal: AbortSignal,
) {
	const evidence: TurnEvidence[] = [];
	for (const entry of scope.registeredChecks()) {
		signal.throwIfAborted();
		if (!authorized() || typeof entry.input.command !== "string") break;
		const worker = startSessionProcess(
			"/bin/sh",
			["-c", entry.input.command],
			workspace,
			{
				PATH: "/usr/bin:/bin",
			},
		);
		const exit = new Promise<boolean>((resolve) => {
			worker.child.once("exit", (_code, processSignal) =>
				resolve(!processSignal),
			);
			worker.child.once("error", () => resolve(false));
		});
		try {
			const normal = await abortable(exit, signal);
			if (!(await worker.close()))
				throw new Error("project_check_stop_unknown");
			if (!normal || !authorized()) break;
			const fact = scope.toolEvidence(entry, {}, true);
			if (fact) evidence.push(fact);
		} catch {
			if (!(await worker.close(false)))
				throw new Error("project_check_stop_unknown");
			throw new Error("project_check_interrupted");
		}
	}
	return evidence;
}

export function projectContinuation(
	pool: ProjectSessionPool,
	dataRoot: string,
) {
	const attempts = new Map<
		string,
		{
			ref: string;
			input: string;
			control: AbortController;
			observation: TaskObservation;
			result: Promise<void>;
		}
	>();
	function start(
		spec: Start,
		ref: Reference,
		workspace: string,
		authorized: () => boolean,
	) {
		const input = sha256Hex(JSON.stringify(spec));
		const previous = attempts.get(spec.id);
		if (previous) {
			if (previous.input !== input || previous.ref !== ref.sessionRef)
				throw new Error("project_execution_conflict");
			return previous.observation;
		}
		const scope = supervisedTools(spec, workspace, undefined, [dataRoot]);
		const control = new AbortController();
		const timeout = AbortSignal.timeout(
			Math.max(1, spec.deadline - Date.now()),
		);
		const signal = AbortSignal.any([control.signal, timeout]);
		const allowed = () =>
			!signal.aborted && authorized() && pool.available(ref.sessionRef);
		const current = {
			ref: ref.sessionRef,
			input,
			control,
			observation: {
				executionId: spec.id,
				seq: 0,
				state: "running",
				managedExecutionStopped: false,
			} as TaskObservation,
			result: Promise.resolve(),
		};
		attempts.set(spec.id, current);
		current.result = (async () => {
			try {
				if (
					!allowed() ||
					!(await pool.reserve(ref.sessionRef, spec.id, input)) ||
					!allowed()
				)
					throw new Error("project_authority_expired");
				const observed: TurnEvidence[] = [];
				let turn: { sessionId: string; turnId: string } | undefined;
				let summary: string | undefined;
				if (spec.supervised.authorization.mode === "verify") {
					observed.push(...(await verify(scope, workspace, allowed, signal)));
				} else {
					const gate = projectWorkingFiles(workspace, scope, allowed, (fact) =>
						observed.push(fact),
					);
					const prompt = [
						spec.instruction,
						ref.assignee === "codex-cli"
							? "Use the listed relative paths with read_source, edit_source and write_source."
							: "Use Read, Edit and Write with an absolute file path from the lists below.",
						JSON.stringify({
							readable: scope.readablePaths.map((p) =>
								ref.assignee === "codex-cli"
									? p.slice(workspace.length + 1)
									: p,
							),
							writable: scope.writablePaths.map((p) =>
								ref.assignee === "codex-cli"
									? p.slice(workspace.length + 1)
									: p,
							),
						}),
						"Return a concise summary. If a product decision is needed, return a JSON object with question and optional conditionId and options. Do not run checks. The host runs approved checks and reports their results.",
					].join("\n");
					const receipt = await pool.turn(
						ref.sessionRef,
						prompt,
						gate.tools,
						signal,
					);
					if (gate.pending()) throw new Error("project_tools_in_flight");
					turn = { sessionId: receipt.sessionId, turnId: receipt.turnId };
					summary = receipt.text.slice(0, 4000);
				}
				if (!allowed()) throw new Error("project_authority_expired");
				current.observation = {
					executionId: spec.id,
					seq: 1,
					state: "finished",
					managedExecutionStopped: false,
					turnEnded: true,
					summary,
					sessionTurn: {
						ref: ref.sessionRef,
						turnId: turn?.turnId ?? spec.id,
						input,
					},
					structuredEvidence: observed.map((fact, index) => ({
						...fact,
						ref: spec.id + "-" + index,
						executionId: spec.id,
					})),
				};
			} catch (error) {
				const processStopped = await pool
					.close(ref.sessionRef)
					.catch(() => false);
				const uncertain =
					error instanceof Error &&
					error.message === "project_check_stop_unknown";
				current.observation = {
					...stopped(spec.id, processStopped && !uncertain),
					...(processStopped &&
						!uncertain &&
						!signal.aborted && { state: "failed" as const }),
				};
			} finally {
				scope.cleanup?.();
			}
		})();
		return current.observation;
	}
	return {
		start,
		inspect(execution: string) {
			return attempts.get(execution)?.observation ?? null;
		},
		async stop(execution: string, ref: string) {
			const task = attempts.get(execution);
			task?.control.abort();
			await task?.result;
			const closed = await pool.close(ref);
			return stopped(
				execution,
				closed && task?.observation.state !== "unknown",
			);
		},
		async close(ref: string) {
			const closed = await pool.close(ref);
			if (closed)
				for (const [id, entry] of attempts) {
					if (entry.ref === ref) attempts.delete(id);
				}
			return closed;
		},
	};
}
