import type { Database } from "bun:sqlite";
import type { SessionMessagesOf } from "./research-history-ports";

/**
 * What the toolchain host reads of dialogue's specialist sessions (attached after dialogue is built): whether a session
 * still owns its work, the session each message belongs to, and the work of a conversation's live session.
 */
export type SpecialistLinks = {
	/** Whether a specialist session still owns its work (UI undo/redo/save guard). */
	specialistSessionLive?: (tx: Database, sessionId: string) => boolean;
	/** The specialist session each message belongs to (the researcher sees the work's name as the speaker). */
	specialistSessionMessages?: SessionMessagesOf;
	/** The work of the conversation's live session of an adapter, or null (a screen shows that session's draft). */
	specialistLiveWork?: (
		tx: Database,
		conversationId: string,
		adapterRef: string,
	) => string | null;
};
