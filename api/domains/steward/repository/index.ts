import type { Database } from "bun:sqlite";
import {
	localBatchLimitMigration,
	localHoldItemMigration,
	localHoldMigration,
} from "./local-holds";
import type { Migration } from "../../../infrastructure/sqlite";
import {
	FORGET_KEY,
	SLEEP_KEY,
	type ControlAdoption,
	type DecisionDto,
	type InboxState,
	type StoredRequestKind,
	type StepId,
	type UnitKind,
	type UnitSlot,
	type UnitState,
} from "../contracts";
import { dropEpisodeMigration } from "./drop-episode";
import { activityIndexesMigration } from "./activity-indexes";
import { dropRecallMigration } from "./drop-recall";
import { continuityEventsMigration } from "./events";
import { eventFailureMigration } from "./event-failure";
import { sleepLayerMigration } from "./sleep";
import { sleepPressureMigration } from "./sleep-pressure";
import { targetRequestsMigration } from "./targets";
import { worldGoalsMigration } from "./world-goals";

export * from "./activity";
export * from "./event-failure";
export * from "./events";
export * from "./targets";
export * from "./world-goals";

/**
 * The steward's tables (`steward/0001-init`): execution units, the inference requests they hold, the upkeep
 * control per conversation, the request inbox and the decision records with their reference index.
 */
const migration = `
CREATE TABLE steward_unit (
 id TEXT PRIMARY KEY, conversation_id TEXT NOT NULL,
 kind TEXT NOT NULL CHECK(kind IN ('exchange_step','requests','maintenance')),
 step TEXT NOT NULL, slot TEXT NOT NULL CHECK(slot IN ('reflect','maintenance','recall')),
 targets TEXT NOT NULL, attempt INTEGER NOT NULL DEFAULT 0, forget_seq INTEGER, summary_revision INTEGER,
 state TEXT NOT NULL CHECK(state IN ('open','applied','stale','failed')),
 job_id TEXT, created_at TEXT NOT NULL, closed_at TEXT
);
CREATE UNIQUE INDEX steward_unit_open ON steward_unit(conversation_id, slot) WHERE state = 'open';
CREATE INDEX steward_unit_conversation ON steward_unit(conversation_id, state);
CREATE TABLE steward_request (
 job_id TEXT NOT NULL, step TEXT NOT NULL, request_id TEXT NOT NULL, PRIMARY KEY (job_id, step)
);
CREATE TABLE steward_state (
 conversation_id TEXT PRIMARY KEY, maintenance_revision INTEGER NOT NULL DEFAULT 0,
 maintained_revision INTEGER NOT NULL DEFAULT 0, quiet_steps TEXT NOT NULL DEFAULT '{}',
 next_maintenance_at INTEGER, defer_count INTEGER NOT NULL DEFAULT 0, recall_pending TEXT
);
CREATE TABLE steward_inbox (
 id TEXT PRIMARY KEY, conversation_id TEXT NOT NULL, run_id TEXT NOT NULL, message_id TEXT NOT NULL,
 kind TEXT NOT NULL CHECK(kind IN ('forget','remember','correct')), what TEXT NOT NULL, detail TEXT,
 state TEXT NOT NULL CHECK(state IN ('staged','pending','done','none','discarded')),
 result_code TEXT, failures INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL, resolved_at TEXT
);
CREATE INDEX steward_inbox_conversation ON steward_inbox(conversation_id, state, created_at);
CREATE INDEX steward_inbox_run ON steward_inbox(run_id, state);
CREATE INDEX steward_inbox_message ON steward_inbox(message_id);
CREATE TABLE steward_decision (
 id INTEGER PRIMARY KEY AUTOINCREMENT, conversation_id TEXT NOT NULL, job_id TEXT NOT NULL, step TEXT NOT NULL,
 created_at TEXT NOT NULL, output TEXT, results TEXT, window_version_before INTEGER, window_version_after INTEGER,
 duration_ms INTEGER, output_tokens INTEGER, error_code TEXT
);
CREATE INDEX steward_decision_conversation ON steward_decision(conversation_id, id);
CREATE TABLE steward_decision_ref (
 decision_id INTEGER NOT NULL, ref_type TEXT NOT NULL CHECK(ref_type IN ('item','message','request')),
 ref_id TEXT NOT NULL, PRIMARY KEY (decision_id, ref_type, ref_id)
);
CREATE INDEX steward_decision_ref_target ON steward_decision_ref(ref_type, ref_id);
`;

