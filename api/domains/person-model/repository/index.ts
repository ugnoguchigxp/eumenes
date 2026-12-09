import type { Database } from "bun:sqlite";
import type { Migration } from "../../../infrastructure/sqlite";
import type { DecisionTree, Draft, Evidence, MessageRef } from "../contracts";
import { replayMigration } from "./replays";
import { evaluationMigration } from "./evaluations";
import { conflictMigration } from "./conflicts";

export const migrations: readonly Migration[] = [
	{
		id: "person-model/0001-models",
		after: ["queue/0001-init"],
		sql: `
CREATE TABLE person_models (
 id TEXT PRIMARY KEY,
 scope TEXT NOT NULL, principal TEXT NOT NULL,
 name TEXT NOT NULL, topics_json TEXT NOT NULL,
 revision INTEGER NOT NULL, draft_revision INTEGER NOT NULL, draft_json TEXT NOT NULL,
 capture_generation INTEGER NOT NULL, evidence_floor INTEGER NOT NULL, capture_since TEXT,
 published_id TEXT UNIQUE, published_version INTEGER,
 created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE INDEX person_models_owner ON person_models(scope, principal, updated_at DESC);
CREATE TABLE person_model_works (
 id TEXT PRIMARY KEY, session_id TEXT UNIQUE NOT NULL,
 model_id TEXT REFERENCES person_models(id) ON DELETE CASCADE, busy_run_id TEXT
);
CREATE TABLE person_model_intakes (
 run_id TEXT PRIMARY KEY, work_id TEXT NOT NULL REFERENCES person_model_works(id) ON DELETE CASCADE,
 model_id TEXT NOT NULL REFERENCES person_models(id) ON DELETE CASCADE,
 session_id TEXT NOT NULL, epoch INTEGER NOT NULL, generation INTEGER NOT NULL,
 conversation_id TEXT NOT NULL, input_id TEXT NOT NULL, input_revision TEXT NOT NULL,
 question_id TEXT, context_json TEXT NOT NULL
);
CREATE TABLE person_model_captures (
 id TEXT PRIMARY KEY, model_id TEXT NOT NULL REFERENCES person_models(id) ON DELETE CASCADE,
 generation INTEGER NOT NULL, input_json TEXT NOT NULL, reply_json TEXT NOT NULL,
 question_id TEXT, context_json TEXT NOT NULL,
 job_id TEXT, deadline INTEGER NOT NULL,
 status TEXT NOT NULL CHECK(status IN ('queued','applied','stale','failed'))
);
CREATE INDEX person_model_captures_recent ON person_model_captures(model_id);
CREATE TABLE person_model_corrections (
 id TEXT PRIMARY KEY, model_id TEXT NOT NULL REFERENCES person_models(id) ON DELETE CASCADE,
 base_revision INTEGER NOT NULL, generation INTEGER NOT NULL,
 tree_id TEXT NOT NULL, node_id TEXT NOT NULL, text TEXT NOT NULL
);
CREATE INDEX person_model_corrections_node ON person_model_corrections(model_id, tree_id, node_id, base_revision);
CREATE TABLE person_model_versions (
 model_id TEXT NOT NULL REFERENCES person_models(id) ON DELETE CASCADE,
 version INTEGER NOT NULL, draft_revision INTEGER NOT NULL,
 trees_json TEXT NOT NULL, evidence_json TEXT NOT NULL,
 allowed INTEGER NOT NULL, permission_revision INTEGER NOT NULL,
 created_at TEXT NOT NULL,
 PRIMARY KEY (model_id, version)
);
CREATE TABLE person_model_operations (
 id TEXT PRIMARY KEY, scope TEXT NOT NULL, receipt_json TEXT NOT NULL
);
`,
	},
	replayMigration,
	evaluationMigration,
	conflictMigration,
];

export type Owner = { scope: string; principal: string };
export type Model = {
	id: string;
	scope: string;
	principal: string;
	name: string;
	topics_json: string;
	revision: number;
	draft_revision: number;
	draft_json: string;
	capture_generation: number;
	evidence_floor: number;
	capture_since: string | null;
	published_id: string | null;
	published_version: number | null;
	created_at: string;
	updated_at: string;
};

export type Work = {
	id: string;
	session_id: string;
	model_id: string | null;
	busy_run_id: string | null;
};
export type Intake = {
	run_id: string;
	work_id: string;
	model_id: string;
	session_id: string;
	epoch: number;
	generation: number;
	conversation_id: string;
	input_id: string;
	input_revision: string;
	question_id: string | null;
	context_json: string;
};
export type Capture = {
	id: string;
	model_id: string;
	generation: number;
	input_json: string;
	reply_json: string;
	question_id: string | null;
	context_json: string;
	job_id: string | null;
	deadline: number;
	status: "queued" | "applied" | "stale" | "failed";
};
export type Version = {
	model_id: string;
	version: number;
	draft_revision: number;
	trees_json: string;
	evidence_json: string;
	allowed: number;
	permission_revision: number;
	created_at: string;
};
export type Correction = {
	id: string;
	model_id: string;
	base_revision: number;
	generation: number;
	tree_id: string;
	node_id: string;
	text: string;
};

