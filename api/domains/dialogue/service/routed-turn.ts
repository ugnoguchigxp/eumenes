import { type firstReply, selectReply } from "./first-reply";
import { workIntake } from "../repository/work-intake";
import type { LogDecision } from "./conversation-log";
import { turnModelCall } from "./routed-model";
import type { Database } from "bun:sqlite";
import type { CallSession, Receipt } from "../../inference";
import type { SpeechPreparation } from "../../delivery";
import type { RoutedPipelineStep } from "../../tool-runtime";
import { type DialogueStep, getLogger } from "../../../infrastructure/logger";
import { systemContext } from "../../../infrastructure/system-context";
import { ValidationFailure } from "../../../infrastructure/validation-log";
import {
	ANSWER_TIMEOUT_CODE,
	type AgentMessage,
	type AgentToolDefinition,
	type AgentToolCall,
	type ConversationOperation,
} from "../contracts";
import type { ChatMessage, DialogueDeps, GenerateInput } from "./context";
import { callFailed, emptyReplyCall } from "./call-failures";
import { conversationOutput } from "./conversation-output";
import { imageAnswerTrace } from "./attachment-context";
import { availableReadTools, readToolDefinitions } from "./executor-read";
import type {
	GenerationOutcome,
	ReadSources,
	ToolExecutor,
	ToolOutcome,
} from "./executor-context";
import { parseCall, TOOL_NAMES } from "./generation-tools";
import { MEMORY_REQUEST_TOOL } from "./memory-tool";
import { refusalText, toolResultText } from "./result-text";
import { parseChoice, strictChoiceSchema } from "./routed-choice";
import { createTalkWork } from "./routed-talk-work";
import { routeWorkIntake } from "./routed-work-intake";
import {
	carriesExchange,
	mergeReplyExchange,
	type ExchangeStep,
} from "./tool-exchange";

const log = getLogger("dialogue");
/** The host's words for a turn whose call failed before anything was said. */
const SAID_FAILED = systemContext("dialogue.contexts.local.turn-failed", {});
/** One memory request and the repairs of a refused call. */
const MEMORY_CALLS = 3;

export type RoutedTurnOptions = {
	signal: AbortSignal;
	delta: (text: string) => void;
	acceptOpening?: (work: boolean, receipt?: Receipt) => Promise<void>;
	protectOperation?: (check: (db: Database) => boolean) => void;
	preparation?: SpeechPreparation;
	session?: Pick<CallSession, "context" | "refs">;
	execute: ToolExecutor;
	resetOffers?: () => void;
};

/** Convert only a completed talk reply; structured choices and tool preambles attest no image answer. */
function completedTalk(
	answered: Receipt,
	messages: ChatMessage[],
	output: ReturnType<typeof conversationOutput>,
) {
	const text = output.finish(String(answered.value ?? ""));
	return {
		text,
		imageAnswer:
			text.trim() && !answered.toolCalls?.length
				? imageAnswerTrace(answered, messages)
				: undefined,
		toolCalls: (answered.toolCalls ?? []).map(
			({ id, name, arguments: args }) => ({ id, name, arguments: args }),
		),
	};
}

function collectReadSources(
	executed: ReadonlyArray<{ outcome: ToolOutcome }>,
): ReadSources | undefined {
	const messageIds = new Set<string>();
	const itemIds = new Set<string>();
	const sources = new Set<string>();
	for (const { outcome } of executed) {
		for (const id of outcome.readSources?.messageIds ?? []) messageIds.add(id);
		for (const id of outcome.readSources?.itemIds ?? []) itemIds.add(id);
		for (const ref of outcome.readSources?.sources ?? []) sources.add(ref);
	}
	if (!messageIds.size && !itemIds.size && !sources.size) return undefined;
	return {
		...(messageIds.size ? { messageIds: [...messageIds] } : {}),
		...(itemIds.size ? { itemIds: [...itemIds] } : {}),
		...(sources.size ? { sources: [...sources] } : {}),
	};
}

function parseJsonOrText(raw: string): unknown {
	try {
		return JSON.parse(raw);
	} catch {
		return raw;
	}
}

