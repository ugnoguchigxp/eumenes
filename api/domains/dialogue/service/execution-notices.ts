import type { Database } from "bun:sqlite";
import { byRequest } from "../repository";
import type { DialogueDeps } from "./context";
import { endRun } from "./run-end";

/** A forgotten source cannot leave an already queued result answer adoptable. */
export function revokeExecutionNotice(
	deps: DialogueDeps,
	db: Database,
	eventId: string,
) {
	const run = byRequest(db, eventId);
	if (!run || !["queued", "running"].includes(run.status)) return;
	endRun(deps, db, run, "cancelled", "execution_source_forgotten");
	if (run.jobId)
		deps.queue.cancelInTransaction(db, run.jobId, "execution_source_forgotten");
	deps.larm.revokeAgentAttemptsInTransaction?.(db, {
		messageIds: [run.inputMessageId],
		itemIds: [],
	});
}

/**
 * A host notice a newer one of the same source replaces before it started: withdrawn unanswered. A notice already
 * being answered runs on (cutting it would stop the agent mid-sentence).
 */
export function withdrawQueuedNotice(
	deps: DialogueDeps,
	db: Database,
	notice: { supersedes: string; conversationId: string },
): boolean {
	const run = byRequest(db, notice.supersedes);
	if (
		!run ||
		run.conversationId !== notice.conversationId ||
		run.sourceKind !== "notice" ||
		run.status !== "queued"
	)
		return false;
	endRun(deps, db, run, "cancelled", "notice_superseded");
	if (run.jobId)
		deps.queue.cancelInTransaction(db, run.jobId, "notice_superseded");
	return true;
}
