import { createHmac } from "node:crypto";
import {
	TOKEN_ESTIMATE,
	estimateJsonTextTokens,
	estimateMessageTokens,
	estimateTextTokens,
} from "../../../infrastructure/context-budget";
import type { Messages } from "../contracts";
import { getLogger } from "../../../infrastructure/logger";

const log = getLogger("inference");

/**
 * The sections of one model input, for measuring where a provider's cached prefix breaks: a section is one
 * message, the tool definitions, or the output schema. Only the role, a label, an estimated token count and
 * a short keyed hash of the section's text leave this module; the text itself never does.
 */
export type InputSection = {
	role: string;
	label: string;
	tokens: number;
	hash: string;
};

const HASH_DIGITS = 12;
/**
 * The key of the hash: random per process, kept in memory only and never stored or logged. A short text (a one-line
 * utterance) could be found from a plain hash by trying candidates; without the key it cannot. Hashes are therefore
 * comparable only within one process (`bootId` of the log row).
 */
const HASH_KEY = crypto.getRandomValues(new Uint8Array(32));
/** Opening tags whose message is named by a fixed label (never by its text). */
const KNOWN_TAGS: readonly (readonly [prefix: string, label: string])[] = [
	["<あなたの今の状態", "agency-state"],
];
/**
 * The `## ` headings the product itself writes into a model input (the dialogue input text). Only these become a
 * label: any other heading line may be text a user or a tool wrote, so it is named by a fixed word.
 */
const HEADINGS: ReadonlyMap<string, string> = new Map(
	[
		"Memory",
		"Summary",
		"Earlier",
		"Rules",
		"Agency",
		"State",
		"User",
		"Host notice",
		"Candidates",
		"Pending",
		"Retry",
		"Points",
		"Task",
	].map((name) => [`## ${name}`, name]),
);

function hash(text: string): string {
	return createHmac("sha256", HASH_KEY)
		.update(text)
		.digest("hex")
		.slice(0, HASH_DIGITS);
}

type Message = Messages[number];

function messageLabel(message: Message): string {
	const content = message.content;
	for (const [prefix, label] of KNOWN_TAGS)
		if (content.startsWith(prefix)) return label;
	const heading = HEADINGS.get(content.split("\n", 1)[0]!.trimEnd());
	if (heading) return heading;
	if (message.role === "tool") return "tool-result";
	if (message.tool_calls?.length) return "tool-calls";
	return message.role === "system" ? "system" : "text";
}

function messageSection(message: Message): InputSection {
	return {
		role: message.role,
		label: messageLabel(message),
		tokens:
			estimateMessageTokens([message]) - TOKEN_ESTIMATE.requestOverheadTokens,
		hash: hash(
			JSON.stringify([
				message.content,
				message.tool_calls ?? null,
				message.tool_call_id ?? null,
				message.images?.length ?? 0,
			]),
		),
	};
}

function jsonSection(label: "tools" | "schema", value: unknown): InputSection {
	const json = JSON.stringify(value);
	return {
		role: label,
		label,
		tokens: estimateJsonTextTokens(json),
		hash: hash(json),
	};
}

/**
 * The sections in the order the input is sent: the tool definitions and the output schema (when there are any)
 * come first, then the messages.
 */
export function inputSections(input: {
	messages: Messages;
	tools?: readonly unknown[];
	outputSchema?: unknown;
}): InputSection[] {
	const sections: InputSection[] = [];
	if (input.tools?.length) sections.push(jsonSection("tools", input.tools));
	if (input.outputSchema !== undefined && input.outputSchema !== null)
		sections.push(jsonSection("schema", input.outputSchema));
	for (const message of input.messages) sections.push(messageSection(message));
	return sections;
}

export function recordInputSections(
	fields: {
		inferenceId: string;
		subjectId: string;
		attemptId: string;
		purpose: string;
		source: string;
		conversationId?: string;
	},
	input: Parameters<typeof inputSections>[0],
) {
	if (!log.isDebugEnabled()) return;
	try {
		const sections = inputSections(input);
		log.debug("inference.input_sections", {
			...fields,
			count: sections.length,
			sections: encodeSections(sections),
		});
		const tail = tailSections(
			input.messages,
			fields.subjectId.startsWith("background:"),
		);
		if (tail.length)
			log.debug("inference.input_tail", {
				...fields,
				count: tail.length,
				sections: encodeSections(tail),
			});
	} catch {
		// An input measurement must not change the call.
	}
}

/** The fields of `## State` the host writes (a line that ends a field's name with `:`), by a fixed word each. */
const STATE_FIELDS: readonly (readonly [prefix: string, label: string])[] = [
	["今:", "now"],
	["仕事:", "work"],
	["提示中:", "presented"],
	["共有中:", "shared"],
	["予定:", "plans"],
	["目標:", "goals"],
	["受領した生成画像:", "media"],
	["あなた自身の関心・問い", "interests"],
];
/** A key of the product's own JSON as a label; anything else (a name someone wrote) is named by a fixed word. */
const safeKey = (key: string) =>
	/^[A-Za-z][A-Za-z0-9_]{0,40}$/.test(key) ? key : "other";
