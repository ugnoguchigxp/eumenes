import type { Database } from "bun:sqlite";
import type { ProjectVersion } from "../contracts";
import {
	affectedByEvaluation,
	broadEvaluationPath,
	preparationEvidenceVersion,
	type PreparationDocument,
	type Evaluation,
	type EvaluationUpdate,
} from "../preparation";
import { digestOf } from "../plan";
import { stopped } from "./control";
import { requestState } from "./sources";
import { current as materialCurrent } from "./adopted";
import { readRequest } from "./index";

export function preparationTables(db: Database) {
	return !!db
		.query(
			"SELECT 1 FROM sqlite_master WHERE type='table' AND name='project_preparations'",
		)
		.get();
}

export function evaluation(
	db: Database,
	projectId: string,
	workspace: string,
): Evaluation | null {
	const row = db
		.query<{ document: string }, [string, string]>(
			"SELECT document FROM project_evaluations WHERE project_id=? AND workspace_ref=?",
		)
		.get(projectId, workspace);
	return row ? (JSON.parse(row.document) as Evaluation) : null;
}

export function saveEvaluation(
	db: Database,
	project: string,
	request: string,
	workspace: string,
	update: EvaluationUpdate,
) {
	if ((evaluation(db, project, workspace)?.stamp ?? null) !== update.previous)
		throw new Error("project_evaluation_changed");
	db.run(
		`INSERT INTO project_evaluations VALUES(?,?,?,?,?)
		ON CONFLICT(project_id,workspace_ref)
		DO UPDATE SET request_id=excluded.request_id,stamp=excluded.stamp,document=excluded.document`,
		[
			project,
			workspace,
			request,
			update.snapshot.stamp,
			JSON.stringify(update.snapshot),
		],
	);
	for (const finding of update.changes)
		db.run("INSERT INTO project_finding_versions VALUES(?,?,?,?,?,?,?)", [
			project,
			workspace,
			finding.id,
			crypto.randomUUID(),
			request,
			finding.revision,
			JSON.stringify(finding),
		]);
}

export function savePreparation(
	db: Database,
	value: {
		id: string;
		projectId: string;
		requestId: string;
		workspace: string;
		goal: string;
		body: PreparationDocument;
		createdAt: string;
	},
) {
	const digest = digestOf(value.body);
	db.run("INSERT INTO project_preparations VALUES(?,?,?,?,?,?,?,?,NULL)", [
		value.id,
		value.projectId,
		value.requestId,
		value.workspace,
		value.goal,
		digest,
		JSON.stringify(value.body),
		value.createdAt,
	]);
	return digest;
}

export function reusablePreparation(
	db: Database,
	jobId: string,
	jobKey: string,
	workspace: string,
) {
	const row = db
		.query<{ document: string; digest: string }, [string, string, string]>(
			`SELECT p.document,p.digest FROM project_preparations p JOIN project_plan_jobs j ON j.id=p.id
		WHERE j.id<>? AND j.job_key=? AND p.workspace_ref=?
		AND j.version_id IS NULL AND j.status IN ('failed','interrupted','completed')
		AND EXISTS(SELECT 1 FROM project_preparation_steps s WHERE s.job_id=j.id AND s.role='planner')
		ORDER BY j.rowid DESC LIMIT 1`,
		)
		.get(jobId, jobKey, workspace);
	if (!row) return null;
	const body = JSON.parse(row.document) as PreparationDocument;
	return digestOf(body) === row.digest &&
		body.evidenceVersion === preparationEvidenceVersion &&
		body.internal.every(({ quote }) => quote) &&
		body.external.every(({ versionEvidence }) => versionEvidence)
		? body
		: null;
}

export function preparationAnswer(value: { reason: string; design: string }) {
	const summary =
		value.reason === "requested"
			? "下調べと事前設計ができました。"
			: value.reason === "external_unconfirmed"
				? "事前設計を保存しました。必要な外部資料を確認できていません。"
				: "事前設計を保存しました。担当の起動または計画の検査を完了できませんでした。";
	return summary + "\n" + value.design;
}

export function linkPreparation(db: Database, id: string, message: string) {
	db.run("UPDATE project_preparations SET message_id=? WHERE id=?", [
		message,
		id,
	]);
}

