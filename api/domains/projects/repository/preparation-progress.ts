import type { Database } from "bun:sqlite";
import type {
	PlanningChoice,
	PreparationRole,
	ProjectPreparationProgress,
} from "../preparation-contracts";
import { digestOf } from "../plan";
import { requestState } from "./sources";

export function reservePreparationProgress(
	db: Database,
	job: string,
	choice: PlanningChoice,
) {
	db.run(
		"INSERT INTO project_preparation_progress(job_id,goal,assignee) VALUES(?,?,?)",
		[job, choice.goal, choice.assignee],
	);
}

export function setPreparationReason(
	db: Database,
	job: string,
	reason: string,
) {
	db.run(
		"UPDATE project_preparation_progress SET reason=?,revision=revision+1 WHERE job_id=?",
		[reason, job],
	);
}

export function recordPreparationStep(
	db: Database,
	value: {
		id: string;
		job: string;
		role: PreparationRole;
		generation: number;
		input: unknown;
		at: string;
		skip?: { status: "skipped" | "reused"; reason: string };
	},
) {
	db.run(
		`INSERT INTO project_preparation_steps
		(id,job_id,role,generation,status,input_digest,reason,started_at,finished_at) VALUES(?,?,?,?,?,?,?,?,?)`,
		[
			value.id,
			value.job,
			value.role,
			value.generation,
			value.skip?.status ?? "running",
			digestOf(value.input),
			value.skip?.reason ?? null,
			value.at,
			value.skip ? value.at : null,
		],
	);
	bump(db, value.job);
}

export function finishPreparationStep(
	db: Database,
	value: {
		id: string;
		job: string;
		at: string;
		result?: unknown;
		failed?: true;
	},
) {
	const updated = db.run(
		`UPDATE project_preparation_steps SET status=?,finished_at=?,output_digest=?
		 WHERE job_id=? AND id=? AND status='running'`,
		[
			value.failed ? "failed" : "completed",
			value.at,
			value.result === undefined ? null : digestOf(value.result),
			value.job,
			value.id,
		],
	);
	if (!updated.changes) throw new Error("project_revision_changed");
	bump(db, value.job);
}

function bump(db: Database, job: string) {
	db.run(
		"UPDATE project_preparation_progress SET revision=revision+1 WHERE job_id=?",
		[job],
	);
}

export function preparationProgress(
	db: Database,
	owner: string,
	conversation: string,
	requestId: string,
): ProjectPreparationProgress | null {
	const exists = db
		.query(
			"SELECT 1 FROM sqlite_master WHERE name='project_preparation_progress'",
		)
		.get();
	if (!exists) return null;
	const row = db
		.query<
			Omit<ProjectPreparationProgress, "steps"> & { projectId: string },
			[string, string, string]
		>(
			`SELECT j.id AS jobId,j.status,g.goal,g.assignee,g.reason,g.revision,
		d.id AS preparationId,j.version_id AS versionId,j.project_id AS projectId
		FROM project_plan_jobs j JOIN project_preparation_progress g ON j.id=g.job_id
		JOIN project_requests r ON r.project_id=j.project_id AND r.id=j.request_id
		JOIN projects p ON p.id=r.project_id LEFT JOIN project_preparations d ON d.id=j.id
		WHERE p.owner=? AND r.conversation_id=? AND r.id=? ORDER BY j.rowid DESC LIMIT 1`,
		)
		.get(owner, conversation, requestId);
	if (!row || requestState(db, row.projectId, requestId) !== "current")
		return null;
	const { projectId: _project, ...progress } = row;
	const steps = db
		.query<ProjectPreparationProgress["steps"][number], [string]>(
			"SELECT id,role,status,reason FROM project_preparation_steps WHERE job_id=? ORDER BY rowid",
		)
		.all(row.jobId);
	return {
		...progress,
		steps: steps.map((step) =>
			step.status === "running" && !["queued", "running"].includes(row.status)
				? { ...step, status: "interrupted" }
				: step,
		),
	};
}
