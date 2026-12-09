import type { Database } from "bun:sqlite";
import type { AnswerAdoption, AnswerAuthority, Receipt } from "../contracts";
import type { Purpose } from "../../settings/contracts";
import type { Env } from "./execute-types";

/** Inference supplies the proof; the caller owns the state that makes it usable. */
export function createAnswerAdoptionOperations(
	{ ledger, store, allowed }: Env,
	validateReceipt: (db: Database, receipt: Receipt) => boolean,
) {
	const ending = new Set<string>();
	const operations = {
		bindAnswerAuthorityInTransaction(
			db: Database,
			requestId: string,
			authority: AnswerAuthority | undefined,
		) {
			return ledger.updateRequest(
				db,
				requestId,
				{ answerAuthority: authority },
				(row) => row.purpose === "llm" || row.purpose === "asr",
			);
		},
		prepareAnswerAdoptionInTransaction(
			db: Database,
			requestId: string,
			receipt?: Receipt,
		): AnswerAdoption | null {
			const row = ledger.getRequest(db, requestId);
			if (!row?.answerAuthority) return null;
			if (!receipt) {
				if (row.purpose !== "llm" || row.mode !== "answer" || !allowed(db, row))
					return null;
				ending.add(requestId);
				return { requestId, attemptId: null, connectionId: null };
			}
			if (receipt.requestId !== requestId || !validateReceipt(db, receipt))
				return null;
			const attempt = ledger.getAttempt(db, receipt.attemptId);
			if (!attempt) return null;
			ending.add(requestId);
			return {
				requestId,
				attemptId: attempt.id,
				connectionId: attempt.connectionId,
			};
		},
		noteAnswerEndInTransaction(
			db: Database,
			subject: string,
			purpose: Purpose = "llm",
		) {
			const request = ledger.findRequest(db, subject, purpose);
			if (request?.answerAuthority) ending.add(request.id);
		},
	};
	return {
		operations,
		flushAnswerEnds() {
			if (!ending.size) return;
			const requestIds = [...ending];
			ending.clear();
			// Re-read the Writer's decision after commit because a savepoint may have rolled back.
			const decisions = store.read((db) =>
				requestIds.map((id) =>
					ledger.getRequestCommitted(id)?.answerAuthority?.(db),
				),
			);
			for (const [i, requestId] of requestIds.entries()) {
				const decision = decisions[i];
				if (decision === "ended") ledger.finishOwnedAnswer(requestId, null);
				else if (
					decision &&
					typeof decision === "object" &&
					decision.requestId === requestId
				)
					ledger.finishOwnedAnswer(requestId, decision.attemptId);
			}
		},
	};
}
