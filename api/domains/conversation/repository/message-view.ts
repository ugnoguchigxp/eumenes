import type { Database } from "bun:sqlite";
import { getLogger } from "../../../infrastructure/logger";
import {
	speechDeliverySchema,
	type AvatarMotion,
	type SpeechDelivery,
} from "../../delivery";
import type { Message } from "../contracts";
import { parseAttribution } from "./attribution";

export type MessageRow = {
	id: string;
	conversation_id: string;
	role: "user" | "assistant";
	text: string;
	created_at: string;
	run_id: string | null;
	presentation: "conversation" | "artifact";
	motion: AvatarMotion | null;
	delivery: string | null;
	attachment_data: string | null;
	attribution: string | null;
	display: string | null;
};

/** A stored delivery that no longer matches the schema is dropped, not fatal. */
function safeDelivery(row: MessageRow): SpeechDelivery | undefined {
	if (!row.delivery) return undefined;
	try {
		const parsed = speechDeliverySchema.safeParse(JSON.parse(row.delivery));
		if (parsed.success) return parsed.data;
	} catch {
		// fall through to the warning below
	}
	getLogger("conversation").warn("conversation.delivery_invalid", {
		reason: "delivery_invalid",
		...(row.run_id ? { runId: row.run_id } : {}),
	});
	return undefined;
}
const displayReady = new WeakMap<Database, boolean>();
export function displayTableReady(db: Database) {
	const cached = displayReady.get(db);
	if (cached !== undefined) return cached;
	const ready =
		db
			.query(
				"SELECT 1 FROM sqlite_master WHERE type='table' AND name='message_displays'",
			)
			.get() !== null;
	displayReady.set(db, ready);
	return ready;
}

export function toMessage(row: MessageRow): Message {
	const delivery = safeDelivery(row);
	const attachments: Message["attachments"] =
		row.attachment_data && row.attachment_data !== "[]"
			? JSON.parse(row.attachment_data)
			: undefined;
	return {
		...parseAttribution(row.attribution),
		id: row.id,
		conversationId: row.conversation_id,
		role: row.role,
		text: row.text,
		...(row.display !== null ? { displayText: row.display } : {}),
		...(row.presentation === "artifact"
			? { presentation: "artifact" as const }
			: {}),
		createdAt: row.created_at,
		runId: row.run_id,
		...(attachments?.length ? { attachments } : {}),
		...(row.motion ? { avatarMotion: row.motion } : {}),
		...(delivery ? { delivery } : {}),
	};
}
