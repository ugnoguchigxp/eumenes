import type { Database } from "bun:sqlite";
import { hypotheticalEvent } from "../../continuity";
import type { Run } from "../contracts";
import { sessionMessages, type SessionRecord } from "../repository";
import type { DialogueDeps } from "./context";

/** Use the conversation's current source version, including after a correction or forget. */
export function observedTextTurn(
	deps: DialogueDeps,
	tx: Database,
	run: Run,
	session: SessionRecord,
	epoch = session.epoch,
) {
	const observer = deps.specialist?.turnObserver?.(session.adapterRef);
	if (!observer || run.sourceKind !== "manual" || run.pinnedToolchainId)
		return null;
	const source = deps.conversation.sourceInTransaction(tx, run.inputMessageId);
	if (
		source.state !== "available" ||
		source.message.role !== "user" ||
		source.message.conversationId !== run.conversationId ||
		source.message.presentation === "artifact" ||
		deps.memory?.isSourceRevokedInTransaction(tx, run.inputMessageId)
	)
		return null;
	const previous = deps.conversation.turnsBeforeInTransaction(
		tx,
		run.conversationId,
		run.inputMessageId,
		1,
	)[0];
	return {
		observer,
		address: {
			workRef: session.workRef,
			sessionId: session.id,
			epoch,
			runId: run.id,
			conversationId: run.conversationId,
			acceptedAt: run.createdAt,
			scopeKey: source.scopeKey,
			principal: source.principal,
			input: { id: run.inputMessageId, revision: source.revision },
			...(previous?.role === "assistant"
				? { previousReplyId: previous.id }
				: {}),
		},
	};
}

export function observeTurnIntake(
	deps: DialogueDeps,
	tx: Database,
	run: Run,
	session: SessionRecord,
	epoch = session.epoch,
): boolean {
	const turn = observedTextTurn(deps, tx, run, session, epoch);
	const received = turn?.observer.receivedInTransaction(tx, turn.address);
	const previous = turn?.address.previousReplyId;
	if (!previous) return false;
	const spokenBy = sessionMessages(tx, [previous]).get(previous);
	return (
		spokenBy?.kind === "answer" &&
		(spokenBy.sessionId === session.id ||
			received?.linkedPreviousReply === true) &&
		deps.continuity.events
			.ofMessageInTransaction(tx, previous)
			.some(
				(event) =>
					event.by === "specialist" && hypotheticalEvent(event, "question"),
			)
	);
}
