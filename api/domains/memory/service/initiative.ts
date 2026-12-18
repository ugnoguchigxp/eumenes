import type { Database } from "bun:sqlite";
import { sha256Hex } from "../../../infrastructure/digest";
import { PROFILE_SCOPE } from "../contracts";
import type { MemoryService } from "./index";

export type InitiativeMemory = Pick<
	MemoryService,
	| "readyInTransaction"
	| "marksInTransaction"
	| "stateItemsInTransaction"
	| "referenceInputs"
>;
type Item = ReturnType<InitiativeMemory["stateItemsInTransaction"]>[number];
export type MemoryMaterial = {
	itemId: string;
	subjectRef: string;
	kind: string;
	version: string;
	digest: string;
	text: string;
	sources: readonly string[];
	fromMs: number | null;
	throughMs: number | null;
	inferred: boolean;
};
/** An opaque identity for successive versions, derived by Memory, never by matching words in a conversation. */
const subject = (item: Item) =>
	"subject:" +
	sha256Hex(
		JSON.stringify([item.scopeKey, item.subject, item.kind, item.semanticKey]),
	);

/** Only the caller's already witnessed items and explicitly watched subjects can contribute new material. */
export function initiativeMaterials(
	db: Database,
	memory: InitiativeMemory,
	now: number,
	selection: { ids: ReadonlySet<string>; subjects: ReadonlySet<string> },
) {
	const result: MemoryMaterial[] = [];
	if (!selection.ids.size && !selection.subjects.size)
		return { items: result, nextAt: null };
	if (!memory.readyInTransaction(db)) throw Error("memory_unavailable");
	const rows = memory
		.stateItemsInTransaction(db)
		.filter(
			(item) =>
				item.scopeKey === PROFILE_SCOPE &&
				item.subject === "self" &&
				item.kind !== "other_person_note" &&
				item.status === "active" &&
				!item.suppressed &&
				!item.excluded &&
				(selection.ids.has(item.itemId) ||
					selection.subjects.has(subject(item))),
		);
	const marked = memory.marksInTransaction(
		db,
		rows.map((r) => r.itemId),
	);
	let nextAt: number | null = null;
	for (const item of rows) {
		if (marked.has(item.itemId)) continue;
		const {
			itemId,
			revision,
			kind,
			validFromMs: fromMs,
			validUntilMs: throughMs,
		} = item;
		if (throughMs !== null && throughMs <= now) continue;
		if (fromMs !== null && fromMs > now) {
			nextAt = Math.min(nextAt ?? Infinity, fromMs);
			continue;
		}
		const captured = memory.referenceInputs.captureInTransaction(db, {
			itemIds: [itemId],
			itemRevisions: { [itemId]: revision },
		});
		if (!captured.complete) continue;
		if (throughMs !== null) nextAt = Math.min(nextAt ?? Infinity, throughMs);
		const text =
			(item.value.polarity === "negated" ? "（否定）" : "") + item.value.text;
		result.push({
			itemId,
			subjectRef: subject(item),
			kind,
			version: String(revision),
			digest: sha256Hex(
				JSON.stringify([
					itemId,
					revision,
					kind,
					item.value,
					item.evidence,
					item.origin,
					fromMs,
					throughMs,
				]),
			),
			text,
			sources: captured.sources,
			fromMs,
			throughMs,
			inferred:
				item.origin !== "user_confirmed" && item.origin !== "user_edited",
		});
	}
	return { items: result, nextAt };
}

/** Sequence numbers are sparse by contract. The page cursor, rather than seq+1, proves continuity. */
export function readInitiativeChanges(
	db: Database,
	memory: InitiativeMemory,
	after: number,
) {
	if (!memory.readyInTransaction(db)) throw Error("memory_unavailable");
	let position = after;
	const ids = new Set<string>();
	for (;;) {
		const page = memory.referenceInputs.changesInTransaction(db, position);
		for (const change of page.changes) {
			if (change.seq <= position || change.scopeKey !== PROFILE_SCOPE)
				throw Error("memory_feed_gap");
			position = change.seq;
			if (change.targetType === "state_item") {
				ids.add(change.targetId);
				if (change.successorId) ids.add(change.successorId);
			}
		}
		if (
			position !== page.nextAfterSeq ||
			(page.hasMore && !page.changes.length)
		)
			throw Error("memory_feed_gap");
		if (!page.hasMore) return { position, ids };
	}
}
