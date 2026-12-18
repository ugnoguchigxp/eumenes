import type { Database } from "bun:sqlite";
import { isAgendaSnapshot } from "../contracts/agency-always-on";

export const agencyMigration = `
CREATE TABLE dialogue_agency_state (
 conversation_id TEXT PRIMARY KEY, epoch INTEGER NOT NULL DEFAULT 0,
 scope TEXT NOT NULL, snapshot_json TEXT, idle_json TEXT, source_refs_json TEXT NOT NULL DEFAULT '[]',
 settings_digest TEXT NOT NULL, updated_at INTEGER NOT NULL
);
CREATE TABLE dialogue_agency_feed (id INTEGER PRIMARY KEY CHECK(id=1), cursor INTEGER NOT NULL, active_id TEXT);
CREATE TABLE dialogue_agency_work (
 root_id TEXT PRIMARY KEY, conversation_id TEXT NOT NULL, epoch INTEGER NOT NULL,
 ticket_id TEXT NOT NULL, intent_id TEXT NOT NULL, candidate_id TEXT NOT NULL,
 question TEXT NOT NULL, toolchain_revision_id TEXT NOT NULL, deadline INTEGER NOT NULL,
 source_refs_json TEXT NOT NULL, task_id TEXT, returned INTEGER NOT NULL DEFAULT 0,
 revoked INTEGER NOT NULL DEFAULT 0, UNIQUE(conversation_id,epoch,ticket_id)
);`;
// A separate column keeps delayed snapshot saves from replacing a committed dispatch time.
export const dispatchClockMigration = `
ALTER TABLE dialogue_agency_state ADD COLUMN last_dispatch_at INTEGER;
UPDATE dialogue_agency_state SET last_dispatch_at=CAST(unixepoch('subsec')*1000 AS INTEGER)
 WHERE json_extract(snapshot_json,'$.state.lastOutboundAt') IS NOT NULL;`;

export const agencyActionsMigration = `
ALTER TABLE dialogue_agency_work ADD COLUMN execution_id TEXT;
ALTER TABLE dialogue_agency_work ADD COLUMN authority_json TEXT;
ALTER TABLE dialogue_agency_work ADD COLUMN created_at INTEGER;
`;

/**
 * The agenda's notes, one row each: the body and the verified inputs of the work it came from stay out of the
 * checkpoint, which keeps the rest of the note (its title, summary, references and document). The rows move with
 * the checkpoint: written and cut with each save, gone with a revoke.
 */
