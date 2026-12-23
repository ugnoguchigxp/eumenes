import { runRespond } from "eumenes-agency";

import type {
	ConversationAgentPort,
	AgentMessage,
} from "../../domains/dialogue/contracts";
import { getLogger } from "../../infrastructure/logger";
import type { SqliteStore } from "../../infrastructure/sqlite";
import { systemContext } from "../../infrastructure/system-context";
import type { ProjectControl } from "./models";

const log = getLogger("projects");

export type Read = (
	messages: AgentMessage[],
	schema: Record<string, unknown>,
	signal: AbortSignal,
	maxOutputTokens?: number,
) => Promise<unknown>;
export type WithRead = <T>(
	use: (read: Read) => Promise<T>,
	attempt?: string,
) => Promise<T>;

export const agent: ConversationAgentPort = {
	system: () => ({
		base: systemContext("dialogue.contexts.agency.reply", {}),
		spokenReplyStyle: systemContext("dialogue.contexts.agency.spoken", {}),
	}),
	async respond(input) {
		const { text, ended } = await runRespond({ ...input, emotion: false });
		return { text, ended };
	},
};

export function independentReader(
	store: SqliteStore,
	inference: ProjectControl,
	privateMaterials = false,
): WithRead {
	return async (use, attempt) => {
		// Reuse the independent connection for this consultation only.
		const agentId = attempt
			? `projects-preparation:${attempt}`
			: `projects-consult:${crypto.randomUUID()}`;
		let used = false;
		const read: Read = async (
			messages,
			outputSchema,
			signal,
			maxOutputTokens = 4096,
		) => {
			const id = crypto.randomUUID();
			const requestId = await store.write((db) => {
				signal.throwIfAborted();
				return inference.captureUserControlInTransaction(db, {
					subject: `projects:consult-${id}`,
					deadline: Date.now() + 120_000,
					attemptMs: 120_000,
					maxOutputTokens,
					structuredOutput: true,
					...(!privateMaterials && { route: "conversation" as const }),
				});
			});
			used = true;
			const receipt = await inference.executeControl(
				requestId,
				messages,
				signal,
				undefined,
				{
					independent: attempt ? "subagent" : true,
					sessionRole: "auxiliary",
					agentSession: {
						conversationId: null,
						agentId,
					},
					outputSchema,
				},
			);
			const accepted = await store.write((db) => {
				signal.throwIfAborted();
				return inference.acceptInTransaction(db, receipt);
			});
			if (!accepted) throw new Error("project_model_receipt_invalid");
			return receipt.value;
		};
		try {
			return await use(read);
		} finally {
			if (used)
				await inference
					.releaseTaskSession(agentId)
					.catch((error) =>
						log.warn("projects.consultation_session_release_failed", {}, error),
					);
		}
	};
}
