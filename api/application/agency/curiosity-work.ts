import type { Database } from "bun:sqlite";
import { agencyRecords, isAgendaSnapshot } from "../../domains/dialogue";
import { touchesSuppressedTerm } from "../../domains/memory";
import { PRINCIPAL, PROFILE_SCOPE } from "../../domains/memory/contracts";
import {
	fingerprint,
	shortRef,
	type MaterialObservation,
} from "./curiosity-material";
import type { AgencyHostDeps } from "./host-types";
import { noteInputsCurrent } from "./note-provenance";

/** These notes were adopted by the existing assignment, research or goal
 * owner. Their summaries establish what the work reported. */
export function workObservations(db: Database, host: AgencyHostDeps) {
	const { principal, scopeKey } = host.conversation.ownerScope();
	if (principal !== PRINCIPAL || scopeKey !== PROFILE_SCOPE) return [];
	const terms = host.memory.suppressionsInTransaction(db).terms;
	const observations: MaterialObservation[] = [];
	for (const { conversationId, snapshot } of agencyRecords(db)) {
		if (!isAgendaSnapshot(snapshot)) continue;
		for (const note of snapshot.notes) {
			const text = [note.title, note.summary]
				.filter(Boolean)
				.join("\n")
				.slice(0, 800);
			const inputs = note.inputs;
			if (
				!note.summary.trim() ||
				!inputs?.length ||
				touchesSuppressedTerm(terms, text) ||
				!noteInputsCurrent(host, db, inputs)
			)
				continue;
			const dependencies = [
				...new Set(["note:" + note.id, ...inputs, ...note.refs]),
			];
			observations.push({
				ref: shortRef("work-result", [conversationId, note.id]),
				version: fingerprint([note.ticketId, text, note.at, dependencies]),
				causes: [shortRef("work", [conversationId, note.ticketId])],
				dependencies,
				conversationIds: [conversationId],
				origin: "record",
				kind: "採用済みの作業結果",
				text,
				at: note.at,
			});
		}
	}
	return observations.sort((a, b) => b.at - a.at || a.ref.localeCompare(b.ref));
}
