import { workspaceChanges } from "./workspace-changes";
import type { Database } from "bun:sqlite";
import {
	projectSupervision as ledger,
	projectDependencies,
	projectVerifiedChecks,
	projectTaskStatus,
	projectTaskEligible,
	projectTaskTerminal,
	type ProjectRunRef,
	type ProjectTaskRef,
} from "../../domains/development-supervision";
import {
	beginWorkspaceReleaseInTransaction,
	finishWorkspaceReleaseInTransaction,
	markWorkspaceUnknownInTransaction,
	readWorkspaceGuards,
	recoverWorkspaceReleaseInTransaction,
	reserveWorkspaceInTransaction,
	type WorkspaceGuard,
} from "../../domains/kanban";
import type {
	ExecutionPort,
	DirectoryBaseline,
	ProjectPlan,
	ProjectVersion,
	Projects,
} from "../../domains/projects";
import type { SqliteStore } from "../../infrastructure/sqlite";
import type { ClaudeObservation } from "../../../packages/coding-runner/src/claude-contracts";
import { getLogger } from "../../infrastructure/logger";
import { z } from "zod";
import { projectReporter } from "./execution-report";

type Item = ProjectPlan["tasks"][number];
type Material = NonNullable<ReturnType<Projects["workflow"]["material"]>> & {
	directoryBaseline?: DirectoryBaseline;
};
type Handoff = { path: string; digest: string; targetRevision: string };
type RepairFinding = {
	ref: string;
	check: string[];
	exitCode: number;
};
export type TaskRuntime = {
	available(
		item: Item,
		projectId: string,
		source?: Pick<ProjectPlan, "sourceCommit" | "sourceDirectory">,
	): boolean;
	start(
		task: ProjectTaskRef,
		run: ProjectRunRef,
		item: Item,
		material: Material,
		answers: Array<{ prompt: string; answer: string }>,
		edits: Handoff[],
		authorized: () => boolean,
		repair?: RepairFinding,
	): Promise<ClaudeObservation>;
	inspect(
		task: ProjectTaskRef,
		authorized: () => boolean,
	): Promise<ClaudeObservation | null>;
	editDigest?(task: ProjectTaskRef, path: string): string | undefined;
	verificationBasis?(task: ProjectTaskRef): string | undefined;
	stop(
		task: ProjectTaskRef,
		run: ProjectRunRef,
	): Promise<ClaudeObservation | null>;
	answer(
		task: ProjectTaskRef,
		id: string,
		operation: string,
		answer: string,
		deadline: number,
	): Promise<void>;
	current(
		task: ProjectTaskRef,
		item: Item,
		evidence: {
			inputDigest?: string;
			targetRevision: string;
			verificationBasis?: string;
			kind?: string;
			path?: string;
			fileDigest?: string;
		},
	): boolean;
};
export class ProjectStartRejected extends Error {}
type Options = {
	store: SqliteStore;
	projects(): Projects;
	runtime: TaskRuntime;
	dropOutput(id: string): void;
	now?: () => number;
};
const log = getLogger("project-supervision");
const guardOf = (t: ProjectTaskRef): WorkspaceGuard => ({
	workspaceRef: t.workspace,
	ownerRef: `claude-code-work:${t.id}`,
	executorId: "project-supervision",
	epoch: t.executionId,
	state: "held",
	mode: "exclusive",
});
const stoppedQuestion = z.strictObject({
	question: z.string().trim().min(1).max(2000),
	conditionId: z.string().min(1).max(80).optional(),
	options: z.array(z.string().min(1).max(200)).max(16).optional(),
});
function questionFromResult(
	task: ProjectTaskRef,
	observed: ClaudeObservation,
	until: number,
) {
	if (
		task.assignee !== "codex-cli" ||
		observed.state !== "finished" ||
		!observed.managedExecutionStopped ||
		!observed.summary ||
		observed.structuredEvidence?.some(
			({ kind }) => kind === "edit" || kind === "edit_conflict",
		)
	)
		return null;
	try {
		const parsed = stoppedQuestion.safeParse(JSON.parse(observed.summary));
		return parsed.success
			? {
					id: task.executionId,
					prompt: parsed.data.question,
					expiresAt: until,
					kind: "question" as const,
					options: parsed.data.options,
					conditionId: parsed.data.conditionId,
					multiSelect: false,
				}
			: null;
	} catch {
		return null;
	}
}
function release(db: Database, task: ProjectTaskRef) {
	const guard = guardOf(task);
	const holder = readWorkspaceGuards(db, guard.workspaceRef).find(
		(entry) =>
			entry.ownerRef === guard.ownerRef &&
			entry.executorId === guard.executorId &&
			entry.epoch === guard.epoch,
	);
	if (!holder) return true;
	if (holder.state === "unknown")
		return recoverWorkspaceReleaseInTransaction(db, guard);
	if (holder.state === "held" && !beginWorkspaceReleaseInTransaction(db, guard))
		return false;
	return finishWorkspaceReleaseInTransaction(db, guard, true);
}
function observer({
	store,
	projects,
	runtime,
	dropOutput,
	now = Date.now,
}: Options) {
	const workflow = () => projects().workflow;
	return async function apply(
		run: ProjectRunRef,
		task: ProjectTaskRef,
		item: Item | undefined,
		observation: ClaudeObservation | null,
	) {
		const closed = await store.write((db) => {
			const current = ledger.task(db, task.id);
			const parent = ledger.byId(db, run.id);
			if (
				!current ||
				!parent ||
				current.executionId !== task.executionId ||
				projectTaskTerminal(current)
			)
				return false;
			if (!observation || observation.state === "unknown") {
				markWorkspaceUnknownInTransaction(db, guardOf(current));
				ledger.update(db, current, { state: "unknown" }, now());
				return false;
			}
			if (
				observation.executionId !== task.executionId ||
				observation.seq < current.seq
			)
				return false;
			const flow = workflow();
			const material = flow.material(db, run);
			const codexQuestion = questionFromResult(
				current,
				observation,
				Math.min(parent.deadline, now() + 10 * 60_000),
			);
			const q = observation.question ?? codexQuestion;
			if (
				q &&
				!parent.revoked &&
				material &&
				(flow.questionForExecution(db, current.executionId, q.id) ||
					flow.questionCountInTransaction(db, run.projectId, current.id) < 3)
			) {
				const canonical =
					!q.multiSelect &&
					q.kind === "question" &&
					material.version.payload.questionAnswers?.find(
						(answer) =>
							answer.taskId === current.itemId &&
							answer.prompt === q.prompt &&
							(!codexQuestion ||
								answer.conditionId === codexQuestion.conditionId) &&
							JSON.stringify(answer.options) === JSON.stringify(q.options),
					);
				flow.questionInTransaction(db, {
					id: q.id,
					executionId: current.executionId,
					projectId: parent.projectId,
					requestId: parent.requestId,
					taskId: current.id,
					prompt: q.prompt,
					kind: q.kind,
					options: q.options,
					deadline: q.expiresAt,
					createdAt: new Date(now()).toISOString(),
					...(canonical
						? {
								automatic: {
									answer: canonical.value,
									conditionId: canonical.conditionId,
								},
							}
						: {}),
				});
				if (observation.managedExecutionStopped) {
					ledger.update(
						db,
						current,
						{ state: "waiting", seq: observation.seq, questionId: q.id },
						now(),
					);
					return false;
				}
			}
			if (!observation.managedExecutionStopped) {
				if (observation.seq !== current.seq)
					ledger.update(
						db,
						current,
						{
							state: observation.question ? "waiting" : "running",
							seq: observation.seq,
							questionId: observation.question?.id,
						},
						now(),
					);
				return false;
			}
			const proofs = (observation.structuredEvidence ?? []).filter(
				(evidence) =>
					item &&
					evidence.executionId === current.executionId &&
					runtime.current(current, item, evidence),
			);
			const passed =
				observation.state === "finished" &&
				item &&
				(item.mode === "verify"
					? projectVerifiedChecks(item, proofs)
					: proofs.some(
							(proof) =>
								proof.kind === (item.mode === "edit" ? "edit" : "read"),
						));
			if (!parent.revoked && flow.material(db, run))
				flow.recordEvidenceInTransaction(
					db,
					run.projectId,
					current.executionId,
					proofs.map(
						({
							ref,
							kind,
							targetRevision,
							inputDigest,
							fileDigest,
							path,
							passed,
							exitCode,
							check,
						}) => ({
							ref,
							kind,
							targetRevision,
							inputDigest,
							path,
							editDigest:
								kind === "edit" && path
									? (fileDigest ?? runtime.editDigest?.(current, path))
									: undefined,
							verificationBasis:
								kind === "check"
									? runtime.verificationBasis?.(current)
									: undefined,
							passed,
							exitCode,
							check,
						}),
					),
					run.requestId,
				);
			if (!release(db, current)) return false;
			if (current.questionId)
				flow.closeQuestionInTransaction(db, current.questionId, "closed");
			ledger.update(
				db,
				current,
				{
					state:
						parent.revoked || observation.state === "stopped"
							? "stopped"
							: passed
								? "finished"
								: "failed",
					seq: observation.seq,
				},
				now(),
			);
			return true;
		});
		if (closed) dropOutput(task.executionId);
	};
}

