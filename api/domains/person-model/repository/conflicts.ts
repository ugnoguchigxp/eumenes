import type { Database } from "bun:sqlite";
import type { Migration } from "../../../infrastructure/sqlite";

export const conflictMigration: Migration = {
	id: "person-model/0004-conflicts",
	after: ["person-model/0001-models"],
	sql: `CREATE TABLE person_model_conflicts (
 model_id TEXT NOT NULL REFERENCES person_models(id) ON DELETE CASCADE,
 tree_id TEXT NOT NULL, node_id TEXT NOT NULL, draft_revision INTEGER NOT NULL,
 evidence_json TEXT NOT NULL, question_id TEXT, active INTEGER NOT NULL,
 PRIMARY KEY (model_id, tree_id, node_id)
);`,
};

type Row = {
	tree_id: string;
	node_id: string;
	draft_revision: number;
	evidence_json: string;
	question_id: string | null;
};

export function conflictsFor(db: Database, modelId: string, since?: number) {
	const rows = db
		.query<Row, [string, number | null, number | null]>(
			`SELECT tree_id, node_id, draft_revision, evidence_json, question_id FROM person_model_conflicts
		 WHERE model_id=? AND ((? IS NULL AND active=1) OR draft_revision>=?)`,
		)
		.all(modelId, since ?? null, since ?? null);
	return rows.map((row) => ({
		treeId: row.tree_id,
		nodeId: row.node_id,
		questionId: row.question_id,
		evidenceIds: JSON.parse(row.evidence_json) as string[],
	}));
}

export function recordConflict(
	db: Database,
	input: {
		modelId: string;
		draftRevision: number;
		treeId: string;
		nodeId: string;
		evidenceIds: string[];
		questionId: string | null;
	},
) {
	db.query(
		`INSERT INTO person_model_conflicts VALUES (?,?,?,?,?,?,1)
		ON CONFLICT (model_id, tree_id, node_id) DO UPDATE SET draft_revision=excluded.draft_revision,
		evidence_json=excluded.evidence_json, question_id=excluded.question_id, active=1`,
	).run(
		input.modelId,
		input.treeId,
		input.nodeId,
		input.draftRevision,
		JSON.stringify(input.evidenceIds),
		input.questionId,
	);
}

export function closeConflict(
	db: Database,
	modelId: string,
	treeId: string,
	nodeId: string,
) {
	db.query(
		"UPDATE person_model_conflicts SET active=0 WHERE model_id=? AND tree_id=? AND node_id=?",
	).run(modelId, treeId, nodeId);
}

export function closeDraftConflicts(db: Database, modelId: string) {
	db.query(
		"UPDATE person_model_conflicts SET active=0 WHERE model_id=? AND active=1",
	).run(modelId);
}