/** Named migrations of this domain; the SQL above is frozen once deployed. */
const unitSchema = (review: boolean) => `CREATE TABLE steward_unit_next (
 id TEXT PRIMARY KEY, conversation_id TEXT NOT NULL,
 kind TEXT NOT NULL CHECK(kind IN ('requests','world_events','sleep','forget','topics','world_review'${review ? ",'memory_review'" : ""})),
 step TEXT NOT NULL, slot TEXT NOT NULL CHECK(slot IN ('reflect','world','maintenance','topics','world-review'${review ? ",'memory-review'" : ""})),
 targets TEXT NOT NULL, attempt INTEGER NOT NULL DEFAULT 0, forget_seq INTEGER,
 state TEXT NOT NULL CHECK(state IN ('open','applied','stale','failed')),
 job_id TEXT, created_at TEXT NOT NULL, closed_at TEXT, control_adoption TEXT
);
INSERT INTO steward_unit_next SELECT id,conversation_id,kind,step,slot,targets,attempt,forget_seq,
 state,job_id,created_at,closed_at,control_adoption FROM steward_unit;
DROP TABLE steward_unit;
ALTER TABLE steward_unit_next RENAME TO steward_unit;
CREATE UNIQUE INDEX steward_unit_open ON steward_unit(conversation_id, slot) WHERE state = 'open';
CREATE INDEX steward_unit_conversation ON steward_unit(conversation_id, state);
CREATE INDEX steward_unit_last_closed ON steward_unit(conversation_id, slot, closed_at) WHERE state <> 'open' AND closed_at IS NOT NULL;`;
/** Opt-in only. Existing installations keep their original schema. */
export const memoryReviewUnitMigration = {
	id: "steward/0015-memory-review",
	after: ["steward/0014-local-batch-limits", "memory/0020-review"],
	sql: unitSchema(true),
};
export const migrations: readonly Migration[] = [
	{
		id: "steward/0001-init",
		sql: migration,
		after: ["conversation/0001-init"],
	},
	{
		id: "steward/0002-world-goals",
		sql: worldGoalsMigration,
		after: ["steward/0001-init"],
	},
	{
		id: "steward/0003-continuity-events",
		sql: continuityEventsMigration,
		after: ["steward/0002-world-goals"],
	},
	{
		id: "steward/0004-drop-recall",
		sql: dropRecallMigration,
		after: ["steward/0003-continuity-events"],
	},
	{
		id: "steward/0005-drop-episode",
		sql: dropEpisodeMigration,
		after: ["steward/0004-drop-recall"],
	},
	activityIndexesMigration,
	sleepLayerMigration,
	targetRequestsMigration,
	sleepPressureMigration,
	eventFailureMigration,
	{
		id: "steward/0011-control-adoption",
		after: [eventFailureMigration.id],
		sql: "ALTER TABLE steward_unit ADD COLUMN control_adoption TEXT;",
	},
	{
		id: "steward/0012-local-curation",
		after: ["steward/0011-control-adoption", "conversation/0025-topic-index"],
		sql: `
${unitSchema(false)}
${localHoldMigration}
`,
	},
	{
		id: "steward/0013-local-hold-items",
		after: ["steward/0012-local-curation"],
		sql: localHoldItemMigration,
	},
	{
		id: "steward/0014-local-batch-limits",
		after: ["steward/0013-local-hold-items"],
		sql: localBatchLimitMigration,
	},
];

