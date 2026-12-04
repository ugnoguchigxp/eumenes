import type { Database } from "bun:sqlite";
import type { Purpose } from "../../settings";
import { insertInferenceError, type RequestRow } from "../repository";
import type { Receipt } from "../contracts";
import { toInferenceError, type InferenceMemoryLedger } from "./memory-ledger";

/** The moves of a pending request to a state other than a model answer's acceptance. */
export function createRequestStatus(
	ledger: InferenceMemoryLedger,
	allowed: (db: Database, row: RequestRow) => boolean,
) {
	return {
		rejectControlInTransaction(db: Database, receipt: Receipt, code: string) {
			const updated = ledger.updateRequest(
				db,
				receipt.requestId,
				{ status: "rejected" },
				(r) => r.mode === "control" && r.status === "pending",
			);
			if (!updated || code === "prewarm") return;
			const req = ledger.getRequest(db, receipt.requestId);
			if (!req) return;
			const attempt = ledger.getAttempt(db, receipt.attemptId);
			const now = Date.now();
			insertInferenceError(
				db,
				attempt
					? toInferenceError(req, attempt, {
							id: `${receipt.attemptId}:rejected`,
							status: "rejected",
							reason: code || "rejected",
							ended: now,
						})
					: {
							id: `${receipt.requestId}:rejected`,
							requestId: req.id,
							subject: req.subject,
							purpose: req.purpose,
							mode: req.mode,
							source: "unknown",
							connectionId: null,
							connectionName: null,
							connectionKind: null,
							resourceId: null,
							model: null,
							status: "rejected",
							reason: code || "rejected",
							started: now,
							ended: now,
							inputTokens: null,
							outputTokens: null,
							billingPath: null,
							sessionRole: null,
							providerDetails: "[]",
						},
			);
		},
		cancelRequestsInTransaction(db: Database, requestIds: string[]) {
			for (const requestId of requestIds)
				ledger.updateRequest(
					db,
					requestId,
					{ status: "cancelled" },
					(r) => r.status === "pending",
				);
		},
		skipInTransaction(db: Database, subject: string, purpose: Purpose) {
			const row = ledger.findRequest(db, subject, purpose);
			if (row)
				ledger.updateRequest(
					db,
					row.id,
					{ status: "skipped" },
					(r) => r.status === "pending",
				);
		},
		/**
		 * Accepts a pending answer request whose answer the host fixed itself: no model answer was adopted, so no
		 * attempt of it is marked accepted (that absence is the record; earlier rounds of the run may have left
		 * unaccepted attempts).
		 */
		acceptHostAnswerInTransaction(db: Database, requestId: string) {
			const row = ledger.getRequest(db, requestId);
			if (
				!row ||
				row.answerAuthority ||
				row.purpose !== "llm" ||
				row.mode !== "answer" ||
				!allowed(db, row) ||
				ledger.hasAcceptedAttempt(db, requestId)
			)
				return false;
			return ledger.updateRequest(
				db,
				requestId,
				{ status: "accepted" },
				(r) => r.status === "pending",
			);
		},
	};
}
