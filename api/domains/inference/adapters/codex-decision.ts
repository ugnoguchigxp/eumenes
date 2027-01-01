import type { NativeTool } from "../../../infrastructure/chat-stream";
import { fail } from "./cloud-agent-shared";

type Schema = Record<string, unknown>;
function strict(properties: Schema) {
	return {
		type: "object",
		additionalProperties: false,
		properties,
		required: Object.keys(properties),
	};
}

const nonBlankReply = { type: "string", pattern: "\\S" };

/** A reply owed to the user must choose text or an actual tool. A tool may carry a preamble. */
export function codexChoiceSchema(tools: NativeTool[], replyRequired: boolean) {
	const reply = { type: ["string", "null"] };
	const noTool = { type: "null" };
	const tool = strict({
		name: { type: "string", enum: tools.map((t) => t.function.name) },
		arguments: {
			type: "string",
			description: "The function arguments as one JSON object.",
		},
	});
	if (!replyRequired) return strict({ reply, tool: { anyOf: [noTool, tool] } });
	const choices = [strict({ reply: nonBlankReply })];
	if (tools.length) choices.push(strict({ preamble: reply, tool }));
	return strict({ answer: { anyOf: choices } });
}

/** A silent choice uses the same exclusive envelope. Only the chosen payload is generated. */
export function silentDecision(variants: Record<string, Schema>) {
	const choices = [
		strict({ reply: { type: "boolean", enum: [true] } }),
		...Object.entries(variants).map(([key, value]) => strict({ [key]: value })),
	];
	return {
		format: strict({ decision: { anyOf: choices } }),
		decode(raw: unknown): (Schema & { choice: string }) | null {
			if (typeof raw !== "string") return null;
			try {
				const value = readDecision(raw, variants, true);
				return value.decision ?? null;
			} catch {
				return null;
			}
		},
	};
}
/** Exactly one branch. In particular, no spoken prefix can precede an operation. */
export function decisionSchema(
	variants: Record<string, Schema>,
	tools: NativeTool[],
	replyRequired = false,
	emotionMarks?: readonly string[],
) {
	// Use the caller's actual control alphabet. A one-character word is a complete reply.
	const marks = emotionMarks?.join("").replace(/[\\^\]\-[]/gu, "\\$&");
	const body = marks
		? { type: "string", pattern: `[^\\s\\uFE0F\\u200D${marks}]` }
		: nonBlankReply;
	const choices = [
		strict({ reply: replyRequired ? body : { type: "string" } }),
	];
	if (tools.length)
		choices.push(
			strict({
				tool: strict({
					name: { type: "string", enum: tools.map((t) => t.function.name) },
					arguments: { type: "string" },
				}),
			}),
		);
	for (const [key, value] of Object.entries(variants))
		choices.push(strict({ [key]: value }));
	return strict({ decision: { anyOf: choices } });
}

const start = /^\s*\{\s*"decision"\s*:\s*\{\s*"reply"\s*:\s*"/u;
export function replyFragment(text: string, decodedUnits = 0) {
	const match = start.exec(text);
	if (!match) return "";
	const rest = text.slice(match[0].length);
	// Never emit an already ambiguous fragment, even if a single chunk contains the entire response.
	// The already decoded prefix ended before any closing quote or incomplete escape.
	const tail = rest.slice(decodedUnits);
	const end = /^(?:[^"\\]|\\.)*"/u.exec(tail);
	if (end && !/^\s*(?:\}\s*(?:\}\s*)?)?$/u.test(tail.slice(end[0].length)))
		return "";
	return '{"reply":"' + rest;
}

/** JSON.parse alone would accept duplicate keys. Check the complete envelope before adopting. */
function uniqueKeys(text: string) {
	const stack: Set<string>[] = [];
	for (const m of text.matchAll(/"(?:[^"\\]|\\.)*"\s*:?|[{}]/gu)) {
		const token = m[0];
		if (token === "{") stack.push(new Set());
		else if (token === "}") stack.pop();
		else if (token.endsWith(":")) {
			const key = JSON.parse(token.slice(0, -1));
			const keys = stack.at(-1);
			if (!keys || keys.has(key)) throw fail("invalid_output");
			keys.add(key);
		}
	}
}
function record(value: unknown): value is Schema {
	return value !== null && typeof value === "object" && !Array.isArray(value);
}
export function readDecision(
	text: string,
	variants: Record<string, Schema>,
	silent = false,
) {
	let value: unknown;
	try {
		value = JSON.parse(text);
		uniqueKeys(text);
	} catch {
		throw fail("invalid_output");
	}
	if (
		!record(value) ||
		Object.keys(value).length !== 1 ||
		!record(value.decision) ||
		Object.keys(value.decision).length !== 1
	)
		throw fail("invalid_output");
	const [key, body] = Object.entries(value.decision)[0]!;
	if (silent && key === "reply" && body === true)
		return { decision: { choice: "reply" } };
	if (!silent && key === "reply" && typeof body === "string" && body.trim())
		return { text: body };
	if (!record(body)) throw fail("invalid_output");
	if (
		!silent &&
		key === "tool" &&
		Object.keys(body).length === 2 &&
		typeof body.name === "string" &&
		typeof body.arguments === "string"
	)
		return { tool: body };
	if (!Object.hasOwn(variants, key) || "choice" in body)
		throw fail("invalid_output");
	const fields = variants[key]?.properties;
	if (
		record(fields) &&
		Object.keys(body).some((name) => !Object.hasOwn(fields, name))
	)
		throw fail("invalid_output");
	return { decision: { ...body, choice: key } };
}