/** Let the conversation agent understand the turn and act through its offered tools. */
export async function runConversationTurn(
	deps: DialogueDeps,
	input: GenerateInput,
	options: RoutedTurnOptions,
): Promise<GenerationOutcome> {
	const debug: Pick<GenerationOutcome, "debugTarget"> = {};
	const turn = createTurn(deps, input, options, debug);
	let work: Awaited<ReturnType<typeof routeWorkIntake>> = null;
	try {
		const select =
			!!options.acceptOpening ||
			(!deps.jointCodexIntake &&
				!!input.routed &&
				!!deps.toolchains &&
				!!deps.agency?.assignWorkInTransaction &&
				turn.canChoose &&
				!deps.openingIntents?.has(input.runId) &&
				!deps.store.read((db) => workIntake(db, input.runId)));
		const first = select
			? selectReply(deps, input, options.signal, turn.emotionEnabled)
			: undefined;
		if (first) await turn.talk(undefined, false, undefined, undefined, first);
		if (first && !first.completed()) {
			log.info("dialogue.first_reply", { count: turn.calls() });
		} else {
			if (first) await options.acceptOpening?.(true);
			work = await routeWorkIntake(turn);
			if (!work && !turn.answered()) await turn.talk();
		}
	} catch (error) {
		const code = error instanceof Error ? error.message : "";
		if (options.acceptOpening && !turn.published() && !work) throw error;
		if (code === "screen_closed" && !options.signal.aborted) {
			if (input.final.kind === "utterances" && !turn.said())
				turn.answer("表示中の画面が閉じられました。");
		} else if (
			options.signal.aborted ||
			turn.published() ||
			!callFailed(code)
		) {
			throw error;
		} else {
			turn.recordReplyFailure(code);
			turn.answer(SAID_FAILED);
		}
	}
	log.info("dialogue.turn_routed", {
		kind: work ? "work_intake" : "talk",
		count: turn.calls(),
	});
	options.signal.throwIfAborted();
	const { receipt, emotion, imageAnswer, writeOutput, replyError } =
		turn.result();
	const reads = collectReadSources(turn.executed);
	const readSources = input.argumentMemory
		? {
				...reads,
				sources: [
					...new Set([
						...(reads?.sources ?? []),
						...input.argumentMemory.sources,
					]),
				],
			}
		: reads;
	return {
		text: turn.said().trim(),
		...(work?.screenOnly ? { screenOnly: true } : {}),
		...(work?.artifactRequest ? { artifactRequest: work.artifactRequest } : {}),
		...(work?.operationApplied === undefined
			? {}
			: { operationApplied: work.operationApplied }),
		...(replyError ? { replyError } : {}),
		...(writeOutput
			? {
					finishSilentReplyInTransaction(db: Database) {
						if (writeOutput(db)) return "";
						log.warn("dialogue.turn_failed", {
							runId: input.runId,
							kind: "talk",
							reason: "chat_output_empty",
						});
						return SAID_FAILED;
					},
				}
			: {}),
		...debug,
		...(receipt ? { receipt } : {}),
		...(emotion ? { emotion } : {}),
		...(imageAnswer ? { imageAnswer } : {}),
		...(readSources ? { readSources } : {}),
		executed: turn.executed,
		exchange: turn.exchange,
		ended: turn.executed.some(({ outcome }) => outcome.end === true),
	};
}

/** What the steps of one routed turn share: its words, its model calls and its host operations. */
export type Turn = ReturnType<typeof createTurn>;

