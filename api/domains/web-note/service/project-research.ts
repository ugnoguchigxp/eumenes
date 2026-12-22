import policy from "./policy.json";
import type { WebNoteTurn } from "../contracts";

export function runProjectWebResearch(
	turn: WebNoteTurn,
	question: string,
	signal: AbortSignal,
) {
	return turn({
		model: policy.model,
		reasoning: "low",
		webSearch: "live",
		prompt: question,
		signal,
	});
}
