import type { Database } from "bun:sqlite";
import {
	projectSupervision as ledger,
	projectTaskTerminal,
	type ProjectRunRef,
	type ProjectTaskRef,
} from "../../domains/development-supervision";
import {
	beginWorkspaceReleaseInTransaction,
	finishWorkspaceReleaseInTransaction,
	markWorkspaceUnknownInTransaction,
	recoverWorkspaceReleaseInTransaction,
	reserveWorkspaceInTransaction,
	type WorkspaceGuard,
} from "../../domains/kanban";
import type {
	ExecutionPort,
	ProjectPlan,
	ProjectVersion,
	Projects,
} from "../../domains/projects";
import type { SqliteStore } from "../../infrastructure/sqlite";
import type { ClaudeObservation } from "../../../packages/coding-runner/src/claude-contracts";
import { getLogger } from "../../infrastructure/logger";
import { z } from "zod";

type Item = ProjectPlan["tasks"][number];
type Material = NonNullable<ReturnType<Projects["workflow"]["material"]>>;
export type TaskRuntime = {
	available(item: Item, projectId: string): boolean;
	start(
		task: ProjectTaskRef,
		run: ProjectRunRef,
		item: Item,
		material: Material,
		answers: Array<{ prompt: string; answer: string }>,
	): Promise<ClaudeObservation>;
	inspect(task: ProjectTaskRef): Promise<ClaudeObservation | null>;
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
		evidence: { inputDigest?: string; targetRevision: string },
	): boolean;
};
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
const viewState = {
	queued: "待機中",
	starting: "起動中",
	running: "実行中",
	waiting: "回答待ち",
	unknown: "停止未確認",
	finished: "終了",
	failed: "失敗",
	stopped: "中止",
};
const stoppedQuestion = z.strictObject({
	question: z.string().trim().min(1).max(2000),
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
					options: undefined,
					multiSelect: false,
				}
			: null;
	} catch {
		return null;
	}
}
function verifiedChecks(
	item: Item,
	proofs: Array<{
		kind: string;
		passed?: boolean;
		exitCode?: number;
		check?: { args: string[] };
	}>,
) {
	return (
		!!item.checks?.length &&
		item.checks.every((args) =>
			proofs.some(
				(proof) =>
					proof.kind === "check" &&
					proof.passed &&
					proof.exitCode === 0 &&
					JSON.stringify(proof.check?.args) === JSON.stringify(args),
			),
		)
	);
}

function eligible(
	task: ProjectTaskRef,
	tasks: ProjectTaskRef[],
	plan: ProjectPlan,
) {
	const after = plan.tasks.find((item) => item.id === task.itemId)?.after ?? [];
	return after.every((id) =>
		tasks.some(
			(dependency) =>
				dependency.itemId === id && dependency.state === "finished",
		),
	);
}

function release(db: Database, task: ProjectTaskRef) {
	return beginWorkspaceReleaseInTransaction(db, guardOf(task))
		? finishWorkspaceReleaseInTransaction(db, guardOf(task), true)
		: recoverWorkspaceReleaseInTransaction(db, guardOf(task));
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
			const q =
				observation.question ??
				questionFromResult(
					current,
					observation,
					Math.min(parent.deadline, now() + 10 * 60_000),
				);
			if (
				q &&
				!parent.revoked &&
				material &&
				(flow.questionForExecution(db, current.executionId, q.id) ||
					flow.questionCountInTransaction(db, run.projectId, current.id) < 3)
			) {
				const canonical =
					!q.multiSelect &&
					q.kind !== "permission" &&
					material.version.payload.questionAnswers?.find(
						(answer) =>
							answer.taskId === current.itemId &&
							answer.prompt === q.prompt &&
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
					? verifiedChecks(item, proofs)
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
							passed,
							exitCode,
							check,
						}),
					),
				);
			if (current.questionId)
				flow.closeQuestionInTransaction(db, current.questionId, "closed");
			release(db, current);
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