const CHUNK = 200;
function chunks<T>(values: readonly T[]): T[][] {
	const out: T[][] = [];
	for (let i = 0; i < values.length; i += CHUNK)
		out.push(values.slice(i, i + CHUNK));
	return out;
}
const marks = (n: number) => Array.from({ length: n }, () => "?").join(",");

// ---- units ----

export type UnitTargets = {
	/** Identity of the saved stage route when this local unit was queued. */
	localRoute?: string;
	/** Digest of a local input and selection, without the input text. */
	localInput?: string;
	reviewModel?: string;
	/** Per-target keys covered by this local unit (for independent hold/skip/clear). */
	localTargets?: string[];
	/** Number of items in this local unit's batch (for dynamic shrinking on overflow/invalid output). */
	localBatchSize?: number;
	/** The `seq` of the continuity events the memory reflection reads (the ones it settles). */
	seqs?: number[];
	/** Inbox ids of the requests a curate step settles (the forget closure's excluded requests too). */
	requests?: string[];
	/** The unit does not wait for a conversation run (the closure delete of a forget). */
	urgent?: boolean;
	/** State items the library holds excluded that no excluded request names (a restored database): the closure delete takes them. */
	orphans?: string[];
	/** The World events a `world_events` unit curates (the events of one run's messages, at most two). */
	events?: string[];
};
export interface UnitRow {
	id: string;
	conversationId: string;
	kind: UnitKind;
	step: StepId;
	slot: UnitSlot;
	targets: UnitTargets;
	attempt: number;
	forgetSeq: number | null;
	state: UnitState;
	jobId: string | null;
	createdAt: string;
	closedAt: string | null;
}
const unitColumns = `id, conversation_id AS conversationId, kind, step, slot, targets, attempt, forget_seq AS forgetSeq,
 state, job_id AS jobId, created_at AS createdAt, closed_at AS closedAt`;
function mapUnit(row: Record<string, unknown>): UnitRow {
	return {
		...(row as unknown as Omit<UnitRow, "targets">),
		targets: JSON.parse(row.targets as string) as UnitTargets,
	};
}
export function insertUnit(
	db: Database,
	row: Pick<
		UnitRow,
		| "id"
		| "conversationId"
		| "kind"
		| "step"
		| "slot"
		| "targets"
		| "attempt"
		| "createdAt"
	>,
) {
	db.query(
		`INSERT INTO steward_unit (id, conversation_id, kind, step, slot, targets, attempt, state, created_at)
		 VALUES (?,?,?,?,?,?,?, 'open', ?)`,
	).run(
		row.id,
		row.conversationId,
		row.kind,
		row.step,
		row.slot,
		JSON.stringify(row.targets),
		row.attempt,
		row.createdAt,
	);
}
export function readUnit(db: Database, id: string): UnitRow | null {
	const row = db
		.query(`SELECT ${unitColumns} FROM steward_unit WHERE id = ?`)
		.get(id) as Record<string, unknown> | null;
	return row ? mapUnit(row) : null;
}
export function openUnitForJob(db: Database, jobId: string): UnitRow | null {
	const row = db
		.query(
			`SELECT ${unitColumns} FROM steward_unit WHERE job_id=? AND state='open'`,
		)
		.get(jobId) as Record<string, unknown> | null;
	return row ? mapUnit(row) : null;
}
export function openUnitOf(
	db: Database,
	conversationId: string,
	slot: UnitSlot,
): UnitRow | null {
	const row = db
		.query(
			`SELECT ${unitColumns} FROM steward_unit WHERE conversation_id = ? AND slot = ? AND state = 'open'`,
		)
		.get(conversationId, slot) as Record<string, unknown> | null;
	return row ? mapUnit(row) : null;
}
export function setUnitJob(db: Database, id: string, jobId: string) {
	db.query("UPDATE steward_unit SET job_id = ? WHERE id = ?").run(jobId, id);
}
/** What prepare fixes of the unit: the fences it must re-check at settle, and the targets that really fit. */
export function setUnitPrepared(
	db: Database,
	id: string,
	input: {
		forgetSeq: number;
		targets: UnitTargets;
	},
) {
	db.query(
		"UPDATE steward_unit SET forget_seq = ?, targets = ? WHERE id = ? AND state = 'open'",
	).run(input.forgetSeq, JSON.stringify(input.targets), id);
}
/** Closes an open unit; false when it was not open (settled already). */
export function closeUnit(
	db: Database,
	id: string,
	state: Exclude<UnitState, "open">,
	now: string,
	adoption?: ControlAdoption,
): boolean {
	if (adoption)
		return (
			db
				.query(
					"UPDATE steward_unit SET state=?, closed_at=?, control_adoption=? WHERE id=? AND state='open'",
				)
				.run(state, now, JSON.stringify(adoption), id).changes === 1
		);
	return (
		db
			.query(
				"UPDATE steward_unit SET state = ?, closed_at = ? WHERE id = ? AND state = 'open'",
			)
			.run(state, now, id).changes === 1
	);
}
/** Keeps the newest `keep` closed units of a conversation (the open ones always stay). */
export function pruneUnits(db: Database, conversationId: string, keep: number) {
	db.query(
		`DELETE FROM steward_unit WHERE conversation_id = ? AND state <> 'open' AND rowid NOT IN
		 (SELECT rowid FROM steward_unit WHERE conversation_id = ? AND state <> 'open' ORDER BY rowid DESC LIMIT ?)`,
	).run(conversationId, conversationId, keep);
}
/** The conversations that have work now: a request waiting (or excluded) in the inbox, or a unit still open. */
export function conversationsWithWork(db: Database): string[] {
	return (
		db
			.query(
				`SELECT conversation_id AS id FROM steward_unit
				 WHERE state = 'open' AND conversation_id NOT IN ('${SLEEP_KEY}', '${FORGET_KEY}')
				 UNION SELECT conversation_id FROM steward_inbox WHERE state IN ('pending', 'excluded')`,
			)
			.all() as Array<{ id: string }>
	).map((row) => row.id);
}

