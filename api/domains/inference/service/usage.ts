import type { Database } from "bun:sqlite";
import type { SqliteStore } from "../../../infrastructure/sqlite";
import type { Receipt } from "../contracts";
import { listInferenceErrors } from "../repository";
import { createActivityReader } from "./activity";
import type { InferenceMemoryLedger } from "./memory-ledger";

/** In-memory execution readers plus persisted `inference_errors` diagnostics. */
export function createUsageReader(
	store: SqliteStore,
	ledger: InferenceMemoryLedger,
) {
	return {
		...createActivityReader(ledger),
		/** Exact completed receipt lookup for metered domain workers; never a latest-N guess. */
		usageOfInTransaction(db: Database, receipt: Receipt) {
			return ledger.usageOfInTransaction(db, receipt);
		},
		/** Direct lookup of an in-memory attempt by ID. */
		attemptUsage(attemptId: string) {
			return ledger.attemptUsage(attemptId);
		},
		/** Latest in-memory non-probe attempts (zero SQLite reads or writes). */
		usage: () => ledger.recentUsage(100),
		/** Last accepted `{ source, model }` per purpose in this process. */
		lastAccepted: () => ledger.lastAccepted(),
		/** Persisted inference error records (`inference_errors`). */
		errors: (limit = 100) => store.read((db) => listInferenceErrors(db, limit)),
		/** Read-only in-memory request/attempt snapshots for domain tests and diagnostics. */
		inspectRequest: (id: string) => ledger.inspectRequest(id),
		inspectRequests: () => ledger.inspectRequests(),
		inspectAttempts: (requestId?: string) => ledger.inspectAttempts(requestId),
	};
}