export const agencyNotesMigration = {
	id: "dialogue/0051-agency-notes",
	after: ["dialogue/0037-agency-actions"],
	sql: `CREATE TABLE dialogue_agency_notes (
 conversation_id TEXT NOT NULL, note_id TEXT NOT NULL, body TEXT NOT NULL, inputs_json TEXT, made_at INTEGER NOT NULL,
 PRIMARY KEY(conversation_id, note_id)
);
INSERT INTO dialogue_agency_notes(conversation_id,note_id,body,inputs_json,made_at)
 SELECT s.conversation_id, json_extract(n.value,'$.id'), COALESCE(json_extract(n.value,'$.markdown'),''),
  json_extract(n.value,'$.inputs'), COALESCE(json_extract(n.value,'$.at'),0)
 FROM dialogue_agency_state s, json_each(s.snapshot_json,'$.notes') n
 WHERE s.snapshot_json IS NOT NULL AND json_extract(s.snapshot_json,'$.kind')='agenda'
 ON CONFLICT DO NOTHING;
UPDATE dialogue_agency_state SET snapshot_json=json_set(snapshot_json,'$.notes',
 (SELECT json_group_array(json(json_remove(n.value,'$.markdown','$.inputs'))) FROM json_each(snapshot_json,'$.notes') n))
 WHERE snapshot_json IS NOT NULL AND json_extract(snapshot_json,'$.kind')='agenda'
 AND json_type(snapshot_json,'$.notes')='array';`,
};
/** The first deployed presence migration. Keep its id and SQL for existing databases. */
export const legacyAgencyPresenceMigration = {
	id: "dialogue/0052-agency-presence",
	after: ["dialogue/0051-agency-notes"],
	sql: "CREATE TABLE dialogue_agency_presence (id INTEGER PRIMARY KEY CHECK(id=1), last_sign_at INTEGER NOT NULL);",
};
/** Keep the last sign with the feed, carrying over the time from the original presence table. */
export const agencyPresenceMigration = {
	id: "dialogue/0053-agency-last-sign",
	after: ["dialogue/0052-agency-presence"],
	sql: `ALTER TABLE dialogue_agency_feed ADD COLUMN last_sign_at INTEGER;
UPDATE dialogue_agency_feed
 SET last_sign_at=(SELECT last_sign_at FROM dialogue_agency_presence WHERE id=1)
 WHERE id=1;`,
};
/** The conversations that run a reply, read on every commit the agency host sees: only the open runs are indexed. */
export const activeRunsIndexMigration = {
	id: "dialogue/0054-active-runs-index",
	after: ["dialogue/0001-init"],
	sql: "CREATE INDEX dialogue_runs_active ON dialogue_runs(conversation_id) WHERE status IN ('queued','running');",
};
/** The first presence table, emptied into the feed row by 0053: nothing reads it any more. */
export const dropLegacyPresenceMigration = {
	id: "dialogue/0055-drop-agency-presence",
	after: ["dialogue/0053-agency-last-sign"],
	sql: "DROP TABLE dialogue_agency_presence;",
};
/**
 * What each refused research rested on, one row each: a refusal keeps every source the agent had seen (a hundred
 * stamped references or more), so the sources stay out of the checkpoint like the notes' bodies.
 */
export const agencyRefusalsMigration = {
	id: "dialogue/0056-agency-refusals",
	after: ["dialogue/0051-agency-notes"],
	sql: `CREATE TABLE dialogue_agency_refusals (
 conversation_id TEXT NOT NULL, refusal_key TEXT NOT NULL, sources_json TEXT NOT NULL,
 PRIMARY KEY(conversation_id, refusal_key)
);
INSERT INTO dialogue_agency_refusals(conversation_id,refusal_key,sources_json)
 SELECT s.conversation_id, json_extract(r.value,'$.key'), COALESCE(json_extract(r.value,'$.sources'),'[]')
 FROM dialogue_agency_state s, json_each(s.snapshot_json,'$.researchRefusals') r
 WHERE s.snapshot_json IS NOT NULL AND json_extract(s.snapshot_json,'$.kind')='agenda'
 ON CONFLICT DO NOTHING;
UPDATE dialogue_agency_state SET snapshot_json=json_set(snapshot_json,'$.researchRefusals',
 (SELECT json_group_array(json(json_remove(r.value,'$.sources'))) FROM json_each(snapshot_json,'$.researchRefusals') r))
 WHERE snapshot_json IS NOT NULL AND json_extract(snapshot_json,'$.kind')='agenda'
 AND json_type(snapshot_json,'$.researchRefusals')='array';`,
};
export function agencyLastSign(db: Database): number | null {
	return (
		(
			db
				.query("SELECT last_sign_at FROM dialogue_agency_feed WHERE id=1")
				.get() as { last_sign_at: number | null } | null
		)?.last_sign_at ?? null
	);
}
/**
 * Keeps the last sign on the feed row, only ever later. Before the host has its row, `feed` is the reading position
 * it would save (the one its agents' checkpoints stand at) and makes the row; without it nothing is kept yet.
 */
