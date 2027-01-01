import { frameInstructions } from "./codex-message-frames";
import { recordCodexInput } from "../service/input-sections";
import {
	codexChoiceSchema,
	decisionSchema,
	readDecision,
	replyFragment,
} from "./codex-decision";
import { createHash } from "node:crypto";
import type { NativeTool } from "../../../infrastructure/chat-stream";
import { getLogger } from "../../../infrastructure/logger";
import {
	inputImages,
	inputMessages,
	observeModelInput,
} from "../../../infrastructure/model-input";
import { systemContext } from "../../../infrastructure/system-context";
import type { Messages } from "../contracts";
import {
	appendParts,
	callId,
	checkedText,
	fail,
	promptParts,
	type CloudAgentCall,
	type CloudAgentResult,
} from "./cloud-agent-shared";
import type { CodexHost } from "./codex-host";
import type { CodexTurn } from "./codex-app-server";

const log = getLogger("inference");
/**
 * A JSON Schema as the type the model writes arguments to: property names, which are optional, and the values a
 * choice allows. Descriptions and bounds are left out: the host checks the arguments and names what to repair.
 */
export function argumentType(schema: unknown): string {
	const s = (schema ?? {}) as Record<string, unknown>;
	if ("const" in s) return JSON.stringify(s.const);
	if (Array.isArray(s.enum))
		return s.enum.map((v) => JSON.stringify(v)).join("|");
	const options = (s.anyOf ?? s.oneOf) as unknown[] | undefined;
	if (Array.isArray(options))
		return [...new Set(options.map(argumentType))].join("|");
	if (Array.isArray(s.type))
		return [
			...new Set(s.type.map((type) => argumentType({ ...s, type }))),
		].join("|");
	if (s.type === "object" || s.properties) {
		const required = new Set(
			Array.isArray(s.required) ? (s.required as string[]) : [],
		);
		const fields = Object.entries(
			(s.properties ?? {}) as Record<string, unknown>,
		).map(
			([name, value]) =>
				`${name}${required.has(name) ? "" : "?"}: ${argumentType(value)}`,
		);
		return fields.length ? `{${fields.join(", ")}}` : "{}";
	}
	if (s.type === "array") {
		const item = argumentType(s.items);
		return /[|]/.test(item) ? `(${item})[]` : `${item}[]`;
	}
	if (s.type === "integer") return "number";
	return typeof s.type === "string" ? s.type : "unknown";
}

/** One line per function: its name, the type of its arguments, and what it does. */
export function codexFunctionLines(tools: NativeTool[]): string {
	return tools
		.map(({ function: f }) =>
			`${f.name}(${argumentType(f.parameters)}) ${(f.description ?? "").replace(/\s*\n\s*/g, " ").trim()}`.trimEnd(),
		)
		.join("\n");
}

function codexFunctions(tools: NativeTool[]) {
	return (
		systemContext("inference.contexts.cloud-agents.function-selection", {}) +
		"\n" +
		codexFunctionLines(tools)
	);
}
/**
 * The schema fixes `arguments` to a string, not to what the string holds. One JSON object is passed on in its
 * canonical form. Anything else goes to the host as the model wrote it: the host validates arguments, refuses the
 * call by its reason, and the model repairs it in the same reply, as with any other provider's tool call.
 */
