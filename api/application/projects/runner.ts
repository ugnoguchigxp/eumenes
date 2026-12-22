import { lstatSync, realpathSync } from "node:fs";
import { dirname, join, relative } from "node:path";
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
import type { ProjectSessionPool } from "./session-pool";
import { projectContinuation } from "./continuation-runtime";
import { preparationBasis } from "./preparation-source";
import { verifiedProjectRunner } from "./runner-verification";
import { directoryBaselineDigest } from "../../domains/projects";
import {
	directoryMatches,
	directoryRevision,
	projectDirectoryPath,
	snapshotProjectDirectory,
} from "./directory";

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
		...(material.version.payload.preparation && {
			plan: material.version.payload.plan,
		}),
		task: item.label,
		conditions: material.version.payload.conditions.filter(({ id }) =>
			item.conditions.includes(id),
		),
		answers,
		repair,
	});
	const approvedTask = [
		"提示済みの計画に対する利用者の了承を記録しました。今回割り当てられた作業を実行してください。",
		"新しい判断や権限が必要な場合は質問してください。",
		instruction,
	].join("\n");
	return task.assignee === "codex-cli"
		? `If you cannot finish without a decision, end with one JSON object with question and optional conditionId and options.\n${approvedTask}`
		: approvedTask;
};

function readScope(
	workspace: string,
	workspaceRef: string,
	item: Parameters<TaskRuntime["current"]>[1],
	deadline: number,
	directoryTarget?: string,
) {
	const host = supervisionWorkspace(
		workspace,
		workspaceRef,
		[process.execPath],
		true,
	);
	const targetRevision = directoryTarget ?? host.registration()?.targetRevision;
	if (!targetRevision) return null;
	const scope = host.resolveScope({
		workspaceRef,
		mode: item.mode,
		targetRevision,
		deadline,
		readablePaths: item.readablePaths,
		writablePaths: item.writablePaths,
		checks: (item.checks ?? []).map((args) => ({
			executable: process.execPath,
			args,
			cwd: workspace,
		})),
	});
	if (
		directoryTarget &&
		scope?.readablePaths.some((path) => {
			const stat = lstatSync(path, { throwIfNoEntry: false });
			return (
				!projectDirectoryPath(relative(workspace, path)) ||
				(stat && (!stat.isFile() || stat.nlink !== 1))
			);
		})
	)
		return null;
	return scope ? { host, scope } : null;
}

function directoryDigest(workspace: string) {
	try {
		return directoryBaselineDigest(snapshotProjectDirectory(workspace));
	} catch {
		return undefined;
	}
}

function captureDirectoryInputs(
	workspace: string,
	readablePaths: string[],
	digest: string,
	baseline: Parameters<TaskRuntime["start"]>[3]["directoryBaseline"],
	edits: Parameters<TaskRuntime["start"]>[5],
	signal: AbortSignal,
) {
	const inputs = claudeInputDigest(readablePaths);
	return inputs &&
		baseline &&
		directoryMatches(workspace, baseline, digest, edits, signal)
		? inputs
		: undefined;
}

function permittedChecks(item: Parameters<TaskRuntime["current"]>[1]) {
	return (
		(item.mode !== "verify" || !!item.checks?.length) &&
		(item.checks ?? []).every(
			(args) =>
				args.length > 1 &&
				args[0] === "test" &&
				args
					.slice(1)
					.every(
						(path) =>
							/^\.\/[a-zA-Z0-9_./-]+\.(test|spec)\.[cm]?[jt]sx?$/.test(path) &&
							!path.split("/").includes(".."),
					),
		)
	);
}