/** Executes a host operation and records its outcome for the reply and its history. */
function createTurnOperation(
	{ signal, execute }: Pick<RoutedTurnOptions, "signal" | "execute">,
	currentReceipt: () => Receipt | undefined,
	executed: GenerationOutcome["executed"],
	exchange: ExchangeStep[],
	privateArguments: () => boolean,
) {
	let seq = 0;
	return async function operate(
		name: string,
		args: Record<string, unknown>,
		routedSteps?: readonly RoutedPipelineStep[],
		standingAssignee?: string | null,
	): Promise<{ outcome: ToolOutcome } | { refused: ValidationFailure }> {
		signal.throwIfAborted();
		const receipt = currentReceipt();
		const raw = {
			id: `routed-${++seq}`,
			name,
			arguments: JSON.stringify(args),
		};
		try {
			const parsed = parseCall(raw);
			const outcome = await execute(parsed, {
				signal,
				...(receipt ? { receipt } : {}),
				...(routedSteps ? { routedSteps } : {}),
				...(standingAssignee !== undefined ? { standingAssignee } : {}),
				exchange,
			});
			executed.push({ call: parsed, outcome });
			if (
				carriesExchange(name) &&
				!(name === TOOL_NAMES.delegate && privateArguments())
			)
				exchange.push({
					name,
					arguments: raw.arguments,
					result: outcome.result,
				});
			return { outcome };
		} catch (error) {
			if (!(error instanceof ValidationFailure)) throw error;
			for (const issue of error.issues)
				log.warn("dialogue.operation_rejected", {
					...issue,
					issueCount: error.issues.length,
				});
			if (
				carriesExchange(name) &&
				!(name === TOOL_NAMES.delegate && privateArguments())
			)
				exchange.push({
					name,
					arguments: raw.arguments,
					result: { refused: true },
				});
			return { refused: error };
		}
	};
}

function recordReplyCalls(
	exchange: ExchangeStep[],
	from: number,
	calls: Parameters<typeof mergeReplyExchange>[1] | undefined,
	input: GenerateInput,
) {
	const merged = mergeReplyExchange(exchange.splice(from), calls ?? []);
	exchange.push(
		...(input.argumentMemory
			? merged.filter(({ name }) => name !== TOOL_NAMES.delegate)
			: merged),
	);
}

/** Host speech emitted from a tool follows the model's words in the adopted reply. */
function withHostSpeech(before: string, text: string, said: string) {
	const hosted = said.slice(before.length).trim();
	return [before.trim(), text, hosted].filter(Boolean).join("\n");
}

