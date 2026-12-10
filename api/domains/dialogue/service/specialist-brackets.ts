import { LlmJsonError, parseLlmJson } from "../../../infrastructure/llm-json";
import { getLogger } from "../../../infrastructure/logger";

const log = getLogger("dialogue");

/**
 * The closing brackets a specialist's JSON output has too many of, taken out (spec
 * specialist-over-asking-improvement 2026-12-09 §9.1): a closer with nothing open (after the root object), and a
 * root object closed early with its next field right behind it (`{"action":…,"text":"…"},"stateUpdate":{…}}`).
 * The model writes the fields; the brackets around them are the host's to get right. Nothing is added: a missing
 * closer, an unterminated string or a closer of the wrong kind still fails as before, so a cut-off output is never
 * taken as complete. Strings are copied as they are.
 */
export function dropStrayClosers(text: string): {
	text: string;
	dropped: number;
} {
	const open: string[] = [];
	let out = "";
	let dropped = 0;
	let inString = false;
	let escaped = false;
	for (let i = 0; i < text.length; i++) {
		const c = text[i]!;
		if (inString) {
			out += c;
			if (escaped) escaped = false;
			else if (c === "\\") escaped = true;
			else if (c === '"') inString = false;
			continue;
		}
		if (c === '"') inString = true;
		else if (c === "{" || c === "[") open.push(c === "{" ? "}" : "]");
		else if (c === "}" || c === "]") {
			const nothingOpen = open.length === 0;
			const rootClosedEarly =
				open.length === 1 &&
				open[0] === c &&
				text
					.slice(i + 1)
					.trimStart()
					.startsWith(",");
			if (nothingOpen || rootClosedEarly) {
				dropped++;
				continue;
			}
			if (open.at(-1) === c) open.pop();
		}
		out += c;
	}
	return { text: out, dropped };
}

/** Where the root object of `text` closes (string-aware), or -1 when it never does. `text` starts at its `{`. */
function rootEnd(text: string): number {
	let depth = 0;
	let inString = false;
	let escaped = false;
	for (let i = 0; i < text.length; i++) {
		const c = text[i]!;
		if (inString) {
			if (escaped) escaped = false;
			else if (c === "\\") escaped = true;
			else if (c === '"') inString = false;
		} else if (c === '"') inString = true;
		else if (c === "{" || c === "[") depth++;
		else if ((c === "}" || c === "]") && --depth === 0) return i;
	}
	return -1;
}

/** The decoder's own wrappers (`eumenes-interact` `bodyOf`): a leading `<think>…</think>`, then a ``` fence. */
const THOUGHT = /^<think>[\s\S]*?<\/think>\s*/i;
const FENCE = /^```(?:json)?[ \t]*\r?\n([\s\S]*?)\r?\n```$/i;
function bodyOf(text: string): string {
	const trimmed = text.trim();
	const thought = THOUGHT.exec(trimmed);
	const body = thought ? trimmed.slice(thought[0].length) : trimmed;
	return FENCE.exec(body)?.[1] ?? body;
}

/**
 * Closing tags (`</name>`) behind a complete root object, taken out (spec specialist-remaining-issues 2026-12-10
 * §3.4): the provider's `</final>` after the JSON. A leading `<think>…</think>` is kept and skipped, as the decoder
 * does. Only closing tags and whitespace may follow the root; an opening tag, prose or a root that never closes
 * leaves the text as it is. Nothing is added.
 */
export function dropTrailingCloseTags(text: string): {
	text: string;
	dropped: number;
} {
	const lead = text.length - text.trimStart().length;
	const start = lead + (THOUGHT.exec(text.slice(lead))?.[0].length ?? 0);
	if (text[start] !== "{") return { text, dropped: 0 };
	const end = rootEnd(text.slice(start));
	if (end < 0) return { text, dropped: 0 };
	const rest = text.slice(start + end + 1);
	if (!/^(\s*<\/[A-Za-z][\w-]*>)+\s*$/.test(rest)) return { text, dropped: 0 };
	return {
		text: text.slice(0, start + end + 1),
		dropped: rest.match(/<\//g)!.length,
	};
}

/** The form of an output the decoder rejected, from character positions only (the text is not read). */
export type RejectedShape = "empty" | "not_object" | "trailing_text" | "syntax";

/** Read after the wrappers the decoder takes off. An array root is JSON, not prose: it is `syntax` or `trailing_text`. */
export function rejectedShape(raw: string): RejectedShape {
	const body = bodyOf(raw).trim();
	if (!body) return "empty";
	if (!body.startsWith("{") && !body.startsWith("[")) return "not_object";
	const end = rootEnd(body);
	return end >= 0 && body.slice(end + 1).trim() ? "trailing_text" : "syntax";
}

/**
 * The specialist's output as JSON. Closing brackets too many (`dropStrayClosers`) and closing tags behind the
 * root (`dropTrailingCloseTags`) are taken out by the host before the output counts as broken; anything else is the
 * decoder's as before.
 */
export function parseSpecialistJson(raw: string, toolchainId: string): unknown {
	try {
		return parseLlmJson(raw);
	} catch (error) {
		if (!(error instanceof LlmJsonError)) throw error;
		const brackets = dropStrayClosers(raw);
		const tags = dropTrailingCloseTags(brackets.text);
		if (!brackets.dropped && !tags.dropped) throw error;
		let value: unknown;
		try {
			value = parseLlmJson(tags.text);
		} catch {
			throw error;
		}
		for (const [kind, count] of [
			["bracket", brackets.dropped],
			["close_tag", tags.dropped],
		] as const)
			if (count)
				log.warn("dialogue.specialist_output_completed", {
					kind,
					count,
					toolchainId,
				});
		return value;
	}
}