export function projectRunners(
	config: Pick<Config, "dbPath" | "env">,
	send: (id: string, text: string) => void,
	resolveFolder: (workspace: string, projectId?: string) => string | undefined,
	pool?: ProjectSessionPool,
) {
	const dataRoot = realpathSync(dirname(config.dbPath));
	const continuation = pool && projectContinuation(pool, dataRoot);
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

	return {
		runtime: projectTaskRuntime({
			pool,
			continuation,
			rootOf,
			get,
			verified,
			executable,
			codexWorkspaces,
		}),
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

function forgetScopedExecutions(
	ref: string,
	executions: Map<string, string>,
	...records: Map<string, unknown>[]
) {
	for (const [id, value] of executions) {
		if (value !== ref) continue;
		executions.delete(id);
		for (const record of records) record.delete(id);
	}
}

function projectTaskRuntime({
	pool,
	continuation,
	rootOf,
	get,
	verified,
	executable,
	codexWorkspaces,
}: {
	pool?: ProjectSessionPool;
	continuation?: ReturnType<typeof projectContinuation>;
	rootOf(ref: string, projectId?: string): string | undefined;
	get(task: ProjectTaskRef): ClaudeService;
	verified: ReturnType<typeof verifiedProjectRunner>;
	executable(assignee: ProjectTaskRef["assignee"]): string | undefined;
	codexWorkspaces: Set<string>;
}): TaskRuntime {
	const verification = new Map<string, string>();
	const liveRefs = new Map<string, string>();
	const resolvedScopes = new Map<
		string,
		NonNullable<
			ReturnType<ReturnType<typeof supervisionWorkspace>["resolveScope"]>
		>
	>();
	const runtime: TaskRuntime = {
		sessionAvailable: pool?.available,
		closePlan:
			continuation &&
			(async (ref) => {
				const closed = await continuation.close(ref);
				if (closed)
					forgetScopedExecutions(ref, liveRefs, verification, resolvedScopes);
				return closed;
			}),
		available(item, projectId, source) {
			const path = rootOf(item.workspaceRef, projectId);
			if (
				source?.sourceDirectory &&
				(!path || directoryDigest(path) !== source.sourceDirectory)
			)
				throw new Error("project_directory_changed");
			if (source?.preparation) {
				const session = pool?.read(source.preparation.sessionRef);
				return (
					!!path &&
					!!session &&
					session.workspace === path &&
					session.assignee === item.assignee &&
					permittedChecks(item) &&
					!!pool?.available(source.preparation.sessionRef) &&
					((!source.sourceDirectory && !source.sourceCommit) ||
						session.basis ===
							preparationBasis({
								root: path,
								workspaceRef: item.workspaceRef,
								...(source.sourceDirectory && { directory: true }),
							}))
				);
			}
			return (
				!!path &&
				(!source?.sourceCommit ||
					supervisionWorkspace(path, item.workspaceRef).registration()
						?.targetRevision === source.sourceCommit) &&
				(item.assignee !== "codex-cli" ||
					codexWorkspaces.has(item.workspaceRef) ||
					item.workspaceRef.startsWith("folder:")) &&
				permittedChecks(item) &&
				verified(item.assignee, executable(item.assignee), path)
			);
		},
		async start(task, run, item, material, answers, edits, authorized, repair) {
			const ref = material.version.payload.preparation;
			const { scope, inputDigest, service, basis, workspace } =
				await (async () => {
					const { sourceCommit, sourceDirectory } = material.version.payload;
					if (
						!runtime.available(
							item,
							run.projectId,
							ref ? { preparation: ref } : { sourceCommit },
						)
					)
						throw new Error("project_execution_unverified");
					const workspace = rootOf(task.workspace, run.projectId);
					if (!workspace) throw new Error("project_workspace_unavailable");
					if (
						ref &&
						!item.after.length &&
						!repair &&
						!runtime.available(item, run.projectId, material.version.payload)
					)
						throw new Error("project_workspace_inputs_changed");
					if (
						sourceCommit &&
						supervisionWorkspace(workspace, task.workspace).registration()
							?.targetRevision !== sourceCommit
					)
						throw new Error("project_workspace_inputs_changed");
					const prepared = readScope(
						workspace,
						task.workspace,
						item,
						run.deadline,
						sourceDirectory && directoryRevision(sourceDirectory),
					);
					if (!prepared) throw new Error("project_scope_unavailable");
					const { scope, host } = prepared;
					const signal = AbortSignal.timeout(10_000);
					const inputDigest = sourceDirectory
						? captureDirectoryInputs(
								workspace,
								scope.readablePaths,
								sourceDirectory,
								material.directoryBaseline,
								edits,
								signal,
							)
						: await host
								.captureProject(scope, signal, edits)
								.then((baseline) =>
									baseline.preserved ? baseline.inputDigest : undefined,
								);
					if (!inputDigest) throw new Error("project_workspace_inputs_changed");
					const basis =
						item.mode === "verify"
							? sourceDirectory
								? directoryDigest(workspace)
								: host.verificationFingerprint()
							: undefined;
					if (item.mode === "verify" && !basis)
						throw new Error("project_verification_input_unavailable");
					return {
						scope,
						inputDigest,
						service: ref ? undefined : get(task),
						basis,
						workspace,
					};
				})().catch((cause) => {
					throw new ProjectStartRejected("project_preflight_rejected", {
						cause,
					});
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
						baselineInputDigest: inputDigest,
					},
				},
			});
			if (!spec.success)
				throw new ProjectStartRejected("project_instruction_invalid");
			resolvedScopes.set(task.executionId, scope);
			if (basis) verification.set(task.executionId, basis);
			if (ref && continuation && spec.data.supervised) {
				liveRefs.set(task.executionId, ref.sessionRef);
				return continuation.start(
					{ ...spec.data, supervised: spec.data.supervised },
					ref,
					workspace,
					authorized,
				);
			}
			if (!service)
				throw new ProjectStartRejected("project_session_unavailable");
			return claudeObservation.parse(
				service.request({ operation: "start", spec: spec.data }),
			);
		},
		async inspect(task, authorized) {
			const current = continuation?.inspect(task.executionId);
			if (current) return current;
			const service = get(task);
			let observation = claudeObservation
				.nullable()
				.parse(service.request({ operation: "inspect", id: task.executionId }));
			for (const tool of observation?.toolRequests ?? []) {
				if (!authorized(tool)) break;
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
			const current = continuation?.inspect(task.executionId);
			if (current) {
				const session = liveRefs.get(task.executionId);
				if (session) return continuation!.stop(task.executionId, session);
			}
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
			const workspace = rootOf(task.workspace);
			const directory = evidence.targetRevision.startsWith("directory:");
			const prepared = workspace
				? readScope(
						workspace,
						task.workspace,
						item,
						Date.now() + 5000,
						directory ? evidence.targetRevision : undefined,
					)
				: null;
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
				const observed =
					directory && workspace
						? directoryDigest(workspace)
						: prepared?.host.verificationFingerprint();
				if (!expected || observed !== expected) return false;
			}
			if (evidence.kind === "edit" && evidence.path && evidence.fileDigest)
				return (
					scope.writablePaths.includes(evidence.path) &&
					claudeInputDigest([evidence.path]) === evidence.fileDigest
				);
			return evidence.inputDigest === claudeInputDigest(scope.readablePaths);
		},
	};
	return runtime;
}
