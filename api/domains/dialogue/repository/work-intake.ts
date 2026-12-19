import type { Database } from "bun:sqlite";
import type { Migration } from "../../../infrastructure/sqlite";
import type { ConversationOperation } from "../contracts/conversation-operation";

export type AssignmentPlan = {
	kind: "development" | "research" | "feature";
	request: string;
	assignee?: string;
	query?: string;
	lookupOnly?: boolean;
	refs?: string[];
	diagnosticRef?: string;
};

export type WorkPlan =
	| AssignmentPlan
	| ({ kind: "conversation_operation" } & (
			{ operation: ConversationOperation } | { question: string }
	  ));

type StoredPlan = WorkPlan | { kind: "conversation_operation_result" };

export type WorkSource = { id: string; revision: string };
type ArgumentEvidence = { itemIds: string[]; sources: string[] };

export type WorkIntake<Plan extends WorkPlan = WorkPlan> = {
	id: string;
	runId: string;
	plan: Plan | null;
	conversationResult: boolean;
	sources: WorkSource[];
	screenOnly: boolean;
	state: "ready" | "waiting" | "accepted" | "failed" | "cancelled";
	say: string | null;
	assignment: string | null;
	argumentMemory?: ArgumentEvidence;
};

export const workIntakeMigration: Migration = {
	id: "dialogue/0057-conversation-work-intake",
	after: [
		"dialogue/0056-agency-refusals",
		"dialogue/0050-text-answer-adoption",
	],
	sql: `CREATE TABLE dialogue_work_intake (
 id TEXT PRIMARY KEY REFERENCES dialogue_runs(id) ON DELETE CASCADE,
 run_id TEXT NOT NULL UNIQUE REFERENCES dialogue_runs(id) ON DELETE CASCADE,
 plan_json TEXT, sources_json TEXT NOT NULL, screen_only INTEGER NOT NULL,
 state TEXT NOT NULL CHECK(state IN ('ready','waiting','accepted','failed','cancelled')),
 say TEXT, assignment TEXT
);`,
};

export const workArgumentMemoryMigration: Migration = {
	id: "dialogue/0059-work-argument-memory",
	after: ["dialogue/0057-conversation-work-intake"],
	sql: "ALTER TABLE dialogue_work_intake ADD COLUMN argument_memory_json TEXT",
};

type Row = {
	id: string;
	run_id: string;
	plan_json: string | null;
	sources_json: string;
	screen_only: number;
	state: WorkIntake["state"];
	say: string | null;
	assignment: string | null;
	argument_memory_json: string | null;
};

export function workIntake(db: Database, runId: string): WorkIntake | null {
	const row = db
		.query<Row, [string]>("SELECT * FROM dialogue_work_intake WHERE run_id=?")
		.get(runId);
	if (!row) return null;
	const stored = (row.plan_json &&
		JSON.parse(row.plan_json)) as StoredPlan | null;
	const conversationResult = stored?.kind === "conversation_operation_result";
	return {
		id: row.id,
		runId: row.run_id,
		plan: conversationResult ? null : stored,
		conversationResult,
		sources: JSON.parse(row.sources_json),
		screenOnly: !!row.screen_only,
		state: row.state,
		say: row.say,
		assignment: row.assignment,
		...(row.argument_memory_json
			? {
					argumentMemory: JSON.parse(
						row.argument_memory_json,
					) as ArgumentEvidence,
				}
			: {}),
	};
}

export function saveWorkIntake(
	db: Database,
	input: {
		runId: string;
		previous?: WorkIntake;
		plan: WorkPlan;
		sources: readonly WorkSource[];
		screenOnly: boolean;
		question?: string;
	},
) {
	const { runId, previous, plan, sources, screenOnly, question } = input;
	const values = [
		runId,
		JSON.stringify(plan),
		JSON.stringify(sources),
		Number(screenOnly),
		question ? "waiting" : "ready",
		question ?? null,
	] as const;
	if (previous)
		return (
			db
				.query(
					`UPDATE dialogue_work_intake
 SET run_id=?, plan_json=?, sources_json=?, screen_only=?, state=?, say=?, argument_memory_json=NULL
 WHERE id=? AND run_id=? AND state='waiting'`,
				)
				.run(...values, previous.id, previous.runId).changes === 1
		);
	return (
		db
			.query(
				`INSERT INTO dialogue_work_intake
 (id,run_id,plan_json,sources_json,screen_only,state,say) VALUES (?,?,?,?,?,?,?)
 ON CONFLICT DO NOTHING`,
			)
			.run(runId, ...values).changes === 1
	);
}

