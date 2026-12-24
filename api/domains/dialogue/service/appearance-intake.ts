import { z } from "zod";
import { systemContext } from "../../../infrastructure/system-context";
import { StaleAnswerInput, type Receipt } from "../../inference";
import type { AgentToolCall, AgentToolDefinition } from "../contracts";
import type { ChatMessage, DialogueDeps, GenerateInput } from "./context";
import { MEMORY_REQUEST_TOOL, appearanceProposal } from "./memory-tool";
import { observedImage } from "./agent-self";

const envelope = z.strictObject({ appearance: appearanceProposal.optional() });
const { $schema: _, ...parameters } = z.toJSONSchema(envelope);
const handoff: AgentToolDefinition = {
	name: "request_intake",
	description: systemContext("dialogue.contexts.local.appearance-intake", {}),
	parameters,
};

export type AppearanceHandoff = {
	receipt: Receipt;
	call: () => AgentToolCall;
};

function currentImage(
	input: GenerateInput,
	label: string,
	messages: readonly ChatMessage[],
) {
	const self = input.selfContext;
	const image = self?.facts?.images[label];
	if (
		!image ||
		!self?.facts?.enabled ||
		!self.labels[""] ||
		self.labels[""] !== image.id ||
		input.final.kind !== "utterances" ||
		input.final.messageIds.at(-1) !== image.id
	)
		return;
	if (observedImage(image, messages)) return image;
}

// The first read can propose a teaching only for a current picture it received.
// It cannot write, propose another subject, change a previous fact or grant a reference.
export function appearanceIntake(deps: DialogueDeps, input: GenerateInput) {
	if (
		!deps.steward ||
		!input.routed ||
		!input.selfContext?.facts ||
		!Object.keys(input.selfContext.facts.images).some((k) =>
			currentImage(input, k, input.messages),
		)
	)
		return;
	return {
		handoff,
		propose(
			args: unknown,
			id: string,
			result: { receipt: Receipt; messages: ChatMessage[] },
		): AppearanceHandoff {
			const parsed = envelope.safeParse(args);
			if (!parsed.success || !parsed.data.appearance)
				throw Error("invalid_output");
			const data = parsed.data.appearance;
			const seen = currentImage(input, data.image, result.messages);
			if (!seen) throw Error("invalid_output");
			return {
				receipt: result.receipt,
				call() {
					// Opening adoption replaces the provisional input. Authorize against the
					// committed source before handing the proposal to the normal memory tool.
					const now = currentImage(input, data.image, input.messages);
					if (
						!now ||
						now.id !== seen.id ||
						now.revision !== seen.revision ||
						now.attachment !== seen.attachment ||
						now.digest !== seen.digest
					)
						throw new StaleAnswerInput();
					const source = deps.store.read((db) =>
						deps.conversation.sourceInTransaction(db, now.id),
					);
					if (
						source.state !== "available" ||
						source.revision !== now.revision ||
						source.message.role !== "user" ||
						source.message.conversationId !== input.conversationId ||
						!source.message.text.includes(data.quote)
					)
						throw Error("invalid_source");
					return {
						id,
						name: MEMORY_REQUEST_TOOL.name,
						arguments: JSON.stringify({
							target: "agent",
							action: "remember",
							what: data.quote,
							...data,
						}),
					};
				},
			};
		},
	};
}
