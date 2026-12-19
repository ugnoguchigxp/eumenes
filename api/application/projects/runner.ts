import { realpathSync } from "node:fs";
import { dirname, join } from "node:path";
import type { Config } from "../../infrastructure/config";
import { sha256Hex } from "../../infrastructure/digest";
import { ClaudeService } from "../../../packages/coding-runner/src/claude-service";
import {
	createDefaultClaudePrepare,
	resolveClaudeExecutable,
} from "../../../packages/coding-runner/src/claude-policy";
import { runClaudeExecution } from "../../../packages/coding-runner/src/claude-engine";
import {
	createCodexPrepare,
	runCodexExecution,
} from "../../../packages/coding-runner/src/codex-managed-engine";
import {
	claudeObservation,
	claudeStart,
	type ClaudeLease,
} from "../../../packages/coding-runner/src/claude-contracts";
import { claudeInputDigest } from "../../domains/coding";
import { supervisionWorkspace } from "../work/supervision-workspace";
import type { ProjectTaskRef } from "../../domains/development-supervision";
import { ProjectStartRejected, type TaskRuntime } from "./execution";
import { verifiedProjectRunner } from "./runner-verification";

const leaseOf = (task: ProjectTaskRef): ClaudeLease => ({
	ownerRef: `claude-code-work:${task.id}`,
	executorId: "project-supervision",
	epoch: task.executionId,
	slot: "exclusive",
});

