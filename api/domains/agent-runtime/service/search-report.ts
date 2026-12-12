import type { Database } from "bun:sqlite";
import { hash, toolRuntimeOf } from "../../capabilities";
import type { ToolRuntime } from "../../tool-runtime";
import type { Task } from "../contracts";
import type { z } from "zod";
import type { searchReport } from "./research-contract";
import type { EvidenceCatalog } from "./evidence-catalog";
import { owner } from "./runtime-context";
import { verifyReport } from "./verify-report";

/** The search result uses the existing source-linked report, without a model grading phase. */
export function saveSearchReport(
	db: Database,
	task: Task,
	raw: z.infer<typeof searchReport>,
	catalog: EvidenceCatalog,
	tools: ToolRuntime,
	now: number,
) {
	const observations = tools.observationsInTransaction(db, task.id);
	const invocations = tools.invocationsInTransaction(db, task.id);
	const failedReads = new Set(
		observations
			.filter((o) => o.state !== "succeeded" || o.failures.length > 0)
			.map((o) => o.invocationId),
	);
	// A negative report has no citations to revalidate. Both a failed tool
	// and a World refusal in a successful tool result leave absence unproven.
	if (
		raw.outcome === "not_found" &&
		invocations.some(
			(call) =>
				failedReads.has(call.id) &&
				toolRuntimeOf(call.toolRevisionId)?.operation === "world",
		)
	)
		throw new Error("evidence_invalidated");
	const report = verifyReport(
		catalog.report(raw, [`確認した操作${invocations.length}件。`]),
		catalog.sources(),
		failedReads.size > 0,
		true,
	);
	if (!tools.validateEvidenceInTransaction(db, owner(task), report.sources))
		throw new Error("evidence_invalidated");
	db.query(
		"INSERT INTO agent_reports(task_id,report_json,report_digest,created_at) VALUES(?,?,?,?)",
	).run(task.id, JSON.stringify(report), hash(report), now);
}
