import type { Database } from "bun:sqlite";
import type { StateItem } from "eumenes-memory/sqlite";
import type { SqliteStore } from "../../../infrastructure/sqlite";
import type { ConversationService } from "../../conversation";
import {
	revokedReviewStamps,
	versionKey,
	type ReviewDisplay,
	type ReviewVersion,
} from "../repository/review";
import { createReviewProtection } from "./review-protection";
import type {
	ReviewProjection,
	ReviewSelectionInput,
} from "./review-projection";

export function createReviewLayer(deps: {
	store: SqliteStore;
	conversation: ConversationService;
	journalPath?: string;
	healthy(): boolean;
	states(db: Database): readonly StateItem[];
}) {
	const { store, conversation } = deps;
	let projection: ReviewProjection | undefined;
	let reconcile: (() => Promise<unknown>) | undefined;
	const protection = deps.journalPath
		? createReviewProtection(deps.journalPath, () => {
				queueMicrotask(() => {
					if (!store.read(protection!.ready)) void reconcile?.();
				});
			})
		: undefined;
	if (protection) {
		conversation.addCorrectHook(protection.revokeSource);
		conversation.addRetractHook(protection.revokeSource);
	}
	function check(db: Database) {
		return !protection || protection.ready(db);
	}
	function visible<T>(
		db: Database,
		items: readonly T[],
		versionOf: (item: T) => ReviewVersion,
	) {
		if (!protection) return items;
		if (!protection.ready(db)) return [];
		const hidden = protection.hidden(db);
		return hidden.size
			? items.filter((item) => !hidden.has(versionKey(versionOf(item))))
			: items;
	}
	const visibleState = (db: Database, items: readonly StateItem[]) =>
		visible(db, items, ({ itemId: id, revision }) => ({ id, revision }));
	const visibleInTransaction = <T extends ReviewVersion>(
		db: Database,
		items: readonly T[],
	) => visible(db, items, (item) => item);
	function holds(db: Database) {
		if (!protection || !check(db) || !deps.healthy())
			throw new Error("memory_unavailable");
		const held = new Set(protection.holds(db).map(versionKey));
		return deps
			.states(db)
			.flatMap(({ itemId: id, revision }) =>
				held.has(versionKey({ id, revision })) ? [{ id, revision }] : [],
			);
	}
	return {
		protection,
		check,
		attachRecovery(recover: () => Promise<unknown>) {
			reconcile = recover;
		},
		visibleState,
		visibleSources(db: Database, ids: readonly string[]) {
			if (!protection || !ids.length) return true;
			const cited = deps.states(db).filter((item) => ids.includes(item.itemId));
			return check(db) && visibleState(db, cited).length === cited.length;
		},
		reads: {
			attach(next: ReviewProjection) {
				projection = next;
			},
			selectInTransaction: (db: Database, input: ReviewSelectionInput) =>
				projection?.select(db, input) ?? null,
			visibleInTransaction,
			recordInTransaction: (db: Database, displays: readonly ReviewDisplay[]) =>
				projection?.record(db, displays),
			revokedSourcesInTransaction: (db: Database) =>
				protection ? revokedReviewStamps(db) : new Set<string>(),
			holds: () => store.read(holds),
			retain: (item: ReviewVersion) =>
				store.write((db) => {
					if (!holds(db).some((held) => versionKey(held) === versionKey(item)))
						throw new Error("memory_review_hold_changed");
					protection!.retain(db, item);
					return { retained: true as const };
				}),
		},
	};
}
