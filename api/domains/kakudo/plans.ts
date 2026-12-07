import type { Database } from "bun:sqlite";
import { z } from "zod";
import type { SqliteStore } from "../../infrastructure/sqlite";
import { kakudoTestPlanInput, type TestPlanInput } from "../capabilities";
import type { QueueService } from "../queue";
import {
	executionControl,
	isStandardExecutionSource,
	type ExecutionResult,
	type ExecutionView,
	type TaskLifecyclePort,
} from "../tool-runtime";
import type { KakudoPort } from "./contracts";
import { activeRows, finish, rowOf, type Row } from "./repository";
import { presentPlanResult, terminalResult } from "./report";
import { createPlanPublication, type PlanArtifacts } from "./publication";
import { registerTestPlanJob, TEST_PLAN_JOB } from "./jobs";
export type { PlanArtifacts } from "./publication";

const RUN_MS = 600_000;
const PROJECT_TOKEN_CHARACTER = String.raw`[\p{Script=Latin}\p{N}\p{M}_-]`;
type Start = Parameters<TaskLifecyclePort["startInTransaction"]>[1];

export function createKakudoPlans(deps: {
	store: SqliteStore;
	queue: QueueService;
	client?: KakudoPort;
	artifacts?: PlanArtifacts;
	authorizeStart(db: Database, start: Start): boolean;
	answerText(
		db: Database,
		conversationId: string,
		messageId: string,
	): string | undefined;
	now?: () => number;
}) {
	const { store, queue, client, artifacts } = deps;
	const now = deps.now ?? Date.now;
	const projects = client?.projects ?? [];
	const projectMentions = projects.map(({ id, name }) => {
		const labels = [id, name.normalize("NFKC")].map((label) =>
			RegExp.escape(label),
		);
		return {
			id,
			pattern: new RegExp(
				`(?<!${PROJECT_TOKEN_CHARACTER})(?:${labels.join("|")})(?!${PROJECT_TOKEN_CHARACTER})`,
				"u",
			),
		};
	});
	function mentionedProjectId(text: string) {
		const normalized = text.normalize("NFKC").trim();
		// An exact ID is also an answer when display names are shared.
		const exact = projects.find(({ id }) => id === normalized);
		if (exact) return exact.id;
		const matches = projectMentions.filter(({ pattern }) =>
			pattern.test(normalized),
		);
		return matches.length === 1 ? matches[0]?.id : undefined;
	}

	const intakeSchema = kakudoTestPlanInput.extend({
		projectId: kakudoTestPlanInput.shape.projectId.describe(
			`登録先は ${JSON.stringify(projects)}。今回の利用者発言が作業ツリーのIDか表示名を対象として明示し、一意に指定している場合に対応するIDを渡す。対象が不明なら省略する。登録先が一件なら担当が選び、複数なら受付後に候補を示して利用者に尋ねる。`,
		),
		budgetSeconds: kakudoTestPlanInput.shape.budgetSeconds.describe(
			"実行するテストの時間予算を秒に換算する。10分なら600。",
		),
	});
	const pendingAborts = new Set<string>();
	const pendingErasure = new Map<string, Row>();
	let closed = false;

	const publication = createPlanPublication({ store, artifacts, now });
	const stopCommits = store.onCommit(() => {
		if (pendingAborts.size) {
			queue.flushCancellations([...pendingAborts]);
			pendingAborts.clear();
		}
		for (const row of pendingErasure.values())
			if (!store.read((db) => rowOf(db, row.id))) publication.deleteFiles(row);
		pendingErasure.clear();
	});
	registerTestPlanJob({
		queue,
		client,
		now,
		afterCommit: publication.schedule,
	});

	function enqueue(
		db: Database,
		row: Row,
		args: TestPlanInput,
		revision: number,
	) {
		const { job } = queue.enqueueInTransaction(db, {
			scope: "kakudo",
			kind: TEST_PLAN_JOB,
			dedupeKey: `${row.id}:${revision}`,
			subjectRef: row.id,
			concurrencyKey: TEST_PLAN_JOB,
			lane: "interactive",
			deadlineAtMs: row.deadline,
			maxAttempts: 1,
			payload: { id: row.id, conversationId: row.conversation_id, revision },
		});
		db.query(
			"UPDATE kakudo_test_plans SET state='queued',revision=?,arguments_json=?,job_id=? WHERE id=?",
		).run(revision, JSON.stringify(args), job.id, row.id);
	}

	function cancel(db: Database, row: Row) {
		if (row.state === "queued" || row.state === "waiting_child") {
			if (row.job_id) {
				queue.cancelInTransaction(db, row.job_id, "kakudo_cancelled");
				pendingAborts.add(row.job_id);
			}
		}
		const current = rowOf(db, row.id);
		if (current && current.revision === row.revision)
			finish(db, current, terminalResult("kakudo_cancelled", "cancelled"));
	}

	function view(row: Row): ExecutionView {
		const base = {
			id: row.id,
			conversationId: row.conversation_id,
			request: row.request,
			revision: row.revision,
			deadline: row.deadline,
			question: null,
			result: null,
		};
		if (row.state === "waiting_user") {
			if (now() >= row.deadline)
				return {
					...base,
					status: "failed",
					result: terminalResult("kakudo_deadline_exceeded"),
				};
			return {
				...base,
				status: "waiting_user",
				question: {
					id: row.id,
					expiresAt: row.deadline,
					prompt: `どの作業ツリーでテスト計画を作りますか？ ${projects.map(({ id, name }) => `${name}（${id}）`).join("、")}`,
					inputSchema: { type: "string", enum: projects.map(({ id }) => id) },
				},
			};
		}
		if (row.state === "publishing")
			return {
				...base,
				status: "waiting_child",
				progress: {
					summary: "テスト計画の明細ファイルを準備しています。",
					observedAt: now(),
				},
			};
		const result: ExecutionResult | null = row.result_json
			? JSON.parse(row.result_json)
			: null;
		const files = result?.links?.length
			? {
					detail: artifacts?.link(row.detail_id, row.conversation_id),
					args: artifacts?.link(row.args_id, row.conversation_id),
				}
			: {};
		return {
			...base,
			status: row.state,
			result: result && presentPlanResult(result, files),
		};
	}

	const task: TaskLifecyclePort = {
		inputParameters: z.toJSONSchema(intakeSchema, { io: "input" }),
		startInTransaction(db, input) {
			if (closed || !client?.ready()) throw new Error("kakudo_unavailable");
			if (
				!isStandardExecutionSource(input.source) ||
				input.source.origin ||
				!input.source.messageId ||
				input.source.specialistSessionId !== undefined ||
				!deps.authorizeStart(db, input)
			)
				throw new Error("kakudo_source_invalid");
			const proposed = kakudoTestPlanInput.parse(input.arguments ?? {});
			const project = proposed.projectId
				? projects.find(({ id }) => id === proposed.projectId)
				: projects.length === 1
					? projects[0]
					: undefined;
			const projectId =
				projects.length > 1 &&
				project?.id !== mentionedProjectId(input.source.request)
					? undefined
					: project?.id;
			const args = { ...proposed, projectId };
			const id = crypto.randomUUID();
			const deadline = Math.min(input.deadline ?? Infinity, now() + RUN_MS);
			db.query(
				`INSERT INTO kakudo_test_plans
				(id,conversation_id,request,state,deadline,arguments_json,detail_id,args_id)
				VALUES (?,?,?,'waiting_user',?,?,?,?)`,
			).run(
				id,
				input.source.conversationId,
				input.request,
				deadline,
				JSON.stringify(args),
				crypto.randomUUID(),
				crypto.randomUUID(),
			);
			const row = rowOf(db, id)!;
			if (deadline <= now())
				finish(db, row, terminalResult("kakudo_deadline_exceeded"));
			else if (!projects.length)
				finish(db, row, terminalResult("kakudo_project_required"));
			else if (projectId) enqueue(db, row, args, row.revision);
			return view(rowOf(db, id)!);
		},
		controlInTransaction(db, conversationId, raw, messageId) {
			const control = executionControl.parse(raw);
			const row = rowOf(db, control.workRef);
			if (!row || row.conversation_id !== conversationId)
				throw new Error("kakudo_plan_not_found");
			if (control.action === "status") return view(row);
			if (row.revision !== control.expectedRevision)
				throw new Error("execution_revision_conflict");
			if (view(row).result) throw new Error("execution_terminal");
			if (control.action === "cancel") cancel(db, row);
			else if (control.action === "answer" && row.state === "waiting_user") {
				if (control.questionRef !== row.id || typeof control.input !== "string")
					throw new Error("invalid_answer");
				const answer = deps.answerText(db, conversationId, messageId);
				const projectId = answer && mentionedProjectId(answer);
				if (!projectId || projectId !== mentionedProjectId(control.input))
					throw new Error("invalid_answer");
				const args = kakudoTestPlanInput.parse({
					...JSON.parse(row.arguments_json),
					projectId,
				});
				enqueue(db, row, args, row.revision + 1);
			} else throw new Error("kakudo_cancel_and_resubmit");
			return view(rowOf(db, row.id)!);
		},
		viewInTransaction(db, id) {
			const row = rowOf(db, id);
			return row && view(row);
		},
		cancelInTransaction(db, conversationId, id) {
			const row = rowOf(db, id);
			if (row?.conversation_id === conversationId && !view(row).result)
				cancel(db, row);
		},
		forgetInTransaction(db, id) {
			const row = rowOf(db, id);
			if (!row) return;
			if (!view(row).result) cancel(db, row);
			db.query("DELETE FROM kakudo_test_plans WHERE id=?").run(id);
			pendingErasure.set(id, row);
		},
	};

	return {
		task,
		recover: () =>
			store.write((db) => {
				for (const row of activeRows(db)) {
					if (row.state === "publishing") {
						publication.interrupt(
							db,
							row,
							"再起動で明細ファイルの共有が中断されました。",
						);
						continue;
					}
					if (row.deadline <= now()) {
						finish(db, row, terminalResult("kakudo_deadline_exceeded"));
						continue;
					}
					const job = row.job_id
						? queue.getInTransaction(db, row.job_id)
						: null;
					if (
						row.state === "waiting_child" ||
						(row.state === "queued" && job?.state !== "queued")
					)
						finish(
							db,
							row,
							terminalResult("kakudo_interrupted", "interrupted"),
						);
					else if (!client) {
						finish(db, row, terminalResult("kakudo_unavailable"));
						if (job) {
							queue.cancelInTransaction(db, job.id, "kakudo_unavailable");
							pendingAborts.add(job.id);
						}
					}
				}
			}),
		async close() {
			closed = true;
			await publication.close();
			stopCommits();
		},
	};
}
