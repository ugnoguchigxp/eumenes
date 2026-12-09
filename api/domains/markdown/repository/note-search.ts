import type { Database } from "bun:sqlite";
import type { Migration } from "../../../infrastructure/sqlite";
import { generatedRow, generatedValue } from "./generated";

export const noteSearchMigration: Migration = {
	id: "markdown/0008-note-search",
	after: ["markdown/0007-compose"],
	sql: `
CREATE TABLE markdown_note_search (
 key INTEGER PRIMARY KEY, document_id TEXT NOT NULL UNIQUE, revision TEXT NOT NULL,
 conversation_id TEXT NOT NULL, principal TEXT NOT NULL, scope_key TEXT NOT NULL,
 made_at INTEGER NOT NULL, provenance_json TEXT NOT NULL, indexed INTEGER NOT NULL DEFAULT 0,
 archive_stale INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX markdown_note_search_conversation ON markdown_note_search(principal,scope_key,conversation_id);
CREATE VIRTUAL TABLE markdown_note_search_fts USING fts5(title,summary,body,tokenize='trigram',content='',contentless_delete=1);
CREATE TABLE markdown_note_search_legacy (
 document_id TEXT PRIMARY KEY, conversation_id TEXT NOT NULL, reason TEXT NOT NULL DEFAULT 'pending'
);
INSERT INTO markdown_note_search_legacy(document_id,conversation_id)
 SELECT id,json_extract(input_json,'$.conversationId') FROM markdown_generated
 WHERE state != 'cancelled' AND json_type(input_json,'$.conversationId')='text'
 AND substr(json_extract(input_json,'$.ownerRef'),1,12)='agency-note:';
`,
};

export type NoteProvenance = {
	documentId: string;
	noteId: string;
	conversationId: string;
	principal: string;
	scopeKey: string;
	ticketId: string;
	toolchainRevisionId: string;
	at: number;
	summary: string;
	sources: readonly string[];
};

type NoteRow = {
	key: number;
	document_id: string;
	revision: string;
	indexed: number;
	archive_stale: number;
	provenance_json: string;
};

export type IndexedNote = NoteProvenance & { revision: string };

export const normalizeNoteText = (text: string) =>
	text.normalize("NFKC").toLowerCase().replaceAll("\x00", "");

export function noteRow(db: Database, id: string) {
	return db
		.query("SELECT * FROM markdown_note_search WHERE document_id=?")
		.get(id) as NoteRow | null;
}

export const indexedNote = (row: NoteRow): IndexedNote => ({
	...(JSON.parse(row.provenance_json) as NoteProvenance),
	revision: row.revision,
});

export function registerNote(db: Database, note: NoteProvenance) {
	const original = generatedRow(db, note.documentId);
	if (!original || original.state === "cancelled") return null;
	const input = generatedValue(original);
	if (
		!("conversationId" in input) ||
		input.conversationId !== note.conversationId ||
		input.ownerRef !== `agency-note:${note.conversationId}:${note.noteId}` ||
		input.sourceRunId !== `agency-note:${note.noteId}`
	)
		return null;
	db.run(
		`INSERT OR IGNORE INTO markdown_note_search
		(document_id,revision,conversation_id,principal,scope_key,made_at,provenance_json)
		VALUES(?,?,?,?,?,?,?)`,
		[
			note.documentId,
			original.digest,
			note.conversationId,
			note.principal,
			note.scopeKey,
			note.at,
			JSON.stringify(note),
		],
	);
	const row = noteRow(db, note.documentId);
	if (row?.revision !== original.digest) return null;
	db.run("DELETE FROM markdown_note_search_legacy WHERE document_id=?", [
		note.documentId,
	]);
	return row;
}

export function writeNoteIndex(db: Database, row: NoteRow) {
	if (row.indexed) return;
	const original = generatedRow(db, row.document_id);
	if (
		!original ||
		original.state === "cancelled" ||
		original.digest !== row.revision
	)
		return;
	const { title, markdown } = generatedValue(original);
	db.run(
		"INSERT INTO markdown_note_search_fts(rowid,title,summary,body) VALUES(?,?,?,?)",
		[
			row.key,
			normalizeNoteText(title),
			normalizeNoteText(indexedNote(row).summary),
			normalizeNoteText(markdown),
		],
	);
	db.run("UPDATE markdown_note_search SET indexed=1 WHERE key=?", [row.key]);
}

export function removeNoteIndex(db: Database, id: string) {
	const row = noteRow(db, id);
	if (row) {
		db.run("DELETE FROM markdown_note_search_fts WHERE rowid=?", [row.key]);
		db.run("DELETE FROM markdown_note_search WHERE key=?", [row.key]);
	}
	db.run("DELETE FROM markdown_note_search_legacy WHERE document_id=?", [id]);
}