function projectStarter(
	{ store, projects, runtime, now = Date.now }: Options,
	apply: ReturnType<typeof observer>,
	authorized: (run: ProjectRunRef, task: ProjectTaskRef) => boolean,
) {
	const workflow = () => projects().workflow;
	return async function begin(
		run: ProjectRunRef,
		task: ProjectTaskRef,
		item: Item,
		material: Material,
	) {
		const claimed = await store.write((db) => {
			const parent = ledger.byId(db, run.id);
			const current = ledger.task(db, task.id);
			if (
				!parent ||
				parent.revoked ||
				!current ||
				current.state !== "queued" ||
				!workflow().material(db, run)
			)
				return false;
			if (!reserveWorkspaceInTransaction(db, guardOf(task))) return false;
			return ledger.update(db, current, { state: "starting" }, now());
		});
		if (!claimed) return;
		const { answers, edits, repair, deadline, directoryBaseline } = store.read(
			(db) => {
				const dependencies = projectDependencies(
					item,
					material.version.payload.tasks,
				);
				const finished = ledger
					.tasks(db, run.id)
					.filter((candidate) => candidate.state === "finished");
				const predecessors = finished.filter((candidate) =>
					dependencies.has(candidate.itemId),
				);
				const directory = !!material.version.payload.sourceDirectory;
				const edits = new Map<string, Handoff>();
				const priorRequest =
					!directory &&
					workflow().earlierCompletedRequest(db, material.request);
				const completed = priorRequest
					? ledger.completedWorkspaceTasks(
							db,
							run.projectId,
							priorRequest,
							task.workspace,
						)
					: [];
				for (const prior of [
					...completed,
					...(directory ? finished : predecessors).filter(
						({ workspace }) => workspace === task.workspace,
					),
				].sort((a, b) => a.observed - b.observed))
					for (const proof of workflow().evidenceInTransaction(
						db,
						run.projectId,
						prior.executionId,
					))
						if (proof.kind === "edit" && proof.path && proof.editDigest)
							edits.set(proof.path, {
								path: proof.path,
								digest: proof.editDigest,
								targetRevision: proof.targetRevision,
							});
				const repair = workflow().repairForExecution(
					db,
					run.projectId,
					task.executionId,
				);
				const repairing = repair && item.mode === "edit";
				if (repairing)
					for (const proof of workflow().evidenceInTransaction(
						db,
						run.projectId,
						repair.priorEditExecutionId,
					))
						if (proof.kind === "edit" && proof.path && proof.editDigest)
							edits.set(proof.path, {
								path: proof.path,
								digest: proof.editDigest,
								targetRevision: proof.targetRevision,
							});
				const finding = repairing
					? workflow()
							.evidenceInTransaction(db, run.projectId, repair.checkExecutionId)
							.find(({ ref }) => ref === repair.checkRef)
					: undefined;
				return {
					answers: [...predecessors, task].flatMap(({ id }) =>
						workflow().deliveredAnswersInTransaction(db, run.projectId, id),
					),
					edits: [...edits.values()],
					directoryBaseline: directory
						? workflow().directoryBaseline(
								db,
								run.projectId,
								material.version.id,
							)
						: undefined,
					deadline: Math.min(run.deadline, repair?.expiresAt ?? Infinity),
					repair:
						finding?.check && typeof finding.exitCode === "number"
							? {
									ref: finding.ref,
									check: finding.check.args,
									exitCode: finding.exitCode,
								}
							: undefined,
				};
			},
		);
		let observation: ClaudeObservation | null = null;
		try {
			observation = await runtime.start(
				task,
				{ ...run, deadline },
				item,
				{ ...material, directoryBaseline },
				answers,
				edits,
				() => authorized(run, task),
				repair,
			);
		} catch (error) {
			if (error instanceof ProjectStartRejected) {
				await store.write((db) => {
					const current = ledger.task(db, task.id);
					if (
						current?.state === "starting" &&
						current.executionId === task.executionId &&
						release(db, current)
					)
						ledger.update(db, current, { state: "failed" }, now());
				});
				return;
			}
		}
		await apply(run, task, item, observation);
	};
}

