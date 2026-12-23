import type { Database } from "bun:sqlite";
import type { AnswerAdoption } from "../../inference";
import type { Run } from "../contracts";
import { endTransition } from "../repository";
import type { DialogueDeps } from "./context";
import { releaseSpecialistTurn } from "./specialist-turn-end";

export type RunEndState = "completed" | "failed" | "interrupted" | "cancelled";

/**
 * What the rest of the system learns when a run ends, in the transaction that ends it: the steward is told,
 * whatever the way it ended.
 * A specialist session's turn is neither: its work is released from the turn and nothing is learned from it. A turn
 * that ended with the host's failure notice (completed with an error) does not count as its guidance succeeding.
 */
export function runEndedInTransaction(
	deps: Pick<
		DialogueDeps,
		"steward" | "specialist" | "clock" | "openingIntents"
	>,
	tx: Database,
	run: Run,
	state: RunEndState,
	error: string | null = null,
): void {
	deps.openingIntents?.delete(run.id);
	if (run.specialistSessionId) {
		releaseSpecialistTurn(deps, tx, run);
		deps.specialist?.guidance?.finishTurn(
			tx,
			run.specialistSessionId,
			run.id,
			state === "completed" && error === null,
		);
		return;
	}
	deps.steward?.runEndedInTransaction(tx, {
		runId: run.id,
		conversationId: run.conversationId,
		state,
	});
}

/**
 * The one place a run reaches a terminal state: the transition and the steward's notice happen together. `run` is the run as it was read (its revision guards the transition).
 * false: the run had already moved on, nothing was recorded.
 */
export function endRun(
	deps: Pick<
		DialogueDeps,
		"steward" | "specialist" | "clock" | "debugDiagnostics" | "larm"
	>,
	tx: Database,
	run: Run,
	state: RunEndState,
	error: string | null = null,
	answerMessageId: string | null = null,
	adoption: AnswerAdoption | null = null,
	afterTransition?: () => void,
): boolean {
	if (
		!endTransition(
			tx,
			run.id,
			run.revision,
			state,
			deps.clock(),
			error,
			answerMessageId,
			adoption,
		)
	)
		return false;
	afterTransition?.();
	deps.larm.noteAnswerEndInTransaction?.(tx, run.id);
	runEndedInTransaction(deps, tx, run, state, error);
	if (state === "failed" || state === "interrupted")
		deps.debugDiagnostics?.enqueue(tx, run.conversationId, run.id);
	return true;
}

/**
 * The host, not the conversation's model, answers the run (a specialist's reply, or a pinned screen submit): after the receipts standing on the run's answer request are taken, that request is accepted as the
 * host's answer, so what stands on it (speech, the voice turn) proceeds as for a model answer. Without this a spoken
 * request ended `permission_revoked`.
 */
export function acceptRunAnswer(
	deps: Pick<DialogueDeps, "larm">,
	tx: Database,
	run: Run,
): boolean {
	const requestId = deps.larm.requestFor?.(tx, run.id, "llm");
	if (!requestId || !deps.larm.acceptHostAnswerInTransaction) return true;
	return deps.larm.acceptHostAnswerInTransaction(tx, requestId);
}