export function pendingNotes(db: Database, after: number, limit: number) {
	return db
		.query(
			"SELECT * FROM markdown_note_search WHERE indexed=0 AND key>? ORDER BY key LIMIT ?",
		)
		.all(after, limit) as NoteRow[];
}

export function noteUnavailable(
	db: Database,
	id: string,
	conversationId: string,
	reason: string,
) {
	db.run(
		`INSERT INTO markdown_note_search_legacy(document_id,conversation_id,reason) VALUES(?,?,?)
		ON CONFLICT(document_id) DO UPDATE SET reason=excluded.reason`,
		[id, conversationId, reason],
	);
}

export function legacyNotes(db: Database, limit: number) {
	return db
		.query(
			`SELECT document_id, conversation_id FROM markdown_note_search_legacy
		WHERE reason='pending' ORDER BY document_id LIMIT ?`,
		)
		.all(limit) as {
		document_id: string;
		conversation_id: string;
	}[];
}

export function noteMigrationCounts(db: Database) {
	return db
		.query(
			`SELECT reason, count(*) AS count FROM markdown_note_search_legacy GROUP BY reason`,
		)
		.all() as { reason: string; count: number }[];
}

export function noteDependents(db: Database, sources: readonly string[]) {
	if (!sources.length) return [];
	return (
		db
			.query(
				`SELECT document_id FROM markdown_note_search AS n
		WHERE EXISTS (SELECT 1 FROM json_each(n.provenance_json,'$.sources') AS s
		WHERE s.value IN (SELECT value FROM json_each(?)))`,
			)
			.all(JSON.stringify(sources)) as { document_id: string }[]
	).map((row) => row.document_id);
}

export type NoteSearchAccess = {
	conversationId: string;
	principal: string;
	scopeKey: string;
	libraryBinding: string | null;
};

const allowed = `n.principal=? AND n.scope_key=? AND (n.conversation_id=? OR
	(g.binding=? AND g.state='settled' AND json_extract(g.archive_json,'$.state')='saved'))`;
const joined = `markdown_note_search AS n JOIN markdown_generated AS g
	ON g.id=n.document_id AND g.digest=n.revision AND g.state!='cancelled'`;
const recentFirst = "n.made_at DESC, n.document_id";

export function* noteSearchRows(
	db: Database,
	access: NoteSearchAccess,
	terms: readonly string[],
	match: string,
) {
	const params = [
		access.principal,
		access.scopeKey,
		access.conversationId,
		access.libraryBinding,
	];
	const short = terms.filter((term) => [...term].length < 3);
	const seen = new Set<number>();
	if (match) {
		const ranked = db
			.query(
				`SELECT n.* FROM ${joined}
			JOIN markdown_note_search_fts ON n.key=markdown_note_search_fts.rowid
			WHERE markdown_note_search_fts MATCH ? AND n.indexed=1 AND ${allowed}
			ORDER BY bm25(markdown_note_search_fts), ${recentFirst}`,
			)
			.iterate(match, ...params) as Iterable<NoteRow>;
		for (const row of ranked) {
			if (short.length) seen.add(row.key);
			yield row;
		}
	}
	if (!short.length) return;
	for (const row of db
		.query(
			`SELECT n.*, g.input_json FROM ${joined}
		WHERE n.indexed=1 AND ${allowed} ORDER BY ${recentFirst}`,
		)
		.iterate(...params) as Iterable<NoteRow & { input_json: string }>) {
		if (seen.has(row.key)) continue;
		const original = JSON.parse(row.input_json) as {
			title: string;
			markdown: string;
		};
		const text = normalizeNoteText(
			[original.title, indexedNote(row).summary, original.markdown].join("\n"),
		);
		if (short.some((term) => text.includes(term))) yield row;
	}
}

export function noteIndexCoverage(db: Database, conversationId: string) {
	return db
		.query(
			`SELECT
		(SELECT count(*) FROM markdown_note_search_legacy AS l JOIN markdown_generated AS g
		 ON g.id=l.document_id WHERE l.conversation_id=? AND g.state!='cancelled' AND l.reason NOT IN ('pending','out_of_scope','inputs_stale')) AS unverified,
		((SELECT count(*) FROM markdown_note_search WHERE conversation_id=? AND indexed=0) +
		 (SELECT count(*) FROM markdown_note_search_legacy WHERE conversation_id=? AND reason='pending')) AS pending`,
		)
		.get(conversationId, conversationId, conversationId) as {
		unverified: number;
		pending: number;
	};
}
