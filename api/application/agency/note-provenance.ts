import type { Database } from "bun:sqlite";
import { touchesSuppressedTerm } from "../../domains/memory";
import type { AgendaNote, AgendaResearchTicket } from "../../domains/dialogue";
import { getLogger } from "../../infrastructure/logger";
import { withheldIds } from "./always-on-recall";
import { withNoteDocument } from "./always-on-memory";
import type { AgencyHostDeps } from "./host-types";
import { currentInput, noteDocumentSource, resolveReferences } from "./input";

const log = getLogger("agency");

export const isWebNoteResearch = (ticket: AgendaResearchTicket) =>
	!ticket.assignment &&
	!ticket.goal &&
	ticket.revisionId.startsWith("toolchain:web.note@");

export function noteInputsCurrent(
	deps: AgencyHostDeps,
	db: Database,
	sources: readonly string[],
) {
	if (!currentInput(deps, db, { sources, complete: true })) return false;
	const messageIds = sources.filter(
		(id) => deps.conversation.sourceInTransaction(db, id).state === "available",
	);
	const memoryItemIds = sources
		.filter((ref) => ref.startsWith("memory:"))
		.map((ref) => ref.slice(7));
	if (!messageIds.length && !memoryItemIds.length) return true;
	return (
		deps.memory.referenceSourcesVisibleInTransaction?.(db, {
			messageIds,
			memoryItemIds,
		}) ?? !withheldIds(deps, db, messageIds).size
	);
}

export function briefingProvenance(
	deps: AgencyHostDeps,
	db: Database,
	words: readonly string[],
	notes: readonly AgendaNote[],
) {
	const captured = resolveReferences(deps, db, [], words).input;
	const sources = new Set(captured.sources);
	let complete = captured.complete;
	for (const note of notes) {
		const indexed =
			note.documentId &&
			deps.noteDocuments?.search?.provenanceInTransaction(db, note.documentId);
		for (const ref of indexed ? indexed.sources : (note.inputs ?? []))
			sources.add(ref);
		if (indexed)
			sources.add(noteDocumentSource(indexed.documentId, indexed.revision));
		else complete = false;
	}
	return { sources: [...sources], complete, stale: !captured.complete };
}

export function adoptNoteSearch(
	deps: AgencyHostDeps,
	db: Database,
	conversationId: string,
	ticket: AgendaResearchTicket,
	note: AgendaNote,
	documentId: string,
) {
	const search = deps.noteDocuments?.search;
	if (!search || !isWebNoteResearch(ticket)) return;
	const { noteSearch } = ticket;
	if (
		noteSearch?.complete &&
		search.registerInTransaction(db, {
			conversationId,
			documentId,
			noteId: note.id,
			principal: noteSearch.principal,
			scopeKey: noteSearch.scopeKey,
			ticketId: ticket.id,
			toolchainRevisionId: ticket.revisionId,
			at: note.at,
			summary: note.summary,
			sources: ticket.inputs,
		})
	)
		return;
	const reason = noteSearch?.complete
		? "original_unverified"
		: "briefing_unverified";
	search.unavailableInTransaction(db, documentId, conversationId, reason);
	log.info("agency.note_search_unverified", {
		subjectId: conversationId,
		stepId: ticket.id,
		reason,
	});
}

export async function recoverNoteSearch(deps: AgencyHostDeps) {
	const search = deps.noteDocuments?.search;
	const state = deps.state;
	if (!search || !state || !deps.memory.status().healthy) return;
	await search.recover((db, documentId, conversationId) => {
		const proof = state.legacyResearchNoteInTransaction(
			db,
			conversationId,
			documentId,
		);
		if (typeof proof === "string") return proof;
		const { note, revisionId, sources } = proof;
		if (!noteInputsCurrent(deps, db, sources)) return "inputs_stale";
		const original = deps.noteDocuments?.readInTransaction(db, documentId);
		if (
			!original ||
			original.title !== note.title ||
			withNoteDocument({ ...note, markdown: original.markdown }, documentId)
				.markdown !== note.markdown
		)
			return "original_unverified";
		return {
			...deps.conversation.ownerScope(),
			conversationId,
			documentId,
			noteId: note.id,
			ticketId: note.ticketId,
			toolchainRevisionId: revisionId,
			at: note.at,
			summary: note.summary,
			sources,
		};
	});
}

export function configureNoteSearch(deps: AgencyHostDeps) {
	const documents = deps.noteDocuments;
	if (!documents?.configureNoteValidation) return;
	documents.configureNoteValidation((db, note) => {
		const owner = deps.conversation.ownerScope();
		if (
			!(deps.memory.journalHealthy?.() ?? deps.memory.status().healthy) ||
			note.principal !== owner.principal ||
			note.scopeKey !== owner.scopeKey ||
			!noteInputsCurrent(deps, db, note.sources)
		)
			return false;
		return !touchesSuppressedTerm(
			deps.memory.suppressionsInTransaction(db).terms,
			note.summary,
		);
	});
}
