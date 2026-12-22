import { forgetLinkedTurns } from "./consultation-links";
import type { Database } from "bun:sqlite";

type SourceState = "superseded" | "withdrawn";

export function requestState(
	db: Database,
	projectId: string,
	requestId: string,
) {
	return (
		db
			.query<{ state: SourceState }, [string, string]>(
				"SELECT state FROM project_request_controls WHERE project_id=? AND request_id=?",
			)
			.get(projectId, requestId)?.state ?? "current"
	);
}

export function closeSource(
	db: Database,
	projectId: string,
	requestId: string,
	state: SourceState,
) {
	db.run(
		`INSERT INTO project_request_controls VALUES(?,?,?)
		ON CONFLICT(project_id,request_id) DO UPDATE SET state=excluded.state`,
		[projectId, requestId, state],
	);
}

export function sourceRequest(
	db: Database,
	owner: string,
	projectId: string,
	sourceId: string,
) {
	const source = db
		.query<
			{ id: string },
			[string, string, string, string, string, string, string]
		>(
			`
 SELECT coalesce(
 (SELECT m.request_id FROM project_messages m WHERE m.id=t.input_id AND m.project_id=c.project_id),
 (SELECT i.request_id FROM project_requirement_items i WHERE i.source_id=s.id AND i.project_id=c.project_id ORDER BY i.rowid LIMIT 1),
 (SELECT m.request_id FROM project_consultation_turns a JOIN project_messages m ON a.input_id=m.id WHERE a.consultation_id=c.id AND a.seq>=t.seq ORDER BY a.seq LIMIT 1),
 c.request_id) AS id FROM project_consultations c JOIN project_consultation_turns t ON t.consultation_id=c.id
 JOIN project_run_states r ON r.seq=t.seq LEFT JOIN project_consultation_sources s ON s.seq=t.seq
 WHERE c.owner=? AND c.project_id=? AND (t.input_id=? OR t.answer_id=? OR s.id=? OR r.intake_id=? OR c.id=?)`,
		)
		.get(owner, projectId, sourceId, sourceId, sourceId, sourceId, sourceId);
	if (source) return source.id;
	// View offers have no thread membership. Once adopted, the requirement
	// identifies the dependent request. A mere view must never delete an order.
	const adopted = db
		.query<{ id: string }, [string, string, string, string, string, string]>(
			`SELECT i.request_id AS id FROM project_requirement_items i
		JOIN project_consultation_sources s ON s.id=i.source_id
		JOIN project_consultation_turns t ON t.seq=s.seq
		JOIN project_run_states r ON r.seq=t.seq
		WHERE r.owner=? AND i.project_id=? AND json_extract(t.record,'$.guard.kind')='view'
		AND (s.id=? OR t.input_id=? OR t.answer_id=? OR r.intake_id=?) LIMIT 1`,
		)
		.get(owner, projectId, sourceId, sourceId, sourceId, sourceId);
	if (adopted) return adopted.id;
	return db
		.query<{ id: string }, [string, string, string, string, string]>(
			`
		SELECT m.request_id AS id FROM project_messages m
		WHERE m.project_id=? AND m.role='user' AND (
			m.id=? OR m.id=(SELECT message_id FROM project_intake WHERE owner=? AND id=?)
			OR m.id=(SELECT reply_id FROM project_approvals WHERE id=?)
		)
	`,
		)
		.get(projectId, sourceId, owner, sourceId, sourceId)?.id;
}

export function dependentRequests(
	db: Database,
	projectId: string,
	requestId: string,
) {
	return db
		.query<{ id: string }, [string, string, string]>(
			`
		WITH RECURSIVE affected(id) AS (
			SELECT id FROM project_requests WHERE project_id=? AND id=?
			UNION SELECT r.id FROM project_requests r JOIN affected a ON r.previous_id=a.id WHERE r.project_id=?
		)
		SELECT id FROM affected
	`,
		)
		.all(projectId, requestId, projectId)
		.map(({ id }) => id);
}

export function eraseRequests(
	db: Database,
	projectId: string,
	requestIds: string[],
	legacyExecutionIds: string[],
) {
	forgetLinkedTurns(db, projectId, requestIds);
	const affected = JSON.stringify(requestIds);
	if (
		db
			.query(
				"SELECT 1 FROM sqlite_master WHERE type='table' AND name='project_evaluations'",
			)
			.get()
	)
		db.run(
			`DELETE FROM project_evaluations WHERE project_id=? AND workspace_ref IN (
			SELECT workspace_ref FROM project_finding_versions WHERE project_id=? AND request_id IN (SELECT value FROM json_each(?))
		)`,
			[projectId, projectId, affected],
		);
	db.run(
		`DELETE FROM project_task_evidence WHERE project_id=? AND
		(request_id IN (SELECT value FROM json_each(?)) OR execution_id IN (SELECT value FROM json_each(?)))`,
		[projectId, affected, JSON.stringify(legacyExecutionIds)],
	);
	const intakes = `SELECT i.owner,i.id FROM project_intake i JOIN project_messages m ON m.id=i.message_id
		WHERE m.project_id=? AND m.request_id IN (SELECT value FROM json_each(?))`;
	db.run(
		`DELETE FROM project_turn_actions WHERE (owner,intake_id) IN (${intakes})`,
		[projectId, affected],
	);
	db.run(
		`UPDATE project_intake SET route='forgotten', digest='', body=NULL,message_id=NULL,
		reply_to=NULL,requested_project_id=NULL,project_id=NULL WHERE (owner,id) IN (${intakes})`,
		[projectId, affected],
	);
	db.run(
		`DELETE FROM project_requests WHERE project_id=? AND id IN (SELECT value FROM json_each(?))`,
		[projectId, affected],
	);
}
