import type { Database } from "bun:sqlite";
import { liveSession, sessionMessages } from "../repository";
import type { DialogueDeps } from "./context";

/**
 * The dialogue's reads of specialist sessions for other domains: whose words a message is, and the live work a
 * screen or the agency sees (spec dedicated-agents-shared-memory-and-3d-agent 2026-12-09 §4.1・§4.9).
 */
export function sessionMessageOps(
	deps: DialogueDeps,
	liveInTransaction: (db: Database, sessionId: string) => boolean,
) {
	return {
		/** True only for an active or suspended session that has not expired (the guard of the work's screen operations). */
		specialistSessionLiveInTransaction: liveInTransaction,
		/** The active screen-bound session's work as one line (`3Dモデリング「台座」`), or null (§4.9). */
		screenWorkInTransaction: (db: Database, conversationId: string) => {
			const live = liveSession(db, conversationId);
			if (live?.state !== "active" || !deps.specialist) return null;
			try {
				if (
					!deps.specialist.setInTransaction(db, live.toolchainRevisionId)
						.screenBound
				)
					return null;
			} catch {
				return null;
			}
			const label =
				deps.specialist.workStateInTransaction(
					db,
					live.adapterRef,
					live.workRef,
				)?.label ?? live.label;
			return `${live.title}「${label}」`;
		},
		/** The messages among these a specialist session took or said (the agency does not react to them, §4.1). */
		sessionMessageIdsInTransaction: (
			db: Database,
			messageIds: readonly string[],
		): ReadonlySet<string> => new Set(sessionMessages(db, messageIds).keys()),
		/** Each session message's work name and direction (speaker labels of the read tools and histories). */
		sessionMessagesInTransaction: (
			db: Database,
			messageIds: Iterable<string>,
		) => sessionMessages(db, messageIds),
		/** The work of the conversation's live (active or suspended) session of this adapter, or null (a screen's own draft). */
		specialistLiveWorkInTransaction: (
			db: Database,
			conversationId: string,
			adapterRef: string,
		) => {
			const live = liveSession(db, conversationId);
			return live &&
				live.adapterRef === adapterRef &&
				liveInTransaction(db, live.id)
				? live.workRef
				: null;
		},
	};
}
