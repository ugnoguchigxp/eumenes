import { runRespond } from "eumenes-agency";
import type { ConversationAgentPort } from "../contracts";

/**
 * The conversation agent of the tests: the agency's own reply loop (the host's model call and tools, no emotion),
 * with no system text of its own, so a scripted model sees the host's prompt as it is.
 */
export const testConversationAgent: ConversationAgentPort = {
	system: () => ({ base: "" }),
	handsWork: () => true,
	async respond(input) {
		const { text, ended, calls } = await runRespond({
			...input,
			emotion: false,
		});
		return { text, ended, calls };
	},
};
