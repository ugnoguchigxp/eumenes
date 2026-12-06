import type { Database } from "bun:sqlite";
import type { Migration } from "../../../infrastructure/sqlite";
import type { JobView, Result } from "../contracts";

export const migrations: readonly Migration[] = [
	{
		id: "compute/0001-init",
		after: ["queue/0001-init"],
		sql: `
CREATE TABLE compute_jobs (
 id TEXT PRIMARY KEY, owner TEXT NOT NULL, conversation_id TEXT NOT NULL, origin TEXT NOT NULL,
 request_id TEXT NOT NULL UNIQUE, idempotency_key TEXT NOT NULL UNIQUE, body_json TEXT NOT NULL,
 binding TEXT NOT NULL, service_url TEXT NOT NULL, authorization_json TEXT, job_id TEXT, sent INTEGER NOT NULL DEFAULT 0,
 state TEXT NOT NULL, stage TEXT, progress_json TEXT, result_json TEXT, error_code TEXT, error_message TEXT,
 artifact_error TEXT, expires_at TEXT, cancel_requested INTEGER NOT NULL DEFAULT 0,
 invalidated INTEGER NOT NULL DEFAULT 0, delete_requested INTEGER NOT NULL DEFAULT 0,
 announced INTEGER NOT NULL DEFAULT 0, deadline INTEGER NOT NULL, cancel_until INTEGER,
 step INTEGER NOT NULL DEFAULT 0, revision INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL
);
CREATE INDEX compute_jobs_owner ON compute_jobs(owner,conversation_id,created_at);
CREATE TABLE compute_artifacts (
 job_id TEXT NOT NULL REFERENCES compute_jobs(id), id TEXT NOT NULL, name TEXT NOT NULL, mime TEXT NOT NULL,
 bytes INTEGER NOT NULL, content BLOB NOT NULL, PRIMARY KEY(job_id,id)
);
CREATE TABLE compute_commands (request_id TEXT PRIMARY KEY, owner TEXT NOT NULL, conversation_id TEXT NOT NULL, operation TEXT NOT NULL, input_json TEXT NOT NULL, result_json TEXT NOT NULL);
CREATE TABLE compute_focus (owner TEXT PRIMARY KEY, job_id TEXT NOT NULL);
CREATE TABLE compute_environment (id INTEGER PRIMARY KEY CHECK(id=1), binding TEXT NOT NULL, service_url TEXT, description TEXT, environment_json TEXT, checked_at INTEGER NOT NULL, error_code TEXT);
`,
	},
];
export type JobRow = {
	id: string;
	owner: string;
	body_json: string;
	state: JobView["state"];
	stage: string | null;
	progress_json: string | null;
	result_json: string | null;
	error_code: string | null;
	error_message: string | null;
	artifact_error: string | null;
	expires_at: string | null;
	cancel_requested: number;
	revision: number;
	created_at: number;
	updated_at: number;
};
export const row = (db: Database, id: string) =>
	db.query("SELECT * FROM compute_jobs WHERE id=?").get(id) as JobRow | null;
export function owned(db: Database, owner: string, id: string) {
	const r = row(db, id);
	if (!r || r.owner !== owner) throw new Error("compute_not_found");
	return r;
}
export function view(db: Database, r: JobRow): JobView {
	const body = JSON.parse(r.body_json) as { code: string };
	const result = r.result_json ? (JSON.parse(r.result_json) as Result) : null;
	const ready = new Set(
		(
			db
				.query("SELECT id FROM compute_artifacts WHERE job_id=?")
				.all(r.id) as Array<{ id: string }>
		).map((a) => a.id),
	);
	return {
		id: r.id,
		state: r.state,
		stage: r.stage,
		code: body.code,
		cancelRequested: !!r.cancel_requested,
		progress: r.progress_json ? JSON.parse(r.progress_json) : null,
		result,
		error: r.error_code
			? {
					code: r.error_code,
					...(r.error_message ? { message: r.error_message } : {}),
				}
			: null,
		artifactError: r.artifact_error,
		artifacts: (result?.artifacts ?? []).map((a) => ({
			...a,
			ready: ready.has(a.id),
		})),
		expiresAt: r.expires_at,
		createdAt: r.created_at,
		updatedAt: r.updated_at,
		revision: r.revision,
	};
}
export function list(db: Database, owner: string) {
	const rows = db
		.query<JobRow, [string]>(
			"SELECT * FROM compute_jobs WHERE owner=? ORDER BY created_at DESC,id LIMIT 50",
		)
		.all(owner);
	return rows.map((r) => view(db, r));
}

export function artifact(
	db: Database,
	owner: string,
	id: string,
	artifactId: string,
) {
	owned(db, owner, id);
	const saved = db
		.query<
			{
				name: string;
				mime: string;
				content: Uint8Array;
			},
			[string, string]
		>("SELECT name,mime,content FROM compute_artifacts WHERE job_id=? AND id=?")
		.get(id, artifactId);
	if (!saved) throw new Error("compute_artifact_not_found");
	return saved;
}
