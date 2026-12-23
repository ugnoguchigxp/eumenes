import type { Database } from "bun:sqlite";
import { imageReferenceText } from "../../domains/conversation";
import type { Message } from "../../domains/conversation/contracts";
import { withheldIds } from "./always-on-recall";
import type { AgencyHostDeps } from "./host-types";

/**
 * A message as the agent reads it: its words with the images they refer to. Null when it is not words of the talk (an
 * artifact, a note the host showed, something the memory blocked or the user took back).
 */
export function wordsOf(
	deps: AgencyHostDeps,
	db: Database,
	messageId: string,
): { message: Message; text: string } | null {
	const source = deps.conversation.sourceInTransaction(db, messageId);
	if (
		source.state !== "available" ||
		source.message.presentation === "artifact" ||
		withheldIds(deps, db, [messageId]).size > 0 ||
		// A specialist session took or said it: the session answers, not the agent (§4.1).
		(deps.sessionMessagesInTransaction?.(db, [messageId]).size ?? 0) > 0
	)
		return null;
	const m = source.message;
	if (
		m.id.startsWith("agency-note:") ||
		(m.role !== "user" && m.role !== "assistant")
	)
		return null;
	const images = deps.conversation
		.imageReferencesInTransaction(db, m.id)
		.filter((ref) => withheldIds(deps, db, [ref.messageId]).size === 0);
	const text = [m.text, imageReferenceText(images)].filter(Boolean).join("\n");
	return text.trim() ? { message: m, text } : null;
}