export function saveAgencyLastSign(
	db: Database,
	at: number,
	feed: { cursor: number; activeId: string | null } | null,
) {
	if (!feed) {
		db.query(
			"UPDATE dialogue_agency_feed SET last_sign_at=MAX(COALESCE(last_sign_at,0),?) WHERE id=1",
		).run(at);
		return;
	}
	db.query(
		"INSERT INTO dialogue_agency_feed(id,cursor,active_id,last_sign_at) VALUES(1,?,?,?) ON CONFLICT(id) DO UPDATE SET last_sign_at=MAX(COALESCE(dialogue_agency_feed.last_sign_at,0),excluded.last_sign_at)",
	).run(feed.cursor, feed.activeId, at);
}
type NoteRow = { note_id: string; body: string; inputs_json: string | null };
type HeldNote = {
	id: string;
	markdown?: unknown;
	inputs?: unknown;
	at?: unknown;
};
type HeldRefusal = { key: string; sources?: unknown };
const agendaNotes = (snapshot: unknown): HeldNote[] | null =>
	typeof snapshot === "object" &&
	snapshot !== null &&
	(snapshot as { kind?: unknown }).kind === "agenda" &&
	Array.isArray((snapshot as { notes?: unknown }).notes)
		? (snapshot as { notes: HeldNote[] }).notes
		: null;
const agendaRefusals = (snapshot: unknown): HeldRefusal[] | null =>
	agendaNotes(snapshot) &&
	Array.isArray((snapshot as { researchRefusals?: unknown }).researchRefusals)
		? (snapshot as { researchRefusals: HeldRefusal[] }).researchRefusals
		: null;
/** The refusals of a checkpoint with their sources back from their rows (a refusal without one goes). */
function withRefusals(db: Database, conversationId: string, snapshot: object) {
	const refusals = agendaRefusals(snapshot);
	if (!refusals) return snapshot;
	const rows = new Map(
		(
			db
				.query(
					"SELECT refusal_key,sources_json FROM dialogue_agency_refusals WHERE conversation_id=?",
				)
				.all(conversationId) as { refusal_key: string; sources_json: string }[]
		).map((row) => [row.refusal_key, row.sources_json]),
	);
	return {
		...snapshot,
		researchRefusals: refusals.flatMap((refusal) => {
			const sources = rows.get(refusal.key);
			return sources === undefined
				? []
				: [{ ...refusal, sources: JSON.parse(sources) as string[] }];
		}),
	};
}
/** Splits the refusals' sources off a checkpoint being saved (only the changed rows are written). */
function saveRefusals(db: Database, conversationId: string, snapshot: object) {
	const refusals = agendaRefusals(snapshot) ?? [];
	const upsert = db.query(
		`INSERT INTO dialogue_agency_refusals(conversation_id,refusal_key,sources_json) VALUES(?,?,?)
		ON CONFLICT(conversation_id,refusal_key) DO UPDATE SET sources_json=excluded.sources_json
		WHERE dialogue_agency_refusals.sources_json IS NOT excluded.sources_json`,
	);
	for (const refusal of refusals)
		upsert.run(
			conversationId,
			refusal.key,
			JSON.stringify(Array.isArray(refusal.sources) ? refusal.sources : []),
		);
	db.query(
		"DELETE FROM dialogue_agency_refusals WHERE conversation_id=? AND refusal_key NOT IN (SELECT value FROM json_each(?))",
	).run(conversationId, JSON.stringify(refusals.map((r) => r.key)));
	return agendaRefusals(snapshot)
		? {
				...snapshot,
				researchRefusals: refusals.map(
					({ sources: _sources, ...rest }) => rest,
				),
			}
		: snapshot;
}
/**
 * The checkpoint as it was saved, with each note's body and inputs and each refusal's sources back from their rows (a
 * note or refusal without one goes).
 */
