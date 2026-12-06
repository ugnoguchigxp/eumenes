import type { Database } from "bun:sqlite";
import type { Migration } from "../../../infrastructure/sqlite";

export const migrations: readonly Migration[] = [
	{
		id: "parametric3d/0001-init",
		after: ["queue/0001-init"],
		sql: `
CREATE TABLE parametric3d_projects (
 id TEXT PRIMARY KEY, scope TEXT NOT NULL, title TEXT NOT NULL,
 script TEXT NOT NULL, inspect_json TEXT, saved_revision INTEGER NOT NULL,
 created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL
);
CREATE INDEX parametric3d_projects_scope_updated ON parametric3d_projects(scope, updated_at DESC);
CREATE TABLE parametric3d_works (
 id TEXT PRIMARY KEY, scope TEXT NOT NULL, session_id TEXT NOT NULL UNIQUE,
 project_id TEXT REFERENCES parametric3d_projects(id),
 base_saved_revision INTEGER NOT NULL, draft_revision INTEGER NOT NULL,
 busy_run_id TEXT, title TEXT NOT NULL, script TEXT NOT NULL,
 inspect_json TEXT, rejected_json TEXT, updated_at INTEGER NOT NULL
);
CREATE TABLE parametric3d_receipts (
 id TEXT PRIMARY KEY, project_id TEXT NOT NULL, receipt_json TEXT NOT NULL, input_digest TEXT
);
CREATE TABLE parametric3d_revisions (
 scope TEXT PRIMARY KEY, revision INTEGER NOT NULL
);
`,
	},
];

export type ProjectRow = {
	id: string;
	scope: string;
	title: string;
	script: string;
	inspect_json: string | null;
	saved_revision: number;
	created_at: number;
	updated_at: number;
};
export type WorkRow = {
	id: string;
	scope: string;
	session_id: string;
	project_id: string | null;
	base_saved_revision: number;
	draft_revision: number;
	busy_run_id: string | null;
	title: string;
	script: string;
	inspect_json: string | null;
	rejected_json: string | null;
	updated_at: number;
};
export type StoredReceipt = {
	projectId: string;
	state: string;
	workRef?: string;
	revision?: number;
	savedRevision?: number;
	title?: string;
};

export const getProject = (db: Database, id: string) =>
	db
		.query("SELECT * FROM parametric3d_projects WHERE id=?")
		.get(id) as ProjectRow | null;
export const listProjects = (db: Database, scope: string, limit: number) =>
	db
		.query(
			"SELECT * FROM parametric3d_projects WHERE scope=? ORDER BY updated_at DESC, id LIMIT ?",
		)
		.all(scope, limit) as ProjectRow[];
export function insertProject(
	db: Database,
	row: Pick<
		ProjectRow,
		"id" | "scope" | "title" | "script" | "inspect_json" | "created_at"
	>,
) {
	db.query(
		"INSERT INTO parametric3d_projects(id,scope,title,script,inspect_json,saved_revision,created_at,updated_at) VALUES(?,?,?,?,?,1,?,?)",
	).run(
		row.id,
		row.scope,
		row.title,
		row.script,
		row.inspect_json,
		row.created_at,
		row.created_at,
	);
}
export function updateProject(
	db: Database,
	row: Pick<
		ProjectRow,
		"id" | "title" | "script" | "inspect_json" | "updated_at"
	>,
) {
	db.query(
		"UPDATE parametric3d_projects SET title=?, script=?, inspect_json=?, saved_revision=saved_revision+1, updated_at=? WHERE id=?",
	).run(row.title, row.script, row.inspect_json, row.updated_at, row.id);
}
export function deleteProject(db: Database, id: string) {
	db.query("DELETE FROM parametric3d_projects WHERE id=?").run(id);
}

export const work = (db: Database, id: string) =>
	db
		.query("SELECT * FROM parametric3d_works WHERE id=?")
		.get(id) as WorkRow | null;
export const workBySession = (db: Database, sessionId: string) =>
	db
		.query("SELECT * FROM parametric3d_works WHERE session_id=?")
		.get(sessionId) as WorkRow | null;
export const currentWork = (db: Database, scope: string) =>
	db
		.query(
			"SELECT * FROM parametric3d_works WHERE scope=? ORDER BY updated_at DESC LIMIT 1",
		)
		.get(scope) as WorkRow | null;
export function insertWork(
	db: Database,
	row: Omit<WorkRow, "busy_run_id" | "rejected_json">,
) {
	db.query(
		"INSERT INTO parametric3d_works(id,scope,session_id,project_id,base_saved_revision,draft_revision,busy_run_id,title,script,inspect_json,rejected_json,updated_at) VALUES(?,?,?,?,?,0,NULL,?,?,?,NULL,?)",
	).run(
		row.id,
		row.scope,
		row.session_id,
		row.project_id,
		row.base_saved_revision,
		row.title,
		row.script,
		row.inspect_json,
		row.updated_at,
	);
}
export function updateWork(
	db: Database,
	id: string,
	patch: Partial<
		Pick<
			WorkRow,
			| "project_id"
			| "base_saved_revision"
			| "draft_revision"
			| "busy_run_id"
			| "title"
			| "script"
			| "inspect_json"
			| "rejected_json"
		>
	>,
	now: number,
) {
	const sets = Object.keys(patch).map((key) => `${key}=?`);
	db.query(
		`UPDATE parametric3d_works SET ${[...sets, "updated_at=?"].join(",")} WHERE id=?`,
	).run(...Object.values(patch), now, id);
}
export function deleteWork(db: Database, id: string) {
	db.query("DELETE FROM parametric3d_works WHERE id=?").run(id);
}
export const worksOfProject = (db: Database, id: string) =>
	(
		db
			.query("SELECT COUNT(*) AS n FROM parametric3d_works WHERE project_id=?")
			.get(id) as { n: number }
	).n;

export function bumpRevision(db: Database, scope: string) {
	db.query(
		"INSERT INTO parametric3d_revisions(scope,revision) VALUES(?,1) ON CONFLICT(scope) DO UPDATE SET revision=revision+1",
	).run(scope);
}
export const revision = (db: Database, scope: string) =>
	(
		db
			.query("SELECT revision FROM parametric3d_revisions WHERE scope=?")
			.get(scope) as { revision: number } | null
	)?.revision ?? 0;

export function receipt(db: Database, id: string) {
	const row = db
		.query(
			"SELECT receipt_json,input_digest FROM parametric3d_receipts WHERE id=?",
		)
		.get(id) as { receipt_json: string; input_digest: string | null } | null;
	return row
		? {
				receipt: JSON.parse(row.receipt_json) as StoredReceipt,
				digest: row.input_digest,
			}
		: null;
}
export function saveReceipt(
	db: Database,
	id: string,
	value: StoredReceipt,
	digest: string,
) {
	db.query(
		"INSERT INTO parametric3d_receipts(id,project_id,receipt_json,input_digest) VALUES(?,?,?,?)",
	).run(id, value.projectId, JSON.stringify(value), digest);
}
