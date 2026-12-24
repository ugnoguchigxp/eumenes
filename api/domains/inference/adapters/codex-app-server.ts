import { createHash } from "node:crypto";
import { getLogger } from "../../../infrastructure/logger";
import { measureStage } from "../../../infrastructure/performance";
import { checkImageRequest } from "../service/cloud-images";
import {
	frameCodexMessages,
	type CodexMessageContext,
} from "./codex-message-frames";
import { readCodexModels } from "./codex-models";
import { disabledFeatures } from "./codex-sdk";
import type { CodexThreads, ThreadReply } from "./codex-threads";
import type { CodexRpc } from "./codex-transport";
import {
	codexTotals,
	codexUsage,
	codexUsageLogFields,
	type CodexTotals,
	type CodexUsage,
} from "./codex-usage";
import { imageDataUrl } from "../../../infrastructure/chat-image-parts";

/** The longest a cancelled turn may take to end before its thread is given up. */
const INTERRUPT_MS = 2000;
const log = getLogger("inference");

type CodexInput = {
	/** Hashes of the messages past the instructions, in order. */
	messages: readonly string[];
	/** The text and images that send the messages from `from` on (0: all of them, in the full format). */
	input(from: number): {
		prompt: string;
		additionalContext?: CodexMessageContext;
		images: import("../../../infrastructure/chat-image-parts").MessageImage[];
	};
	onSend?: (
		mode: "new" | "append" | "reset",
		from: number,
		input: ReturnType<CodexInput["input"]>,
	) => void;
};

/** One conversation turn over `codex app-server` (stdio JSON-RPC), which streams
 * agent message deltas that `codex exec --json` only reports when complete. */
export type CodexTurn = CodexInput & {
	/** Present on every main conversation call. Only paired turns need a stage and conversation ID. */
	dialogue?: {
		frame?: "intake" | "reply";
		stage?: "intake" | "reply";
		intakeRequestId?: string;
		conversationId?: string | null;
	};
	attemptId?: string;
	connectionId?: string;
	requestId?: string;
	model: string;
	instructions: string;
	/** On a full send, the host may rebuild the input for the selected thread. */
	prepareInput?: (threadId: string) => Promise<CodexInput | undefined>;
	outputSchema?: unknown;
	nativeWebSearch?: true;
	/** Absent: the model's own default. */
	reasoningEffort?: string;
	signal: AbortSignal;
	/** Describes the response the host will use, before another call can take this thread. */
	completedReply?: (text: string) => ThreadReply | undefined;
	/** The current agent message so far (cumulative), on every delta. */
	onMessage?: (text: string) => void;
	onUsage?: (usage: CodexUsage) => void;
};
export type CodexTurnResult = CodexUsage & {
	prepareDirectReply?: () => void;
	text: string;
	inputTokens: number | null;
	outputTokens: number | null;
	contextWindow?: number;
};

/** Thread-level tools also affect the input prefix and cannot be changed by a revert. */
function threadIdentity(turn: CodexTurn, config: Record<string, unknown>) {
	return createHash("sha256")
		.update(
			JSON.stringify([
				turn.model,
				turn.instructions,
				turn.outputSchema ?? null,
				turn.reasoningEffort,
				// Keep main conversation threads separate even when the tool sets match.
				turn.dialogue !== undefined,
				config,
			]),
		)
		.digest("hex");
}

function firstOutputTimer(
	turn: CodexTurn,
	mode: string,
	startup: { sdkProcessMs: number; sdkThreadMs: number },
	acquired: number,
	imageSetupMs: number,
) {
	let sentAt: number | undefined;
	let acknowledgedAt: number | undefined;
	return {
		sent() {
			sentAt = performance.now();
		},
		acknowledged() {
			acknowledgedAt = performance.now();
		},
		// Ack is part of the wait for the first output, not an additional wait.
		observe() {
			if (sentAt === undefined) return;
			const timing = {
				attemptId: turn.attemptId,
				connectionId: turn.connectionId,
				mode,
				...startup,
				sdkInputMs: Math.round(imageSetupMs + sentAt - acquired),
				...(acknowledgedAt !== undefined && {
					sdkAckMs: Math.round(acknowledgedAt - sentAt),
				}),
				durationMs: Math.round(performance.now() - sentAt),
			};
			sentAt = undefined;
			if (turn.dialogue?.stage === "reply")
				log.info("inference.codex_first_output", timing);
			else log.debug("inference.codex_first_output", timing);
		},
	};
}