function withNotes(db: Database, conversationId: string, snapshot: unknown) {
	const notes = agendaNotes(snapshot);
	if (!notes) return snapshot;
	return withRefusals(
		db,
		conversationId,
		withNoteRows(db, conversationId, snapshot as object, notes),
	);
}
function withNoteRows(
	db: Database,
	conversationId: string,
	snapshot: object,
	notes: HeldNote[],
) {
	const rows = new Map(
		(
			db
				.query(
					"SELECT note_id,body,inputs_json FROM dialogue_agency_notes WHERE conversation_id=?",
				)
				.all(conversationId) as NoteRow[]
		).map((row) => [row.note_id, row]),
	);
	return {
		...snapshot,
		notes: notes.flatMap((note) => {
			const row = rows.get(note.id);
			if (!row) return [];
			return [
				{
					...note,
					markdown: row.body,
					...(row.inputs_json === null
						? {}
						: { inputs: JSON.parse(row.inputs_json) as string[] }),
				},
			];
		}),
	};
}
/**
 * Splits the notes and the refusals' sources off a checkpoint being saved: the rows hold the bodies, inputs and
 * sources, the checkpoint the rest.
 */
function saveNotes(db: Database, conversationId: string, snapshot: unknown) {
	const notes = agendaNotes(snapshot);
	if (!notes) return snapshot;
	return saveRefusals(
		db,
		conversationId,
		saveNoteRows(db, conversationId, snapshot as object, notes),
	);
}
function saveNoteRows(
	db: Database,
	conversationId: string,
	snapshot: object,
	notes: HeldNote[],
) {
	const upsert = db.query(
		`INSERT INTO dialogue_agency_notes(conversation_id,note_id,body,inputs_json,made_at) VALUES(?,?,?,?,?)
		ON CONFLICT(conversation_id,note_id) DO UPDATE SET body=excluded.body,inputs_json=excluded.inputs_json
		WHERE dialogue_agency_notes.body IS NOT excluded.body OR dialogue_agency_notes.inputs_json IS NOT excluded.inputs_json`,
	);
	for (const note of notes)
		upsert.run(
			conversationId,
			note.id,
			typeof note.markdown === "string" ? note.markdown : "",
			note.inputs === undefined ? null : JSON.stringify(note.inputs),
			typeof note.at === "number" ? note.at : 0,
		);
	db.query(
		"DELETE FROM dialogue_agency_notes WHERE conversation_id=? AND note_id NOT IN (SELECT value FROM json_each(?))",
	).run(conversationId, JSON.stringify(notes.map((note) => note.id)));
	return {
		...snapshot,
		notes: notes.map(({ markdown: _body, inputs: _inputs, ...rest }) => rest),
	};
}

