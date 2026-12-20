import { ANSWER_TIMEOUT_CODE } from "../contracts";

/**
 * Failures of the turn's own model calls (the output, not the run's authority): when nothing reached the user yet,
 * the host says its fixed words instead of failing silently (the local harness rebuild plan, section 4.5). A talk
 * that said nothing to the user who spoke is one of them.
 */
export const CALL_FAILURES = new Set([
	ANSWER_TIMEOUT_CODE,
	"network_unavailable",
	"inference_failed",
	"chat_output_empty",
	"chat_stream_incomplete",
	"chat_stream_too_large",
	"llm_stream_stalled",
	"chat_output_too_large",
	"chat_frame_too_large",
	"chat_stream_error",
	"system_text_copied",
	// A talk call with the read tools: a call without its arguments, or a call made when none was offered.
	"chat_tool_calls_invalid",
	"chat_tool_calls_unexpected",
]);
/**
 * A model call that failed on its own (the stream's, the provider's or the connection's fault), not the run's: the
 * turn still answers (a choice that failed leaves it to the talk turn; a talk that failed gets the host's words).
 */
export const callFailed = (code: string) =>
	CALL_FAILURES.has(code) ||
	/^(cloud_http|cloud_agent|larm_inference|larm_control)_[a-z0-9_]+$/.test(
		code,
	);

/** A clean end with no words, or a tool call after the conversation ran out of offered tools. */
export function emptyReplyCall(error: unknown, offeredTools: boolean) {
	return (
		error instanceof Error &&
		(error.message === "chat_output_empty" ||
			error.message === "cloud_agent_empty_output" ||
			(!offeredTools && error.message === "chat_tool_calls_unexpected"))
	);
}
