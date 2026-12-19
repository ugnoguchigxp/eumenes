import type { Database } from "bun:sqlite";
import type {
	BackgroundControlInference,
	Receipt,
} from "../../domains/inference";
import type { SqliteStore } from "../../infrastructure/sqlite";
import type { PendingAgencyCalls } from "./llm-port";

export type BackgroundAdoptionInference = Pick<
	BackgroundControlInference,
	"acceptInTransaction" | "rejectControlInTransaction"
>;

type HeldReceipt = {
	receipt: Receipt;
	signal: AbortSignal;
	result: object;
};

/**
 * Holds background LLM receipts in memory until the owning SQLite transaction
 * commits the decision/discovery/checkpoint that relies on them.
 *
 * Zero extra `store.write()` calls are added on the adopt path: callers invoke
 * `acceptInTransaction(db)` inside their existing write transaction, and
 * `markCommitted()` after the transaction succeeds (so savepoint/outer
 * rollbacks leave receipts unconsumed).
 */
export type BackgroundAdoption = PendingAgencyCalls & {
	/**
	 * Accepts every currently held receipt inside the caller's SQLite write
	 * transaction. Returns `false` if any receipt was aborted or rejected by
	 * `inference.acceptInTransaction(db, receipt)`.
	 */
	acceptInTransaction(db: Database): boolean;
	/** Drops held receipts after the enclosing transaction commits. */
	markCommitted(): void;
	/** Rejects and clears any unaccepted receipts (stale, aborted, or unused). */
	discardAll(store: Pick<SqliteStore, "write">): Promise<void>;
	/** Number of currently held unaccepted receipts. */
	count(): number;
};

const refused = Symbol("background_adoption_refused");

function acceptTogether(db: Database, accept: () => boolean): boolean {
	try {
		return db.transaction(() => {
			if (!accept()) throw refused;
			return true;
		})();
	} catch (error) {
		if (error === refused) return false;
		throw error;
	}
}

/** A checkpoint can adopt several scope receipts. A refusal rolls back the whole batch. */
export function acceptBackgroundAdoptions(
	db: Database,
	adoptions: readonly BackgroundAdoption[],
): boolean {
	if (adoptions.length < 2)
		return adoptions[0]?.acceptInTransaction(db) ?? true;
	return acceptTogether(db, () =>
		adoptions.every((adoption) => adoption.acceptInTransaction(db)),
	);
}

export function createBackgroundAdoption(
	inference: BackgroundAdoptionInference,
): BackgroundAdoption {
	const held = new Map<object, HeldReceipt>();
	const bound = new Set<string>();
	let closed = false;

	return {
		bind(_db, requestId) {
			if (closed) return false;
			bound.add(requestId);
			return true;
		},
		receive(receipt, signal, result) {
			if (closed || signal.aborted) return false;
			if (!bound.has(receipt.requestId)) return false;
			held.set(result, { receipt, signal, result });
			return true;
		},
		discard(result) {
			held.delete(result);
		},
		acceptInTransaction(db) {
			if (closed) return false;
			if (!held.size) return true;
			return acceptTogether(db, () => {
				for (const entry of held.values()) {
					if (entry.signal.aborted) return false;
					if (!inference.acceptInTransaction(db, entry.receipt)) return false;
				}
				return true;
			});
		},
		markCommitted() {
			held.clear();
			bound.clear();
		},
		async discardAll(store) {
			closed = true;
			const pending = [...held.values()];
			held.clear();
			bound.clear();
			if (!pending.length || !inference.rejectControlInTransaction) return;
			await store
				.write((db) => {
					for (const entry of pending) {
						inference.rejectControlInTransaction?.(
							db,
							entry.receipt,
							"agency_control_stale",
						);
					}
				})
				.catch(() => undefined);
		},
		count() {
			return held.size;
		},
	};
}