export function claimAgencyDispatch(
	db: Database,
	conversationId: string,
	epoch: number,
	now: number,
	interval: number,
) {
	return (
		db
			.query(
				`UPDATE dialogue_agency_state SET last_dispatch_at=?
		WHERE conversation_id=? AND epoch=? AND snapshot_json IS NOT NULL
		AND (last_dispatch_at IS NULL OR last_dispatch_at<=?)`,
			)
			.run(now, conversationId, epoch, now - interval).changes === 1
	);
}
export type AgencyRecord = {
	conversationId: string;
	epoch: number;
	scope: string;
	snapshot: unknown;
	idle: unknown;
	settingsDigest: string;
	sourceRefs: readonly string[];
};
type StateRow = {
	conversation_id: string;
	epoch: number;
	scope: string;
	snapshot_json: string | null;
	idle_json: string | null;
	settings_digest: string;
	source_refs_json: string;
};
const recordOf = (db: Database, r: StateRow): AgencyRecord => ({
	conversationId: r.conversation_id,
	epoch: r.epoch,
	scope: r.scope,
	snapshot: withNotes(db, r.conversation_id, JSON.parse(r.snapshot_json!)),
	idle: JSON.parse(r.idle_json ?? "null"),
	settingsDigest: r.settings_digest,
	sourceRefs: JSON.parse(r.source_refs_json),
});
export function agencyRecords(db: Database): AgencyRecord[] {
	return (
		db
			.query(
				"SELECT * FROM dialogue_agency_state WHERE snapshot_json IS NOT NULL",
			)
			.all() as StateRow[]
	).map((r) => recordOf(db, r));
}
/** One conversation's record (null: it has none), read without the others. */
export function agencyRecord(
	db: Database,
	conversationId: string,
): AgencyRecord | null {
	const row = db
		.query(
			"SELECT * FROM dialogue_agency_state WHERE conversation_id=? AND snapshot_json IS NOT NULL",
		)
		.get(conversationId) as StateRow | null;
	return row ? recordOf(db, row) : null;
}
/** The epoch of every conversation that has a record, in one read. */
export function agencyEpochs(db: Database): Map<string, number> {
	return new Map(
		(
			db
				.query("SELECT conversation_id,epoch FROM dialogue_agency_state")
				.all() as { conversation_id: string; epoch: number }[]
		).map((r) => [r.conversation_id, r.epoch]),
	);
}
export function agencyEpoch(db: Database, id: string) {
	return (
		(
			db
				.query(
					"SELECT epoch FROM dialogue_agency_state WHERE conversation_id=?",
				)
				.get(id) as { epoch: number } | null
		)?.epoch ?? 0
	);
}
export function saveAgency(db: Database, r: AgencyRecord, at: number): boolean {
	// A record of another epoch is not this save's: its notes are not touched either.
	const held = db
		.query("SELECT epoch FROM dialogue_agency_state WHERE conversation_id=?")
		.get(r.conversationId) as { epoch: number } | null;
	if (held && held.epoch !== r.epoch) return false;
	// A delayed refresh must not restore authority explicitly removed from an existing ticket.
	if (held && isAgendaSnapshot(r.snapshot) && r.snapshot.assignments?.length) {
		const before = agencyRecord(db, r.conversationId);
		const prior = before?.snapshot;
		if (isAgendaSnapshot(prior) && before?.scope === r.scope) {
			const missing = new Set(
				prior.tickets
					.filter(
						(t) =>
							t.assignment &&
							!prior.assignments?.some((a) => a.itemId === t.itemId),
					)
					.map((t) => t.itemId),
			);
			if (r.snapshot.assignments.some((a) => missing.has(a.itemId)))
				return false;
		}
	}
	const snapshot = saveNotes(db, r.conversationId, r.snapshot);
	db.query(
		`INSERT INTO dialogue_agency_state(conversation_id,epoch,scope,snapshot_json,idle_json,settings_digest,source_refs_json,updated_at) VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(conversation_id) DO UPDATE SET scope=excluded.scope,snapshot_json=excluded.snapshot_json,idle_json=excluded.idle_json,settings_digest=excluded.settings_digest,source_refs_json=excluded.source_refs_json,updated_at=excluded.updated_at WHERE dialogue_agency_state.epoch=excluded.epoch`,
	).run(
		r.conversationId,
		r.epoch,
		r.scope,
		JSON.stringify(snapshot),
		JSON.stringify(r.idle),
		r.settingsDigest,
		JSON.stringify(r.sourceRefs),
		at,
	);
	return (
		db
			.query(
				"SELECT scope FROM dialogue_agency_state WHERE conversation_id=? AND epoch=?",
			)
			.get(r.conversationId, r.epoch) !== null
	);
}
export function agencyFeed(db: Database) {
	return db
		.query(
			"SELECT cursor,active_id AS activeId FROM dialogue_agency_feed WHERE id=1",
		)
		.get() as { cursor: number; activeId: string | null } | null;
}
export function saveAgencyFeed(
	db: Database,
	cursor: number,
	activeId: string | null,
) {
	db.query(
		"INSERT INTO dialogue_agency_feed(id,cursor,active_id) VALUES(1,?,?) ON CONFLICT(id) DO UPDATE SET cursor=MAX(dialogue_agency_feed.cursor,excluded.cursor),active_id=excluded.active_id",
	).run(cursor, activeId);
}
export type AgencyWorkRow = {
	root_id: string;
	conversation_id: string;
	epoch: number;
	ticket_id: string;
	intent_id: string;
	candidate_id: string;
	question: string;
	toolchain_revision_id: string;
	deadline: number;
	source_refs_json: string;
	task_id: string | null;
	execution_id?: string | null;
	authority_json?: string | null;
	created_at?: number | null;
	returned: number;
	revoked: number;
};
export function agencyWorks(
	db: Database,
	id?: string,
	includeReturned = false,
): AgencyWorkRow[] {
	return (
		id === undefined
			? db
					.query(
						"SELECT * FROM dialogue_agency_work WHERE revoked=0 AND returned=0",
					)
					.all()
			: db
					.query(
						"SELECT * FROM dialogue_agency_work WHERE conversation_id=? AND revoked=0 AND (returned=0 OR ?)",
					)
					.all(id, includeReturned ? 1 : 0)
	) as AgencyWorkRow[];
}
export function agencyWork(db: Database, root: string): AgencyWorkRow | null {
	return db
		.query("SELECT * FROM dialogue_agency_work WHERE root_id=?")
		.get(root) as AgencyWorkRow | null;
}
export function insertAgencyWork(
	db: Database,
	r: Omit<AgencyWorkRow, "task_id" | "returned" | "revoked">,
) {
	db.query(
		"INSERT INTO dialogue_agency_work(root_id,conversation_id,epoch,ticket_id,intent_id,candidate_id,question,toolchain_revision_id,deadline,source_refs_json) VALUES(?,?,?,?,?,?,?,?,?,?) ON CONFLICT(root_id) DO NOTHING",
	).run(
		r.root_id,
		r.conversation_id,
		r.epoch,
		r.ticket_id,
		r.intent_id,
		r.candidate_id,
		r.question,
		r.toolchain_revision_id,
		r.deadline,
		r.source_refs_json,
	);
}
export function linkAgencyWork(db: Database, id: string, taskId: string) {
	db.query("UPDATE dialogue_agency_work SET task_id=? WHERE root_id=?").run(
		taskId,
		id,
	);
}
export function returnAgencyWork(db: Database, id: string) {
	db.query("UPDATE dialogue_agency_work SET returned=1 WHERE root_id=?").run(
		id,
	);
}
export function revokeAgency(db: Database, id: string) {
	db.query(
		"UPDATE dialogue_agency_state SET epoch=epoch+1,snapshot_json=NULL,idle_json=NULL,source_refs_json='[]' WHERE conversation_id=?",
	).run(id);
	db.query("DELETE FROM dialogue_agency_notes WHERE conversation_id=?").run(id);
	db.query("DELETE FROM dialogue_agency_refusals WHERE conversation_id=?").run(
		id,
	);
	db.query(
		"UPDATE dialogue_agency_work SET revoked=1,question='',source_refs_json='[]',authority_json=NULL WHERE conversation_id=?",
	).run(id);
}
/** A saved intent, not a user's message, owns this research. Terminal or withdrawn work authorizes no new reads. */
export function currentAgencyWork(db: Database, r: AgencyWorkRow): boolean {
	const row = db
		.query(
			"SELECT snapshot_json FROM dialogue_agency_state WHERE conversation_id=? AND epoch=?",
		)
		.get(r.conversation_id, r.epoch) as { snapshot_json: string | null } | null;
	if (!row?.snapshot_json) return false;
	const value: unknown = withNotes(
		db,
		r.conversation_id,
		JSON.parse(row.snapshot_json),
	);
	// The agenda's research is current while the host still holds its ticket (the agent keeps only requested or
	// promised items across a restart; the ticket is the authority for the work, never the item).
	if (isAgendaSnapshot(value))
		return value.tickets.some((t) => t.id === r.ticket_id);
	const snapshot = JSON.parse(row.snapshot_json) as {
		state: {
			intents: Array<{ id: string; state: string; workRef?: string | null }>;
		};
	};
	return snapshot.state.intents.some(
		(i) =>
			i.id === r.intent_id &&
			["proposed", "adopted", "held"].includes(i.state) &&
			i.workRef === r.ticket_id,
	);
}
/** Only the real persisted autonomous work can authorize research; never an action grant. */
export function autonomousResearchSource(
	db: Database,
	root: string,
	now: number,
) {
	const r = agencyWork(db, root);
	if (
		!r ||
		r.revoked ||
		!!r.authority_json ||
		r.returned ||
		r.deadline <= now ||
		agencyEpoch(db, r.conversation_id) !== r.epoch ||
		!currentAgencyWork(db, r)
	)
		return null;
	return {
		origin: "autonomous" as const,
		conversationId: r.conversation_id,
		runId: r.root_id,
		request: r.question,
		intentId: r.intent_id,
		candidateId: r.candidate_id,
		ticketId: r.ticket_id,
	};
}
/** Work not yet returned nor revoked: its result is still to come. */
export function agencyWorkActive(db: Database, root: string): boolean {
	const w = agencyWork(db, root);
	return !!w && !w.revoked && !w.returned;
}
export function revokeAgencyWork(db: Database, id: string) {
	db.query(
		"UPDATE dialogue_agency_work SET revoked=1,question='',source_refs_json='[]',authority_json=NULL WHERE root_id=?",
	).run(id);
}

