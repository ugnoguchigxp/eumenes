import type { Database } from "bun:sqlite";
import type { Migration } from "../../../infrastructure/sqlite";
import type { ResearchState } from "../contracts";

export const migration = `
CREATE TABLE web_research_runs (
	id TEXT PRIMARY KEY, request_id TEXT NOT NULL UNIQUE, input_digest TEXT NOT NULL,
	input_json TEXT NOT NULL, job_id TEXT NOT NULL, operation TEXT NOT NULL,
	status TEXT NOT NULL, created_at_ms INTEGER NOT NULL, finished_at_ms INTEGER, error_code TEXT
);
CREATE INDEX web_research_runs_expiry ON web_research_runs(finished_at_ms);
`;
/** Host-set per-attempt timeout (ms), counted from execute start. Appended migration. */
export const attemptTimeoutMigration = `
ALTER TABLE web_research_runs ADD COLUMN attempt_timeout_ms INTEGER;
`;
export const acquisitionTimeoutMigration = `
ALTER TABLE web_research_runs ADD COLUMN acquisition_timeout_ms INTEGER;
`;
export interface RunRow {
	id: string;
	request_id: string;
	input_digest: string;
	input_json: string;
	job_id: string;
	operation: "lookup" | "read";
	status: ResearchState;
	created_at_ms: number;
	finished_at_ms: number | null;
	error_code: string | null;
	/** Absent before attemptTimeoutMigration is applied. */
	attempt_timeout_ms?: number | null;
	acquisition_timeout_ms?: number | null;
}
export const byId = (db: Database, id: string) =>
	db
		.query<RunRow, [string]>("SELECT * FROM web_research_runs WHERE id=?")
		.get(id);

/** Named migrations of this domain; the SQL above is frozen once deployed. */
export const migrations: readonly Migration[] = [
	{ id: "web-research/0001-init", sql: migration },
	{ id: "web-research/0002-attempt-timeout", sql: attemptTimeoutMigration },
	{
		id: "web-research/0003-acquisition-timeout",
		sql: acquisitionTimeoutMigration,
		after: ["web-research/0002-attempt-timeout"],
	},
];

/** Runs that produced something to read (`completed`, `partial`), newest first. */
export const finishedRuns = (db: Database, limit: number) =>
	db
		.query<RunRow, [number]>(
			"SELECT * FROM web_research_runs WHERE status IN ('completed','partial') ORDER BY created_at_ms DESC, rowid DESC LIMIT ?",
		)
		.all(limit);
