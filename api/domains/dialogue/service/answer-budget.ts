import { preferenceLine, type SelfContext } from "./agent-self";
import { codexBoundary } from "./codex-boundary";
import type { NativeTool } from "../../../infrastructure/chat-stream";
import {
	estimateJsonTokens,
	estimateMessageTokens,
	estimateTextTokens,
	planWindow,
	TOKEN_ESTIMATE,
	type WindowPlan,
} from "../../../infrastructure/context-budget";
import { getLogger } from "../../../infrastructure/logger";
import {
	estimateCodexFrameTokens,
	StaleAnswerInput,
	type CallSession,
} from "../../inference";
import type { AgentMessage, Run } from "../contracts";
import { byId } from "../repository";
import { answerSessionContext } from "./answer-input";
import {
	conversationPrefixFrom,
	moveCutInTransaction,
	pendingMessageIdsInTransaction,
	placeCutInTransaction,
	type ConversationPrefix,
} from "./conversation-input";
import type { DialogueDeps } from "./context";
import {
	compactHistoryInTransaction,
	overHardLimit,
	historyLimits,
	tokensOf,
	workingLimits,
	type WorkingLimits,
} from "./summary-format";

const log = getLogger("dialogue");
/** Allow for the provider's serialized roles and framing in addition to the message estimate. */
const WIRE_TOKENS_PER_MESSAGE = 12;
function estimate(messages: AgentMessage[]) {
	// SDKs can wrap the conversation as JSON text, including escaped quotes and newlines.
	const escapedBytes = messages.reduce(
		(total, message) =>
			total +
			JSON.stringify(message.content).length -
			message.content.length -
			2,
		0,
	);
	return (
		estimateMessageTokens(messages) +
		WIRE_TOKENS_PER_MESSAGE * messages.length -
		TOKEN_ESTIMATE.requestOverheadTokens +
		Math.ceil(escapedBytes / TOKEN_ESTIMATE.otherBytesPerToken)
	);
}

function fitPreferenceLine(
	tail: AgentMessage[],
	next: ConversationPrefix,
	self?: Pick<SelfContext, "eligible" | "previous">,
) {
	const { eligible, previous } = self ?? {};
	if (!eligible?.size || !tail[0]) return tail;
	const kept = next.recent.filter(
		(u) => u.messageId && eligible.has(u.messageId),
	);
	const count = kept.length;
	if (count === eligible.size) return tail;
	const first = tail[0];
	const start = first.content.indexOf("## State\n");
	const prior = preferenceLine(eligible.size, previous);
	const pos = first.content.indexOf("\n" + prior, start);
	if (start < 0 || pos < 0 || pos > first.content.indexOf("\n\n## ", start))
		return tail;
	return [
		{
			...first,
			content:
				first.content.slice(0, pos + 1) +
				preferenceLine(
					count,
					previous && kept.some((u) => u.messageId === previous.id)
						? previous
						: undefined,
				) +
				first.content.slice(pos + 1 + prior.length),
		},
		...tail.slice(1),
	];
}

export type FitHistory = (
	messages: AgentMessage[],
	tools: NativeTool[] | undefined,
	signal: AbortSignal,
	inputRevision: number,
	logInput?: CallSession["codexLog"],
) => Promise<{
	messages: AgentMessage[];
	context: ReturnType<typeof answerSessionContext>;
	prepareCodexInput?: CallSession["prepareCodexInput"];
}>;