export function finishWorkIntake(
	db: Database,
	runId: string,
	result:
		| { state: "waiting" | "failed"; say: string }
		| { state: "accepted"; say: string; assignment?: string },
	argumentMemory?: ArgumentEvidence,
) {
	return (
		db
			.query(
				`UPDATE dialogue_work_intake SET state=?, say=?, assignment=?, argument_memory_json=?,
 plan_json=CASE
   WHEN ?='waiting' THEN plan_json
   WHEN json_extract(plan_json,'$.kind')='conversation_operation'
     THEN '{"kind":"conversation_operation_result"}'
   ELSE NULL
 END
 WHERE run_id=? AND state='ready'`,
			)
			.run(
				result.state,
				result.say,
				result.state === "accepted" ? (result.assignment ?? null) : null,
				argumentMemory ? JSON.stringify(argumentMemory) : null,
				result.state,
				runId,
			).changes === 1
	);
}

/** A checkpoint whose derived result can no longer be shown. */
export function invalidateWorkArgumentMemory(db: Database, runId: string) {
	db.query(
		`UPDATE dialogue_work_intake SET state='cancelled', plan_json=NULL, say=NULL, argument_memory_json=NULL
 WHERE run_id=? AND argument_memory_json IS NOT NULL`,
	).run(runId);
}

export function forgetWorkArgumentMemory(
	db: Database,
	input: { messageIds: readonly string[]; itemIds?: readonly string[] },
) {
	const affected = [
		...input.messageIds,
		...(input.itemIds ?? []).map((id) => `memory:${id}`),
	];
	if (!affected.length) return;
	db.query(
		`UPDATE dialogue_work_intake SET state='cancelled', plan_json=NULL, say=NULL, argument_memory_json=NULL
 WHERE argument_memory_json IS NOT NULL AND EXISTS (
   SELECT 1 FROM json_each(argument_memory_json, '$.sources')
   WHERE value IN (SELECT value FROM json_each(?))
 )`,
	).run(JSON.stringify(affected));
}

export function cancelWorkIntake(db: Database, runId: string) {
	db.query(
		`UPDATE dialogue_work_intake
 SET state='cancelled',plan_json=NULL,say=NULL WHERE run_id=? AND state IN ('ready','waiting')`,
	).run(runId);
}

/** Pending plans may paraphrase the source, so redact them with that source. */
export function forgetWorkIntake(db: Database, messageIds: readonly string[]) {
	if (!messageIds.length) return;
	db.query(
		`UPDATE dialogue_work_intake SET state='cancelled',plan_json=NULL,say=NULL
 WHERE state IN ('ready','waiting') AND EXISTS (
   SELECT 1 FROM json_each(sources_json) s
   WHERE json_extract(s.value,'$.id') IN (SELECT value FROM json_each(?))
 )`,
	).run(JSON.stringify(messageIds));
}

export function pendingWorkSources(
	db: Database,
	conversationId: string,
): string[] {
	return db
		.query<{ id: string }, [string]>(
			`SELECT DISTINCT json_extract(s.value,'$.id') AS id
 FROM dialogue_work_intake w JOIN dialogue_runs r ON r.id=w.run_id, json_each(w.sources_json) s
 WHERE r.conversation_id=? AND (w.state='ready' OR
   (w.state='waiting' AND NOT EXISTS (
     SELECT 1 FROM dialogue_runs newer WHERE newer.conversation_id=r.conversation_id AND newer.seq>r.seq
       AND newer.source_kind IN ('manual','voice')
   ))
 )`,
		)
		.all(conversationId)
		.map(({ id }) => id);
}

/** Keep a recovered run's input apart from later turns that were already queued. */
export function otherWorkInputMessages(
	db: Database,
	conversationId: string,
	runId: string,
): Set<string> {
	return new Set(
		db
			.query<{ input_message_id: string }, [string, string]>(
				`SELECT r.input_message_id
 FROM dialogue_runs r JOIN dialogue_work_intake w ON w.run_id=r.id
 WHERE r.conversation_id=? AND r.id<>? AND r.status IN ('queued','running')
   AND w.state IN ('ready','accepted')`,
			)
			.all(conversationId, runId)
			.map(({ input_message_id }) => input_message_id),
	);
}
