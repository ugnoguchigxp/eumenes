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
import { StaleAnswerInput } from "../../inference";
import type { AgentMessage, Run } from "../contracts";
import { byId } from "../repository";
import { answerSessionContext } from "./answer-input";
import {
	conversationPrefixFrom,
	placeCutInTransaction,
	type ConversationPrefix,
} from "./conversation-input";
import type { DialogueDeps } from "./context";
import {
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

export type FitHistory = (
	messages: AgentMessage[],
	tools: NativeTool[] | undefined,
	signal: AbortSignal,
	inputRevision: number,
) => Promise<{
	messages: AgentMessage[];
	context: ReturnType<typeof answerSessionContext>;
}>;

/** Compaction can replace the admitted history without resending any tool or touching this turn's input. */
export function createAnswerBudget(
	deps: DialogueDeps,
	run: Run,
	input: Parameters<typeof conversationPrefixFrom>[3],
	initial: ConversationPrefix,
	limits: WorkingLimits,
	plan: WindowPlan,
	options: { requestId?: string; onCut: () => void },
): { history: WorkingLimits; fit?: FitHistory } {
	if (!limits.window) return { history: limits };
	const history = { ...limits };
	const originalHistory = initial.messages.slice(1);
	const tailFrom = initial.messages.length;
	let prefix = initial;
	let context = answerSessionContext(initial);
	let historicalMessages = originalHistory;
	let historicalSize = estimate(historicalMessages);
	let historicalTokens = tokensOf(initial.recent);
	const usePrefix = (next: ConversationPrefix) => {
		prefix = next;
		context = answerSessionContext(next);
		historicalMessages = next.messages.slice(1);
		historicalSize = estimate(historicalMessages);
		historicalTokens = tokensOf(next.recent);
	};

	async function compact(signal: AbortSignal) {
		return deps.store.write((tx) => {
			signal.throwIfAborted();
			const current = byId(tx, run.id);
			const cut = deps.conversation.input.cutInTransaction(
				tx,
				run.conversationId,
			);
			if (
				current?.status !== "running" ||
				current.revision !== run.revision ||
				cut?.revision !== prefix.cut?.revision ||
				cut?.seq !== prefix.cut?.seq
			)
				throw new StaleAnswerInput();
			const placed = placeCutInTransaction(deps, tx, run.conversationId, {
				...input,
				nowMs: Date.parse(deps.clock()),
				limits: history,
				shown: prefix.recent,
				freezeMemory: true,
			});
			if (placed.cut.seq === cut?.seq) return null;
			return conversationPrefixFrom(deps, tx, run.conversationId, {
				...input,
				assignRefs: false,
				utterances: prefix.recent,
			});
		});
	}

	return {
		history,
		async fit(messages, tools, signal, inputRevision) {
			const { reported, refreshed } = deps.store.readSnapshot((tx) => {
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
				(tools?.length ? estimateJsonTokens(tools) : 0);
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
				if (prefix !== initial) throw new StaleAnswerInput();
				if (estimate(messages) + fixed > bound.hardTokens)
					throw new Error("context_window_exceeded");
				return { messages, context: answerSessionContext(initial) };
			}
			const tail = messages.slice(tailFrom);
			const currentSize = estimate([system, ...tail]) + fixed;
			const assemble = () => [system, ...historicalMessages, ...tail];
			let outgoing = prefix === initial ? messages : assemble();
			let size = historicalSize + currentSize;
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
			if (size > bound.hardTokens && prefix.recent.length) {
				const next = await compact(signal);
				if (next) {
					const before = size;
					usePrefix(next);
					outgoing = assemble();
					size = historicalSize + currentSize;
					reviseBudget();
					options.onCut();
					log.info("dialogue.input_cut", {
						reason: "over_limit",
						runId: run.id,
						count: before,
						promptTokens: size,
						limit: bound.hardTokens,
					});
				}
			}
			if (size > window - plan.output)
				throw new Error("context_window_exceeded");
			return { messages: outgoing, context };
		},
	};
}
