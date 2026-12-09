import type { Database } from "bun:sqlite";
import type { Migration } from "../../../infrastructure/sqlite";

/**
 * The messages a specialist session took or said (spec dedicated-agents-shared-memory 2026-12-09 §4.1): the
 * conversation agent does not react to them, while memory, World and the read tools see them with the work's
 * name as the speaker. It replaces the `specialist_dialogue` memory block for new messages; `report` keeps the
 * fixed-form line of the work read before the work ended (§4.3).
 */
export const sessionMessagesMigration: Migration = {
	id: "dialogue/0059-session-messages",
	after: ["dialogue/0058-conversation-artifact-open"],
	sql: `CREATE TABLE dialogue_session_messages (
 message_id TEXT PRIMARY KEY, conversation_id TEXT NOT NULL, session_id TEXT NOT NULL,
 toolchain_id TEXT NOT NULL, title TEXT NOT NULL,
 kind TEXT NOT NULL CHECK(kind IN ('input','answer'))
);
CREATE INDEX dialogue_session_messages_conversation ON dialogue_session_messages(conversation_id);
ALTER TABLE dialogue_specialist_sessions ADD COLUMN report TEXT;`,
};

export type SessionMessageKind = "input" | "answer";
export type SessionMessage = {
	sessionId: string;
	toolchainId: string;
	/** The toolchain's title as the session took it (the work's name). */
	title: string;
	kind: SessionMessageKind;
};

/** Record messages as the session's (idempotent: a repeated record keeps the first one). */
export function recordSessionMessages(
	db: Database,
	input: {
		conversationId: string;
		sessionId: string;
		toolchainId: string;
		title: string;
		kind: SessionMessageKind;
		messageIds: readonly string[];
	},
) {
	const insert = db.query(
		`INSERT OR IGNORE INTO dialogue_session_messages (message_id,conversation_id,session_id,toolchain_id,title,kind)
		 VALUES (?,?,?,?,?,?)`,
	);
	for (const id of input.messageIds)
		insert.run(
			id,
			input.conversationId,
			input.sessionId,
			input.toolchainId,
			input.title,
			input.kind,
		);
}

/** The message is the conversation agent's again (an utterance the specialist handed over). */
export function forgetSessionMessages(
	db: Database,
	messageIds: readonly string[],
) {
	const remove = db.query(
		"DELETE FROM dialogue_session_messages WHERE message_id = ?",
	);
	for (const id of messageIds) remove.run(id);
}

/** Which of these messages a session took or said, with the session's work name. */
export function sessionMessages(
	db: Database,
	messageIds: Iterable<string>,
): Map<string, SessionMessage> {
	const out = new Map<string, SessionMessage>();
	const read = db.query(
		"SELECT session_id, toolchain_id, title, kind FROM dialogue_session_messages WHERE message_id = ?",
	);
	for (const id of new Set(messageIds)) {
		const row = read.get(id) as {
			session_id: string;
			toolchain_id: string;
			title: string;
			kind: SessionMessageKind;
		} | null;
		if (row)
			out.set(id, {
				sessionId: row.session_id,
				toolchainId: row.toolchain_id,
				title: row.title,
				kind: row.kind,
			});
	}
	return out;
}
