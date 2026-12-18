import type { Database } from "bun:sqlite";

import { type AgendaNote } from "../../domains/dialogue";

import { referencedInput } from "./input";

import { citableNotes, type AgendaScope } from "./always-on-scope";
import { toErrorCode } from "../../infrastructure/error-code";
import { getLogger } from "../../infrastructure/logger";
import type { AgencyHostDeps } from "./host-types";

export { researchRevision } from "./research-admission";
const log = getLogger("agency");
const NOTE_RESTORE_BATCH = 16;

/**
 * Keeps a note as a Markdown document from the moment the scope holds it (a research came back, or a restart brought
 * the note back): the documents pile up in the document library, so a note the agent's own list lets go later is
 * still there to read. The same note is the same document, so asking again saves nothing twice. A note that cannot
 * be saved stays the agent's note all the same.
 */
export function keepNote(
	deps: AgencyHostDeps,
	c: AgendaScope,
	note: AgendaNote,
): Promise<void> {
	return restoreNoteDocuments(deps, [{ scope: c, note }]);
}

/**
 * Restores note documents across one or more recovered scopes: filters already-usable documents inside a single read
 * transaction, then writes only the notes that still need creation in small serialized batches.
 */
export async function restoreNoteDocuments(
	deps: AgencyHostDeps,
	entries: ReadonlyArray<{ scope: AgendaScope; note: AgendaNote }>,
): Promise<void> {
	const documents = deps.noteDocuments;
	if (!documents || !entries.length) return;
	const pending = deps.store.read((db) =>
		entries.filter(({ scope, note }) => {
			if (!citableNotes(scope).some((n) => n.id === note.id)) return false;
			return documents.needsStartInTransaction
				? documents.needsStartInTransaction(db, {
						conversationId: scope.id,
						noteId: note.id,
						...(note.documentId ? { documentId: note.documentId } : {}),
					})
				: true;
		}),
	);
	for (let i = 0; i < pending.length; i += NOTE_RESTORE_BATCH) {
		const chunk = pending.slice(i, i + NOTE_RESTORE_BATCH);
		try {
			await deps.store.write((db) => {
				for (let j = 0; j < chunk.length; j++) {
					const { scope, note } = chunk[j]!;
					if (!citableNotes(scope).some((n) => n.id === note.id)) continue;
					const sp = `agency_note_restore_${j}`;
					db.exec(`SAVEPOINT ${sp}`);
					try {
						startNoteDocument(deps, db, scope.id, note);
						db.exec(`RELEASE ${sp}`);
					} catch (error: unknown) {
						db.exec(`ROLLBACK TO ${sp}`);
						db.exec(`RELEASE ${sp}`);
						log.warn("agency.note_document_failed", {
							subjectId: scope.id,
							reason: toErrorCode(error, "note_document_failed"),
						});
					}
				}
			});
		} catch (error: unknown) {
			const reason = toErrorCode(error, "note_document_failed");
			for (const { scope } of chunk) {
				log.warn("agency.note_document_failed", {
					subjectId: scope.id,
					reason,
				});
			}
		}
	}
}

/** Reattaching a saved note must use its original, never its checkpoint preview. */
export function startNoteDocument(
	deps: AgencyHostDeps,
	db: Database,
	conversationId: string,
	note: AgendaNote,
) {
	const documents = deps.noteDocuments;
	if (!documents) throw new Error("agency_note_documents_unavailable");
	const original = note.documentId
		? documents.readInTransaction(db, note.documentId)
		: note;
	if (!original) throw new Error("markdown_not_found");
	return documents.startInTransaction(db, {
		conversationId,
		noteId: note.id,
		title: original.title,
		markdown: original.markdown,
		at: note.at,
	});
}

/** How long the saving of a note's document is waited for (the Markdown domain gives its job 200 s). */
const NOTE_DOCUMENT_WAIT_MS = 210_000;
const NOTE_DOCUMENT_POLL_MS = 500;