export async function runCodexTurn(
	deps: {
		rpc: CodexRpc;
		threads: CodexThreads;
		cwd: string;
		startedAt?: number;
	},
	turn: CodexTurn,
	fail: (reason: string) => Error,
): Promise<CodexTurnResult> {
	const { rpc } = deps;
	const connected = performance.now();
	turn.signal.throwIfAborted();
	if (turn.input(0).images.length) {
		const model = (await readCodexModels((m, p) => rpc.request(m, p))).find(
			(m) => m.id === turn.model,
		);
		if (!model?.inputModalities) throw new Error("image_capability_unknown");
		if (!model.inputModalities.includes("image"))
			throw new Error("image_not_supported");
		turn.signal.throwIfAborted();
	}
	const config = {
		features: { ...disabledFeatures, shell_snapshot: false },
		...(turn.nativeWebSearch
			? {}
			: { tools: { experimental_request_user_input: { enabled: false } } }),
	};
	const acquiring = performance.now();
	const lease = await deps.threads.acquire({
		rpc,
		identity: threadIdentity(turn, config),
		dialogue:
			turn.dialogue?.stage &&
			turn.dialogue.conversationId &&
			turn.connectionId &&
			turn.requestId
				? {
						stage: turn.dialogue.stage,
						scope: JSON.stringify([
							turn.connectionId,
							turn.dialogue.conversationId,
							turn.model,
							turn.reasoningEffort,
						]),
						// A pre-accept intake has its own receipt. Only warm-up uses its ID.
						requestId: turn.dialogue.intakeRequestId ?? turn.requestId,
					}
				: undefined,
		messages: turn.messages,
		requestId: turn.requestId,
		start: {
			model: turn.model,
			cwd: deps.cwd,
			approvalPolicy: "never",
			sandbox: "read-only",
			// The CLI sends baseInstructions again on each generate=false prewarm.
			// Its developerInstructions become the same first developer item on generation.
			...(turn.dialogue?.stage && !turn.nativeWebSearch
				? { baseInstructions: "", developerInstructions: turn.instructions }
				: { baseInstructions: turn.instructions }),
			ephemeral: false,
			config,
		},
		attemptId: turn.attemptId,
		connectionId: turn.connectionId,
	});
	const { threadId } = lease;
	const acquired = performance.now();
	const fields = {
		...(turn.attemptId ? { attemptId: turn.attemptId } : {}),
		...(turn.connectionId ? { connectionId: turn.connectionId } : {}),
	};
	let input: ReturnType<CodexTurn["input"]>;
	let outgoing: CodexInput = turn;
	try {
		// A call cancelled while its thread was being prepared starts no turn.
		turn.signal.throwIfAborted();
		if (lease.sendFrom === 0 && turn.prepareInput)
			outgoing = (await turn.prepareInput(threadId)) ?? turn;
		turn.signal.throwIfAborted();
		input = outgoing.input(lease.sendFrom);
		if (lease.sendFrom === 0 && turn.dialogue?.frame)
			input = {
				...input,
				...frameCodexMessages(input.prompt, turn.dialogue.frame),
			};
	} catch (error) {
		lease.untouched();
		throw error;
	}
	const done = Promise.withResolvers<CodexTurnResult>();
	const finish = (error: Error | null, value?: CodexTurnResult) =>
		error ? done.reject(error) : done.resolve(value!);
	done.promise.catch(() => {});
	const ended = Promise.withResolvers<void>();
	let turnId: string | undefined;
	let messageId: string | undefined;
	let message = "";
	const output = firstOutputTimer(
		turn,
		lease.mode,
		{
			sdkProcessMs: Math.round(connected - (deps.startedAt ?? connected)),
			sdkThreadMs: Math.round(acquired - acquiring),
		},
		acquired,
		acquiring - connected,
	);
	let final = "";
	let searched = false;
	let usage: CodexUsage | null = null;
	let totals: CodexTotals | null = null;
	let usageModel: string | null = turn.model;
	let contextWindow: number | undefined;
	lease.listen({
		fail: (error) => finish(error),
		notify(method, params) {
			if (params.turnId !== undefined && turnId && params.turnId !== turnId)
				return;
			if (
				method === "item/started" &&
				(params.item as { type?: string })?.type === "userMessage" &&
				turnId &&
				params.turnId === turnId &&
				!turn.signal.aborted
			)
				lease.inputStarted();
			if (
				(input.images.length || turn.dialogue?.frame) &&
				(method === "thread/compacted" ||
					((method === "item/started" || method === "item/completed") &&
						(params.item as { type?: string })?.type === "contextCompaction"))
			) {
				finish(
					new Error(
						input.images.length
							? "image_context_compacted"
							: "context_window_exceeded",
					),
				);
			} else if (method === "item/agentMessage/delta") {
				if (params.itemId !== messageId) {
					messageId = params.itemId as string;
					message = "";
				}
				message += String(params.delta ?? "");
				if (message.length) output.observe();
				turn.onMessage?.(message);
			} else if (method === "item/completed") {
				const item = params.item as { type?: string; text?: unknown };
				if (item?.type === "agentMessage" && typeof item.text === "string") {
					final = item.text;
					if (final.length) output.observe();
				}
				if (item?.type === "webSearch" && turnId && params.turnId === turnId)
					searched = true;
			} else if (method === "thread/tokenUsage/updated") {
				if (!turnId || params.turnId !== turnId) return;
				const size = codexUsageLogFields(params.tokenUsage);
				contextWindow = size.modelContextWindow ?? contextWindow;
				const next = codexUsage(params.tokenUsage, usageModel, lease.baseline);
				if (
					next &&
					(!usage ||
						(next.inputTokens! >= usage.inputTokens! &&
							next.outputTokens! >= usage.outputTokens!))
				) {
					// Rate-limit notifications can repeat the same cumulative usage.
					if (
						(next.inputTokens ?? 0) > (usage?.inputTokens ?? 0) ||
						(next.outputTokens ?? 0) > (usage?.outputTokens ?? 0)
					)
						log.debug("inference.codex_usage_updated", {
							...fields,
							mode: lease.mode,
							promptTokens: next.inputTokens ?? undefined,
							cachedTokens: next.cacheReadTokens ?? undefined,
							completionTokens: next.outputTokens ?? undefined,
							...size,
						});
					usage = next;
					totals = codexTotals(params.tokenUsage);
					turn.onUsage?.(next);
				}
			} else if (method === "model/rerouted") {
				if (!turnId || params.turnId !== turnId) return;
				if (input.images.length) {
					finish(new Error("image_model_changed"));
					return;
				}
				// Counters of one turn cannot be split between the old and new models.
				usageModel = null;
				if (usage) {
					usage = { ...usage, usageModel: null };
					turn.onUsage?.(usage);
				}
			} else if (method === "turn/completed") {
				const t = params.turn as { id?: string; status?: string };
				if (turnId && t?.id !== turnId) return;
				ended.resolve();
				if (t?.status === "completed" && turn.nativeWebSearch && !searched)
					finish(fail("web_search_missing"));
				else if (t?.status === "completed")
					finish(null, {
						text: final,
						inputTokens: usage?.inputTokens ?? null,
						outputTokens: usage?.outputTokens ?? null,
						cacheReadTokens: usage?.cacheReadTokens ?? null,
						cacheCreationTokens: usage?.cacheCreationTokens ?? null,
						reasoningTokens: usage?.reasoningTokens ?? null,
						usageModel,
						...(usageModel && contextWindow ? { contextWindow } : {}),
					});
				else finish(fail("codex_turn_failed"));
			}
		},
	});
	const params = {
		threadId,
		...(input.additionalContext
			? { additionalContext: input.additionalContext }
			: {}),
		input: [
			{ type: "text", text: input.prompt, text_elements: [] },
			...input.images.map((image) => ({
				type: "image",
				url: imageDataUrl(image),
			})),
		],
		...(turn.outputSchema ? { outputSchema: turn.outputSchema } : {}),
		effort: turn.reasoningEffort,
	};
	const aborted = Promise.withResolvers<never>();
	aborted.promise.catch(() => {});
	const abort = () => aborted.reject(turn.signal.reason ?? fail("cancelled"));
	turn.signal.addEventListener("abort", abort, { once: true });
	let started: Promise<unknown> | undefined;
	try {
		if (input.images.length)
			checkImageRequest({
				model: turn.model,
				instructions: turn.instructions,
				...params,
			});
		lease.channel.beginTurn(Buffer.byteLength(JSON.stringify(params)));
		if (!turn.signal.aborted)
			outgoing.onSend?.(lease.mode, lease.sendFrom, input);
		output.sent();
		const startResponse = rpc.request("turn/start", params, (result) => {
			output.acknowledged();
			turnId = (result as { turn?: { id?: string } })?.turn?.id;
			if (turnId) lease.turnStarted(turnId);
		});
		started = startResponse;
		startResponse.catch(() => {});
		turn.signal.throwIfAborted();
		await measureStage(
			"inference",
			"codex_turn_start",
			() => Promise.race([startResponse, done.promise, aborted.promise]),
			fields,
		);
		const result = await measureStage(
			"inference",
			"codex_turn_completion",
			() => Promise.race([done.promise, aborted.promise]),
			fields,
		);
		const prepareDirectReply = lease.done(
			totals,
			turn.completedReply?.(result.text),
			outgoing.messages,
		);
		return prepareDirectReply ? { ...result, prepareDirectReply } : result;
	} catch (error) {
		if (turn.signal.aborted && (await interrupt())) lease.interrupted();
		else void lease.discard();
		throw error;
	} finally {
		turn.signal.removeEventListener("abort", abort);
	}

	/** Asks the turn to stop and waits for its end; false when it does not end in time (or can not be asked). */
	async function interrupt() {
		const limit = new Promise<false>((resolve) =>
			setTimeout(resolve, INTERRUPT_MS, false).unref?.(),
		);
		const stop = (async () => {
			if (!turnId) await started?.catch(() => {});
			if (!turnId) return false;
			await rpc.request("turn/interrupt", { threadId, turnId });
			await ended.promise;
			return true;
		})().catch(() => false);
		return Promise.race([stop, limit]);
	}
}