// ---- inference requests held by a job ----

export function putRequest(
	db: Database,
	jobId: string,
	step: StepId,
	requestId: string,
) {
	db.query(
		"INSERT OR REPLACE INTO steward_request (job_id, step, request_id) VALUES (?,?,?)",
	).run(jobId, step, requestId);
}
export function requestsForJob(db: Database, jobId: string): string[] {
	const rows = db
		.query("SELECT request_id AS id FROM steward_request WHERE job_id = ?")
		.all(jobId) as Array<{ id: string }>;
	return rows.map((row) => row.id);
}
export function dropJobRequests(db: Database, jobId: string) {
	db.query("DELETE FROM steward_request WHERE job_id = ?").run(jobId);
}
/** Removes and returns the requests a job holds (they are released together). */
export function takeRequests(db: Database, jobId: string): string[] {
	const requests = requestsForJob(db, jobId);
	dropJobRequests(db, jobId);
	return requests;
}

export function controlAuthority(
	db: Database,
	id: string,
	jobId: string,
	requestId: string,
) {
	const row = db
		.query<
			{ state: UnitState; control_adoption: string | null },
			[string, string]
		>("SELECT state,control_adoption FROM steward_unit WHERE id=? AND job_id=?")
		.get(id, jobId);
	if (row?.state === "open" && requestsForJob(db, jobId).includes(requestId))
		return "running" as const;
	if (row?.state === "applied" && row.control_adoption) {
		const proof = JSON.parse(row.control_adoption) as ControlAdoption;
		if (proof?.requestId === requestId) return proof;
	}
	return "ended" as const;
}

// ---- inbox ----

