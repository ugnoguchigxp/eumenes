import type { Database } from "bun:sqlite";
import type { MemoryService } from "../../memory";
import { isAgendaSnapshot } from "../contracts/agency-always-on";
import { agencyRecord, agencyWorks } from "../repository/agency";
import { agencyActionDigest, type AgencyStartInput } from "./agency-actions";

/** The admission digest can prove the original run received no extra briefing. */
export function legacyResearchNote(
	db: Database,
	inputs:
		Pick<MemoryService["referenceInputs"], "readRunInTransaction"> | undefined,
	conversationId: string,
	documentId: string,
) {
	const snapshot = agencyRecord(db, conversationId)?.snapshot;
	if (!isAgendaSnapshot(snapshot)) return "adoption_unverified";
	const note = snapshot.notes.find((entry) => entry.documentId === documentId);
	if (!note) return "adoption_unverified";
	const works = agencyWorks(db, conversationId, true).filter(
		(work) =>
			work.ticket_id === note.ticketId && work.returned && work.execution_id,
	);
	const [work] = works;
	if (works.length !== 1 || !work?.authority_json)
		return "admission_unverified";
	if (!work.toolchain_revision_id.startsWith("toolchain:web.note@"))
		return "out_of_scope";
	const sources = JSON.parse(work.source_refs_json) as string[];
	const plain: AgencyStartInput = {
		rootId: work.root_id,
		conversationId,
		epoch: work.epoch,
		ticketId: note.ticketId,
		revisionId: work.toolchain_revision_id,
		question: work.question,
		deadline: work.deadline,
		sourceRefs: sources,
		outboundIntervalMs: 0,
	};
	if (JSON.parse(work.authority_json).inputDigest !== agencyActionDigest(plain))
		return "briefing_unverified";
	const captured = inputs?.readRunInTransaction(db, work.root_id);
	if (
		!captured?.complete ||
		!note.inputs ||
		agencyActionDigest(captured.sources) !== agencyActionDigest(sources) ||
		agencyActionDigest(note.inputs) !== agencyActionDigest(sources)
	)
		return "inputs_unverified";
	return { note, revisionId: work.toolchain_revision_id, sources };
}
