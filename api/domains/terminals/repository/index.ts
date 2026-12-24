import type { Database } from "bun:sqlite";
import type { Migration } from "../../../infrastructure/sqlite";
import type {
	RequestReason,
	RequestState,
	RequestTarget,
	SessionMode,
	SessionOwner,
	TerminalEvent,
	TerminalEventKind,
	TerminalEventSource,
} from "../contracts";

/**
 * The durable outbox of requests for Claude Code. A request is saved inside the caller's writer
 * transaction and only sent after it committed; every later change is a guarded update
 * (`expected state -> new state`), so a final state is never overwritten.
 */
const migration = `
CREATE TABLE terminal_requests (
 id TEXT PRIMARY KEY,
 digest TEXT NOT NULL,
 state TEXT NOT NULL CHECK(state IN ('queued','sending','delivered','started','completed','interrupted','ended','unknown','cancelled')),
 reason TEXT,
 owner TEXT NOT NULL,
 target TEXT NOT NULL CHECK(target IN ('new','conversation','current')),
 mode TEXT NOT NULL CHECK(mode IN ('work','commit')),
 project_id TEXT NOT NULL,
 task TEXT NOT NULL,
 prompt TEXT NOT NULL,
 origin TEXT NOT NULL CHECK(origin IN ('board','conversation')),
 conversation_id TEXT,
 claude_session_id TEXT,
 exclusive_group TEXT,
 terminal_session_id TEXT,
 terminal_run INTEGER,
 prompt_id TEXT,
 last_report TEXT,
 files_json TEXT NOT NULL DEFAULT '[]',
 created_at TEXT NOT NULL,
 updated_at TEXT NOT NULL
);
CREATE INDEX terminal_requests_state ON terminal_requests(state);
CREATE INDEX terminal_requests_session ON terminal_requests(terminal_session_id, state);
`;

/** Widens the origin CHECK to include 'execution' (work started by an agent execution). */
const originExecutionMigration = `
CREATE TABLE terminal_requests_next (
 id TEXT PRIMARY KEY,
 digest TEXT NOT NULL,
 state TEXT NOT NULL CHECK(state IN ('queued','sending','delivered','started','completed','interrupted','ended','unknown','cancelled')),
 reason TEXT,
 owner TEXT NOT NULL,
 target TEXT NOT NULL CHECK(target IN ('new','conversation','current')),
 mode TEXT NOT NULL CHECK(mode IN ('work','commit')),
 project_id TEXT NOT NULL,
 task TEXT NOT NULL,
 prompt TEXT NOT NULL,
 origin TEXT NOT NULL CHECK(origin IN ('board','conversation','execution')),
 conversation_id TEXT,
 claude_session_id TEXT,
 exclusive_group TEXT,
 terminal_session_id TEXT,
 terminal_run INTEGER,
 prompt_id TEXT,
 last_report TEXT,
 files_json TEXT NOT NULL DEFAULT '[]',
 created_at TEXT NOT NULL,
 updated_at TEXT NOT NULL
);
INSERT INTO terminal_requests_next(id,digest,state,reason,owner,target,mode,project_id,task,prompt,
 origin,conversation_id,claude_session_id,exclusive_group,terminal_session_id,terminal_run,prompt_id,
 last_report,files_json,created_at,updated_at)
SELECT id,digest,state,reason,owner,target,mode,project_id,task,prompt,
 origin,conversation_id,claude_session_id,exclusive_group,terminal_session_id,terminal_run,prompt_id,
 last_report,files_json,created_at,updated_at FROM terminal_requests;
DROP TABLE terminal_requests;
ALTER TABLE terminal_requests_next RENAME TO terminal_requests;
CREATE INDEX terminal_requests_state ON terminal_requests(state);
CREATE INDEX terminal_requests_session ON terminal_requests(terminal_session_id, state);
`;

const steerMigration = `
ALTER TABLE terminal_requests ADD COLUMN steer_target_id TEXT;
ALTER TABLE terminal_requests ADD COLUMN steer_batch_id TEXT;
CREATE INDEX terminal_requests_steer ON terminal_requests(steer_target_id, steer_batch_id)
 WHERE steer_target_id IS NOT NULL;
`;

const steerMissedMigration = `
ALTER TABLE terminal_requests ADD COLUMN steer_missed INTEGER NOT NULL DEFAULT 0 CHECK (steer_missed IN (0, 1));
`;

