import type { Database } from "bun:sqlite";
import type { Migration } from "../../infrastructure/sqlite";
import type { ExecutionResult, ExecutionStatus } from "../tool-runtime";

export const migrations: readonly Migration[] = [
	{
		id: "kakudo/0001-test-plans",
		after: ["queue/0001-init"],
		sql: `
CREATE TABLE kakudo_test_plans (
	id TEXT PRIMARY KEY,
	conversation_id TEXT NOT NULL,
	request TEXT NOT NULL,
	revision INTEGER NOT NULL DEFAULT 0,
	state TEXT NOT NULL,
	deadline INTEGER NOT NULL,
	arguments_json TEXT NOT NULL,
	job_id TEXT,
	result_json TEXT,
	adopted_json TEXT,
	detail_id TEXT NOT NULL,
	args_id TEXT NOT NULL
);
CREATE INDEX kakudo_test_plans_active ON kakudo_test_plans(state)
	WHERE state IN ('waiting_user', 'queued', 'waiting_child', 'publishing');
`,
	},
];

export type Row = {
	id: string;
	conversation_id: string;
	request: string;
	revision: number;
	state: ExecutionStatus | "publishing";
	deadline: number;
	arguments_json: string;
	job_id: string | null;
	result_json: string | null;
	adopted_json: string | null;
	detail_id: string;
	args_id: string;
};

export function rowOf(db: Database, id: string): Row | null {
	return db
		.query<Row, [string]>("SELECT * FROM kakudo_test_plans WHERE id=?")
		.get(id);
}

export function activeRows(db: Database) {
	return db
		.query<Row, []>(
			"SELECT * FROM kakudo_test_plans WHERE state IN ('waiting_user','queued','waiting_child','publishing')",
		)
		.all();
}

export function nextPublication(db: Database) {
	return db
		.query<Row, []>(
			"SELECT * FROM kakudo_test_plans WHERE state='publishing' LIMIT 1",
		)
		.get();
}

export function finish(db: Database, row: Row, result: ExecutionResult) {
	db.query(
		"UPDATE kakudo_test_plans SET state=?,revision=revision+1,result_json=?,adopted_json=NULL WHERE id=?",
	).run(result.status, JSON.stringify(result), row.id);
}
