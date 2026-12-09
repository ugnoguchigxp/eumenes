import type { Database } from "bun:sqlite";
import type { Migration } from "../../../infrastructure/sqlite";

export const replayMigration: Migration = {
	id: "person-model/0002-replays",
	after: ["person-model/0001-models"],
	sql: `
CREATE TABLE person_model_replays (
 id TEXT PRIMARY KEY, model_id TEXT NOT NULL REFERENCES person_models(id) ON DELETE CASCADE,
 version INTEGER NOT NULL, permission_revision INTEGER NOT NULL, revision INTEGER NOT NULL,
 method TEXT NOT NULL CHECK(method IN ('tree','excerpts')),
 evaluation_ref TEXT,
 FOREIGN KEY (model_id, version) REFERENCES person_model_versions(model_id, version) ON DELETE CASCADE
);
CREATE INDEX person_model_replays_model ON person_model_replays(model_id, id);
CREATE TABLE person_model_replay_turns (
 id TEXT PRIMARY KEY, replay_id TEXT NOT NULL REFERENCES person_model_replays(id) ON DELETE CASCADE,
 prior_revision INTEGER NOT NULL, request_text TEXT NOT NULL,
 state TEXT NOT NULL CHECK(state IN ('queued','completed','cancelled','failed')),
 job_id TEXT, deadline INTEGER NOT NULL,
 answer_json TEXT,
 UNIQUE(replay_id, prior_revision)
);
`,
};

export type Replay = {
	id: string;
	model_id: string;
	version: number;
	permission_revision: number;
	revision: number;
	method: "tree" | "excerpts";
	evaluation_ref: string | null;
};
export type ReplayTurn = {
	id: string;
	replay_id: string;
	prior_revision: number;
	request_text: string;
	state: "queued" | "completed" | "cancelled" | "failed";
	job_id: string | null;
	/** Zero for an evaluation turn that is still waiting for its first inference. */
	deadline: number;
	answer_json: string | null;
};
export type ReplayAnswer = {
	text: string;
	kind: "ask" | "answer" | "unavailable" | "excerpts";
	focus: string | null;
	reason: string | null;
	paths: Array<{ treeId: string; nodeIds: string[] }>;
	currentPath?: { treeId: string; nodeIds: string[] };
	evidenceIds: string[];
	asked: Array<{ treeId: string; nodeId: string }>;
};

export function insertReplay(db: Database, replay: Replay) {
	db.query("INSERT INTO person_model_replays VALUES (?, ?, ?, ?, ?, ?, ?)").run(
		replay.id,
		replay.model_id,
		replay.version,
		replay.permission_revision,
		replay.revision,
		replay.method,
		replay.evaluation_ref,
	);
}
export function replayById(db: Database, id: string): Replay | null {
	return db
		.query<Replay, [string]>("SELECT * FROM person_model_replays WHERE id=?")
		.get(id);
}
export function replaysFor(db: Database, modelId: string): Replay[] {
	return db
		.query<Replay, [string]>(
			"SELECT * FROM person_model_replays WHERE model_id=? AND evaluation_ref IS NULL ORDER BY rowid DESC",
		)
		.all(modelId);
}
export function replayTurnById(db: Database, id: string): ReplayTurn | null {
	return db
		.query<ReplayTurn, [string]>(
			"SELECT * FROM person_model_replay_turns WHERE id=?",
		)
		.get(id);
}
export function replayTurns(db: Database, replayId: string): ReplayTurn[] {
	return db
		.query<ReplayTurn, [string]>(
			"SELECT * FROM person_model_replay_turns WHERE replay_id=? ORDER BY prior_revision",
		)
		.all(replayId);
}

export function pendingReplayJobs(
	db: Database,
	modelId: string,
	version: number,
) {
	return db
		.query<{ jobId: string }, [string, number]>(
			`SELECT turn.job_id AS jobId
			FROM person_model_replay_turns AS turn
			JOIN person_model_replays AS replay ON replay.id = turn.replay_id
			WHERE replay.model_id = ? AND replay.version = ?
			  AND turn.state = 'queued' AND turn.job_id IS NOT NULL`,
		)
		.all(modelId, version)
		.map(({ jobId }) => jobId);
}
export function turnAtRevision(
	db: Database,
	replayId: string,
	revision: number,
): ReplayTurn | null {
	return db
		.query<ReplayTurn, [string, number]>(
			"SELECT * FROM person_model_replay_turns WHERE replay_id=? AND prior_revision=?",
		)
		.get(replayId, revision);
}
export function insertReplayTurn(db: Database, turn: ReplayTurn) {
	db.query(
		"INSERT INTO person_model_replay_turns VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
	).run(
		turn.id,
		turn.replay_id,
		turn.prior_revision,
		turn.request_text,
		turn.state,
		turn.job_id,
		turn.deadline,
		turn.answer_json,
	);
}
export function setReplayJob(db: Database, id: string, jobId: string) {
	db.query("UPDATE person_model_replay_turns SET job_id=? WHERE id=?").run(
		jobId,
		id,
	);
}
export function setReplayDeadline(db: Database, id: string, deadline: number) {
	db.query(
		"UPDATE person_model_replay_turns SET deadline=? WHERE id=? AND deadline=0",
	).run(deadline, id);
}
export function finishReplayTurn(
	db: Database,
	turn: ReplayTurn,
	state: Exclude<ReplayTurn["state"], "queued">,
	answer: ReplayAnswer | null,
) {
	const moved = db
		.query(
			"UPDATE person_model_replays SET revision=revision+1 WHERE id=? AND revision=?",
		)
		.run(turn.replay_id, turn.prior_revision).changes;
	if (moved !== 1) return false;
	return (
		db
			.query(
				"UPDATE person_model_replay_turns SET state=?, answer_json=? WHERE id=? AND state='queued'",
			)
			.run(state, answer && JSON.stringify(answer), turn.id).changes === 1
	);
}
export function replayAnswer(turn: ReplayTurn): ReplayAnswer | null {
	return turn.state === "completed" && turn.answer_json
		? JSON.parse(turn.answer_json)
		: null;
}
