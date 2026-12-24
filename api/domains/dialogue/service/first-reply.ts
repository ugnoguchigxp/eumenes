import { systemContext } from "../../../infrastructure/system-context";
import type { AgentMessage, AgentToolDefinition } from "../contracts";
import type { ChatMessage, DialogueDeps, GenerateInput } from "./context";
import type { Receipt } from "../../inference";
import { READ_TOOLS } from "../../capabilities";
import { MEMORY_REQUEST_TOOL } from "./memory-tool";
import { appearanceIntake, type AppearanceHandoff } from "./appearance-intake";
import { noteCallInput, NOTE_TOOL } from "./note-tool";

const HANDOFF = "request_intake";
const reads = new Set<string>(READ_TOOLS.map(({ name }) => name));
const empty = { type: "object", properties: {}, additionalProperties: false };
const handoff: AgentToolDefinition = {
	name: HANDOFF,
	description: systemContext("dialogue.contexts.local.request-intake", {}),
	parameters: empty,
};

export function selectReply(
	deps: DialogueDeps,
	input: GenerateInput,
	signal: AbortSignal,
	emotion: boolean,
) {
	return firstReply(
		(receipt) => {
			signal.throwIfAborted();
			if (
				receipt.requestId !== input.requestId ||
				!deps.store.read((db) =>
					deps.larm.validateReceiptInTransaction?.(db, receipt),
				)
			)
				throw Error("work_intake_source_changed");
		},
		emotion,
		appearanceIntake(deps, input),
	);
}

/** The agency strips a leading pictograph when emotion is enabled. Wait for
 * the first body character, including when a surrogate pair spans chunks. */
function hasBody(text: string, emotion: boolean) {
	const start = text.trimStart();
	if (!start || /^[\uD800-\uDBFF]$/u.test(start)) return false;
	return !emotion || !/^\p{Extended_Pictographic}[\s\uFE0F]*$/u.test(start);
}

/** The first call can answer, look up evidence or defer to work intake. It cannot authorize work. */
export function firstReply(
	validate: (receipt: Receipt) => void,
	emotion = false,
	appearance?: ReturnType<typeof appearanceIntake>,
) {
	let teaching: AppearanceHandoff | undefined;
	let delegated = false;
	let first = true;

	return {
		firstReply: true,
		completed: () => delegated,
		teaching: () => teaching,
		offeredNotes() {},
		request(messages: AgentMessage[], tools: AgentToolDefinition[]) {
			const offered: AgentToolDefinition[] = [];
			let noteSearch = false;
			for (const tool of tools) {
				if (reads.has(tool.name)) offered.push(tool);
				if (tool.name === NOTE_TOOL) {
					const fields = tool.parameters.properties as Record<string, unknown>;
					noteSearch = !!fields.query;
					offered.push({
						...tool,
						description: [
							...(fields.query
								? [systemContext("dialogue.contexts.agency.note-search", {})]
								: []),
							systemContext("dialogue.contexts.agency.note-read", {}),
						].join(" "),
						parameters: {
							...tool.parameters,
							properties: {
								...fields,
								action: {
									type: "string",
									enum: fields.query ? ["search", "read"] : ["read"],
								},
							},
						},
					});
				}
				if (tool.name === MEMORY_REQUEST_TOOL.name)
					offered.push({
						name: tool.name,
						description: "goal_list",
						parameters: {
							...empty,
							required: ["action"],
							properties: { action: { type: "string", enum: ["goal_list"] } },
						},
					});
			}
			const teachingOffer =
				first && offered.some((t) => t.name === MEMORY_REQUEST_TOOL.name)
					? appearance
					: undefined;
			if (first) offered.push(teachingOffer?.handoff ?? handoff);
			const canHandOff = first;
			first = false;
			const head = messages[0]!;
			const instructions = systemContext(
				"dialogue.contexts.local.first-reply",
				{},
			);
			const selected = new Set(offered.map(({ name }) => name));
			return {
				messages: [
					{ ...head, content: head.content + "\n\n" + instructions },
					...messages.slice(1),
				],
				tools: offered,
				async complete(
					invoke: (
						delta: (text: string) => void,
					) => Promise<{ receipt: Receipt; messages: ChatMessage[] }>,
					delta: (text: string) => void,
					exclusive: boolean,
					accept: (receipt?: Receipt) => Promise<void>,
				) {
					let pending = "";
					let received = 0;
					let published = false;
					let accepted: Promise<void> | undefined;
					let open = false;
					const flush = () => {
						if (!pending) return;
						published = true;
						delta(pending);
						pending = "";
					};
					let result: Awaited<ReturnType<typeof invoke>>;
					try {
						result = await invoke((chunk) => {
							received += chunk.length;
							if (received > 65536) throw Error("chat_output_too_large");
							if (!exclusive) return;
							pending += chunk;
							if (open) flush();
							else if (!accepted && hasBody(pending, emotion)) {
								accepted = accept().then(() => {
									open = true;
									flush();
								});
								void accepted.catch(() => {});
							}
						});
					} catch (error) {
						// A failed stream may still have an admission callback waiting for the writer.
						pending = "";
						await accepted;
						throw error;
					}
					await accepted;
					const calls = result.receipt.toolCalls ?? [];
					validate(result.receipt);
					if (calls.length > 1 || (published && calls.length))
						throw Error("invalid_output");
					const call = calls[0];
					if (call) {
						pending = "";
						if (!selected.has(call.name)) throw Error("invalid_output");
						let args;
						try {
							args = JSON.parse(call.arguments);
						} catch {
							throw Error("invalid_output");
						}
						if (!args || typeof args !== "object" || Array.isArray(args))
							throw Error("invalid_output");
						if (call.name === HANDOFF) {
							if (!canHandOff || published) throw Error("invalid_output");
							if (Object.keys(args).length) {
								if (!teachingOffer) throw Error("invalid_output");
								teaching = teachingOffer.propose(args, call.id, result);
							}
							delegated = true;
							return result;
						}
						if (
							call.name === MEMORY_REQUEST_TOOL.name &&
							(args.action !== "goal_list" || Object.keys(args).length !== 1)
						)
							throw Error("invalid_output");
						if (
							call.name === NOTE_TOOL &&
							(!noteCallInput.safeParse(args).success ||
								args.action === "show" ||
								(args.action === "search" && !noteSearch))
						)
							throw Error("invalid_output");
					} else {
						const text = result.receipt.value;
						if (typeof text !== "string") throw Error("invalid_output");
						if (text.length > 65536) throw Error("chat_output_too_large");
						if (!hasBody(text, emotion)) throw Error("chat_output_empty");
						// Buffered deltas can be provisional. Only the receipt is authoritative.
						if (!accepted) pending = text;
					}
					if (!accepted) await accept(result.receipt);
					flush();
					return result;
				},
			};
		},
	};
}