/**
 * Waits for the Markdown document, then returns the write that puts its chip on a message of the adopted reply.
 * The message carries the title and summary and is kept out of speech, the model's history and Memory learning.
 * Each reply can publish a given note once.
 */
export async function prepareNoteDisplay(
	deps: AgencyHostDeps,
	host: {
		now(): number;
		setTimer(fn: () => void, ms: number): unknown;
		clearTimer(handle: unknown): void;
		goalNoteInTransaction:
			| ((
					db: Database,
					id: string,
			  ) => (AgendaNote & { documentConversationId: string }) | undefined)
			| undefined;
	},
	c: AgendaScope,
	note: AgendaNote,
	runId: string,
	replySignal?: AbortSignal,
): Promise<(db: Database) => void> {
	const documents = deps.noteDocuments;
	if (!documents) throw new Error("agency_note_documents_unavailable");
	const signal = replySignal
		? AbortSignal.any([c.closed.signal, replySignal])
		: c.closed.signal;
	const messageId = `agency-note:${c.scope}:${runId}:${note.id}`;
	const shown = (db: Database) =>
		deps.conversation.sourceInTransaction(db, messageId).state === "available";
	const origin = (db: Database) => {
		const notes = citableNotes(c);
		const design = host.goalNoteInTransaction?.(db, note.id);
		if (design) notes.push(design);
		const context = referencedInput(deps, db, notes, [`note:${note.id}`]);
		if (!context.complete) throw new Error("agency_origin_stale");
		return { context, design };
	};
	const id = await deps.store.write((db) => {
		signal.throwIfAborted();
		if (shown(db)) return null;
		const { design } = origin(db);
		return startNoteDocument(
			deps,
			db,
			design?.documentConversationId ?? c.id,
			design ?? note,
		);
	});
	if (id === null) return () => {};
	const until = host.now() + NOTE_DOCUMENT_WAIT_MS;
	let state = deps.store.read((db) => documents.stateInTransaction(db, id));
	while (state === "pending") {
		if (signal.aborted) throw new Error("agency_scope_closed");
		if (host.now() >= until) throw new Error("agency_note_document_timeout");
		await new Promise<void>((resolve) => {
			const done = () => {
				host.clearTimer(timer);
				signal.removeEventListener("abort", done);
				resolve();
			};
			const timer = host.setTimer(done, NOTE_DOCUMENT_POLL_MS);
			signal.addEventListener("abort", done, { once: true });
		});
		state = deps.store.read((db) => documents.stateInTransaction(db, id));
	}
	if ("code" in state) throw new Error(state.code);
	return (db) => {
		signal.throwIfAborted();
		if (shown(db)) return;
		const { context } = origin(db);
		const document = documents.stateInTransaction(db, id);
		if (document === "pending") throw new Error("agency_note_document_pending");
		if ("code" in document) throw new Error(document.code);
		deps.conversation.appendInTransaction(db, {
			id: messageId,
			conversationId: c.id,
			role: "assistant",
			text: [note.title, note.summary].filter(Boolean).join("\n"),
			createdAt: new Date(host.now()).toISOString(),
			runId: null,
		});
		deps.memory.blockMessagesInTransaction?.(db, {
			conversationId: c.id,
			messageIds: [messageId],
			reason: "specialist_dialogue",
		});
		deps.memory.referenceInputs?.recordMessageInTransaction(
			db,
			messageId,
			context,
		);
		documents.linkInTransaction(db, {
			conversationId: c.id,
			messageId,
			uri: document.uri,
			label: document.label,
		});
	};
}

export function logChipLinkFailure(conversationId: string, error: unknown) {
	log.warn("agency.chip_link_failed", {
		subjectId: conversationId,
		reason: toErrorCode(error, "chip_link_failed"),
	});
}

export function logNoteDisplayFailure(conversationId: string, error: unknown) {
	log.warn("agency.show_note_failed", {
		subjectId: conversationId,
		reason: toErrorCode(error, "show_note_failed"),
	});
}
