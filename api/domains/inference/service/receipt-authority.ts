import type { Database } from "bun:sqlite";
import type { Connection } from "../../settings";
import type { Receipt } from "../contracts";
import type { RequestRow } from "../repository";
import type { InferenceMemoryLedger } from "./memory-ledger";

/** Read-only authority check shared by control delegation and answer adoption. */
export function validateReceipt(
	db: Database,
	ledger: InferenceMemoryLedger,
	receipt: Receipt,
	allowed: (db: Database, row: RequestRow, connection?: Connection) => boolean,
) {
	const row = ledger.getRequest(db, receipt.requestId);
	const attempt = ledger.getAttempt(db, receipt.attemptId);
	if (
		!row ||
		!attempt ||
		attempt.requestId !== receipt.requestId ||
		attempt.answerAuthority !== row.answerAuthority ||
		attempt.status !== "succeeded"
	)
		return false;
	const connection =
		attempt.source === "cloud"
			? row.snapshot.connections.find((c) => c.id === attempt.connectionId)
			: undefined;
	return allowed(db, row, connection);
}