/**
 * Whether the agency holds this execution as its work (an assignment or its own research): it tells the user itself when
 * the work ends, so the execution's owner sends no notice to the conversation.
 */
export function agencyHoldsExecution(db: Database, executionId: string) {
	return !!db
		.query("SELECT 1 FROM dialogue_agency_work WHERE execution_id=? LIMIT 1")
		.get(executionId);
}

/** A separate grant for general actions; old read-only research rows never acquire it. */
export function autonomousActionSource(
	db: Database,
	root: string,
	now: number,
): import("../../tool-runtime").ExecutionSource | null {
	const work = agencyWork(db, root);
	if (
		!work ||
		work.revoked ||
		!work.authority_json ||
		(!work.returned && (work.deadline <= now || !currentAgencyWork(db, work)))
	)
		return null;
	const record = db
		.query(
			"SELECT epoch,settings_digest FROM dialogue_agency_state WHERE conversation_id=?",
		)
		.get(work.conversation_id) as {
		epoch: number;
		settings_digest: string;
	} | null;
	const authority = JSON.parse(work.authority_json) as {
		version: number;
		settingsDigest: string;
		policyDigest: string;
		inputDigest?: string;
	};
	if (
		authority.version !== 1 ||
		record?.epoch !== work.epoch ||
		record.settings_digest !== authority.settingsDigest
	)
		return null;
	return {
		origin: "autonomous",
		messageId: null,
		conversationId: work.conversation_id,
		runId: root,
		request: work.question,
		digest: authority.policyDigest,
		agency: {
			epoch: work.epoch,
			ticketId: work.ticket_id,
			capabilityRevisionId: work.toolchain_revision_id,
			policyDigest: authority.policyDigest,
		},
	};
}
export function authorizeAgencyAction(
	db: Database,
	root: string,
	authority: {
		settingsDigest: string;
		policyDigest: string;
		inputDigest?: string;
	},
	now: number,
) {
	db.query(
		"UPDATE dialogue_agency_work SET authority_json=?,created_at=? WHERE root_id=? AND authority_json IS NULL",
	).run(JSON.stringify({ version: 1, ...authority }), now, root);
}
export function linkAgencyExecution(db: Database, root: string, id: string) {
	db.query(
		"UPDATE dialogue_agency_work SET execution_id=? WHERE root_id=?",
	).run(id, root);
}
