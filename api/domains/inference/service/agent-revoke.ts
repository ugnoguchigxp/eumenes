import type { Database } from "bun:sqlite";
import type { AgentAttemptRevocation } from "../contracts";
import { insertInferenceError } from "../repository";
import { toInferenceError, type InferenceMemoryLedger } from "./memory-ledger";

/**
 * Marks the agent attempts that stood on a forgotten reference (a message or a memory item) as `revoked`: the ones still running, and the ones
 * that finished but whose answer is not adopted yet. A revoked attempt never becomes `succeeded` again, so its
 * receipt is refused at adoption. Returns the requests whose running call has to be aborted after the commit.
 * Idempotent: a second call finds nothing left to revoke.
 * An agent that keeps threads between calls (`forgetThreads`) drops all of them: what a thread holds of a forgotten
 * message cannot be told apart from the rest, so none of it stays.
 */
export function revokeAgentAttempts(
	db: Database,
	ledger: InferenceMemoryLedger,
	input: AgentAttemptRevocation,
	forgetThreads?: () => void,
	now = Date.now(),
): string[] {
	const messages = new Set(input.messageIds);
	const items = new Set(input.itemIds);
	if (!messages.size && !items.size) return [];
	forgetThreads?.();
	const candidates = ledger.revocableAttempts(db, input.exceptSubjects);
	const requests = new Set<string>();
	for (const { attempt } of candidates) {
		const refs = attempt.refs;
		if (!refs) continue;
		if (
			!refs.messageIds.some((id) => messages.has(id)) &&
			!refs.itemIds.some((id) => items.has(id))
		)
			continue;
		const revoked = ledger.revokeAttempt(
			db,
			attempt.id,
			"memory_forgotten",
			now,
		);
		if (!revoked) continue;
		insertInferenceError(
			db,
			toInferenceError(revoked.request, revoked.attempt),
		);
		requests.add(revoked.request.id);
	}
	return [...requests];
}
