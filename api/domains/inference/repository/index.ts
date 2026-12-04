import type { Database } from "bun:sqlite";
import type { Migration } from "../../../infrastructure/sqlite";
import type { Purpose, Settings } from "../../settings/contracts";
import type { AnswerAuthority } from "../contracts";
export const migration = `
CREATE TABLE inference_requests (id TEXT PRIMARY KEY,subject TEXT NOT NULL,purpose TEXT NOT NULL,snapshot TEXT NOT NULL,deadline INTEGER NOT NULL,status TEXT NOT NULL DEFAULT 'pending',UNIQUE(subject,purpose));
CREATE TABLE inference_attempts (id TEXT PRIMARY KEY,request_id TEXT NOT NULL REFERENCES inference_requests(id),source TEXT NOT NULL,connection_id TEXT,resource_id TEXT,model TEXT,status TEXT NOT NULL,reason TEXT,started INTEGER NOT NULL,ended INTEGER,accepted INTEGER NOT NULL DEFAULT 0,input_tokens INTEGER,output_tokens INTEGER);
CREATE TABLE inference_probes (id TEXT PRIMARY KEY,target TEXT NOT NULL,status TEXT NOT NULL,error TEXT,revision INTEGER NOT NULL,created INTEGER NOT NULL);
`;
export const parentsMigration = `ALTER TABLE inference_requests ADD COLUMN parents TEXT NOT NULL DEFAULT '[]';`;
export const diagnosticsMigration = `ALTER TABLE inference_attempts ADD COLUMN provider_details TEXT NOT NULL DEFAULT '[]';`;
export const controlMigration = `
ALTER TABLE inference_requests ADD COLUMN mode TEXT NOT NULL DEFAULT 'answer';
ALTER TABLE inference_requests ADD COLUMN output_limit INTEGER;
ALTER TABLE inference_requests ADD COLUMN context_policy TEXT NOT NULL DEFAULT 'legacy';
`;
export const backgroundControlMigration = `CREATE TABLE inference_background_controls (
 request_id TEXT PRIMARY KEY REFERENCES inference_requests(id), binding TEXT NOT NULL
);`;
export interface RequestRow {
	answerAuthority?: AnswerAuthority;
	controlPolicyRequestId: string | null;
	id: string;
	subject: string;
	purpose: Purpose;
	snapshot: Settings;
	deadline: number;
	status: string;
	parents: string[];
	mode: "answer" | "control";
	outputLimit: number | null;
	/** One attempt's own time limit (a toolchain's); null: the LARM and cloud defaults. */
	attemptMs: number | null;
	contextPolicy: "legacy" | "exact";
	/** The control output schema is enforced as a strict provider schema. */
	structuredOutput: boolean;
}

export const INFERENCE_ERROR_RETENTION_MS = 30 * 86_400_000;
export const INFERENCE_ERROR_MAX_ROWS = 5_000;

export interface InferenceErrorRecord {
	id: string;
	requestId: string;
	subject: string;
	purpose: Purpose;
	mode: "answer" | "control";
	source: string;
	connectionId: string | null;
	connectionName: string | null;
	connectionKind: string | null;
	resourceId: string | null;
	model: string | null;
	status: "failed" | "rejected" | "revoked" | "interrupted";
	reason: string | null;
	started: number;
	ended: number;
	inputTokens: number | null;
	outputTokens: number | null;
	billingPath: string | null;
	sessionRole: string | null;
	providerDetails: string;
}

