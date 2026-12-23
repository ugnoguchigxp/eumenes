import policy from "./policy.json";
import type { WebNoteTurn } from "../contracts";

export function runProjectWebResearch(
	turn: WebNoteTurn,
	question: string,
	signal: AbortSignal,
	webSearch: "live" | "disabled" = "live",
) {
	return turn({
		model: policy.model,
		reasoning: "low",
		webSearch,
		prompt: question,
		signal,
	});
}