export interface InboxRow {
	id: string;
	conversationId: string;
	/** The user's message the request was made in (the conversation message, not an event). */
	sourceRef: string;
	kind: StoredRequestKind;
	what: string;
	detail: string | null;
	state: InboxState;
	resultCode: string | null;
	failures: number;
	createdAt: string;
	resolvedAt: string | null;
	/** An `excluded` forget: what its closure delete removes (JSON of {@link ForgetExclusion}); null otherwise. */
	exclusion: string | null;
	/** A request that names its target in words, as the agency reads it (JSON of `TargetRequest`); null otherwise. */
	request: string | null;
	/** When the user was told that nothing was changed (an unresolved request); null before. */
	toldAt: string | null;
}
/** What the closure delete of an excluded forget removes (the ids the immediate stage excluded). */
export interface ForgetExclusion {
	itemIds: string[];
	messageIds: string[];
	claimIds: string[];
	entityIds: string[];
	goalIds: string[];
}
const inboxColumns = `id, conversation_id AS conversationId, source_ref AS sourceRef, kind, what, detail,
 state, result_code AS resultCode, failures, created_at AS createdAt, resolved_at AS resolvedAt, exclusion, request,
 told_at AS toldAt`;
/** A request waits as `pending` at once. False when the id was already queued (the first stands). */
export function insertInbox(
	db: Database,
	row: Pick<
		InboxRow,
		| "id"
		| "conversationId"
		| "sourceRef"
		| "kind"
		| "what"
		| "detail"
		| "createdAt"
	>,
): boolean {
	return (
		db
			.query(
				`INSERT OR IGNORE INTO steward_inbox (id, conversation_id, source_ref, kind, what, detail, state, created_at)
				 VALUES (?,?,?,?,?,?, 'pending', ?)`,
			)
			.run(
				row.id,
				row.conversationId,
				row.sourceRef,
				row.kind,
				row.what,
				row.detail,
				row.createdAt,
			).changes === 1
	);
}
export function readInbox(db: Database, id: string): InboxRow | null {
	return (
		(db
			.query(`SELECT ${inboxColumns} FROM steward_inbox WHERE id = ?`)
			.get(id) as InboxRow | null) ?? null
	);
}

/** At most two rows are needed to detect an ambiguous goal receipt. */
export function goalRequestsOfSource(
	db: Database,
	conversationId: string,
	sourceRef: string,
): InboxRow[] {
	return db
		.query(
			`SELECT ${inboxColumns} FROM steward_inbox
		 WHERE source_ref = ? AND conversation_id = ? AND kind = 'goal' LIMIT 2`,
		)
		.all(sourceRef, conversationId) as InboxRow[];
}

export function reclassifyGoalRequest(
	db: Database,
	request: InboxRow,
	now: string,
): boolean {
	return (
		db
			.query(
				`UPDATE steward_inbox SET state='none', result_code='reclassified_as_memory',
		 what='', detail=NULL, resolved_at=? WHERE id=? AND kind='goal' AND state=?`,
			)
			.run(now, request.id, request.state).changes === 1
	);
}
export function countOpenInbox(db: Database, conversationId: string): number {
	return (
		db
			.query(
				"SELECT COUNT(*) AS n FROM steward_inbox WHERE conversation_id = ? AND state = 'pending'",
			)
			.get(conversationId) as { n: number }
	).n;
}
export function hasPriorityRequest(db: Database): boolean {
	return (
		db
			.query(
				"SELECT 1 FROM steward_inbox WHERE state IN ('pending','excluded') LIMIT 1",
			)
			.get() !== null
	);
}
/**
 * Pending requests, oldest first. `goal` requests belong to the goal reflection, the others to curate-memory. A
 * request that names its target in words (`request` is kept) is the agency's, never these steps'.
 */
export function pendingInbox(
	db: Database,
	conversationId: string,
	limit: number,
	which: "goal" | "memory" = "memory",
): InboxRow[] {
	return db
		.query(
			`SELECT ${inboxColumns} FROM steward_inbox WHERE conversation_id = ? AND state = 'pending'
			 AND request IS NULL AND kind ${which === "goal" ? "=" : "<>"} 'goal' ORDER BY created_at, id LIMIT ?`,
		)
		.all(conversationId, limit) as InboxRow[];
}
/**
 * A pending forget whose targets were excluded at once (the redesign, section 9.2): it waits for the closure delete.
 * False when the request is not pending. The words stay until it ends: the closure may need them to report.
 */