async function streamTalk(
	call: ReturnType<typeof turnModelCall>["streamed"],
	request: { messages: AgentMessage[]; tools: AgentToolDefinition[] },
	delta: (text: string) => void,
	replyRequired: boolean,
	first: LogDecision | undefined,
	selection: ReturnType<typeof firstReply> | undefined,
	exclusive: boolean,
	acceptOpening: RoutedTurnOptions["acceptOpening"],
	chatSignal: AbortSignal,
) {
	const selected = selection?.request(request.messages, request.tools);
	let confirm: (() => Promise<void>) | undefined;
	const invoke = (delta: (text: string) => void) =>
		call(
			selected?.messages ?? request.messages,
			delta,
			replyRequired ? { replyRequired: true } : {},
			first
				? "joint"
				: request.messages.some((m) => m.role === "tool")
					? "after_tool"
					: "reply",
			(selected?.tools ?? request.tools).map((tool) => ({
				type: "function" as const,
				function: tool,
			})),
			first,
			selected
				? (f) => {
						confirm = f;
					}
				: undefined,
		);
	return selected
		? await selected.complete(invoke, delta, exclusive, async (receipt) => {
				await acceptOpening?.(false, receipt);
				await confirm?.();
				chatSignal.throwIfAborted();
			})
		: await invoke(delta);
}
function createTurn(
	deps: DialogueDeps,
	input: GenerateInput,
	options: RoutedTurnOptions,
	debug: Pick<GenerationOutcome, "debugTarget">,
) {
	const { signal } = options;
	const executed: GenerationOutcome["executed"] = [];
	const exchange: ExchangeStep[] = [];
	let receipt: Receipt | undefined;
	let imageAnswer: GenerationOutcome["imageAnswer"];
	let writeOutput: ((db: Database) => boolean) | undefined;
	let replyError: GenerationOutcome["replyError"];
	let said = "";
	let emotion: GenerationOutcome["emotion"];
	let calls = 0;
	let published = false;
	let outputHeld = false;
	let answered = false;
	/** Every word for the user goes out here: the run is marked as having said something once a word went. */
	const delta = (text: string) => {
		if (signal.aborted || outputHeld) return;
		if (text) published = true;
		options.delta(text);
	};
	const {
		streamed: call,
		unstreamed,
		emotionEnabled,
	} = turnModelCall(
		deps,
		input,
		options,
		() => {
			calls++;
		},
		() => outputHeld,
	);

	const operate = createTurnOperation(
		options,
		() => receipt,
		executed,
		exchange,
		() => !!input.argumentMemory,
	);

	return {
		deps,
		input,
		signal,
		routed: input.routed,
		emotionEnabled,
		answered: () => answered,
		canChoose: !!(input.requestId && deps.larm.executeStream),
		argumentMemorySearched: false,
		utterance: input.utterances.join("\n"),
		executed,
		exchange,
		calls: () => calls,
		said: () => said,
		published: () => published,
		protectOperation: options.protectOperation,
		result: () => ({ receipt, emotion, imageAnswer, writeOutput, replyError }),
		recordReplyFailure(code: string) {
			if (code === ANSWER_TIMEOUT_CODE) replyError = code;
			log.warn("dialogue.turn_failed", { kind: "talk", reason: code });
		},

		/** The host's own words: spoken as they are, and part of the answer. */
		speak(text: string) {
			signal.throwIfAborted();
			const words = text.trim();
			if (!words) return;
			// After words of a reply still being written (its tool speaks for the host), on a line of their own too.
			const piece = said || published ? `\n${words}` : words;
			said += piece;
			delta(piece);
		},

		/**
		 * The host's words that end a turn whose calls failed before a word: the answer, not streamed, so it is spoken
		 * once the run's answer is accepted (speech while the run is running stands on a model call of it).
		 */
		answer(text: string) {
			imageAnswer = undefined;
			said = text.trim();
		},

		/**
		 * A silent choice held to `schema`: the object it returned, null when it is no choice (also a call that ended
		 * with nothing in it), or `cut` when its output ran past the limit (the request turn passes to talk).
		 */
		async choose(
			messages: ChatMessage[],
			schema: Record<string, unknown>,
			silent:
				ReturnType<typeof import("../../inference").silentDecision> | undefined,
			dialogueStep: DialogueStep,
		): Promise<ReturnType<typeof parseChoice> | "cut"> {
			let answered: Receipt;
			try {
				({ receipt: answered } = await call(
					messages,
					undefined,
					{
						outputSchema: schema,
						cloudOutputSchema: silent?.format ?? strictChoiceSchema(schema),
					},
					dialogueStep,
				));
			} catch (error) {
				if (signal.aborted || !(error instanceof Error)) throw error;
				if (error.message === "chat_stream_incomplete") return "cut";
				// The choice is the host's aid: a call that failed on its own leaves the turn to the talk turn.
				if (callFailed(error.message)) {
					if (error.message !== "chat_output_empty")
						log.warn("dialogue.choice_failed", { reason: error.message });
					return null;
				}
				throw error;
			}
			signal.throwIfAborted();
			receipt = answered;
			return parseChoice(
				silent ? JSON.stringify(silent.decode(answered.value)) : answered.value,
			);
		},

		/** One host operation through the generation's executor: its outcome, or the refusal of its arguments. */
		act: operate,

		/** Drop speculative search offers when work intake falls back to normal conversation. */
		resetOffers() {
			options.resetOffers?.();
		},

		/** Why the host refused an operation, as the retry reads it. */
		reasonOf(error: ValidationFailure) {
			return error.repair?.length
				? refusalText(error.message, error.repair)
				: toolResultText("refused", { refused: true, issues: error.issues });
		},

		async talk(
			operation?: ConversationOperation,
			screenOnly = false,
			decision?: LogDecision,
			operationCurrentInTransaction?: (db: Database) => boolean,
			selection?: ReturnType<typeof firstReply>,
		): Promise<boolean | undefined> {
			signal.throwIfAborted();
			let initial = decision;
			let talkImageAnswer: GenerationOutcome["imageAnswer"];
			const { final, messages } = input;
			const userTurn = final.kind === "utterances";
			const system =
				input.harness.gates.systemCopy && messages[0]?.role === "system"
					? messages[0].content
					: undefined;
			// Tool calls come back on the streamed call only; a port without it answers in one piece.
			const acts = userTurn && !!input.requestId && !!deps.larm.executeStream;
			// What this talk spoke, and whether it read: a call that fails after a read gets the host's words after it.
			let spoken = "";
			let pendingDisplay = false;
			const replyFailure = (code: string) => {
				this.recordReplyFailure(code);
				said = [said, spoken.trim()].filter(Boolean).join("\n");
				if (screenOnly)
					this.answer([said, SAID_FAILED].filter(Boolean).join("\n"));
				else this.speak(SAID_FAILED);
			};
			let toolMade = false;
			const saidBefore = said;
			const exchangeBefore = exchange.length;
			const toolPort = conversationToolPort(
				this,
				acts,
				() => {
					toolMade = true;
				},
				(target) => (debug.debugTarget = target),
			);
			let reply: Awaited<
				ReturnType<DialogueDeps["conversationAgent"]["respond"]>
			>;
			try {
				reply = await deps.conversationAgent.respond({
					offeredMemoryIds: () => [
						...input.memoryItemIds,
						...(collectReadSources(executed)?.itemIds ?? []),
					],
					...(input.observeInput ? { traceInput: true } : {}),
					// Every reply of a run is the agency's to serve (notices and work reports too), not only the user's words.
					run: {
						conversationId: input.conversationId,
						runId: input.runId,
						messageIds: userTurn ? final.messageIds : [],
					},
					messages: messages as AgentMessage[],
					...(operation ? { operation, operationCurrentInTransaction } : {}),
					...(decision
						? { intake: decision }
						: selection
							? { intake: selection }
							: {}),
					chat: {
						async complete(request, onDelta, chatSignal) {
							const output = conversationOutput(onDelta, system);
							// A port without the streamed call answers in one piece, as the agent loop's does.
							if (!input.requestId || !deps.larm.executeStream) {
								// The messages of this call (steered words and the agency's state are in them), not the prompt's.
								const text = await unstreamed(
									request.messages as ChatMessage[],
									chatSignal,
								);
								output.delta(text);
								return { text: output.finish(text), toolCalls: [] };
							}
							try {
								const first = initial;
								initial = undefined;
								const replyRequired =
									userTurn && !said.trim() && !spoken.trim() && !pendingDisplay;
								const { receipt: answered, messages: sent } = await streamTalk(
									call,
									request,
									output.delta,
									replyRequired,
									first,
									selection,
									!!input.codexLog,
									options.acceptOpening,
									chatSignal,
								);
								chatSignal.throwIfAborted();
								receipt = answered;
								if (first?.completed() || selection?.completed())
									return { text: "", toolCalls: [], deferred: true as const };
								const { imageAnswer: trace, ...reply } = completedTalk(
									selection && answered.toolCalls?.length
										? { ...answered, value: "" }
										: answered,
									sent,
									output,
								);
								talkImageAnswer = trace;
								return reply;
							} catch (error) {
								if (
									!(selection && options.acceptOpening && !toolMade) &&
									!chatSignal.aborted &&
									emptyReplyCall(error, request.tools.length > 0)
								)
									return { text: output.finish(""), toolCalls: [] };
								throw error;
							}
						},
					},
					tools: toolPort,
					signal,
					holdOutput: () => {
						outputHeld = true;
					},
					pendingDisplay: () => {
						pendingDisplay = true;
					},
					onDelta: (text) => {
						spoken += text;
						if (!screenOnly) delta(text);
					},
					maxToolCalls: toolPort.maxToolCalls,
				});
			} catch (error) {
				const code = error instanceof Error ? error.message : "";
				if (signal.aborted || (!toolMade && !operation) || !callFailed(code))
					throw error;
				replyFailure(code);
				return operation ? false : undefined;
			}
			if (decision?.completed() || selection?.completed()) return;
			if (decision) answered = true;
			// A user turn needs a reply, a handover announcement, or visible output that can be published at adoption.
			if (!reply.ended && !reply.text.trim() && !said.trim() && userTurn) {
				writeOutput = await reply.prepareSilentOutput?.();
				if (!writeOutput) {
					if (!operation) throw new Error("chat_output_empty");
					replyFailure("chat_output_empty");
					return false;
				}
			}
			if (debug.debugTarget) return;
			emotion = reply.emotion;
			recordReplyCalls(exchange, exchangeBefore, reply.calls, input);
			imageAnswer = talkImageAnswer;
			said = withHostSpeech(saidBefore, reply.text, said);
			return reply.operationApplied;
		},
	};
}