const AGENCY_STATE = /^<あなたの今の状態[^>]*>(.*)<\/あなたの今の状態>$/su;

/**
 * The parts of the input's last message (what changes with every call): its `## ` sections, the fields of
 * `## State`, and the top-level keys of the agency's state. Role `part`, a fixed label (`State.work`,
 * `Agency.notes`, a key of the state's own JSON), estimated tokens and a short hash; never text. Empty when the last
 * message has none of the product's headings.
 */
export function tailSections(
	messages: Messages,
	/** The input is a background call's (the host's own data): a last message that is one JSON object is told by its keys. */
	hostData = false,
): InputSection[] {
	const last = messages.at(-1);
	if (!last || last.role !== "user") return [];
	const parts: InputSection[] = [];
	const add = (label: string, text: string) => {
		if (text)
			parts.push({
				role: "part",
				label,
				tokens: estimateTextTokens(text),
				hash: hash(text),
			});
	};
	let heading: string | null = null;
	let body: string[] = [];
	const close = () => {
		if (heading === null) return;
		if (heading === "State") {
			let field = "other";
			let lines: string[] = [];
			const flush = () => {
				add(`State.${field}`, lines.join("\n"));
				lines = [];
			};
			for (const line of body) {
				const named = STATE_FIELDS.find(([prefix]) => line.startsWith(prefix));
				if (named) {
					flush();
					field = named[1];
				}
				lines.push(line);
			}
			flush();
		} else if (heading === "Agency") {
			const text = body.join("\n").trim();
			let state: unknown;
			try {
				state = JSON.parse(AGENCY_STATE.exec(text)?.[1] ?? "");
			} catch {
				state = null;
			}
			if (state && typeof state === "object" && !Array.isArray(state))
				for (const [key, value] of Object.entries(state))
					// A key of the package's own state, never a name a user wrote.
					add(`Agency.${safeKey(key)}`, JSON.stringify(value));
			else add("Agency", text);
		} else add(heading, body.join("\n"));
		body = [];
	};
	for (const line of last.content.split("\n")) {
		const known = HEADINGS.get(line.trimEnd());
		if (known) {
			close();
			heading = known;
		} else if (heading !== null) body.push(line);
	}
	close();
	// A message that is one JSON object (a background call's data): its top-level keys.
	if (!parts.length && hostData) {
		let data: unknown;
		try {
			data = JSON.parse(last.content);
		} catch {
			data = null;
		}
		if (data && typeof data === "object" && !Array.isArray(data))
			for (const [key, value] of Object.entries(data))
				add(`Data.${safeKey(key)}`, JSON.stringify(value));
	}
	return parts;
}

/** `role:label:tokens:hash` joined by `|`: the form of the `sections` log field (labels hold neither character). */
export function encodeSections(sections: readonly InputSection[]): string {
	return sections
		.map((s) => `${s.role}:${s.label}:${s.tokens}:${s.hash}`)
		.join("|");
}

/** The inverse of `encodeSections`; an omission marker (`…+N`) and any malformed part are skipped. */
export function decodeSections(text: string): InputSection[] {
	const sections: InputSection[] = [];
	for (const part of text.split("|")) {
		const [role, label, tokens, digest] = part.split(":");
		const count = Number(tokens);
		if (!role || !label || !digest || !Number.isSafeInteger(count)) continue;
		sections.push({ role, label, tokens: count, hash: digest });
	}
	return sections;
}

/** Measure the exact outgoing SDK representation. Only fixed labels and keyed digests cross into logs. */
export function recordCodexInput(
	attemptId: string,
	mode: string,
	instructions: string,
	schema: unknown,
	prompt: string,
	images: number,
	conversation: boolean,
	additionalContext?: unknown,
) {
	if (!log.isDebugEnabled()) return;
	try {
		const sections: InputSection[] = [];
		function add(label: string, text: string) {
			sections.push({
				role: "wire",
				label,
				tokens: estimateTextTokens(text),
				hash: hash(text),
			});
		}
		add("instructions", instructions);
		add("format", JSON.stringify(schema ?? null));
		if (additionalContext) add("messages", JSON.stringify(additionalContext));
		if (conversation && mode !== "append") {
			const payload = JSON.parse(prompt);
			for (const key of ["launchers", "features", "memory"])
				if (payload[key] !== undefined) add(key, JSON.stringify(payload[key]));
			if (Array.isArray(payload.log))
				for (const entry of payload.log) add("log", JSON.stringify(entry));
			for (const key of [
				"current",
				"state",
				"intake",
				"imageReferences",
				"continuation",
			])
				if (payload[key] !== undefined) add(key, JSON.stringify(payload[key]));
		}
		add("prompt", prompt);
		log.debug("inference.codex_input", {
			attemptId,
			mode,
			count: images,
			sections: encodeSections(sections),
		});
	} catch {
		// Observability cannot affect the call.
	}
}
