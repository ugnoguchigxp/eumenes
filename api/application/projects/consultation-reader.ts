import { runRespond } from "eumenes-agency";

import type {
	ConversationAgentPort,
	AgentMessage,
} from "../../domains/dialogue/contracts";
import type { SqliteStore } from "../../infrastructure/sqlite";
import { systemContext } from "../../infrastructure/system-context";
import type { ProjectControl } from "./models";

export type Read = (
	messages: AgentMessage[],
	schema: Record<string, unknown>,
	signal: AbortSignal,
	maxOutputTokens?: number,
) => Promise<unknown>;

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
): Read {
	// A trial reuses one independent connection. Each request still needs its own receipt.
	const agentId = `projects-consult:${crypto.randomUUID()}`;
	return async (messages, outputSchema, signal, maxOutputTokens = 4096) => {
		const id = crypto.randomUUID();
		const requestId = await store.write((db) => {
			signal.throwIfAborted();
			return inference.captureUserControlInTransaction(db, {
				subject: `projects:consult-${id}`,
				deadline: Date.now() + 120_000,
				attemptMs: 120_000,
				maxOutputTokens,
				structuredOutput: true,
			});
		});
		const receipt = await inference.executeControl(
			requestId,
			messages,
			signal,
			undefined,
			{
				independent: true,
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
}