/**
 * The reply's read and work tools. Only offered tools run and their arguments must be objects. Work tools
 * require the routed input and an agent whose reply may hand work over.
 */
function conversationToolPort(
	turn: Turn,
	acts: boolean,
	onCall: () => void,
	onDebugTarget: (target: string) => void,
) {
	const { deps, input } = turn;
	const reads = acts
		? deps.store.read((db) => availableReadTools(deps, db))
		: [];
	const work =
		acts &&
		input.routed &&
		deps.toolchains &&
		deps.conversationAgent.handsWork?.()
			? createTalkWork(turn)
			: null;
	log.info("dialogue.read_tools_offered", {
		count: reads.length,
		kind: reads.join(","),
		...(work ? { source: "work" } : {}),
	});
	const debug =
		acts && deps.debugDiagnostics?.enabled()
			? deps.debugDiagnostics
			: undefined;
	const readTools = readToolDefinitions(reads).map((tool) =>
		debug && tool.name === "read_runs"
			? {
					...tool,
					description:
						tool.description +
						" Eumenes自身の失敗や依頼との食い違いを診断するときは target.kind=run を指定します。",
					parameters: withDebugTarget(tool.parameters),
				}
			: tool,
	);
	// The memory tool refuses a call by its reason and the model repairs it in the same reply: a few calls, not one.
	const memoryTools =
		acts && input.routed && deps.steward ? [MEMORY_REQUEST_TOOL] : [];
	const tools = [...readTools, ...memoryTools, ...(work?.tools ?? [])];
	return {
		tools,
		maxToolCalls:
			(readTools.length ? 1 : 0) +
			(memoryTools.length ? MEMORY_CALLS : 0) +
			(work?.tools.length ?? 0),
		async call(toolCall: AgentToolCall) {
			let args: unknown;
			try {
				args = JSON.parse(toolCall.arguments || "{}");
			} catch {
				args = undefined;
			}
			if (
				!tools.some((tool) => tool.name === toolCall.name) ||
				!args ||
				typeof args !== "object" ||
				Array.isArray(args)
			)
				return {
					content: toolResultText("refused", {
						refused: true,
						code: "invalid_tool_call",
					}),
				};
			onCall();
			if (debug && toolCall.name === "read_runs" && debugRunRequested(args)) {
				const target = debug.target(input.conversationId, input.runId, args);
				if (Array.isArray(target))
					return {
						content: JSON.stringify({
							candidates: target,
							instruction:
								"記録された候補です。利用者がどの実行を指しているか曖昧な場合は確認してください。",
						}),
					};
				if (!target)
					return {
						content: JSON.stringify({
							code: "debug_diagnostic_target_unavailable",
						}),
					};
				onDebugTarget(target);
				return { content: "", end: true };
			}
			if (work?.handles(toolCall.name)) {
				const before = turn.exchange.length;
				const answer = await work.call(
					toolCall.name,
					args as Record<string, unknown>,
				);
				if (turn.exchange.length === before && carriesExchange(toolCall.name))
					turn.exchange.push({
						name: toolCall.name,
						arguments: toolCall.arguments,
						result: parseJsonOrText(answer.content),
					});
				return answer;
			}
			const read = await turn.act(
				toolCall.name,
				args as Record<string, unknown>,
			);
			if ("refused" in read)
				return {
					content: refusalText(read.refused.message, read.refused.repair ?? []),
				};
			const result = read.outcome.result;
			return {
				content:
					typeof result === "object" &&
					result !== null &&
					"text" in result &&
					typeof result.text === "string"
						? result.text
						: (JSON.stringify(result) ?? ""),
			};
		},
	};
}

function debugRunRequested(args: object) {
	const target = (args as { target?: unknown }).target;
	return (
		!!target &&
		typeof target === "object" &&
		"kind" in target &&
		target.kind === "run"
	);
}

function withDebugTarget(parameters: Record<string, unknown>) {
	const properties = parameters.properties as Record<string, unknown>;
	return {
		...parameters,
		properties: {
			...properties,
			target: {
				anyOf: [
					properties.target,
					{
						type: "object",
						required: ["kind"],
						additionalProperties: false,
						properties: {
							kind: { type: "string", enum: ["run"] },
							id: {
								type: "string",
								description:
									"対象の実行または診断のID。直前の依頼なら省略できます。",
							},
						},
					},
				],
			},
		},
	};
}
