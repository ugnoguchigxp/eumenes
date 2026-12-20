import type { Database } from "bun:sqlite";
import { getLogger } from "../../../infrastructure/logger";
import type { SqliteStore } from "../../../infrastructure/sqlite";
import { ArchiveFailure, type ArchivePort } from "../contracts";
import {
	generatedReceipt,
	generatedRow,
	generatedValue,
} from "../repository/generated";
import {
	indexedNote,
	legacyNotes,
	normalizeNoteText,
	noteDependents,
	noteIndexCoverage,
	noteMigrationCounts,
	noteRow,
	noteSearchRows,
	noteUnavailable,
	pendingNotes,
	registerNote,
	removeNoteIndex,
	writeNoteIndex,
	type IndexedNote,
	type NoteProvenance,
	type NoteSearchAccess,
} from "../repository/note-search";
import { matchesSave } from "./archive-content";
import { frozenGenerated } from "./generated-job";
import type { createGeneratedDocuments } from "./generated";

const log = getLogger("markdown");
const BATCH_SIZE = 25;
export const NOTE_ARCHIVE_TARGET = "generated-note-";
export const normalizeNoteQuery = (query: string) =>
	normalizeNoteText(query).trim();

export type NoteArchiveVersion = {
	binding: string;
	sourceId: string;
	namespace: string;
	revision?: string;
};
type NoteOriginal = IndexedNote & { title: string; markdown: string };
export type NoteArchiveCheck =
	| { status: "current"; version: NoteArchiveVersion & { revision: string } }
	| { status: "stale" | "unavailable" };

