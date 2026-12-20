import type { Database } from "bun:sqlite";
import type { ConsultationOrigin } from "../consultation-contracts";
import { digestOf } from "../plan";
import * as rows from "./index";
import { requestState } from "./sources";
export function stale(): never {
	throw new Error("project_revision_changed");
}
export type State = {
	seq: number;
	id: string;
	conversationId: string;
	publication: string;
	runId: string | null;
	planId: string | null;
	consultationId: string | null;
	status:
		"queued" | "running" | "completed" | "failed" | "cancelled" | "interrupted";
	generation: number;
	digest: string;
	createdAt: string;
	updatedAt: string;
	route: string;
	inputId: string | null;
	answerId: string | null;
	input: string | null;
	answer: string | null;
	voice: string | null;
	presentation: string | null;
};
const fields = `SELECT s.seq,s.intake_id AS id,s.conversation_id AS conversationId,s.publication,s.run_id AS runId,s.plan_id AS planId,s.consultation_id AS consultationId,s.status,s.generation,s.digest,s.created_at AS createdAt,s.updated_at AS updatedAt,s.presentation,json_extract(s.envelope,'$.voice') AS voice,
i.route,coalesce(t.input_id,i.message_id) AS inputId,coalesce(t.answer_id,a.id) AS answerId,coalesce(t.input,m.text) AS input,coalesce(t.answer,a.text) AS answer
FROM project_run_states s JOIN project_intake i ON i.owner=s.owner AND i.id=s.intake_id
LEFT JOIN project_consultation_turns t ON t.seq=s.seq
LEFT JOIN project_messages m ON m.id=i.message_id
LEFT JOIN project_messages a ON a.id=t.answer_id
WHERE i.route!='forgotten' AND s.owner=?`;
export function state(db: Database, owner: string, id: string) {
	return db
		.query<State, [string, string]>(fields + " AND s.intake_id=?")
		.get(owner, id);
}
export function list(db: Database, owner: string, id: string) {
	return db
		.query<State, [string, string]>(
			fields +
				" AND s.conversation_id=? AND s.run_id=s.intake_id ORDER BY s.seq",
		)
		.all(owner, id);
}
export function replayable(db: Database, owner: string, state: State) {
	if (!state.consultationId) return true;
	const source = db
		.query<
			{
				project: string | null;
				request: string | null;
				generation: number | null;
			},
			[string, string, string]
		>(
			"SELECT project_id AS project,request_id AS request,generation FROM project_consultations WHERE owner=? AND id=? AND conversation_id=?",
		)
		.get(owner, state.consultationId, state.conversationId);
	if (!source) return false;
	if (!source.project || !source.request) return true;
	const request = rows.readRequest(db, source.project, source.request);
	return (
		request?.conversationId === state.conversationId &&
		request.contactGeneration === source.generation &&
		requestState(db, source.project, source.request) === "current"
	);
}
export function stage(
	db: Database,
	o: ConsultationOrigin,
	text: string,
	digest: string,
	at: string,
) {
	const { owner, intakeId, conversationId, publication, voice } = o;
	const prior = state(db, owner, intakeId);
	if (prior) {
		if (prior.digest !== digest || prior.conversationId !== conversationId)
			throw new Error("request_conflict");
		if (
			prior.status !== "failed" ||
			prior.runId ||
			prior.consultationId ||
			prior.voice ||
			voice ||
			prior.generation !== o.generation ||
			prior.publication !== publication
		)
			return stale();
		db.run(
			"UPDATE project_intake SET route='pending',body=? WHERE owner=? AND id=?",
			[text, owner, intakeId],
		);
		db.run(
			"UPDATE project_run_states SET status='queued',updated_at=? WHERE seq=?",
			[at, prior.seq],
		);
		return state(db, owner, intakeId)!;
	}
	if (rows.intake(db, owner, intakeId)) throw new Error("request_conflict");
	const input = { requestId: intakeId, conversationId, text };
	rows.stage(db, owner, input, digestOf(input), at);
	db.run(
		"INSERT INTO project_run_states(owner,intake_id,conversation_id,publication,envelope,digest,status,created_at,updated_at) VALUES(?,?,?,?,?,?,'queued',?,?)",
		[
			owner,
			intakeId,
			conversationId,
			publication,
			JSON.stringify({ voice }),
			digest,
			at,
			at,
		],
	);
	return state(db, owner, intakeId)!;
}
export function active(db: Database, o: ConsultationOrigin) {
	const s = state(db, o.owner, o.intakeId);
	if (
		!s ||
		s.generation !== (o.generation ?? 0) ||
		s.conversationId !== o.conversationId ||
		s.publication !== o.publication ||
		!(s.status === "queued" || s.status === "running")
	)
		return stale();
	return s;
}
export type Thread = {
	id: string;
	projectId: string | null;
	requestId: string | null;
	generation: number | null;
	revision: number;
	last: number;
};
export function threads(
	db: Database,
	owner: string,
	conversationId: string,
	includeClosed = false,
) {
	return db
		.query<Thread, [string, string, number]>(
			`SELECT c.id,c.project_id AS projectId,c.request_id AS requestId,c.generation,c.revision,max(t.seq) AS last FROM project_consultations c JOIN project_consultation_turns t ON c.id=t.consultation_id WHERE c.owner=? AND c.conversation_id=? AND (c.closed=0 OR ?=1) GROUP BY c.id ORDER BY last DESC`,
		)
		.all(owner, conversationId, Number(includeClosed))
		.filter((t) => {
			if (!t.projectId || !t.requestId) return true;
			const r = rows.readRequest(db, t.projectId, t.requestId);
			return (
				r?.conversationId === conversationId &&
				r.contactGeneration === t.generation &&
				requestState(db, t.projectId, t.requestId) === "current"
			);
		});
}
export type Source = {
	id: string;
	kind: string;
	body: string;
	digest: string;
	basis: string;
	ordinal: number;
	delivered: number;
	seq: number;
};
export function sources(db: Database, id: string) {
	return db
		.query<Source, [string]>(
			`SELECT s.id,s.kind,s.body,s.digest,s.basis,s.ordinal,t.delivered,t.seq FROM project_consultation_sources s JOIN project_consultation_turns t ON s.seq=t.seq WHERE t.consultation_id=? AND s.valid=1 AND s.kind!='assumption' ORDER BY t.seq,s.ordinal`,
		)
		.all(id);
}
export function recent(db: Database, id: string) {
	return db
		.query<
			{
				input: string;
				answer: string;
				inputId: string;
				answerId: string;
				record: string;
			},
			[string]
		>(
			`SELECT coalesce(t.input,m.text) AS input,coalesce(t.answer,a.text) AS answer,t.input_id AS inputId,t.answer_id AS answerId,t.record FROM project_consultation_turns t LEFT JOIN project_messages m ON m.id=t.input_id LEFT JOIN project_messages a ON a.id=t.answer_id WHERE t.consultation_id=? ORDER BY t.seq DESC LIMIT 2`,
		)
		.all(id)
		.reverse();
}
export function cancel(
	db: Database,
	s: State,
	at: string,
	status = "cancelled",
) {
	if (s.status !== "queued" && s.status !== "running") return;
	if (s.planId)
		db.run(
			"UPDATE project_plan_jobs SET status=? WHERE id=? AND status IN ('queued','running')",
			[status, s.planId],
		);
	db.run(
		"UPDATE project_intake SET body=NULL,route='project' WHERE route='pending' AND (owner,id) IN(SELECT owner,intake_id FROM project_run_states WHERE seq=?)",
		[s.seq],
	);
	db.run(
		"UPDATE project_run_states SET status=?,updated_at=?,generation=generation+1 WHERE (seq=? OR plan_id=?) AND status IN ('queued','running')",
		[status, at, s.seq, s.planId],
	);
}
export function interrupt(db: Database, at: string) {
	db.run(
		"UPDATE project_plan_jobs SET status='interrupted' WHERE status IN ('queued','running')",
	);
	db.run(
		"UPDATE project_intake SET route='project',body=NULL WHERE route='pending' AND (owner,id) IN(SELECT owner,intake_id FROM project_run_states WHERE status IN ('queued','running'))",
	);
	db.run(
		"UPDATE project_run_states SET status='interrupted',updated_at=?,generation=generation+1 WHERE status IN ('queued','running')",
		[at],
	);
}

export function recordDisplay(
	db: Database,
	owner: string,
	conversationId: string,
	ids: string[],
	commit: boolean,
) {
	const shown = JSON.stringify(ids);
	const visible = `owner=? AND conversation_id=?`;
	const notices = `${visible} AND delivered=0 AND source_id IN (SELECT value FROM json_each(?))`;
	const turns = `delivered=0 AND seq IN (SELECT seq FROM project_run_states WHERE ${visible}) AND answer_id IN (SELECT value FROM json_each(?))`;
	const args = [owner, conversationId, shown];
	if (!commit)
		return !!(
			db
				.query("SELECT 1 FROM project_notices WHERE " + notices + " LIMIT 1")
				.get(...args) ||
			db
				.query(
					"SELECT 1 FROM project_consultation_turns WHERE " +
						turns +
						" LIMIT 1",
				)
				.get(...args)
		);
	db.run("UPDATE project_notices SET delivered=1 WHERE " + notices, args);
	db.run(
		"UPDATE project_consultation_turns SET delivered=1 WHERE " + turns,
		args,
	);
	return true;
}