export function storeSession(
	db: Database,
	entry: {
		ref: string;
		version: string;
		project: string;
		request: string;
		nativeId: string;
		generation: number;
		end: number;
		firstTurn: string;
	},
) {
	db.run("INSERT INTO project_cli_sessions VALUES(?,?,?,?,?,?,?,?,NULL)", [
		entry.ref,
		entry.version,
		entry.project,
		entry.request,
		entry.nativeId,
		entry.generation,
		entry.end,
		entry.firstTurn,
	]);
}

export function sessionMayRemain(db: Database, ref: string, now: number) {
	if (stopped(db)) return false;
	const row = db
		.query<
			{
				projectId: string;
				requestId: string;
				sameVersion: number;
				sameGeneration: number;
				decision: string | null;
				expires: number;
				workspace: string;
			},
			[string]
		>(
			`SELECT s.project_id AS projectId,s.request_id AS requestId,
		 r.version_id=s.version_id AS sameVersion,r.contact_generation=s.generation AS sameGeneration,
		 a.decision,s.expires_at AS expires,p.workspace_ref AS workspace
		 FROM project_cli_sessions s JOIN project_preparations p ON p.id=s.ref JOIN project_requests r ON r.project_id=s.project_id AND r.id=s.request_id
		 LEFT JOIN project_approvals a ON a.presentation_id=r.presentation_id
		 WHERE s.ref=? AND s.closed_at IS NULL`,
		)
		.get(ref);
	if (
		!row ||
		!row.sameVersion ||
		!row.sameGeneration ||
		requestState(db, row.projectId, row.requestId) !== "current"
	)
		return false;
	const request = readRequest(db, row.projectId, row.requestId);
	return (
		!!request &&
		materialCurrent(db, request, row.workspace) &&
		(row.decision === "approve" || (!row.decision && now < row.expires))
	);
}

export function recordSessionTurn(
	db: Database,
	ref: string,
	execution: string,
	turn: string,
	state: string,
	time: number,
	input: string,
) {
	db.run(
		`INSERT INTO project_cli_turns VALUES(?,?,?,?,?,?) ON CONFLICT(session_ref,execution_id,turn_id)
		DO UPDATE SET status=excluded.status,observed=excluded.observed
		WHERE project_cli_turns.status='reserved' AND project_cli_turns.input_digest=excluded.input_digest`,
		[ref, execution, turn, state, time, input],
	);
}

export function invalidateCompletedFindings(
	db: Database,
	version: ProjectVersion,
	paths: string[],
) {
	const ref = version.payload.preparation;
	const workspace = version.payload.tasks[0]?.workspaceRef;
	if (!ref || !workspace || !paths.length) return;
	const previous = evaluation(db, version.projectId, workspace);
	if (!previous) return;
	const changed = new Set(paths);
	const broad = paths.some(broadEvaluationPath);
	const changes = previous.findings
		.filter(
			(finding) =>
				finding.state !== "recheck" &&
				finding.state !== "out_of_scope" &&
				(broad || affectedByEvaluation(finding, changed)),
		)
		.map((finding) => ({ ...finding, state: "recheck" as const }));
	if (!changes.length) return;
	const findings = previous.findings.map(
		(old) => changes.find(({ id }) => id === old.id) ?? old,
	);
	saveEvaluation(db, version.projectId, version.requestId, workspace, {
		previous: previous.stamp,
		changes,
		snapshot: {
			...previous,
			findings,
			stamp: digestOf([
				previous.scope,
				findings,
				previous.source,
				previous.pending,
			]),
		},
	});
}

export function sessionClosed(db: Database, ref: string) {
	if (!preparationTables(db)) return false;
	return !!db
		.query(
			"SELECT 1 FROM project_cli_sessions WHERE ref=? AND closed_at IS NOT NULL",
		)
		.get(ref);
}

export function reserveSessionOperation(
	db: Database,
	ref: string,
	executionId: string,
	input: string,
	now: number,
) {
	const exists = db
		.query<{ input: string }, [string, string, string]>(
			"SELECT input_digest AS input FROM project_cli_turns WHERE session_ref=? AND execution_id=? AND turn_id=?",
		)
		.get(ref, executionId, executionId);
	if (exists) return false;
	recordSessionTurn(db, ref, executionId, executionId, "reserved", now, input);
	return true;
}

export function closeSession(db: Database, ref: string, now: number) {
	db.run(
		"UPDATE project_cli_sessions SET closed_at=? WHERE ref=? AND closed_at IS NULL",
		[now, ref],
	);
}
