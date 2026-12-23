import type { Database } from "bun:sqlite";
import type { StateItem } from "eumenes-memory/sqlite";
import type { SqliteStore } from "../../../infrastructure/sqlite";
import type {
	MemoryRecallInput,
	MemoryRecallResult,
} from "../contracts/recall";
import { readSettings } from "../repository";
import type { ContextWindowStore } from "./context-window";
import type { ProfileItem } from "./profile";
import { createRecall } from "./recall";
import type {
	ReviewSelection,
	ReviewSelectionInput,
} from "./review-projection";
import {
	argumentFactSourcePrefix,
	type createReferenceInputs,
} from "./reference-input";

type ReferenceInputs = Pick<
	ReturnType<typeof createReferenceInputs>,
	"captureInTransaction" | "staleInTransaction"
>;

/** Reads ranked memory and validates facts used in read-only operation arguments. */
export function createMemoryRecallPort({
	store,
	windows,
	health,
	items,
	sourceRevoked,
	selectReview,
	visible,
}: {
	store: SqliteStore;
	windows: ContextWindowStore;
	health: Readonly<{ healthy: boolean }>;
	items(db: Database): readonly StateItem[];
	sourceRevoked(db: Database, id: string): boolean;
	selectReview(
		db: Database,
		input: ReviewSelectionInput,
	): ReviewSelection | null;
	visible(db: Database, items: readonly ProfileItem[]): readonly ProfileItem[];
}) {
	const recall = createRecall({ windows, visible });
	const recallInTransaction = (
		db: Database,
		input: MemoryRecallInput,
	): MemoryRecallResult | null =>
		health.healthy && readSettings(db).enabled
			? recall.recallInTransaction(db, input, undefined, selectReview)
			: null;
	const argumentFactsAllowed = (db: Database, ids: readonly string[]) => {
		if (!health.healthy || !readSettings(db).enabled) return new Set<string>();
		const selected = new Set(ids);
		const marks = recall.marksInTransaction(db, ids);
		return new Set(
			items(db).flatMap((item) =>
				selected.has(item.itemId) &&
				item.kind === "personal_fact" &&
				item.value.polarity !== "negated" &&
				!marks.has(item.itemId) &&
				item.evidence.every(
					(ref) =>
						ref.namespace !== "conversation" || !sourceRevoked(db, ref.id),
				)
					? [item.itemId]
					: [],
			),
		);
	};

	return {
		argumentFactsAllowed,
		withReferences(referenceInputs: ReferenceInputs) {
			return {
				/** The read tool `read_memory`'s ranked read, in a read of its own; null when memory is off or unhealthy. */
				recall(input: MemoryRecallInput): MemoryRecallResult | null {
					return store.readSnapshot((db) => recallInTransaction(db, input));
				},
				recallInTransaction,
				/** Personal facts for filling a read-only operation. Their references are fixed in the same snapshot. */
				argumentFactsInTransaction(
					db: Database,
					input:
						| { query: string; shown: readonly string[] }
						| { displayed: readonly string[] },
				) {
					if (!health.healthy || !readSettings(db).enabled) return [];
					const lookup = "query" in input;
					if (lookup && !input.query.trim()) return [];
					const displayed = new Set(lookup ? input.shown : input.displayed);
					const result = recall.recallInTransaction(
						db,
						{
							text: lookup ? input.query : "",
							limit: 16,
							shown: displayed,
							omitShown: lookup,
							minScore: 0,
						},
						(item) =>
							item.kind === "personal_fact" &&
							!item.negated &&
							!item.suppressed &&
							!item.sensitive &&
							!item.aboutOther &&
							item.source !== "observed" &&
							(lookup || displayed.has(item.id)) &&
							(lookup || item.source === "user_said"),
					);
					const allowed = argumentFactsAllowed(
						db,
						result.items.map(({ id }) => id),
					);
					return result.items.flatMap((item) => {
						if (!allowed.has(item.id)) return [];
						const refs = referenceInputs.captureInTransaction(db, {
							itemIds: [item.id],
							itemRevisions: { [item.id]: item.revision },
						});
						return refs.complete
							? [
									{
										...item,
										refs: {
											...refs,
											sources: [
												...refs.sources,
												argumentFactSourcePrefix + item.id,
											],
										},
									},
								]
							: [];
					});
				},
				argumentFactsCurrentInTransaction(
					db: Database,
					itemIds: readonly string[],
					sources: readonly string[],
				): boolean {
					if (
						!health.healthy ||
						!readSettings(db).enabled ||
						referenceInputs.staleInTransaction(db, sources).length
					)
						return false;
					return itemIds.every((id) =>
						sources.includes(argumentFactSourcePrefix + id),
					);
				},
				argumentSourcesCurrentInTransaction(
					db: Database,
					sources: readonly string[],
				): boolean {
					return (
						!sources.some((ref) => ref.startsWith(argumentFactSourcePrefix)) ||
						(health.healthy &&
							referenceInputs.staleInTransaction(db, sources).length === 0)
					);
				},
				/** The marks (sensitive, about someone else) of the given records; a record with none has no entry. */
				marksInTransaction: recall.marksInTransaction,
			};
		},
	};
}
