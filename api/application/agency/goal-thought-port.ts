import { systemContext } from "../../infrastructure/system-context";
import type { LlmPort, LlmRequest } from "eumenes-thought-plan";

/**
 * How a session reaches the Eumenes model connection, which sends a system message and the messages after it:
 * the system is the same for every stage, and each stage's own system context opens its turn, so the leading
 * messages stay the same from stage to stage and their cached prefix carries over.
 */
export const SESSION_SYSTEM = systemContext("goals.contexts.initiative", {});
const turnText = (system: string, prompt: string) =>
	`# この段の指示\n${system}\n\n# 入力\n${prompt}`;
function sessionMessages(request: LlmRequest<unknown>) {
	const turns = request.session?.turns ?? [];
	return [
		...turns.flatMap((turn) => [
			{ role: "user" as const, content: turnText(turn.system, turn.prompt) },
			{ role: "assistant" as const, content: turn.output },
		]),
		{
			role: "user" as const,
			content: turnText(request.system, request.prompt),
		},
	];
}

/**
 * The model port for a turn: the session as messages; a call the host preempted (an `AbortError` with no code while the job still runs)
 * is marked retryable, and an unusable answer keeps its own reason as the code.
 */
export function portForTurn(llm: LlmPort): LlmPort {
	return {
		async complete(request, signal) {
			try {
				// The session goes as messages under one system; the host port sends them as they are.
				return await llm.complete(
					{
						...request,
						system: SESSION_SYSTEM,
						messages: sessionMessages(request),
					} as typeof request,
					signal,
				);
			} catch (error) {
				const failure = (error ?? {}) as {
					name?: unknown;
					code?: unknown;
					reasonCode?: unknown;
				};
				if (typeof failure.code === "string") throw error;
				if (failure.name === "AbortError" && !signal.aborted)
					throw Object.assign(new Error("llm_preempted"), {
						code: "llm_preempted",
						retryable: true,
					});
				if (typeof failure.reasonCode === "string")
					throw Object.assign(new Error(failure.reasonCode), {
						code: `llm_${failure.reasonCode}`.replace(/[^a-z0-9_]/g, "_"),
						retryable: false,
					});
				throw error;
			}
		},
	};
}