export const emptyDraft = (): Draft => ({
	trees: [],
	evidence: [],
	questions: [],
	deferredTopics: [],
});
export const draftOf = (model: Model): Draft => JSON.parse(model.draft_json);
export const topicsOf = (model: Model): string[] =>
	JSON.parse(model.topics_json);
export const treesOf = (version: Version): DecisionTree[] =>
	JSON.parse(version.trees_json);
export const versionEvidence = (version: Version): Evidence[] =>
	JSON.parse(version.evidence_json);

export function modelById(db: Database, id: string): Model | null {
	return db
		.query<Model, [string]>("SELECT * FROM person_models WHERE id=?")
		.get(id);
}
export function modelByPublication(db: Database, id: string): Model | null {
	return db
		.query<Model, [string]>("SELECT * FROM person_models WHERE published_id=?")
		.get(id);
}
export function modelsFor(db: Database, owner: Owner): Model[] {
	return db
		.query<Model, [string, string]>(
			"SELECT * FROM person_models WHERE scope=? AND principal=? ORDER BY updated_at DESC, id",
		)
		.all(owner.scope, owner.principal);
}
export function insertModel(db: Database, model: Model) {
	db.query(
		`INSERT INTO person_models
		(id, scope, principal, name, topics_json, revision, draft_revision, draft_json,
		 capture_generation, evidence_floor, capture_since, published_id, published_version, created_at, updated_at)
		VALUES ($id, $scope, $principal, $name, $topics, 0, 0, $draft, 0, 0, NULL, NULL, NULL, $at, $at)
	`,
	).run({
		$id: model.id,
		$scope: model.scope,
		$principal: model.principal,
		$name: model.name,
		$topics: model.topics_json,
		$draft: model.draft_json,
		$at: model.created_at,
	});
}
export function saveModel(db: Database, model: Model) {
	db.query(
		`UPDATE person_models SET name=$name, topics_json=$topics, revision=$revision,
		draft_revision=$draftRevision, draft_json=$draft, capture_generation=$generation,
		evidence_floor=$floor, capture_since=$since, published_id=$publication,
		published_version=$publishedVersion, updated_at=$at WHERE id=$id`,
	).run({
		$id: model.id,
		$name: model.name,
		$topics: model.topics_json,
		$revision: model.revision,
		$draftRevision: model.draft_revision,
		$draft: model.draft_json,
		$generation: model.capture_generation,
		$floor: model.evidence_floor,
		$since: model.capture_since,
		$publication: model.published_id,
		$publishedVersion: model.published_version,
		$at: model.updated_at,
	});
}
export function workById(db: Database, id: string): Work | null {
	return db
		.query<Work, [string]>("SELECT * FROM person_model_works WHERE id=?")
		.get(id);
}
export function workBySession(db: Database, id: string): Work | null {
	return db
		.query<Work, [string]>(
			"SELECT * FROM person_model_works WHERE session_id=?",
		)
		.get(id);
}
export function insertWork(db: Database, work: Work) {
	db.query(
		"INSERT INTO person_model_works (id, session_id, model_id) VALUES (?, ?, ?)",
	).run(work.id, work.session_id, work.model_id);
}
export function holdWork(db: Database, id: string, runId: string) {
	return (
		db
			.query(
				`UPDATE person_model_works SET busy_run_id=?
		WHERE id=? AND (busy_run_id IS NULL OR busy_run_id=?)`,
			)
			.run(runId, id, runId).changes === 1
	);
}
export function releaseWork(db: Database, id: string, runId: string) {
	db.query(
		"UPDATE person_model_works SET busy_run_id=NULL WHERE id=? AND busy_run_id=?",
	).run(id, runId);
}
export function deleteWork(db: Database, id: string) {
	db.query("DELETE FROM person_model_works WHERE id=?").run(id);
}
export function insertIntake(db: Database, intake: Intake) {
	db.query(
		`INSERT OR IGNORE INTO person_model_intakes VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
	).run(
		intake.run_id,
		intake.work_id,
		intake.model_id,
		intake.session_id,
		intake.epoch,
		intake.generation,
		intake.conversation_id,
		intake.input_id,
		intake.input_revision,
		intake.question_id,
		intake.context_json,
	);
}
export function intakeByRun(db: Database, runId: string): Intake | null {
	return db
		.query<Intake, [string]>(
			"SELECT * FROM person_model_intakes WHERE run_id=?",
		)
		.get(runId);
}
export function deleteIntake(db: Database, workId: string, runId: string) {
	db.query("DELETE FROM person_model_intakes WHERE work_id=? AND run_id=?").run(
		workId,
		runId,
	);
}
export function insertCapture(db: Database, row: Capture): boolean {
	return (
		db
			.query(
				`INSERT OR IGNORE INTO person_model_captures VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
			)
			.run(
				row.id,
				row.model_id,
				row.generation,
				row.input_json,
				row.reply_json,
				row.question_id,
				row.context_json,
				row.job_id,
				row.deadline,
				row.status,
			).changes === 1
	);
}
export function captureById(db: Database, id: string): Capture | null {
	return db
		.query<Capture, [string]>("SELECT * FROM person_model_captures WHERE id=?")
		.get(id);
}
export function recentCaptures(
	db: Database,
	modelId: string,
	count: number,
): Capture[] {
	return db
		.query<Capture, [string, number]>(
			"SELECT * FROM person_model_captures WHERE model_id=? ORDER BY rowid DESC LIMIT ?",
		)
		.all(modelId, count);
}
export function acceptedRoundCount(
	db: Database,
	modelId: string,
	includeQueued = false,
) {
	const count = (table: "person_model_captures" | "person_model_intakes") =>
		db
			.query<{ count: number }, [string]>(
				`SELECT COUNT(*) AS count FROM ${table} WHERE model_id=?`,
			)
			.get(modelId)!.count;
	return (
		count("person_model_captures") +
		(includeQueued ? count("person_model_intakes") : 0)
	);
}
export const inputOf = (row: Capture): MessageRef => JSON.parse(row.input_json);
export const replyOf = (row: Capture): MessageRef => JSON.parse(row.reply_json);
export const contextOf = (row: Capture | Intake): MessageRef[] =>
	JSON.parse(row.context_json);