const terminalEventsMigration = `
CREATE TABLE terminal_events (
	seq INTEGER PRIMARY KEY AUTOINCREMENT,
	id TEXT NOT NULL UNIQUE,
	conversation_id TEXT,
	terminal_session_id TEXT NOT NULL,
	terminal_run INTEGER NOT NULL,
	kind TEXT NOT NULL CHECK(kind IN ('started','steered','stopped','completed','waiting')),
	source TEXT NOT NULL CHECK(source IN ('request','queued_steer','manual')),
	attempt_id TEXT,
	steer_request_id TEXT,
	prompt_id TEXT,
	reason TEXT,
	summary TEXT,
	files_json TEXT NOT NULL DEFAULT '[]',
	created_at TEXT NOT NULL
);
CREATE INDEX terminal_events_conversation ON terminal_events(conversation_id, seq);
CREATE INDEX terminal_events_session ON terminal_events(terminal_session_id, terminal_run, seq);
`;

/** Named migrations of this domain; the SQL above is frozen once deployed. */
export const migrations: readonly Migration[] = [
	{
		id: "terminals/0001-requests",
		sql: migration,
		after: ["queue/0001-init"],
	},
	{
		id: "terminals/0002-request-origin-execution",
		sql: originExecutionMigration,
		after: ["terminals/0001-requests"],
	},
	{
		id: "terminals/0003-request-steer",
		sql: steerMigration,
		after: ["terminals/0002-request-origin-execution"],
	},
	{
		id: "terminals/0004-request-steer-missed",
		sql: steerMissedMigration,
		after: ["terminals/0003-request-steer"],
	},
	{
		id: "terminals/0005-terminal-events",
		sql: terminalEventsMigration,
		after: ["terminals/0004-request-steer-missed"],
	},
	{
		id: "terminals/0006-direct-reservations",
		after: ["terminals/0005-terminal-events"],
		sql: `
		CREATE TABLE terminal_direct_reservations (
			session_id TEXT NOT NULL,
			workspace_ref TEXT NOT NULL,
			observed_at TEXT NOT NULL,
			PRIMARY KEY(session_id,workspace_ref)
		);
		`,
	},
];

/** A saved request, including the text to send. */
export type RequestRow = {
	id: string;
	digest: string;
	state: RequestState;
	reason?: RequestReason;
	owner: SessionOwner;
	target: RequestTarget;
	mode: SessionMode;
	projectId: string;
	task: string;
	prompt: string;
	origin: "board" | "conversation" | "execution";
	conversationId?: string;
	claudeSessionId?: string;
	exclusiveGroup?: "kanban";
	terminalSessionId?: string;
	terminalRun?: number;
	promptId?: string;
	steerTargetId?: string;
	steerMissed?: true;
	lastReport?: string;
	files: string[];
	createdAt: string;
	updatedAt: string;
};

type Row = Record<string, unknown>;
const text = <T extends string>(value: unknown) =>
	typeof value === "string" ? (value as T) : undefined;

function map(r: Row): RequestRow {
	return {
		id: r.id as string,
		digest: r.digest as string,
		state: r.state as RequestState,
		...(r.reason ? { reason: r.reason as RequestReason } : {}),
		owner: r.owner as SessionOwner,
		target: r.target as RequestTarget,
		mode: r.mode as SessionMode,
		projectId: r.project_id as string,
		task: r.task as string,
		prompt: r.prompt as string,
		origin: r.origin as RequestRow["origin"],
		...(r.conversation_id ? { conversationId: text(r.conversation_id)! } : {}),
		...(r.claude_session_id
			? { claudeSessionId: text(r.claude_session_id)! }
			: {}),
		...(r.exclusive_group ? { exclusiveGroup: "kanban" as const } : {}),
		...(r.terminal_session_id
			? { terminalSessionId: text(r.terminal_session_id)! }
			: {}),
		...(typeof r.terminal_run === "number"
			? { terminalRun: r.terminal_run }
			: {}),
		...(r.prompt_id ? { promptId: text(r.prompt_id)! } : {}),
		...(r.steer_target_id ? { steerTargetId: text(r.steer_target_id)! } : {}),
		...(r.steer_missed === 1 ? { steerMissed: true } : {}),
		...(r.last_report ? { lastReport: text(r.last_report)! } : {}),
		files: JSON.parse(r.files_json as string) as string[],
		createdAt: r.created_at as string,
		updatedAt: r.updated_at as string,
	};
}

export type NewRequest = Omit<
	RequestRow,
	| "state"
	| "reason"
	| "terminalSessionId"
	| "terminalRun"
	| "promptId"
	| "steerTargetId"
	| "steerMissed"
	| "lastReport"
	| "files"
	| "updatedAt"