export function createProjectExecution({
	store,
	projects,
	runtime,
	dropOutput,
	now = Date.now,
}: Options) {
	const workflow = () => projects().workflow;
	const apply = observer({ store, projects, runtime, dropOutput, now });
	let work: Promise<void> | undefined;
	function available(version: ProjectVersion) {
		return version.payload.tasks.every((item) =>
			runtime.available(item, version.projectId),
		);
	}
	const port: ExecutionPort = {
		verifiedInTransaction: (_db, version) => available(version),
		acceptInTransaction(db, { request, version }) {
			if (!available(version)) throw new Error("project_execution_unverified");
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
								status: viewState[task.state],
								observedAt: new Date(task.observed).toISOString(),
							}))
					: [];
			});
		},
		forgetInTransaction: ledger.revoke,
		cancelInTransaction: ledger.cancel,
	};
	async function begin(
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
		const answers = store.read((db) => {
			const predecessors = ledger
				.tasks(db, run.id)
				.filter(
					(candidate) =>
						candidate.state === "finished" &&
						item.after.includes(candidate.itemId),
				);
			return [...predecessors, task].flatMap(({ id }) =>
				workflow().deliveredAnswersInTransaction(db, run.projectId, id),
			);
		});
		const observation = await runtime
			.start(task, run, item, material, answers)
			.catch(() => null);
		await apply(run, task, item, observation);
	}
	async function report(run: ProjectRunRef) {
		await store.write((db) => {
			const current = ledger.byId(db, run.id);
			const tasks = ledger.tasks(db, run.id);
			if (!current || current.settled || !tasks.every(projectTaskTerminal))
				return false;
			const material = workflow().material(db, run);
			if (material && !current.revoked) {
				const plan = material.version.payload;
				const evidence = tasks.filter((t) => {
					const item = plan.tasks.find((entry) => entry.id === t.itemId);
					return (
						t.state === "finished" &&
						item?.mode === "verify" &&
						verifiedChecks(
							item,
							workflow()
								.evidenceInTransaction(db, run.projectId, t.executionId)
								.filter((evidence) => runtime.current(t, item, evidence)),
						)
					);
				});
				const confirmation = new Set(
					evidence.flatMap(
						(t) =>
							plan.tasks.find((item) => item.id === t.itemId)?.conditions ?? [],
					),
				);
				const missing = plan.conditions.filter(
					({ id }) => !confirmation.has(id),
				);
				const complete =
					!missing.length && tasks.every((t) => t.state === "finished");
				const lines = [
					complete
						? "計画の必須条件を検証しました。"
						: "確認が残っている作業があります。",
					...tasks.map(
						(task) =>
							`- ${plan.tasks.find((item) => item.id === task.itemId)?.label ?? task.itemId} · ${viewState[task.state]}`,
					),
					...missing.map((condition) => `- 未確認の条件: ${condition.text}`),
					...workflow()
						.automaticAnswersInTransaction(db, run.projectId, run.requestId)
						.map(
							({ answer, conditionId }) =>
								`- ${conditionId} に基づく回答: ${answer}`,
						),
					"環境への反映は計画とは別の操作です。",
				];
				workflow().finishInTransaction(db, run, {
					complete,
					body: lines.join("\n"),
				});
			}
			ledger.settle(db, run.id);
		});
	}
	async function stepRun(run: ProjectRunRef) {
		const snapshot = store.read((db) => ({
			tasks: ledger.tasks(db, run.id),
			material: workflow().material(db, run),
		}));
		const stopped = run.revoked || run.deadline <= now() || !snapshot.material;
		for (const task of snapshot.tasks) {
			if (projectTaskTerminal(task)) continue;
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
					eligible(task, snapshot.tasks, snapshot.material!.version.payload)
				) {
					await begin(run, task, item, snapshot.material!);
				}
				continue;
			}
			if (!stopped && task.state === "waiting" && task.questionId) {
				const question = store.read((db) =>
					workflow().questionForExecution(
						db,
						task.executionId,
						task.questionId!,
					),
				);
				if (
					question?.delivery === "ready" &&
					question.answer &&
					question.deadline > now()
				) {
					if (task.assignee === "codex-cli") {
						await store.write((db) => {
							const current = ledger.task(db, task.id);
							if (
								!current ||
								current.state !== "waiting" ||
								current.questionId !== question.id ||
								ledger.byId(db, run.id)?.revoked
							)
								return;
							workflow().closeQuestionInTransaction(db, question.id, "sent");
							if (!release(db, current)) return;
							ledger.update(
								db,
								current,
								{ state: "queued", seq: -1, executionId: crypto.randomUUID() },
								now(),
							);
						});
						dropOutput(task.executionId);
						continue;
					}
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
			const observation = await (
				stopped ? runtime.stop(task, run) : runtime.inspect(task)
			).catch(() => null);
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