export function updateCapture(
	db: Database,
	row: Pick<Capture, "id" | "job_id" | "status">,
) {
	db.query(
		"UPDATE person_model_captures SET job_id=?, status=? WHERE id=?",
	).run(row.job_id, row.status, row.id);
}
export function versionById(
	db: Database,
	modelId: string,
	version: number,
): Version | null {
	return db
		.query<Version, [string, number]>(
			"SELECT * FROM person_model_versions WHERE model_id=? AND version=?",
		)
		.get(modelId, version);
}
export function versionsFor(db: Database, modelId: string): Version[] {
	return db
		.query<Version, [string]>(
			"SELECT * FROM person_model_versions WHERE model_id=? ORDER BY version DESC",
		)
		.all(modelId);
}
export function insertVersion(db: Database, row: Version) {
	db.query(
		"INSERT INTO person_model_versions VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
	).run(
		row.model_id,
		row.version,
		row.draft_revision,
		row.trees_json,
		row.evidence_json,
		row.allowed,
		row.permission_revision,
		row.created_at,
	);
}
export function allowVersion(
	db: Database,
	modelId: string,
	version: number,
	allow: boolean,
) {
	db.query(
		`UPDATE person_model_versions
		SET allowed=?, permission_revision=permission_revision+1
		WHERE model_id=? AND version=? AND allowed<>?`,
	).run(+allow, modelId, version, +allow);
}
export function correctionById(
	db: Database,
	modelId: string,
	id: string,
): Correction | null {
	return db
		.query<Correction, [string, string]>(
			"SELECT * FROM person_model_corrections WHERE model_id=? AND id=?",
		)
		.get(modelId, id);
}
export function insertCorrection(db: Database, row: Correction) {
	db.query(
		"INSERT INTO person_model_corrections VALUES (?, ?, ?, ?, ?, ?, ?)",
	).run(
		row.id,
		row.model_id,
		row.base_revision,
		row.generation,
		row.tree_id,
		row.node_id,
		row.text,
	);
}
export function correctedNodes(
	db: Database,
	modelId: string,
	draftRevision: number,
) {
	return db
		.query<{ tree_id: string; node_id: string }, [string, number]>(
			"SELECT DISTINCT tree_id, node_id FROM person_model_corrections WHERE model_id=? AND base_revision>=?",
		)
		.all(modelId, draftRevision);
}
export function removeModel(db: Database, id: string) {
	db.query("DELETE FROM person_models WHERE id=?").run(id);
}
export function operationReceipt(
	db: Database,
	scope: string,
	id: string,
): unknown {
	const row = db
		.query<{ receipt_json: string }, [string, string]>(
			"SELECT receipt_json FROM person_model_operations WHERE scope=? AND id=?",
		)
		.get(scope, id);
	return row ? JSON.parse(row.receipt_json) : null;
}
export function insertOperationReceipt(
	db: Database,
	scope: string,
	id: string,
	receipt: unknown,
) {
	db.query("INSERT INTO person_model_operations VALUES (?, ?, ?)").run(
		id,
		scope,
		JSON.stringify(receipt),
	);
}
