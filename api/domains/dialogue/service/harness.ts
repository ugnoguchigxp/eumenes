export { routeConversation } from "../../inference";

/**
 * How the conversation is composed and called (the conversation harness design, section 4.1; the single harness plan):
 * the parts of the input, the call's settings and the gate on the answer. Every model, served by LARM or by a cloud
 * connection, runs the same host-routed turns; a run uses the harness from its claim to its end.
 */
export type ConversationHarness = {
	history: {
		/** Leave out the agent's utterances that copy the system part. */
		copyFilter: boolean;
		/** The user's utterances the recent conversation keeps, with the agent's words after the oldest; absent: all after the cut. */
		users?: number;
		/** Draw the saved tool arguments and results as data (`false` keeps words only). */
		withCalls?: boolean;
		/** Optional cap on each utterance in a background prompt. */
		utteranceLimit?: number;
	};
	call: {
		/** Tokens of one model call, the reasoning included. */
		outputLimit: number;
	};
	gates: {
		/** An answer that copies the system part fails. */
		systemCopy: boolean;
	};
};

/**
 * The main conversation harness (cache-first append-only until compaction cut): keeps every utterance after the
 * active cut together with its normalized tool calls and results, maximizing prefix KV cache hits.
 */
export const conversationHarness: ConversationHarness = {
	history: { copyFilter: true, withCalls: true },
	call: { outputLimit: 4096 },
	gates: { systemCopy: true },
};

/** Alias kept for existing callers of the main conversation harness. */
export const localHarness: ConversationHarness = conversationHarness;

/**
 * Lightweight harness for background calls on a conversation (steward, agency): words only (no tool roles, since
 * `backgroundMessage` carries `{ role, content }` only) and bounded user turns.
 */
export const backgroundHarness: ConversationHarness = {
	history: {
		copyFilter: true,
		users: 4,
		withCalls: false,
		utteranceLimit: 120,
	},
	call: { outputLimit: 4096 },
	gates: { systemCopy: true },
};