export function createProjectExecution({
	store,
	projects,
	runtime,
	dropOutput,
	now = Date.now,
}: Options) {
	const workflow = () => projects().workflow;
	const apply = observer({ store, projects, runtime, dropOutput, now });
	const report = projectReporter({ store, projects, runtime, now });
	const begin = projectStarter(
		{ store, projects, runtime, dropOutput, now },
		apply,
		authorized,
	);
	let work: Promise<void> | undefined;
	function authorized(run: ProjectRunRef, task: ProjectTaskRef) {
		return store.read((db) => {
			const parent = ledger.byId(db, run.id);
			const current = ledger.task(db, task.id);
			const guard = guardOf(task);
			return (
				!!parent &&
				!parent.revoked &&
				parent.deadline > now() &&
				(workflow().repairForExecution(db, run.projectId, task.executionId)
					?.expiresAt ?? Infinity) > now() &&
				!!workflow().material(db, parent) &&
				!!current &&
				!projectTaskTerminal(current) &&
				current.executionId === task.executionId &&
				readWorkspaceGuards(db, guard.workspaceRef).some(
					(entry) =>
						entry.state === "held" &&
						entry.ownerRef === guard.ownerRef &&
						entry.executorId === guard.executorId &&
						entry.epoch === guard.epoch,
				)
			);
		});
	}
	function available(version: ProjectVersion) {
		const { tasks, sourceCommit, sourceDirectory } = version.payload;
		const checked = new Set<string>();
		return tasks.every((item) => {
			const verified = runtime.available(item, version.projectId, {
				sourceCommit,
				sourceDirectory: checked.has(item.workspaceRef)
					? undefined
					: sourceDirectory,
			});
			checked.add(item.workspaceRef);
			return verified;
		});
	}
	const port: ExecutionPort = {
		verifiedInTransaction: (_db, version) => available(version),
		acceptInTransaction(db, { request, version }) {
			return ledger.accept(
				db,
				{
					projectId: request.projectId,
					requestId: request.id,
					versionId: version.id,
					deadline: now() + 30 * 60_000,
					tasks: version.payload.tasks,
				},
				now(),
			);
		},
		activeInTransaction(db, projectId) {
			return ledger.open(db, projectId).flatMap((run) => {
				const data = workflow().material(db, run);
				return data
					? ledger
							.tasks(db, run.id)
							.filter((task) => !projectTaskTerminal(task))
							.map((task) => ({
								projectId,
								workspaceRef: task.workspace,
								requestId: run.requestId,
								taskId: task.id,
								executionId: task.state === "queued" ? null : task.executionId,
								label:
									data.version.payload.tasks.find(
										(item) => item.id === task.itemId,
									)?.label ?? task.itemId,
								projectTitle: data.original.text.slice(0, 60),
								assignee: task.assignee,
								status: projectTaskStatus[task.state],
								observedAt: new Date(task.observed).toISOString(),
							}))
					: [];
			});
		},
		changesInTransaction: (db, id, workspace) =>
			workspaceChanges(workflow, db, id, workspace),
		forgetInTransaction: ledger.revoke,
		workspaceBusyInTransaction: ledger.workspaceBusy,
		executionsForRequestInTransaction: ledger.executionsForRequest,
		cancelInTransaction: ledger.cancel,
	};
	async function stepRun(run: ProjectRunRef) {
		const snapshot = store.read((db) => ({
			tasks: ledger.tasks(db, run.id),
			material: workflow().material(db, run),
		}));
		for (const task of snapshot.tasks) {
			if (projectTaskTerminal(task)) continue;
			const repair = store.read((db) =>
				workflow().repairForExecution(db, run.projectId, task.executionId),
			);
			const stopped =
				run.revoked ||
				run.deadline <= now() ||
				!snapshot.material ||
				(repair?.expiresAt ?? Infinity) <= now();
			const item = snapshot.material?.version.payload.tasks.find(
				(item) => item.id === task.itemId,
			);
			if (task.state === "queued") {
				if (
					stopped ||
					!item ||
					item.after.some((ref) =>
						snapshot.tasks.some(
							(prior) =>
								prior.itemId === ref &&
								projectTaskTerminal(prior) &&
								prior.state !== "finished",
						),
					)
				) {
					await store.write((db) =>
						ledger.update(db, task, { state: "stopped" }, now()),
					);
				} else if (
					projectTaskEligible(
						task,
						snapshot.tasks,
						snapshot.material!.version.payload,
					)
				) {
					await begin(run, task, item, snapshot.material!);
				}
				continue;
			}
			if (task.state === "waiting" && task.questionId) {
				const question = store.read((db) =>
					workflow().questionForExecution(
						db,
						task.executionId,
						task.questionId!,
					),
				);
				if (task.assignee === "codex-cli") {
					// This question was recorded only after the runner confirmed its stop.
					// The durable row owns the wait, including after the runner evicts its output.
					const advanced = await store.write((db) => {
						const current = ledger.task(db, task.id);
						const parent = ledger.byId(db, run.id);
						if (
							!parent ||
							!current ||
							current.state !== "waiting" ||
							current.executionId !== task.executionId ||
							current.questionId !== task.questionId
						)
							return false;
						const flow = workflow();
						const saved = flow.questionForExecution(
							db,
							current.executionId,
							current.questionId!,
						);
						const cancelled =
							stopped ||
							parent.revoked ||
							parent.deadline <= now() ||
							!flow.material(db, parent);
						const ready =
							!cancelled &&
							saved?.delivery === "ready" &&
							!!saved.answer &&
							saved.deadline > now();
						if (!ready && !cancelled && saved && saved.deadline > now())
							return false;
						if (!release(db, current)) return false;
						const nextExecution = ready ? crypto.randomUUID() : undefined;
						if (
							!ledger.update(
								db,
								current,
								ready
									? { state: "queued", seq: -1, executionId: nextExecution }
									: { state: cancelled ? "stopped" : "failed" },
								now(),
							)
						)
							throw new Error("project_question_transition_conflict");
						if (repair && nextExecution)
							flow.linkRepairExecution(
								db,
								parent.projectId,
								repair.editExecutionId,
								nextExecution,
							);
						flow.closeQuestionInTransaction(
							db,
							current.questionId!,
							ready ? "sent" : "closed",
						);
						return true;
					});
					if (advanced) dropOutput(task.executionId);
					continue;
				}
				if (
					!stopped &&
					question?.delivery === "ready" &&
					question.answer &&
					question.deadline > now()
				) {
					await runtime
						.answer(
							task,
							question.id,
							question.replyId ?? question.id,
							question.answer,
							question.deadline,
						)
						.then(
							() =>
								store.write((db) =>
									workflow().closeQuestionInTransaction(
										db,
										question.id,
										"sent",
									),
								),
							() => {},
						);
				}
			}
			const observation = await (async () => {
				if (stopped) return runtime.stop(task, run);
				const read = await runtime.inspect(task, () => authorized(run, task));
				return read ?? runtime.stop(task, run);
			})().catch(() => null);
			await apply(run, task, item, observation);
		}
		await report(run);
	}
	function step() {
		work ??= (async () => {
			for (const run of store.read((db) => ledger.open(db))) await stepRun(run);
		})().finally(() => {
			work = undefined;
		});
		return work;
	}
	let timer: ReturnType<typeof setInterval> | undefined;
	function wake() {
		void step().catch(() =>
			log.warn("project.supervision_failed", { reason: "operation_failed" }),
		);
	}
	return {
		port,
		mayPublish(executionId: string) {
			return store.read((db) => {
				const task = ledger.taskByExecution(db, executionId);
				if (!task || projectTaskTerminal(task)) return false;
				const run = ledger.byId(db, task.runId);
				return !!run && !run.revoked && run.deadline > now();
			});
		},
		step,
		wake,
		start() {
			timer ??= setInterval(wake, 800);
			timer.unref();
			wake();
		},
		async close() {
			clearInterval(timer);
			await work;
		},
	};
}
