import type { Database } from "bun:sqlite";
import type { ConversationSourceContext } from "../contracts/history";
import { sourceState, type OutboxOptions } from "../repository";
import {
	historyBound,
	historyChunk,
	historyNeighbors,
} from "../repository/history";

const NEIGHBORS = 4;
const MESSAGE_CHARS = 2400;

/** Reads a verified, live message and its neighbors in their original conversation. */
export function sourceContext(
	db: Database,
	identity: { id: string; revision: string; digest: string },
	outbox: OutboxOptions,
): ConversationSourceContext | null {
	const source = sourceState(db, identity.id, outbox);
	if (
		source.state !== "available" ||
		source.revision !== identity.revision ||
		source.digest !== identity.digest
	)
		return null;
	const { conversationId } = source.message;
	const rows = historyNeighbors(
		db,
		conversationId,
		historyBound(db, conversationId),
		identity.id,
		NEIGHBORS,
		NEIGHBORS,
	);
	return {
		conversationId,
		messageId: identity.id,
		messages: rows.map((row) => ({
			messageId: row.id,
			createdAt: row.created_at,
			speaker: row.role,
			text: historyChunk(db, conversationId, row.id, 0, MESSAGE_CHARS),
			truncated: row.size > MESSAGE_CHARS,
		})),
	};
}