export function createNoteSearch(
	store: SqliteStore,
	archive: ArchivePort,
	generated: ReturnType<typeof createGeneratedDocuments>,
) {
	const provenance = (db: Database, id: string) => {
		const row = noteRow(db, id);
		return row && indexedNote(row);
	};
	function read(
		db: Database,
		id: string,
		revision?: string,
	): NoteOriginal | null {
		const note = provenance(db, id);
		const row = note && generatedRow(db, id);
		if (
			!note ||
			!row ||
			row.digest !== note.revision ||
			(revision !== undefined && revision !== note.revision) ||
			!generated.visibleInTransaction(db, id)
		)
			return null;
		const { title, markdown } = generatedValue(row);
		return { ...note, title, markdown };
	}
	function archiveVersion(db: Database, id: string): NoteArchiveVersion | null {
		const row = generatedRow(db, id);
		const binding = archive.binding();
		if (!row || !binding || row.binding !== binding || row.state !== "settled")
			return null;
		const saved = generatedReceipt(row).archive;
		if (saved.state !== "saved" || saved.sourceId !== row.source_id)
			return null;
		return {
			binding,
			sourceId: saved.sourceId,
			namespace: generatedValue(row).namespace,
			revision: saved.revision,
		};
	}
	function currentArchiveVersion(
		db: Database,
		id: string,
		expected: NoteArchiveVersion,
		observing = false,
	) {
		const actual = archiveVersion(db, id);
		return (
			!!actual &&
			(observing || noteRow(db, id)?.archive_stale === 0) &&
			actual.binding === expected.binding &&
			actual.sourceId === expected.sourceId &&
			actual.namespace === expected.namespace &&
			(actual.revision === undefined || actual.revision === expected.revision)
		);
	}
	// A remote observation is meaningful only for the same frozen input and the current binding.
	async function checkArchive(
		id: string,
		revision: string,
		expected: NoteArchiveVersion,
		signal: AbortSignal,
	): Promise<NoteArchiveCheck> {
		signal.throwIfAborted();
		if (!archive.available()) return { status: "unavailable" };
		const frozen = store.readSnapshot((db) =>
			read(db, id, revision) && currentArchiveVersion(db, id, expected, true)
				? frozenGenerated(generatedRow(db, id)!)
				: null,
		);
		if (!frozen) return { status: "stale" };
		const invalid = async (): Promise<NoteArchiveCheck> => {
			await store.write((db) => {
				signal.throwIfAborted();
				if (currentArchiveVersion(db, id, expected, true)) {
					db.query(
						"UPDATE markdown_note_search SET archive_stale=1 WHERE document_id=? AND revision=?",
					).run(id, revision);
				}
			});
			return { status: "stale" };
		};
		let remote: Awaited<ReturnType<ArchivePort["read"]>>;
		const requestedAt = performance.now();
		try {
			remote = await archive.read(expected.sourceId, signal);
		} catch (error) {
			signal.throwIfAborted();
			if (
				error instanceof ArchiveFailure &&
				[401, 403, 404].includes(error.httpStatus ?? 0)
			)
				return invalid();
			return { status: "unavailable" };
		} finally {
			log.info("markdown.note_archive_read", {
				durationMs: Math.round(performance.now() - requestedAt),
			});
		}
		signal.throwIfAborted();
		if (
			!remote.entry.revision ||
			(expected.revision && remote.entry.revision !== expected.revision) ||
			!matchesSave(remote.entry, frozen) ||
			remote.markdown !== frozen.markdown
		)
			return invalid();
		const version = { ...expected, revision: remote.entry.revision };
		const current = (db: Database) =>
			!!read(db, id, revision) && currentArchiveVersion(db, id, version, true);
		const retained = store.readSnapshot(
			(db) => current(db) && noteRow(db, id)?.archive_stale === 0,
		);
		const checked =
			expected.revision && retained
				? true
				: await store.write((db) => {
						signal.throwIfAborted();
						if (!current(db)) return false;
						const saved = generatedReceipt(generatedRow(db, id)!).archive;
						if (!saved.revision)
							db.query(
								"UPDATE markdown_generated SET archive_json=? WHERE id=?",
							).run(
								JSON.stringify({ ...saved, revision: version.revision }),
								id,
							);
						db.query(
							"UPDATE markdown_note_search SET archive_stale=0 WHERE document_id=?",
						).run(id);
						return true;
					});
		return checked ? { status: "current", version } : { status: "stale" };
	}
	// Keep the authenticated provenance even if the derived FTS write needs to be retried.
	function index(db: Database, row: NonNullable<ReturnType<typeof noteRow>>) {
		db.exec("SAVEPOINT markdown_note_index");
		try {
			writeNoteIndex(db, row);
			db.exec("RELEASE markdown_note_index");
		} catch {
			db.exec("ROLLBACK TO markdown_note_index");
			db.exec("RELEASE markdown_note_index");
			log.warn("markdown.note_index_pending", {
				reason: "note_index_write_failed",
			});
		}
	}
	return {
		provenanceInTransaction: provenance,
		matchesRevisionInTransaction(db: Database, id: string, version: string) {
			const row = generatedRow(db, id);
			return (
				row?.digest === version &&
				row.state !== "cancelled" &&
				provenance(db, id)?.revision === version
			);
		},
		readInTransaction: read,
		coverageInTransaction: noteIndexCoverage,
		unavailableInTransaction: noteUnavailable,
		archiveVersionInTransaction: archiveVersion,
		linkArchiveInTransaction(db: Database, id: string) {
			return noteRow(db, id)?.archive_stale === 0
				? archiveVersion(db, id)
				: null;
		},
		currentArchiveVersionInTransaction: currentArchiveVersion,
		archiveBinding: () => (archive.available() ? archive.binding() : null),
		checkArchive,
		async archivePreview(id: string, signal: AbortSignal) {
			const material = store.readSnapshot((db) => {
				const note = read(db, id);
				const expected = archiveVersion(db, id);
				return note && expected ? { note, expected } : null;
			});
			if (!material) throw new Error("markdown_not_found");
			const { note, expected } = material;
			const result = await checkArchive(id, note.revision, expected, signal);
			signal.throwIfAborted();
			if (result.status !== "current") throw new Error("markdown_not_found");
			const original = store.readSnapshot((db) =>
				currentArchiveVersion(db, id, result.version)
					? read(db, id, note.revision)
					: null,
			);
			if (!original) throw new Error("markdown_not_found");
			return { title: original.title, markdown: original.markdown };
		},
		registerInTransaction(db: Database, note: NoteProvenance) {
			const row = registerNote(db, note);
			if (row) index(db, row);
			return !!row;
		},
		removeInTransaction: removeNoteIndex,
		dependentsInTransaction: noteDependents,
		*matchesInTransaction(
			db: Database,
			access: NoteSearchAccess,
			query: string,
		) {
			const terms = [...new Set(query.split(/\s+/u))];
			const match = terms
				.filter((term) => [...term].length >= 3)
				.map((term) => `"${term.replaceAll('"', '""')}"`)
				.join(" OR ");
			for (const row of noteSearchRows(db, access, terms, match)) {
				const note = read(db, row.document_id, row.revision);
				if (note) yield note;
			}
		},
		async recover(
			resolve: (
				db: Database,
				id: string,
				conversationId: string,
			) => NoteProvenance | string,
		) {
			let migrated = 0;
			for (;;) {
				const batch = store.read((db) => legacyNotes(db, BATCH_SIZE));
				if (!batch.length) break;
				migrated += await store.write((db) => {
					let count = 0;
					for (const row of batch) {
						const { document_id: id, conversation_id: conversationId } = row;
						const resolved = resolve(db, id, conversationId);
						if (typeof resolved === "string") {
							noteUnavailable(db, id, conversationId, resolved);
							continue;
						}
						const accepted = registerNote(db, resolved);
						if (accepted) {
							index(db, accepted);
							count++;
						} else
							noteUnavailable(db, id, conversationId, "original_unverified");
					}
					return count;
				});
			}
			let after = 0;
			for (;;) {
				const last = await store.write((db) => {
					const batch = pendingNotes(db, after, BATCH_SIZE);
					for (const row of batch) {
						if (read(db, row.document_id, row.revision)) index(db, row);
					}
					return batch.at(-1)?.key;
				});
				if (last === undefined) break;
				after = last;
			}
			const counts = store.read(noteMigrationCounts);
			log.info("markdown.note_index_recovered", { count: migrated });
			for (const { reason, count } of counts)
				log.debug("markdown.note_index_skipped", { reason, count });
			return { migrated, skipped: counts };
		},
	};
}