>;

export function insert(db: Database, request: NewRequest) {
	db.query(
		`INSERT INTO terminal_requests (id, digest, state, owner, target, mode, project_id, task, prompt, origin, conversation_id, claude_session_id, exclusive_group, created_at, updated_at)
		 VALUES (?, ?, 'queued', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
	).run(
		request.id,
		request.digest,
		request.owner,
		request.target,
		request.mode,
		request.projectId,
		request.task,
		request.prompt,
		request.origin,
		request.conversationId ?? null,
		request.claudeSessionId ?? null,
		request.exclusiveGroup ?? null,
		request.createdAt,
		request.createdAt,
	);
}

export function get(db: Database, id: string): RequestRow | null {
	const row = db
		.query("SELECT * FROM terminal_requests WHERE id = ?")
		.get(id) as Row | null;
	return row ? map(row) : null;
}

/** Queued requests, oldest first. */
/** Latest saved observation of a direct PTY, for comparing its lifetime with a host reboot. */
export function latestDirectTerminalActivityInTransaction(
	db: Database,
	sessionId: string,
	workspaceRef: string,
): string | null {
	return (
		db
			.query<{ updatedAt: string | null }, [string, string, string, string]>(
				`SELECT MAX(observed) AS updatedAt FROM (
					SELECT updated_at AS observed FROM terminal_requests WHERE terminal_session_id=? AND project_id=? AND owner='direct'
					UNION ALL SELECT observed_at FROM terminal_direct_reservations WHERE session_id=? AND workspace_ref=?
				)`,
			)
			.get(sessionId, workspaceRef, sessionId, workspaceRef)?.updatedAt ?? null
	);
}

export function observeDirectReservation(
	db: Database,
	sessionId: string,
	workspaceRef: string,
	at: string,
) {
	db.run(
		`INSERT INTO terminal_direct_reservations VALUES(?,?,?)
		ON CONFLICT(session_id,workspace_ref) DO UPDATE SET observed_at=excluded.observed_at`,
		[sessionId, workspaceRef, at],
	);
}

export function eraseDirectReservation(
	db: Database,
	sessionId: string,
	workspaceRef: string,
) {
	db.run(
		"DELETE FROM terminal_direct_reservations WHERE session_id=? AND workspace_ref=?",
		[sessionId, workspaceRef],
	);
}

export function queued(db: Database): RequestRow[] {
	return (
		db
			.query(
				"SELECT * FROM terminal_requests WHERE state = 'queued' AND steer_target_id IS NULL ORDER BY rowid",
			)
			.all() as Row[]
	).map(map);
}

export const hasQueued = (db: Database) =>
	db
		.query(
			"SELECT 1 AS one FROM terminal_requests WHERE state = 'queued' AND steer_target_id IS NULL LIMIT 1",
		)
		.get() !== null;

export function conversationQueue(
	db: Database,
	conversationId: string,
): RequestRow[] {
	return (
		db
			.query(
				`SELECT * FROM terminal_requests
		 WHERE conversation_id = ? AND owner = 'direct' AND origin IN ('conversation', 'execution')
		   AND mode = 'work' AND target = 'current' AND (
		     state = 'queued' OR (steer_target_id IS NOT NULL AND state IN ('sending','delivered'))
		     OR rowid IN (
		         SELECT rowid FROM terminal_requests WHERE conversation_id = ?
		           AND (steer_missed = 1 OR steer_target_id IS NOT NULL)
		           AND state NOT IN ('queued','cancelled')
		         ORDER BY updated_at DESC, rowid DESC LIMIT 10
		     )
		   )
		 ORDER BY rowid`,
			)
			.all(conversationId, conversationId) as Row[]
	).map(map);
}

export function reserveSteer(
	db: Database,
	id: string,
	targetId: string,
	at: string,
): boolean {
	return (
		db
			.query(
				`UPDATE terminal_requests SET steer_target_id = ?, steer_missed = 0, updated_at = ?
	 WHERE id = ? AND state = 'queued' AND steer_target_id IS NULL`,
			)
			.run(targetId, at, id).changes > 0
	);
}

export function hasSteerWork(
	db: Database,
	targetId: string,
	kind: "claim" | "received",
): boolean {
	return (
		db
			.query(
				"SELECT 1 FROM terminal_requests WHERE steer_target_id = ? AND state = ? LIMIT 1",
			)
			.get(targetId, kind === "claim" ? "queued" : "sending") !== null
	);
}

/** At most one queued request can be handed out on a particular tool batch. */
export function claimSteer(
	db: Database,
	targetId: string,
	batchId: string,
	at: string,
): RequestRow | null {
	const row = db
		.query(
			`UPDATE terminal_requests
	 SET state = 'sending', steer_batch_id = ?, updated_at = ?
	 WHERE rowid = (
	   SELECT rowid FROM terminal_requests WHERE steer_target_id = ? AND state = 'queued'
	   ORDER BY rowid LIMIT 1
	 ) AND NOT EXISTS (
	   SELECT 1 FROM terminal_requests WHERE steer_target_id = ? AND steer_batch_id = ?
	 ) RETURNING *`,
		)
		.get(batchId, at, targetId, targetId, batchId) as Row | null;
	return row ? map(row) : null;
}

export function acknowledgeSteer(
	db: Database,
	id: string,
	targetId: string,
	batchId: string,
	at: string,
): boolean {
	return (
		db
			.query(
				`UPDATE terminal_requests SET state = 'delivered', updated_at = ?
	 WHERE id = ? AND steer_target_id = ? AND steer_batch_id = ? AND state = 'sending'`,
			)
			.run(at, id, targetId, batchId).changes > 0
	);
}

export function settleSteers(
	db: Database,
	targetId: string,
	outcome: Change,
	at: string,
): RequestRow[] {
	const rows = db
		.query(
			`UPDATE terminal_requests SET
		state = CASE state WHEN 'queued' THEN 'queued' WHEN 'sending' THEN 'unknown' ELSE ? END,
		reason = CASE state WHEN 'queued' THEN NULL WHEN 'sending' THEN 'steer_unconfirmed' ELSE ? END,
		steer_missed = CASE state WHEN 'queued' THEN 1 ELSE steer_missed END,
		steer_target_id = CASE state WHEN 'queued' THEN NULL ELSE steer_target_id END,
		updated_at = ?
		WHERE steer_target_id = ? AND state IN ('queued','sending','delivered')
		RETURNING *`,
		)
		.all(outcome.state, outcome.reason ?? null, at, targetId) as Row[];
	return rows.filter((r) => r.state !== "queued").map(map);
}

/** Requests that are not final, oldest first (startup recovery). */
export function open(db: Database): RequestRow[] {
	return (
		db
			.query(
				"SELECT * FROM terminal_requests WHERE state IN ('queued','sending','delivered','started') ORDER BY rowid",
			)
			.all() as Row[]
	).map(map);
}

export type Change = {
	state: RequestState;
	reason?: RequestReason;
	terminalSessionId?: string;
	terminalRun?: number;
	promptId?: string;
	lastReport?: string;
	files?: readonly string[];
};

/**
 * Moves a request to a new state only while it is in one of the `from` states. Returns whether
 * it moved: false means another writer got there first and nothing changed.
 */
export function transition(
	db: Database,
	id: string,
	from: readonly RequestState[],
	change: Change,
	at: string,
): boolean {
	const result = db
		.query(
			`UPDATE terminal_requests SET
			   state = ?, reason = ?,
			   terminal_session_id = COALESCE(?, terminal_session_id),
			   terminal_run = COALESCE(?, terminal_run),
			   prompt_id = COALESCE(?, prompt_id),
			   last_report = COALESCE(?, last_report),
			   files_json = COALESCE(?, files_json),
			   updated_at = ?
			 WHERE id = ? AND state IN (${from.map(() => "?").join(",")})`,
		)
		.run(
			change.state,
			change.reason ?? null,
			change.terminalSessionId ?? null,
			change.terminalRun ?? null,
			change.promptId ?? null,
			change.lastReport ?? null,
			change.files ? JSON.stringify(change.files) : null,
			at,
			id,
			...from,
		);
	return result.changes > 0;
}

const FINAL_STATES = "'completed','interrupted','ended','unknown','cancelled'";

/**
 * Deletes final requests last changed before `cutoff`, then all but the newest `keep` final
 * ones. Open requests are never touched. Returns how many rows were deleted.
 */
export function pruneFinal(db: Database, cutoff: string, keep: number): number {
	const aged = db
		.query(
			`DELETE FROM terminal_requests WHERE state IN (${FINAL_STATES}) AND updated_at < ?`,
		)
		.run(cutoff).changes;
	const surplus = db
		.query(
			`DELETE FROM terminal_requests WHERE state IN (${FINAL_STATES}) AND rowid NOT IN (
			   SELECT rowid FROM terminal_requests WHERE state IN (${FINAL_STATES})
			   ORDER BY updated_at DESC, rowid DESC LIMIT ?)`,
		)
		.run(keep).changes;
	return aged + surplus;
}

type EventRow = {
	seq: number;
	id: string;
	conversation_id: string | null;
	terminal_session_id: string;
	terminal_run: number;
	kind: TerminalEventKind;
	source: TerminalEventSource;
	attempt_id: string | null;
	steer_request_id: string | null;
	prompt_id: string | null;
	reason: string | null;
	summary: string | null;
	files_json: string;
	created_at: string;
};

export type NewTerminalEvent = {
	id: string;
	conversationId?: string | null;
	terminalSessionId: string;
	terminalRun: number;
	kind: TerminalEventKind;
	source: TerminalEventSource;
	attemptId?: string | null;
	steerRequestId?: string | null;
	promptId?: string | null;
	reason?: string | null;
	summary?: string | null;
	files?: readonly string[];
	createdAt: string;
};

function toEvent(row: EventRow): TerminalEvent {
	let files: string[] = [];
	try {
		const parsed = JSON.parse(row.files_json);
		if (Array.isArray(parsed)) {
			files = parsed.filter((v): v is string => typeof v === "string");
		}
	} catch {
		files = [];
	}
	return {
		seq: row.seq,
		id: row.id,
		conversationId: row.conversation_id,
		terminalSessionId: row.terminal_session_id,
		terminalRun: row.terminal_run,
		kind: row.kind,
		source: row.source,
		attemptId: row.attempt_id,
		steerRequestId: row.steer_request_id,
		promptId: row.prompt_id,
		reason: row.reason,
		summary: row.summary,
		files,
		createdAt: row.created_at,
	};
}

export function insertEvent(
	db: Database,
	input: NewTerminalEvent,
): TerminalEvent | null {
	const filesJson = JSON.stringify(input.files ? [...input.files] : []);
	const row = db
		.query(
			`INSERT OR IGNORE INTO terminal_events (
				id, conversation_id, terminal_session_id, terminal_run,
				kind, source, attempt_id, steer_request_id, prompt_id,
				reason, summary, files_json, created_at
			) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
			RETURNING *`,
		)
		.get(
			input.id,
			input.conversationId ?? null,
			input.terminalSessionId,
			input.terminalRun,
			input.kind,
			input.source,
			input.attemptId ?? null,
			input.steerRequestId ?? null,
			input.promptId ?? null,
			input.reason ?? null,
			input.summary ?? null,
			filesJson,
			input.createdAt,
		) as EventRow | null;
	return row ? toEvent(row) : null;
}

/** One indexed head lookup per conversation in the same statement, without event bodies. */
export function eventHeads(db: Database, conversationIds: readonly string[]) {
	return db
		.query<{ id: string; seq: number | null }, [string]>(
			`SELECT ids.value AS id, (
			SELECT seq FROM terminal_events WHERE conversation_id = ids.value
			ORDER BY seq DESC LIMIT 1
		) AS seq FROM json_each(?) AS ids`,
		)
		.all(JSON.stringify(conversationIds));
}

export function recentEvents(
	db: Database,
	conversationId: string,
	limit: number,
): TerminalEvent[] {
	const rows = db
		.query(
			`SELECT * FROM (
				SELECT * FROM terminal_events
				WHERE conversation_id = ?
				ORDER BY seq DESC
				LIMIT ?
			) ORDER BY seq ASC`,
		)
		.all(conversationId, limit) as EventRow[];
	return rows.map(toEvent);
}

export function eventsAfter(
	db: Database,
	conversationId: string,
	afterSeq: number,
	limit: number,
): TerminalEvent[] {
	const rows = db
		.query(
			`SELECT * FROM terminal_events
			WHERE conversation_id = ? AND seq > ?
			ORDER BY seq ASC
			LIMIT ?`,
		)
		.all(conversationId, afterSeq, limit) as EventRow[];
	return rows.map(toEvent);
}

export function purgeConversationEvents(
	db: Database,
	conversationId: string,
): number {
	return db
		.query("DELETE FROM terminal_events WHERE conversation_id = ?")
		.run(conversationId).changes;
}

export function pruneEvents(
	db: Database,
	cutoff: string,
	retainCount: number,
): number {
	return db
		.query(
			`DELETE FROM terminal_events
			WHERE created_at < ?
			   OR seq NOT IN (SELECT seq FROM terminal_events ORDER BY seq DESC LIMIT ?)`,
		)
		.run(cutoff, retainCount).changes;
}
