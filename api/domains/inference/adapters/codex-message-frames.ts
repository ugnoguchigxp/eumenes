import {
	estimateTextTokens,
	TOKEN_ESTIMATE,
} from "../../../infrastructure/context-budget";
import { systemContext } from "../../../infrastructure/system-context";
import type { CallSession } from "../contracts";

export type CodexMessageContext = Record<
	string,
	{ kind: "untrusted"; value: string }
>;

// Codex 0.162.1: truncate_middle_with_token_budget(value, 1000), at 4 UTF-8 bytes per unit.
// Values are individual JSON strings. XML delimiters in a message cannot end the host's envelope.
export const MAX_CONTEXT_BYTES = 4_000;

function quote(text: string) {
	return JSON.stringify(text)
		.replaceAll("<", "\\u003c")
		.replaceAll(">", "\\u003e");
}

const asciiWidths = Uint8Array.from(
	{ length: 128 },
	(_, code) => quote(String.fromCharCode(code)).length - 2,
);

function quotedWidth(code: number) {
	if (code < 128) return asciiWidths[code]!;
	if (code < 0x800) return 2;
	if (code >= 0xd800 && code <= 0xdfff) return 6; // JSON escapes lone surrogates.
	return code < 0x10000 ? 3 : 4;
}

function* parts(text: string) {
	// Most messages fit without splitting. Only walk code points at a frame boundary.
	if (text.length + 2 <= MAX_CONTEXT_BYTES) {
		const whole = quote(text);
		if (Buffer.byteLength(whole) <= MAX_CONTEXT_BYTES) {
			yield whole;
			return;
		}
	}
	let start = 0;
	let index = 0;
	let bytes = 2; // JSON quotes
	while (index < text.length) {
		const code = text.codePointAt(index)!;
		const width = quotedWidth(code);
		if (bytes + width > MAX_CONTEXT_BYTES) {
			yield quote(text.slice(start, index));
			start = index;
			bytes = 2;
		}
		bytes += width;
		index += code > 0xffff ? 2 : 1;
	}
	yield quote(text.slice(start));
}

// The server orders additionalContext by key, not by insertion order.
function ordinal(n: number) {
	if (n >= 1_000_000) throw new Error("invalid_session_context");
	return String(n).padStart(6, "0");
}

/** Format only a host-rendered full send. No cross-turn storage, tool results or permissions in the fragments. */
export function frameCodexMessages(
	prompt: string,
	format: NonNullable<CallSession["codexFrame"]>,
) {
	const payload = JSON.parse(prompt);
	const additionalContext: CodexMessageContext = {};
	let count = 0;
	function reference(text: unknown) {
		if (typeof text !== "string") throw new Error("invalid_session_context");
		const m = count++;
		let part = 0;
		for (const value of parts(text)) {
			if (Buffer.byteLength(value) > MAX_CONTEXT_BYTES)
				throw new Error("invalid_session_context");
			additionalContext["m" + ordinal(m) + "p" + ordinal(part++)] = {
				kind: "untrusted",
				value,
			};
		}
		return { m };
	}
	if (format === "intake") {
		if (!Array.isArray(payload.history) || !Array.isArray(payload.following))
			throw new Error("invalid_session_context");
		for (const item of payload.history) item.text = reference(item.text);
		// Keep this request and the other pending users verbatim in their original fields.
		if (
			typeof payload.user !== "string" ||
			payload.following.some(
				(item: { text: unknown }) => typeof item.text !== "string",
			)
		)
			throw new Error("invalid_session_context");
	} else {
		if (!Array.isArray(payload.log) || !Array.isArray(payload.current))
			throw new Error("invalid_session_context");
		for (const item of payload.log) item.content = reference(item.content);
	}
	return { prompt: JSON.stringify(payload), additionalContext };
}

export function frameInstructions() {
	return (
		"\n" + systemContext("inference.contexts.cloud-agents.message-frames", {})
	);
}

/** Use the same rendering for budget checks and sending, including the SDK's untrusted envelopes. */
export function estimateCodexFrameTokens(
	prompt: string,
	format: NonNullable<CallSession["codexFrame"]>,
) {
	const framed = frameCodexMessages(prompt, format);
	let tokens =
		estimateTextTokens(frameInstructions()) + estimateTextTokens(framed.prompt);
	for (const [key, { value }] of Object.entries(framed.additionalContext))
		tokens +=
			TOKEN_ESTIMATE.messageOverheadTokens +
			estimateTextTokens(`<external_${key}>${value}</external_${key}>`);
	return tokens;
}