export function markExcluded(
	db: Database,
	id: string,
	exclusion: ForgetExclusion,
): boolean {
	return (
		db
			.query(
				"UPDATE steward_inbox SET state = 'excluded', exclusion = ?, request = NULL WHERE id = ? AND kind = 'forget' AND state = 'pending'",
			)
			.run(JSON.stringify(exclusion), id).changes === 1
	);
}
/** Excluded forgets waiting for their closure delete, oldest first. */
export function excludedInbox(db: Database, limit: number): InboxRow[] {
	return db
		.query(
			`SELECT ${inboxColumns} FROM steward_inbox WHERE state = 'excluded' ORDER BY created_at, id LIMIT ?`,
		)
		.all(limit) as InboxRow[];
}
/** The State items every excluded request names (the ones whose closure delete is on its way). */
export function excludedItemIds(db: Database): string[] {
	return (
		db
			.query(
				"SELECT exclusion FROM steward_inbox WHERE state = 'excluded' AND exclusion IS NOT NULL",
			)
			.all() as Array<{ exclusion: string }>
	).flatMap((row) => (JSON.parse(row.exclusion) as ForgetExclusion).itemIds);
}
/**
 * Ends a request (done or none): its words are no longer kept (section 6). `afterForget`: the request was
 * resolved in the same transaction as a forget whose purge already ended it as `forgotten` (its own message is among
 * the blocked ones); the resolution the curation reached replaces that ending.
 */
export function resolveInbox(
	db: Database,
	id: string,
	state: Extract<InboxState, "done" | "none">,
	code: string | null,
	now: string,
	afterForget = false,
): boolean {
	return (
		db
			.query(
				`UPDATE steward_inbox SET state = ?, result_code = ?, what = '', detail = NULL, exclusion = NULL, request = NULL, resolved_at = ?
				 WHERE id = ? AND (state IN ('pending','excluded') OR (? = 1 AND state = 'none' AND result_code = 'forgotten'))`,
			)
			.run(state, code, now, id, afterForget ? 1 : 0).changes === 1
	);
}
export function bumpInboxFailure(db: Database, id: string): number {
	db.query(
		"UPDATE steward_inbox SET failures = failures + 1 WHERE id = ? AND state IN ('pending','excluded')",
	).run(id);
	return (
		(
			db.query("SELECT failures FROM steward_inbox WHERE id = ?").get(id) as {
				failures: number;
			} | null
		)?.failures ?? 0
	);
}
/** Open requests that stand on forgotten messages: they end as `none`, the words are cleared. */
export function endInboxOfMessages(
	db: Database,
	messageIds: readonly string[],
	code: string,
	now: string,
) {
	for (const part of chunks(messageIds))
		db.query(
			`UPDATE steward_inbox SET state = 'none', result_code = ?, what = '', detail = NULL, request = NULL, resolved_at = ?
			 WHERE state = 'pending' AND source_ref IN (${marks(part.length)})`,
		).run(code, now, ...part);
	for (const part of chunks(messageIds))
		db.query(
			`UPDATE steward_inbox SET what = '', detail = NULL, request = NULL WHERE source_ref IN (${marks(part.length)}) AND what <> ''`,
		).run(...part);
}

// ---- decisions ----

