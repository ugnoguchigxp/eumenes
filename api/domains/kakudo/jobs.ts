import type { Database } from "bun:sqlite";
import { z } from "zod";
import { kakudoTestPlanInput } from "../capabilities";
import type { QueueService } from "../queue";
import type { KakudoPort } from "./contracts";
import { finish, rowOf } from "./repository";
import { reportFor, terminalResult } from "./report";

export const TEST_PLAN_JOB = "kakudo.test-plan";
const SETTLE_MARGIN_MS = 15_000;
const jobPayload = z.strictObject({
	id: z.uuid(),
	conversationId: z.string().min(1),
	revision: z.number().int().nonnegative(),
});
type JobPayload = z.infer<typeof jobPayload>;

function matchingJob(db: Database, payload: JobPayload, jobId: string) {
	const row = rowOf(db, payload.id);
	return row?.job_id === jobId &&
		row.conversation_id === payload.conversationId &&
		row.revision === payload.revision &&
		(row.state === "queued" || row.state === "waiting_child")
		? row
		: null;
}

export function registerTestPlanJob({
	queue,
	client,
	now,
	afterCommit,
}: {
	queue: QueueService;
	client?: KakudoPort;
	now: () => number;
	afterCommit: () => void;
}) {
	const projects = client?.projects ?? [];
	queue.registerHandler({
		kind: TEST_PLAN_JOB,
		payloadVersions: [1],
		schema: jobPayload,
		recovery: "interrupt",
		prepareInTransaction(db, claim) {
			const row = matchingJob(db, claim.payload, claim.jobId);
			if (!row || row.state !== "queued")
				return { status: "stale", reason: "kakudo_stale" };
			db.query(
				"UPDATE kakudo_test_plans SET state='waiting_child' WHERE id=?",
			).run(row.id);
			return {
				status: "ready",
				input: {
					args: kakudoTestPlanInput.parse(JSON.parse(row.arguments_json)),
					deadline: row.deadline,
				},
			};
		},
		async execute({ args, deadline }, { signal }) {
			if (!client?.ready()) throw new Error("kakudo_unavailable");
			const timeout = deadline - now();
			if (timeout <= SETTLE_MARGIN_MS)
				throw new Error("kakudo_deadline_exceeded");
			return await client.testPlan(
				{
					...args,
					scanSeconds: Math.min(585, (timeout - SETTLE_MARGIN_MS) / 1_000),
				},
				{ signal, timeout },
			);
		},
		settleInTransaction(db, claim, input, outcome) {
			const row = matchingJob(db, claim.payload, claim.jobId);
			if (!row) return "stale";
			if (outcome.type === "success" && input && now() < row.deadline) {
				const result = outcome.result;
				if (result.status === "needs_input") {
					if (
						result.missingInputs.some(({ field }) => field === "projectId") &&
						projects.some((project) => project.id !== input.args.projectId)
					) {
						db.query(
							"UPDATE kakudo_test_plans SET state='waiting_user',revision=revision+1,job_id=NULL WHERE id=?",
						).run(row.id);
					} else
						finish(
							db,
							row,
							terminalResult(
								result.missingInputs.some(({ field }) => field === "baseline")
									? "kakudo_baseline_unresolved"
									: "kakudo_project_changed",
							),
						);
				} else {
					const report = reportFor(result, input.args);
					db.query(
						"UPDATE kakudo_test_plans SET state='publishing',result_json=?,adopted_json=? WHERE id=?",
					).run(JSON.stringify(report), JSON.stringify(result), row.id);
				}
			} else if (outcome.type === "interrupted") {
				finish(db, row, terminalResult("kakudo_interrupted", "interrupted"));
			} else {
				const code =
					outcome.type === "expired" || now() >= row.deadline
						? "kakudo_deadline_exceeded"
						: outcome.type === "failed"
							? outcome.errorCode
							: "kakudo_call_failed";
				finish(db, row, terminalResult(code));
			}
			return "applied";
		},
		afterCommit,
		cancelInTransaction(db, job) {
			const row = matchingJob(db, job.payload, job.jobId);
			if (row) finish(db, row, terminalResult("kakudo_cancelled", "cancelled"));
		},
	});
}