export function insertInferenceError(db: Database, row: InferenceErrorRecord) {
	db.query(
		`INSERT OR REPLACE INTO inference_errors (
	id, request_id, subject, purpose, mode, source,
	connection_id, connection_name, connection_kind, resource_id, model,
	status, reason, started, ended,
	input_tokens, output_tokens, billing_path, session_role, provider_details
) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
	).run(
		row.id,
		row.requestId,
		row.subject,
		row.purpose,
		row.mode,
		row.source,
		row.connectionId,
		row.connectionName,
		row.connectionKind,
		row.resourceId,
		row.model,
		row.status,
		row.reason,
		row.started,
		row.ended,
		row.inputTokens,
		row.outputTokens,
		row.billingPath,
		row.sessionRole,
		row.providerDetails,
	);
}

export function listInferenceErrors(
	db: Database,
	limit = 100,
): InferenceErrorRecord[] {
	const bounded = Math.max(1, Math.min(500, Math.floor(limit)));
	return db
		.query(
			`SELECT id, request_id AS requestId, subject, purpose, mode, source,
	connection_id AS connectionId, connection_name AS connectionName,
	connection_kind AS connectionKind, resource_id AS resourceId, model,
	status, reason, started, ended,
	input_tokens AS inputTokens, output_tokens AS outputTokens,
	billing_path AS billingPath, session_role AS sessionRole,
	provider_details AS providerDetails
FROM inference_errors
ORDER BY started DESC, id DESC
LIMIT ?`,
		)
		.all(bounded) as InferenceErrorRecord[];
}

export function hasPrunableInferenceErrors(
	db: Database,
	now = Date.now(),
	retentionMs = INFERENCE_ERROR_RETENTION_MS,
	maxRows = INFERENCE_ERROR_MAX_ROWS,
): boolean {
	const cutoff = now - retentionMs;
	const expired = db
		.query("SELECT 1 FROM inference_errors WHERE started < ? LIMIT 1")
		.get(cutoff);
	if (expired) return true;
	const total =
		(
			db.query("SELECT COUNT(*) AS count FROM inference_errors").get() as {
				count: number;
			} | null
		)?.count ?? 0;
	return total > maxRows;
}

export function pruneInferenceErrors(
	db: Database,
	now = Date.now(),
	retentionMs = INFERENCE_ERROR_RETENTION_MS,
	maxRows = INFERENCE_ERROR_MAX_ROWS,
): number {
	const cutoff = now - retentionMs;
	let removed = db
		.query("DELETE FROM inference_errors WHERE started < ?")
		.run(cutoff).changes;
	const total =
		(
			db.query("SELECT COUNT(*) AS count FROM inference_errors").get() as {
				count: number;
			} | null
		)?.count ?? 0;
	if (total > maxRows) {
		removed += db
			.query(
				`DELETE FROM inference_errors
WHERE id IN (
	SELECT id FROM inference_errors
	ORDER BY started DESC, id DESC
	LIMIT -1 OFFSET ?
)`,
			)
			.run(maxRows).changes;
	}
	return removed;
}

/** Named migrations of this domain; the SQL above is frozen once deployed. */
export const migrations: readonly Migration[] = [
	{ id: "inference/0001-init", sql: migration },
	{ id: "inference/0002-parents", sql: parentsMigration },
	{ id: "inference/0003-diagnostics", sql: diagnosticsMigration },
	{ id: "inference/0004-control", sql: controlMigration },
	{ id: "inference/0005-background-control", sql: backgroundControlMigration },
	{
		id: "inference/0006-control-engine",
		after: ["inference/0005-background-control"],
		sql: "ALTER TABLE inference_requests ADD COLUMN control_engine TEXT NOT NULL DEFAULT 'larm' CHECK(control_engine IN ('larm','codex_luna'));",
	},
	{
		id: "inference/0007-control-policy-binding",
		sql: "ALTER TABLE inference_requests ADD COLUMN control_policy_request_id TEXT;",
		after: ["inference/0006-control-engine"],
	},
	{
		id: "inference/0008-structured-output",
		sql: "ALTER TABLE inference_requests ADD COLUMN structured_output INTEGER NOT NULL DEFAULT 0 CHECK(structured_output IN (0,1));",
		after: ["inference/0007-control-policy-binding"],
	},
	{
		// Per call: the session lifetime it ran with, the task it belongs to, the billing path and agent session it used,
		// the references (conversation message ids, memory item ids) an agent attempt was built from, and the prompt-cache usage and cost the provider reported.
		id: "inference/0009-agent-sessions",
		after: ["inference/0008-structured-output"],
		sql: `ALTER TABLE inference_attempts ADD COLUMN session_role TEXT CHECK(session_role IN ('main','subagent','auxiliary'));
ALTER TABLE inference_attempts ADD COLUMN task_id TEXT;
ALTER TABLE inference_attempts ADD COLUMN billing_path TEXT;
ALTER TABLE inference_attempts ADD COLUMN agent_session_id TEXT;
ALTER TABLE inference_attempts ADD COLUMN cache_read_tokens INTEGER;
ALTER TABLE inference_attempts ADD COLUMN cache_creation_tokens INTEGER;
ALTER TABLE inference_attempts ADD COLUMN cost_usd REAL;
CREATE TABLE inference_agent_sessions (
	id TEXT PRIMARY KEY,
	role TEXT NOT NULL CHECK(role IN ('main','subagent')),
	task_id TEXT,
	connection_id TEXT NOT NULL,
	auth TEXT NOT NULL CHECK(auth IN ('subscription','api-key')),
	model TEXT NOT NULL,
	learned_context_window INTEGER,
	created INTEGER NOT NULL,
	updated INTEGER NOT NULL
);
CREATE UNIQUE INDEX inference_agent_sessions_main ON inference_agent_sessions(connection_id, auth, model) WHERE role='main';
CREATE UNIQUE INDEX inference_agent_sessions_task ON inference_agent_sessions(task_id, connection_id, auth, model) WHERE role='subagent';`,
	},
	{
		// Keep 0009 byte-for-byte as deployed. Revocable attempt references were added later.
		id: "inference/0010-attempt-refs",
		after: ["inference/0009-agent-sessions"],
		sql: `ALTER TABLE inference_attempts ADD COLUMN refs TEXT;
CREATE INDEX inference_attempts_revocable ON inference_attempts(status, request_id) WHERE refs IS NOT NULL AND accepted=0;`,
	},
	{
		// The CHECK on the old column cannot admit the model-neutral engine name: replace the column.
		id: "inference/0011-control-engine-codex",
		after: ["inference/0010-attempt-refs"],
		sql: `ALTER TABLE inference_requests ADD COLUMN control_engine_next TEXT NOT NULL DEFAULT 'larm' CHECK(control_engine_next IN ('larm','codex'));
UPDATE inference_requests SET control_engine_next=CASE WHEN control_engine='larm' THEN 'larm' ELSE 'codex' END;
ALTER TABLE inference_requests DROP COLUMN control_engine;
ALTER TABLE inference_requests RENAME COLUMN control_engine_next TO control_engine;`,
	},
	{
		// `input_tokens` is the total input including the cache. A Claude Agent SDK call used to record only the part
		// after the last cache breakpoint, so its cache counters are added. The path comes from the saved connection's
		// kind; an attempt whose connection is gone or of another kind keeps its value.
		id: "inference/0012-total-input-tokens",
		after: ["inference/0011-control-engine-codex", "settings/0001-init"],
		sql: `UPDATE inference_attempts
SET input_tokens=coalesce(input_tokens,0)+coalesce(cache_read_tokens,0)+coalesce(cache_creation_tokens,0)
WHERE (cache_read_tokens IS NOT NULL OR cache_creation_tokens IS NOT NULL)
AND connection_id IN (
	SELECT json_extract(c.value,'$.id') FROM settings_document d, json_each(d.document,'$.connections') c
	WHERE json_extract(c.value,'$.kind')='claude-agent-sdk'
);`,
	},
	{
		id: "inference/0013-attempt-limit",
		after: ["inference/0011-control-engine-codex"],
		sql: "ALTER TABLE inference_requests ADD COLUMN attempt_ms INTEGER;",
	},
	{
		id: "inference/0014-usage",
		after: [
			"inference/0013-attempt-limit",
			"inference/0012-total-input-tokens",
		],
		sql: `
ALTER TABLE inference_attempts ADD COLUMN connection_name TEXT;
ALTER TABLE inference_attempts ADD COLUMN connection_kind TEXT;
ALTER TABLE inference_attempts ADD COLUMN usage_model TEXT;
ALTER TABLE inference_attempts ADD COLUMN usage_observed INTEGER NOT NULL DEFAULT 0;
ALTER TABLE inference_attempts ADD COLUMN reasoning_tokens INTEGER;
CREATE INDEX inference_usage_started ON inference_attempts(started,billing_path);
`,
	},
	{
		// Normal inference execution stays in memory; only lightweight error records persist in SQLite.
		id: "inference/0015-errors-only",
		after: ["inference/0014-usage"],
		sql: `CREATE TABLE inference_errors (
	id TEXT PRIMARY KEY,
	request_id TEXT NOT NULL,
	subject TEXT NOT NULL,
	purpose TEXT NOT NULL,
	mode TEXT NOT NULL,
	source TEXT NOT NULL,
	connection_id TEXT,
	connection_name TEXT,
	connection_kind TEXT,
	resource_id TEXT,
	model TEXT,
	status TEXT NOT NULL CHECK(status IN ('failed','rejected','revoked','interrupted')),
	reason TEXT,
	started INTEGER NOT NULL,
	ended INTEGER NOT NULL,
	input_tokens INTEGER,
	output_tokens INTEGER,
	billing_path TEXT,
	session_role TEXT,
	provider_details TEXT NOT NULL DEFAULT '[]'
);
CREATE INDEX inference_errors_started ON inference_errors(started DESC, id);
CREATE INDEX inference_errors_purpose_started ON inference_errors(purpose, started DESC);
INSERT INTO inference_errors (
	id, request_id, subject, purpose, mode, source,
	connection_id, connection_name, connection_kind, resource_id, model,
	status, reason, started, ended,
	input_tokens, output_tokens, billing_path, session_role, provider_details
)
SELECT
	a.id, a.request_id, r.subject, r.purpose, r.mode, a.source,
	a.connection_id, a.connection_name, a.connection_kind, a.resource_id, a.model,
	a.status, a.reason, a.started, COALESCE(a.ended, a.started),
	a.input_tokens, a.output_tokens, a.billing_path, a.session_role,
	COALESCE(a.provider_details, '[]')
FROM inference_attempts a
JOIN inference_requests r ON r.id = a.request_id
WHERE a.status IN ('failed', 'interrupted', 'revoked')
	AND COALESCE(a.reason, '') <> 'cancelled'
	AND a.started >= (CAST(strftime('%s', 'now') AS INTEGER) - 30 * 86400) * 1000;
DROP TABLE IF EXISTS inference_background_controls;
DROP TABLE IF EXISTS inference_attempts;
DROP TABLE IF EXISTS inference_requests;`,
	},
];