const projectInstruction = (
	task: ProjectTaskRef,
	item: Parameters<TaskRuntime["start"]>[2],
	material: Parameters<TaskRuntime["start"]>[3],
	answers: Parameters<TaskRuntime["start"]>[4],
	repair: Parameters<TaskRuntime["start"]>[7],
) => {
	const instruction = JSON.stringify({
		original: material.original.text,
		design: material.version.payload.design,
		task: item.label,
		conditions: material.version.payload.conditions.filter(({ id }) =>
			item.conditions.includes(id),
		),
		answers,
		repair,
	});
	return task.assignee === "codex-cli"
		? `If you cannot finish without a decision, end with one JSON object with question and optional conditionId and options.\n${instruction}`
		: instruction;
};
export function projectRunners(
	config: Pick<Config, "dbPath" | "env">,
	send: (id: string, text: string) => void,
	resolveFolder: (workspace: string, projectId?: string) => string | undefined,
) {
	const dataRoot = realpathSync(dirname(config.dbPath));
	const verified = verifiedProjectRunner(
		join(dataRoot, "project-runner-verification.json"),
	);
	const claudeExecutable = () => resolveClaudeExecutable() ?? undefined;
	const codexExecutable = () =>
		Bun.which(config.env.EUMENES_CODEX_WORK_EXECUTABLE ?? "codex") ?? undefined;
	const registrations = new Map<string, string>();
	const codexWorkspaces = new Set<string>();
	const rootOf = (ref: string, projectId?: string) =>
		registrations.get(ref) ?? resolveFolder(ref, projectId);
	const instances = new Map<string, ClaudeService>();
	const runsByRegistration = new Map<string, ClaudeService>();
	const verification = new Map<string, string>();
	const resolvedScopes = new Map<
		string,
		NonNullable<
			ReturnType<ReturnType<typeof supervisionWorkspace>["resolveScope"]>
		>
	>();
	function register(
		workspace: { workspaceRef: string; root: string },
		allowCodex = false,
	) {
		if (![...registrations.values()].includes(workspace.root))
			registrations.set(workspace.workspaceRef, workspace.root);
		if (allowCodex) codexWorkspaces.add(workspace.workspaceRef);
	}
	function executable(assignee: ProjectTaskRef["assignee"]) {
		return assignee === "claude-code" ? claudeExecutable() : codexExecutable();
	}
	function get(task: ProjectTaskRef) {
		const registration = `${task.assignee}:${task.workspace}`;
		const known = runsByRegistration.get(registration);
		if (known) return known;
		const workspace = rootOf(task.workspace);
		if (!workspace) throw new Error("project_workspace_unavailable");
		const key = `${task.assignee}-${sha256Hex(workspace).slice(0, 16)}`;
		const instance = instances.get(key);
		if (instance) {
			runsByRegistration.set(registration, instance);
			return instance;
		}
		const root = join(dataRoot, "project-managed", key);
		const codex = task.assignee === "codex-cli";
		const base = {
			workspace,
			root,
			executable: executable(task.assignee),
			protectedPaths: [
				dataRoot,
				join(workspace, ".env"),
				join(workspace, ".env.local"),
			],
		};
		const driver = codex
			? createCodexPrepare(base)
			: createDefaultClaudePrepare(base);
		const created = new ClaudeService(
			root,
			workspace,
			driver.prepare,
			codex ? runCodexExecution : runClaudeExecution,
			undefined,
			{
				allowed: () =>
					verified(task.assignee, executable(task.assignee), workspace),
				output: send,
			},
		);
		instances.set(key, created);
		runsByRegistration.set(registration, created);
		return created;
	}
	function readScope(
		task: ProjectTaskRef,
		item: Parameters<TaskRuntime["current"]>[1],
		deadline: number,
	) {
		const workspace = rootOf(task.workspace);
		if (!workspace) return null;
		const host = supervisionWorkspace(
			workspace,
			task.workspace,
			[process.execPath],
			true,
		);
		const registered = host.registration();
		if (!registered) return null;
		const proposal = {
			workspaceRef: task.workspace,
			mode: item.mode,
			targetRevision: registered.targetRevision,
			deadline,
			readablePaths: item.readablePaths,
			writablePaths: item.writablePaths,
			checks: (item.checks ?? []).map((args) => ({
				executable: process.execPath,
				args,
				cwd: workspace,
			})),
		};
		const scope = host.resolveScope(proposal);
		return scope ? { host, scope } : null;
	}
	const runtime: TaskRuntime = {
		available(item, projectId, sourceCommit) {
			const path = rootOf(item.workspaceRef, projectId);
			return (
				!!path &&
				(!sourceCommit ||
					supervisionWorkspace(path, item.workspaceRef).registration()
						?.targetRevision === sourceCommit) &&
				(item.assignee !== "codex-cli" ||
					codexWorkspaces.has(item.workspaceRef) ||
					item.workspaceRef.startsWith("folder:")) &&
				(item.mode !== "verify" || !!item.checks?.length) &&
				(item.checks ?? []).every(
					(args) =>
						args.length > 1 &&
						args[0] === "test" &&
						args
							.slice(1)
							.every(
								(path) =>
									/^\.\/[a-zA-Z0-9_./-]+\.(test|spec)\.[cm]?[jt]sx?$/.test(
										path,
									) && !path.split("/").includes(".."),
							),
				) &&
				verified(item.assignee, executable(item.assignee), path)
			);
		},
		async start(task, run, item, material, answers, edits, authorized, repair) {
			const { scope, baseline, service, basis } = await (async () => {
				if (
					!runtime.available(
						item,
						run.projectId,
						material.version.payload.sourceCommit,
					)
				)
					throw new Error("project_execution_unverified");
				const prepared = readScope(task, item, run.deadline);
				if (!prepared) throw new Error("project_scope_unavailable");
				const { scope, host } = prepared;
				const baseline = await host.captureProject(
					scope,
					AbortSignal.timeout(10_000),
					edits,
				);
				if (!baseline.preserved)
					throw new Error("project_workspace_inputs_changed");
				const basis =
					item.mode === "verify" ? host.verificationFingerprint() : undefined;
				if (item.mode === "verify" && !basis)
					throw new Error("project_verification_input_unavailable");
				return { scope, baseline, service: get(task), basis };
			})().catch((cause) => {
				throw new ProjectStartRejected("project_preflight_rejected", { cause });
			});
			if (!authorized())
				throw new ProjectStartRejected("project_authority_expired");
			const spec = claudeStart.safeParse({
				id: task.executionId,
				workId: task.id,
				generation: 0,
				deadline: run.deadline,
				instruction: projectInstruction(task, item, material, answers, repair),
				readOnly: item.mode === "read",
				maxTurns: 16,
				priorExecutionId: null,
				projectRun: {
					projectId: run.projectId,
					requestId: run.requestId,
					versionId: run.versionId,
					taskId: task.id,
				},
				supervised: {
					lease: leaseOf(task),
					authorization: {
						...scope,
						baselineInputDigest: baseline.inputDigest,
					},
				},
			});
			if (!spec.success)
				throw new ProjectStartRejected("project_instruction_invalid");
			resolvedScopes.set(task.executionId, scope);
			if (basis) verification.set(task.executionId, basis);
			return claudeObservation.parse(
				service.request({ operation: "start", spec: spec.data }),
			);
		},
		async inspect(task, authorized) {
			const service = get(task);
			let observation = claudeObservation
				.nullable()
				.parse(service.request({ operation: "inspect", id: task.executionId }));
			for (const tool of observation?.toolRequests ?? []) {
				if (!authorized()) break;
				service.request({
					operation: "approve_tool",
					id: task.executionId,
					requestId: tool.id,
					lease: leaseOf(task),
				});
			}
			if (observation?.question?.presentation === "waiting" && authorized()) {
				observation = claudeObservation.parse(
					service.request({
						operation: "present",
						id: task.executionId,
						questionId: observation.question.id,
						expiresAt: Math.min(
							Date.now() + 10 * 60_000,
							observation.question.expiresAt,
						),
					}),
				);
			}
			return observation;
		},
		editDigest(task, path) {
			const scope = resolvedScopes.get(task.executionId);
			if (!scope?.writablePaths.includes(path)) return undefined;
			return claudeInputDigest([path]);
		},
		verificationBasis: ({ executionId }) => verification.get(executionId),
		async stop(task, run) {
			return claudeObservation.nullable().parse(
				get(task).request({
					operation: "stop",
					id: task.executionId,
					operationId: task.executionId,
					projectLease: leaseOf(task),
					projectRun: {
						projectId: run.projectId,
						requestId: run.requestId,
						versionId: run.versionId,
						taskId: task.id,
					},
				}),
			);
		},
		async answer(task, id, operationId, answer) {
			get(task).request({
				operation: "reply",
				id: task.executionId,
				operationId,
				questionId: id,
				answer,
			});
		},
		current(task, item, evidence) {
			const prepared = readScope(task, item, Date.now() + 5000);
			const latest = prepared?.scope;
			const scope = resolvedScopes.get(task.executionId) ?? latest;
			if (
				!scope ||
				latest?.targetRevision !== scope.targetRevision ||
				!evidence.inputDigest ||
				evidence.targetRevision !== scope.targetRevision
			)
				return false;
			if (item.mode === "verify") {
				const expected =
					evidence.verificationBasis ?? verification.get(task.executionId);
				if (!expected || prepared?.host.verificationFingerprint() !== expected)
					return false;
			}
			if (evidence.kind === "edit" && evidence.path && evidence.fileDigest)
				return (
					scope.writablePaths.includes(evidence.path) &&
					claudeInputDigest([evidence.path]) === evidence.fileDigest
				);
			return evidence.inputDigest === claudeInputDigest(scope.readablePaths);
		},
	};
	return {
		runtime,
		register,
		verified,
		codexExecutable,
		async close() {
			await Promise.allSettled(
				[...instances.values()].map((instance) => instance.close()),
			);
		},
	};
}
