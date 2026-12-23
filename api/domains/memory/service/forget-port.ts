import type { Database } from "bun:sqlite";
import type { SqliteStore } from "../../../infrastructure/sqlite";
import type { ForgetInput, ForgetOutcome } from "../contracts";
import type { createForget } from "./forget";

export function createForgetPort(
	store: SqliteStore,
	forgetter: ReturnType<typeof createForget>,
	health: { healthy: boolean },
	recoverWithRetry: () => Promise<unknown>,
) {
	return {
		/**
		 * Section 6: block journal -> forget_seq -> State forget -> derived data, in the writer transaction. Works even
		 * when memory is off. When the transaction fails after the journal was written, memory closes, reconciles
		 * (which completes the forget from the journal) and the call rejects with `memory_forget_incomplete`.
		 */
		forget(input: ForgetInput): Promise<ForgetOutcome> {
			let journaled = false;
			return store
				.write((db) =>
					forgetter.forgetInTransaction(db, input, () => {
						journaled = true;
					}),
				)
				.catch(async (error: unknown) => {
					// Only when an entry may have reached a journal ahead of the rolled-back database: reconcile
					// before anything else runs. Rejections before the journal (validation, queue full) change nothing.
					if (journaled) {
						health.healthy = false;
						await recoverWithRetry();
						// The journal carries the forget to completion; the caller must not assume it finished.
						throw new Error("memory_forget_incomplete");
					}
					throw error;
				});
		},
		/**
		 * The same forget inside a writer transaction the caller owns. The journals are reconciled once that
		 * transaction is over (it may roll back after the entry was written); a failure closes memory first.
		 */
		forgetInTransaction(db: Database, input: ForgetInput): ForgetOutcome {
			let journaled = false;
			try {
				const forgotten = forgetter.forgetInTransaction(db, input, () => {
					journaled = true;
				});
				void recoverWithRetry();
				return forgotten;
			} catch (error) {
				if (!journaled) throw error;
				health.healthy = false;
				void recoverWithRetry();
				throw new Error("memory_forget_incomplete");
			}
		},
	};
}