/** Compaction can replace the admitted history without resending any tool or touching this turn's input. */
export function createAnswerBudget(
	deps: DialogueDeps,
	run: Run,
	input: Parameters<typeof conversationPrefixFrom>[3],
	initial: ConversationPrefix,
	limits: WorkingLimits,
	plan: WindowPlan,
	options: {
		self?: Pick<SelfContext, "eligible" | "previous">;
		requestId?: string;
		codex?: boolean;
		preview?: boolean;
		onCut: (reason: "over_limit" | "codex_thread_changed") => void;
	},
): { history: WorkingLimits; fit?: FitHistory } {
	const knownWindow = limits.window !== undefined;
	if (!knownWindow && !options.codex) return { history: limits };
	const history = { ...limits };
	const originalHistory = initial.messages.slice(1);
	const tailFrom = initial.messages.length;
	let prefix = initial;
	let jointAdopted = false;
	let context = answerSessionContext(initial, knownWindow);
	let historicalMessages = originalHistory;
	let historicalSize = estimate(historicalMessages);
	let historicalTokens = tokensOf(initial.recent);
	const usePrefix = (next: ConversationPrefix) => {
		prefix = next;
		context = answerSessionContext(next, knownWindow);
		historicalMessages = next.messages.slice(1);
		historicalSize = estimate(historicalMessages);
		historicalTokens = tokensOf(next.recent);
	};

	async function compact(signal: AbortSignal, threadId?: string) {
		return deps.store.write((tx) => {
			signal.throwIfAborted();
			const current = byId(tx, run.id);
			const ledger = deps.conversation.input;
			const cut = ledger.cutInTransaction(tx, run.conversationId);
			if (
				!cut ||
				current?.status !== "running" ||
				current.revision !== run.revision ||
				cut.revision !== prefix.cut?.revision ||
				cut.seq !== prefix.cut?.seq
			)
				throw new StaleAnswerInput();
			const nowMs = Date.parse(deps.clock());
			let pending = input.pending;
			if (threadId === undefined && !options.codex) {
				const placed = placeCutInTransaction(deps, tx, run.conversationId, {
					...input,
					nowMs,
					limits: history,
					shown: prefix.recent,
					freezeMemory: true,
				});
				if (placed.cut.seq === cut.seq) return null;
			} else {
				if (threadId !== undefined && cut.codexThreadId === threadId)
					return null;
				pending = new Set([
					...input.pending,
					...pendingMessageIdsInTransaction(deps, tx, run.conversationId),
				]);
				const completed = prefix.recent.filter(
					(u) =>
						u.speaker !== "user" || !u.messageId || !pending.has(u.messageId),
				);
				const latestCompleted = ledger
					.latestUtterancesInTransaction(
						tx,
						run.conversationId,
						pending.size + 1,
					)
					.findLast(
						(u) =>
							u.speaker !== "user" || !u.messageId || !pending.has(u.messageId),
					);
				const through = latestCompleted?.seq ?? cut.seq;
				if (through > cut.seq) {
					compactHistoryInTransaction(
						deps,
						tx,
						run.conversationId,
						cut,
						completed,
						new Date(nowMs).toISOString(),
						{ limits: history, through },
					);
					moveCutInTransaction(deps, tx, run.conversationId, {
						...input,
						seq: through,
						nowMs,
						freezeMemory: true,
					});
				}
				if (threadId !== undefined)
					ledger.bindCodexThreadInTransaction(tx, run.conversationId, threadId);
				if (!prefix.recent.length) return null;
			}
			return conversationPrefixFrom(deps, tx, run.conversationId, {
				...input,
				pending,
				assignRefs: false,
				utterances: prefix.recent,
			});
		});
	}

	return {
		history,
		async fit(messages, tools, signal, inputRevision, logInput) {
			const { reported, refreshed } = options.preview
				? { reported: limits.window, refreshed: null }
				: deps.store.readSnapshot((tx) => {
						const cut = deps.conversation.input.cutInTransaction(
							tx,
							run.conversationId,
						);
						if (cut?.revision !== inputRevision) throw new StaleAnswerInput();
						const reported = options.requestId
							? deps.larm.llmContextWindowInTransaction?.(tx, options.requestId)
							: null;
						// The current reply may itself have withdrawn part of the input through its memory tool.
						const refreshed =
							prefix.cut?.revision === cut.revision
								? null
								: conversationPrefixFrom(deps, tx, run.conversationId, {
										...input,
										assignRefs: false,
										requireProvenance: true,
										utterances: prefix.recent,
									});
						return { reported, refreshed };
					});
			if (refreshed) usePrefix(refreshed);
			const window = Math.min(plan.window, reported ?? plan.window);
			const bound =
				window < plan.window
					? workingLimits(
							planWindow({ window, fixed: plan.fixed, output: plan.output }),
						)
					: limits;
			const fixed =
				TOKEN_ESTIMATE.requestOverheadTokens +
				(tools?.length ? estimateJsonTokens(tools) : 0) +
				(logInput?.decision
					? estimateJsonTokens(logInput.decision.variants)
					: 0);
			const [system] = messages;
			if (
				!system ||
				system.role !== "system" ||
				messages.length <= tailFrom ||
				!originalHistory.every(
					(entry, i) =>
						messages[i + 1]?.role === entry.role &&
						messages[i + 1]?.content === entry.content,
				)
			) {
				if (prefix !== initial || options.codex) throw new StaleAnswerInput();
				if (estimate(messages) + fixed > bound.hardTokens)
					throw new Error("context_window_exceeded");
				return { messages, context: answerSessionContext(initial) };
			}
			const tail = messages.slice(tailFrom);
			const currentSize = estimate([system, ...tail]) + fixed;
			const boundary =
				!options.preview && options.codex && logInput?.decision
					? codexBoundary(deps, run, input, prefix, history, signal)
					: undefined;
			let planned: ConversationPrefix | undefined;
			let reason: "over_limit" | "codex_thread_changed" | undefined;
			if (boundary && logInput)
				logInput.confirm = async () => {
					const committed = await boundary.confirm();
					jointAdopted = true;
					if (committed) usePrefix(committed);
					if (reason && planned) {
						options.onCut(reason);
						log.info("dialogue.input_cut", { reason, runId: run.id });
					}
				};
			const currentTail = (next: ConversationPrefix) =>
				fitPreferenceLine(tail, next, options.self);
			const projected = (next: ConversationPrefix) => {
				planned = next;
				return [system, ...next.messages.slice(1), ...currentTail(next)];
			};
			const assemble = () => [
				system,
				...historicalMessages,
				...currentTail(prefix),
			];
			let outgoing = prefix === initial ? messages : assemble();
			const wireSize = (list: AgentMessage[]) =>
				logInput
					? Math.max(
							0,
							(options.codex && !deps.jointCodexIntake && !logInput.decision
								? estimateCodexFrameTokens(logInput.render(list), "reply")
								: estimateTextTokens(logInput.render(list))) -
								estimate(list.slice(1)),
						)
					: 0;
			const prepareCodexInput: CallSession["prepareCodexInput"] =
				!options.preview && options.codex
					? async (threadId, signal) => {
							// After a joint tool call the SDK has to reset under a different schema.
							// Its continuation does not own the main conversation thread or a new history epoch.
							if (jointAdopted || prefix.cut?.codexThreadId === threadId)
								return;
							if (boundary) {
								const next = boundary.preview(threadId);
								if (!next) return;
								reason ??= "codex_thread_changed";
								const messages = projected(next);
								if (
									knownWindow &&
									estimate(messages) + fixed + wireSize(messages) >
										window - plan.output
								)
									throw new Error("context_window_exceeded");
								return { messages, context: answerSessionContext(next, true) };
							}
							const next = await compact(signal, threadId);
							if (!next) return;
							usePrefix(next);
							options.onCut("codex_thread_changed");
							log.info("dialogue.input_cut", {
								reason: "codex_thread_changed",
								runId: run.id,
							});
							return { messages: assemble(), context };
						}
					: undefined;
			if (
				!knownWindow &&
				(!options.codex || !overHardLimit(prefix.recent, history))
			)
				return { messages: outgoing, context, prepareCodexInput };
			let size = historicalSize + currentSize + wireSize(outgoing);
			const reviseBudget = () => {
				const reserved = Math.max(
					0,
					bound.summaryMaxTokens - estimateTextTokens(prefix.summary ?? ""),
				);
				Object.assign(
					history,
					historyLimits(bound, Math.max(0, size - historicalTokens) + reserved),
				);
			};
			reviseBudget();
			if ((!knownWindow || size > bound.hardTokens) && prefix.recent.length) {
				if (boundary) {
					const next = boundary.preview();
					if (next) {
						reason = "over_limit";
						const messages = projected(next);
						if (
							knownWindow &&
							estimate(messages) + fixed + wireSize(messages) >
								window - plan.output
						)
							throw new Error("context_window_exceeded");
						return {
							messages,
							context: answerSessionContext(next, true),
							prepareCodexInput,
						};
					}
				}
				const next =
					boundary || options.preview ? undefined : await compact(signal);
				if (next) {
					const before = size;
					usePrefix(next);
					outgoing = assemble();
					size = historicalSize + currentSize + wireSize(outgoing);
					reviseBudget();
					options.onCut("over_limit");
					log.info("dialogue.input_cut", {
						reason: "over_limit",
						runId: run.id,
						count: before,
						promptTokens: size,
						limit: bound.hardTokens,
					});
				}
			}
			if (knownWindow && size > window - plan.output)
				throw new Error("context_window_exceeded");
			return { messages: outgoing, context, prepareCodexInput };
		},
	};
}
