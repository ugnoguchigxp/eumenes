import type { Database } from "bun:sqlite";

/**
 * True when the message is the adopted answer of a completed run. The answer message and the run's
 * `completed` state are written in the same transaction, so a reader never sees one without the other.
 * A specialist session's words are not such an answer: World learns only the user's words of a session
 * (spec dedicated-agents-shared-memory 2026-12-09 §4.1).
 */
export function isAdoptedAnswerInTransaction(
	db: Database,
	messageId: string,
): boolean {
	return (
		db
			.query(
				`SELECT 1 FROM dialogue_runs WHERE answer_message_id = ? AND status = 'completed'
				 AND NOT EXISTS (SELECT 1 FROM dialogue_session_messages WHERE message_id = ?) LIMIT 1`,
			)
			.get(messageId, messageId) != null
	);
}