function codexArguments(name: string, text: string) {
	try {
		const args: unknown = JSON.parse(text);
		if (args && typeof args === "object" && !Array.isArray(args))
			return JSON.stringify(args);
	} catch {
		// Not JSON: reported below.
	}
	log.warn("inference.codex_tool_arguments_invalid", { kind: name });
	return text;
}
function codexChoice(
	final: string,
	tools: NativeTool[],
	replyRequired = false,
): CloudAgentResult {
	let value: {
		reply?: unknown;
		preamble?: unknown;
		tool?: { name?: unknown; arguments?: unknown };
	};
	try {
		const decoded = JSON.parse(final);
		value = replyRequired ? decoded?.answer : decoded;
	} catch {
		throw fail("invalid_output");
	}
	const preamble = replyRequired && Object.hasOwn(value ?? {}, "preamble");
	if (
		replyRequired &&
		(preamble ? value.reply !== undefined : value?.tool !== undefined)
	)
		throw fail("invalid_output");
	const reply = preamble ? value.preamble : value?.reply;
	if (reply !== null && typeof reply !== "string") throw fail("invalid_output");
	const call = value?.tool;
	if (preamble && (!call || typeof call !== "object"))
		throw fail("invalid_tool_call");
	if (call && typeof call === "object") {
		const name = call.name;
		if (
			typeof name !== "string" ||
			!tools.some((t) => t.function.name === name) ||
			typeof call.arguments !== "string"
		)
			throw fail("invalid_tool_call");
		return {
			// Agency already keeps and speaks a tool preamble before executing it.
			text: reply ?? "",
			toolCalls: [
				{ id: callId(), name, arguments: codexArguments(name, call.arguments) },
			],
		};
	}
	if (!reply?.trim()) throw fail("empty_output");
	return { text: reply };
}