export interface DecisionInput {
	conversationId: string;
	jobId: string;
	step: StepId;
	createdAt: string;
	output: unknown;
	results: unknown;
	windowVersionBefore: number | null;
	windowVersionAfter: number | null;
	durationMs: number | null;
	outputTokens: number | null;
	errorCode: string | null;
}
export function insertDecision(db: Database, input: DecisionInput): number {
	const result = db
		.query(
			`INSERT INTO steward_decision (conversation_id, job_id, step, created_at, output, results, window_version_before,
			 window_version_after, duration_ms, output_tokens, error_code) VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
		)
		.run(
			input.conversationId,
			input.jobId,
			input.step,
			input.createdAt,
			input.output === null ? null : JSON.stringify(input.output),
			input.results === null ? null : JSON.stringify(input.results),
			input.windowVersionBefore,
			input.windowVersionAfter,
			input.durationMs,
			input.outputTokens,
			input.errorCode,
		);
	return Number(result.lastInsertRowid);
}
export type DecisionRefType =
	"item" | "message" | "request" | "claim" | "entity" | "goal";
export function insertDecisionRefs(
	db: Database,
	decisionId: number,
	refs: ReadonlyArray<{ type: DecisionRefType; id: string }>,
) {
	const insert = db.query(
		"INSERT OR IGNORE INTO steward_decision_ref (decision_id, ref_type, ref_id) VALUES (?,?,?)",
	);
	for (const ref of refs) insert.run(decisionId, ref.type, ref.id);
}
/** Keeps the newest `keep` decisions of a conversation. */
export function pruneDecisions(
	db: Database,
	conversationId: string,
	keep: number,
) {
	const cutoff = db
		.query(
			"SELECT id FROM steward_decision WHERE conversation_id = ? ORDER BY id DESC LIMIT 1 OFFSET ?",
		)
		.get(conversationId, keep - 1) as { id: number } | null;
	if (!cutoff) return;
	db.query(
		`DELETE FROM steward_decision_ref WHERE decision_id IN
		 (SELECT id FROM steward_decision WHERE conversation_id = ? AND id < ?)`,
	).run(conversationId, cutoff.id);
	db.query(
		"DELETE FROM steward_decision WHERE conversation_id = ? AND id < ?",
	).run(conversationId, cutoff.id);
}
/**
 * Deletes every decision that touched one of these items, messages, World claims or entities, or goals (and its
 * index rows).
 */
export function deleteDecisionsByRefs(
	db: Database,
	refs: {
		itemIds?: readonly string[];
		messageIds?: readonly string[];
		claimIds?: readonly string[];
		entityIds?: readonly string[];
		goalIds?: readonly string[];
	},
) {
	const ids = new Set<number>();
	const find = (type: string, values: readonly string[]) => {
		for (const part of chunks(values))
			for (const row of db
				.query(
					`SELECT DISTINCT decision_id AS id FROM steward_decision_ref WHERE ref_type = ? AND ref_id IN (${marks(part.length)})`,
				)
				.all(type, ...part) as Array<{ id: number }>)
				ids.add(row.id);
	};
	find("item", refs.itemIds ?? []);
	find("message", refs.messageIds ?? []);
	find("claim", refs.claimIds ?? []);
	find("entity", refs.entityIds ?? []);
	find("goal", refs.goalIds ?? []);
	for (const part of chunks([...ids])) {
		db.query(
			`DELETE FROM steward_decision_ref WHERE decision_id IN (${marks(part.length)})`,
		).run(...part);
		db.query(
			`DELETE FROM steward_decision WHERE id IN (${marks(part.length)})`,
		).run(...part);
	}
}
const decisionColumns = `id, conversation_id AS conversationId, job_id AS jobId, step, created_at AS createdAt, output, results,
 window_version_before AS windowVersionBefore, window_version_after AS windowVersionAfter, duration_ms AS durationMs,
 output_tokens AS outputTokens, error_code AS errorCode`;
function mapDecision(row: Record<string, unknown>): DecisionDto {
	const parse = (value: unknown) =>
		typeof value === "string" ? (JSON.parse(value) as unknown) : null;
	return {
		...(row as unknown as DecisionDto),
		output: parse(row.output),
		results: parse(row.results),
	};
}
/** Newest first. */
export function listDecisions(
	db: Database,
	conversationId: string,
	limit: number,
): DecisionDto[] {
	return (
		db
			.query(
				`SELECT ${decisionColumns} FROM steward_decision WHERE conversation_id = ? ORDER BY id DESC LIMIT ?`,
			)
			.all(conversationId, limit) as Record<string, unknown>[]
	).map(mapDecision);
}