function choiceBody(text: string, wrapped: boolean) {
	if (!wrapped) return text;
	const start = /^\s*\{\s*"answer"\s*:\s*/u.exec(text);
	return start
		? text
				.slice(start[0].length)
				.replace(/^\s*\{\s*"preamble"\s*:/u, '{"reply":')
		: "";
}

const jsonEscapes: Record<string, string> = {
	'"': '"',
	"\\": "\\",
	"/": "/",
	b: "\b",
	f: "\f",
	n: "\n",
	r: "\r",
	t: "\t",
};
/**
 * The decoded part of `reply` that a partial `{"reply": "...` choice already fixes,
 * so a reply or tool preamble streams. Stops before an incomplete escape.
 */
export function codexReplyPrefix(
	partial: string,
	cursor?: { units: number; text: string },
): string {
	const head = /^\s*\{\s*"reply"\s*:\s*"/.exec(partial);
	if (!head) return "";
	let out = cursor?.text ?? "";
	let i = head[0].length + (cursor?.units ?? 0);
	for (; i < partial.length;) {
		const c = partial[i]!;
		if (c === '"') break;
		if (c !== "\\") {
			if (i + 1 === partial.length && /[\uD800-\uDBFF]/.test(c)) break;
			out += c;
			i++;
			continue;
		}
		const e = partial[i + 1];
		if (e === undefined) break;
		if (e !== "u") {
			const decoded = jsonEscapes[e];
			if (decoded === undefined) break;
			out += decoded;
			i += 2;
			continue;
		}
		const hex = partial.slice(i + 2, i + 6);
		if (!/^[0-9a-fA-F]{4}$/.test(hex)) break;
		const code = parseInt(hex, 16);
		if (code >= 0xd800 && code <= 0xdbff) {
			// Emit a surrogate pair only when its low half has arrived.
			const low = /^\\u([dD][c-fC-F][0-9a-fA-F]{2})/.exec(
				partial.slice(i + 6, i + 12),
			);
			if (!low) break;
			out += String.fromCharCode(code, parseInt(low[1]!, 16));
			i += 12;
			continue;
		}
		out += String.fromCharCode(code);
		i += 6;
	}
	if (cursor) {
		cursor.units = i - head[0].length;
		cursor.text = out;
	}
	return out;
}

/**
 * What a cut-off output was writing, by its JSON choice: `tool:<name>` once a call's name is written, `reply` while
 * its text streams, `tool` before either, `text` when not JSON. Never the text.
 */
function unfinishedKind(partial: string): string {
	const name = /"tool"\s*:\s*\{\s*"name"\s*:\s*"([A-Za-z0-9_.-]{1,64})"/.exec(
		partial,
	);
	if (name) return `tool:${name[1]}`;
	if (/^\s*\{\s*"reply"\s*:\s*"/.test(partial)) return "reply";
	return /^\s*\{/.test(partial) ? "tool" : "text";
}

/** A message as the thread sees it: the same content hashes to the same value; image bytes are part of it. */
function messageDigest(message: Messages[number]) {
	return createHash("sha256")
		.update(
			JSON.stringify([
				message.role,
				message.content,
				message.tool_calls ?? null,
				message.tool_call_id ?? null,
				(message.images ?? []).map((image) =>
					createHash("sha256").update(image.bytes).digest("hex"),
				),
			]),
		)
		.digest("hex");
}

export async function runCodex(
	host: CodexHost,
	call: CloudAgentCall,
): Promise<CloudAgentResult> {
	const prepareParts = (messages: Messages) =>
		promptParts(messages, undefined, call.codexLog?.render);
	const initial = prepareParts(call.messages);
	const tools = call.tools?.length ? call.tools : undefined;
	const joint = call.codexLog?.decision;
	const replyRequired = call.replyRequired === true;
	const usesChoice = !!tools || replyRequired;
	const instructions =
		initial.system +
		(call.codexDialogue?.frame ? frameInstructions() : "") +
		(joint
			? "\n" +
				systemContext("inference.contexts.cloud-agents.decision", {}) +
				"\n" +
				codexFunctionLines(tools ?? [])
			: usesChoice
				? codexFunctions(tools ?? [])
				: call.outputSchema
					? systemContext(
							"inference.contexts.cloud-agents.structured-completion",
							{},
						)
					: "");
	const outputSchema = joint
		? decisionSchema(
				joint.variants,
				tools ?? [],
				replyRequired,
				joint.emotionMarks,
			)
		: usesChoice
			? codexChoiceSchema(tools ?? [], replyRequired)
			: call.outputSchema;
	const input = (
		messages: Messages,
		omittedMessages: number | undefined,
		parts = prepareParts(messages),
	): Pick<CodexTurn, "messages" | "input" | "onSend"> => {
		const { system, images, turn, prompt } = parts;
		if (system !== initial.system) throw fail("codex_instructions_changed");
		return {
			messages: turn.map(messageDigest),
			input: (from) =>
				from === 0 ? { prompt, images } : appendParts(turn.slice(from)),
			...(call.attemptId || call.observeInput || call.onInput
				? {
						onSend: (mode, carried, sent) => {
							if (call.attemptId)
								recordCodexInput(
									call.attemptId,
									mode,
									instructions,
									outputSchema,
									sent.prompt,
									sent.images.length,
									!!call.codexLog,
									sent.additionalContext,
								);
							call.onInput?.(messages);
							observeModelInput(call.observeInput, () => ({
								boundary: "codex-sdk",
								messages: inputMessages(messages),
								tools,
								format: outputSchema,
								omittedMessages,
								sdk: {
									mode,
									carried,
									instructions,
									prompt: sent.prompt,
									...(sent.additionalContext
										? { additionalContext: sent.additionalContext }
										: {}),
									images: inputImages(sent.images),
								},
							}));
						},
					}
				: {}),
		};
	};
	const prepareInput = call.prepareInput;
	let streamed = "";
	// The SDK calls onMessage synchronously. Buffer only while the writer validates the first choice.
	const confirm = call.codexLog?.confirm;
	let gate: Promise<void> | undefined;
	let accepted = !confirm;
	let ended = false;
	let held = "";
	function accept() {
		if (!confirm || gate) return gate;
		gate = confirm().then(() => {
			call.signal.throwIfAborted();
			if (ended) return;
			accepted = true;
			if (held) call.onDelta?.(held);
			held = "";
		});
		// A rejection is rethrown to the caller when the provider finishes.
		void gate.catch(() => {});
		return gate;
	}
	let written = "";
	let cursor = { units: 0, text: "" };
	let completed: CloudAgentResult | undefined;
	const replyFor = (text: string) => {
		if (completed) return completed;
		const final = checkedText(text);
		if (joint) {
			const result = readDecision(final, joint.variants);
			completed = result.tool
				? codexChoice(
						JSON.stringify({ reply: null, tool: result.tool }),
						tools ?? [],
					)
				: result.decision
					? { text: "", decision: result.decision }
					: { text: result.text! };
		} else
			completed = usesChoice
				? codexChoice(final, tools ?? [], replyRequired)
				: { text: final };
		return completed;
	};
	const running = host.run(
		// Without a key the CLI keeps its own login; a key binds the saved API host.
		{ credential: call.credential, baseUrl: call.baseUrl },
		{
			...(call.attemptId ? { attemptId: call.attemptId } : {}),
			...(call.connectionId ? { connectionId: call.connectionId } : {}),
			requestId: call.requestId,
			dialogue: call.codexDialogue,
			model: call.model,
			instructions,
			...input(call.messages, call.omittedMessages, initial),
			...(prepareInput
				? {
						prepareInput: async (threadId: string) => {
							const prepared = await prepareInput(threadId);
							return (
								prepared && input(prepared.messages, prepared.omittedMessages)
							);
						},
					}
				: {}),
			nativeWebSearch: call.nativeWebSearch,
			...(call.reasoningEffort
				? { reasoningEffort: call.reasoningEffort }
				: {}),
			...(outputSchema ? { outputSchema } : {}),
			signal: call.signal,
			onUsage: call.onUsage,
			// A joint call cannot be appended to: its continuation has a different output contract.
			...(call.requestId && !joint
				? {
						completedReply: (text: string) => {
							try {
								const reply = replyFor(text);
								if (!reply.toolCalls && !reply.text.trim()) return;
								// Use the reply's actual call IDs, including those generated for Codex's JSON choice.
								return {
									digest: messageDigest({
										role: "assistant",
										content: reply.text,
										tool_calls: reply.toolCalls?.map((tool) => ({
											id: tool.id,
											type: "function" as const,
											function: {
												name: tool.name,
												arguments: tool.arguments,
											},
										})),
									}),
									awaitsMore: !!reply.toolCalls,
								};
							} catch {
								// Invalid output is reported below and cannot justify appending to this thread.
								return;
							}
						},
					}
				: {}),
			onMessage: (text) => {
				// Deltas normally extend the same message. A different item can replace it.
				if (!text.startsWith(written)) cursor = { units: 0, text: "" };
				written = text;
				call.onProgress?.();
				if (joint || usesChoice) checkedText(text);
				if (!call.onDelta || call.signal.aborted) return;
				// With tools the turn is a JSON choice: only its reply text streams.
				const visible = joint
					? codexReplyPrefix(replyFragment(text, cursor.units), cursor)
					: usesChoice
						? codexReplyPrefix(choiceBody(text, replyRequired), cursor)
						: text;
				if (!visible.startsWith(streamed)) return;
				const delta = visible.slice(streamed.length);
				if (delta) {
					if (accepted) call.onDelta(delta);
					else {
						held += delta;
						accept();
					}
				}
				streamed = visible;
			},
		},
	);
	const result = await running.catch((error: unknown) => {
		ended = true;
		if (call.signal.aborted && written)
			log.warn("inference.codex_output_unfinished", {
				...(call.attemptId ? { attemptId: call.attemptId } : {}),
				kind: unfinishedKind(choiceBody(written, replyRequired && !joint)),
				count: written.length,
			});
		throw error;
	});
	call.signal.throwIfAborted();
	let choice: CloudAgentResult;
	try {
		choice = replyFor(result.text);
	} catch (error) {
		ended = true;
		throw error;
	}
	if (joint && !choice.text.startsWith(streamed)) {
		ended = true;
		throw fail("invalid_output");
	}
	if (!choice.decision && confirm) {
		await accept();
		call.signal.throwIfAborted();
	}
	if (!choice.decision && !choice.toolCalls && !choice.text.trim())
		throw fail("empty_output");
	// Deliver whatever the stream did not cover (no deltas, or a final tail).
	if (
		call.onDelta &&
		choice.text.startsWith(streamed) &&
		choice.text.length > streamed.length
	)
		call.onDelta(choice.text.slice(streamed.length));
	// Direct answers have no intake peer. Reset only the accepted, complete reply, never a tool or a handoff.
	if (joint && !choice.decision && !choice.toolCalls && !call.signal.aborted)
		result.prepareDirectReply?.();
	return {
		...choice,
		inputTokens: result.inputTokens,
		outputTokens: result.outputTokens,
		cacheReadTokens: result.cacheReadTokens,
		cacheCreationTokens: result.cacheCreationTokens,
		reasoningTokens: result.reasoningTokens,
		usageModel: result.usageModel,
		...(result.contextWindow ? { contextWindow: result.contextWindow } : {}),
	};
}
