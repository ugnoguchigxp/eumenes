import type { Database } from "bun:sqlite";
import { z } from "zod";
import {
	REFERENCE_WINDOW_TOKENS,
	estimateTextTokens,
	headWithin,
	planWindow,
} from "../../../infrastructure/context-budget";
import { getLogger } from "../../../infrastructure/logger";
import { systemContext } from "../../../infrastructure/system-context";
import type {
	ConversationCut,
	ConversationSummary,
	Utterance,
} from "../../conversation";
import type { Receipt } from "../../inference";
import type { HandlerDefinition } from "../../queue";
import type { DialogueDeps } from "./context";
import {
	conversationSystem,
	keepNewestCut,
	pendingMessageIdsInTransaction,
	tokensOf,
	workingLimits,
	type WorkingLimits,
} from "./conversation-input";
import { dataText } from "./input-text";
import { excludedOnlyIn } from "./memory-refs";
import {
	summaryMaterial,
	summaryRefsValid,
	shortSummaryTime,
	summaryRange,
	userCountOf,
	utteranceTokens,
} from "./summary-format";
import { toolHistory } from "./tool-exchange";
import { collapseClosedScreenUtterances } from "./run-screen";

const log = getLogger("dialogue");

/** Background queue job kind for pre-computing compacted conversation summaries (`## Summary`). */
export const COMPACT_SUMMARY_KIND = "dialogue.compact_summary";

const COMPACT_TIMEOUT_MS = 45_000;
const MAX_BATCH_TOKENS = 16_384;

const compactPayloadSchema = z.object({
	conversationId: z.string(),
	baseCutRevision: z.number().int(),
	// Optional for jobs queued before cut-seq scoping; required on new jobs so repeated compactions never collide.
	baseCutSeq: z.number().int().nonnegative().optional(),
	throughSeq: z.number().int().positive().optional(),
	// Jobs queued before the foreground budget was captured have no budget.
	budget: z
		.object({
			lowTokens: z.number().int().nonnegative(),
			lowUtterances: z.number().int().positive().optional(),
			summaryMaxTokens: z.number().int().positive(),
			window: z.number().int().positive().optional(),
		})
		.optional(),
});
type CompactPayload = z.infer<typeof compactPayloadSchema>;

type CompactPrepared = {
	conversationId: string;
	baseCutRevision: number;
	baseCutSeq: number;
	coveredFromSeq: number;
	coveredThroughSeq: number;
	sourceRefs: string[];
	coveredSeqs: number[];
	throughSeq: number;
	previousStagedId: string | null;
	requestId: string;
	maxTokens: number;
	prompt: string;
};

function formatCompactionPrompt(
	existing: ConversationSummary | null,
	dropped: readonly Utterance[],
	maxTokens: number,
	batchLimit: number,
): string {
	const parts: string[] = [
		`上限: 約${maxTokens}トークン以内。先頭行に「${summaryRange(existing, dropped)}（圧縮済み履歴の要約。詳細は read_history で確認可）」を置く。`,
	];
	if (existing?.text) {
		parts.push(`### 既存要約\n${dataText(existing.text)}`);
	}
	const transcript: string[] = [];
	for (const u of dropped) {
		const who = u.speaker === "user" ? "利用者" : "Eumenes";
		const record = toolHistory(u);
		transcript.push(
			[
				`[${shortSummaryTime(u.at)}${u.messageId ? ` id=${u.messageId}` : ""}] ${who}: ${dataText(u.text)}`,
				record ? dataText(record) : "",
			]
				.filter(Boolean)
				.join("\n"),
		);
	}
	parts.push(
		`### 今回圧縮する会話・ツール記録\n${headWithin(transcript.join("\n"), batchLimit).text}`,
	);
	return parts.join("\n\n");
}

function nextMaterial(
	deps: DialogueDeps,
	tx: Database,
	conversationId: string,
	current: ConversationSummary | null,
	candidates: readonly Utterance[],
	throughSeq: number,
	batchLimit: number,
) {
	let from = 0;
	while (from < candidates.length) {
		let used = 0;
		let end = from;
		for (; end < candidates.length; end++) {
			used += utteranceTokens(candidates[end]!) + 40;
			if (end > from && used > batchLimit) break;
		}
		const material = summaryMaterial(
			deps,
			tx,
			conversationId,
			current,
			candidates.slice(from, end),
		);
		if (material.dropped.length)
			return {
				...material,
				end: end === candidates.length ? throughSeq : candidates[end]!.seq - 1,
			};
		from = end;
	}
	return null;
}

function limitsForConversation(
	deps: DialogueDeps,
	tx: Database,
	conversationId: string,
): WorkingLimits {
	const system = conversationSystem(deps, tx, conversationId);
	const capacity = deps.larm.savedLlmContextWindow?.() ?? null;
	const plan = planWindow({
		window: capacity ?? REFERENCE_WINDOW_TOKENS,
		fixed: estimateTextTokens(system),
	});
	return workingLimits(plan, capacity !== null);
}

function enqueueBatch(
	deps: DialogueDeps,
	tx: Database,
	conversationId: string,
	cut: ConversationCut,
	throughSeq: number,
	afterSeq: number,
	budget: CompactPayload["budget"],
): boolean {
	if (throughSeq <= afterSeq) return false;
	try {
		const { fresh } = deps.queue.enqueueInTransaction(tx, {
			scope: "dialogue",
			kind: COMPACT_SUMMARY_KIND,
			dedupeKey: `compact:${conversationId}:${cut.revision}:${cut.seq}:${afterSeq}`,
			payload: {
				conversationId,
				baseCutRevision: cut.revision,
				baseCutSeq: cut.seq,
				throughSeq,
				budget,
			},
			subjectRef: `background:compact:${conversationId}:${cut.revision}:${cut.seq}`,
			lane: "background",
			resourceKey: "inference.llm",
			maxAttempts: 1,
			concurrencyKey: `compact:${conversationId}`,
		});
		return fresh;
	} catch (error) {
		// A prior turn already queued this boundary, or foreground work needs the queue capacity.
		if (
			error instanceof Error &&
			["request_conflict", "queue_full"].includes(error.message)
		)
			return false;
		throw error;
	}
}

function completedUtterances(
	deps: DialogueDeps,
	tx: Database,
	conversationId: string,
	seq: number,
) {
	const pending = pendingMessageIdsInTransaction(deps, tx, conversationId);
	const raw = deps.conversation.input.utterancesAfterInTransaction(
		tx,
		conversationId,
		seq,
	);
	const withheld = excludedOnlyIn(
		deps,
		tx,
		raw.flatMap((u) => (u.messageId ? [u.messageId] : [])),
	);
	return collapseClosedScreenUtterances(
		raw.filter(
			(u) =>
				!(
					u.messageId &&
					(withheld.has(u.messageId) ||
						(u.speaker === "user" && pending.has(u.messageId)))
				),
		),
		deps.screens?.current(conversationId),
	);
}

/** Start or extend one background summary for the prefix targeted by the low-water mark. */
export function maybeEnqueueCompactionInTransaction(
	deps: DialogueDeps,
	tx: Database,
	conversationId: string,
	limits: WorkingLimits,
): boolean {
	if (!deps.larm.captureInTransaction || !deps.larm.executeRequest)
		return false;
	const store = deps.conversation.input;
	const cut = store.cutInTransaction(tx, conversationId);
	if (!cut || cut.due) return false;
	const staged = store.stagedSummaryInTransaction(
		tx,
		conversationId,
		cut.revision,
	);
	if (!limits.window && staged && staged.coveredThroughSeq > cut.seq)
		return false;
	const shown = completedUtterances(deps, tx, conversationId, cut.seq);
	if (
		(limits.softUsers === undefined ||
			userCountOf(shown) <= limits.softUsers) &&
		tokensOf(shown) <= limits.softTokens
	)
		return false;
	return enqueueBatch(
		deps,
		tx,
		conversationId,
		cut,
		keepNewestCut(shown, cut.seq, limits),
		Math.max(cut.seq, staged?.coveredThroughSeq ?? 0),
		{
			lowTokens: limits.lowTokens,
			lowUtterances: limits.lowUtterances,
			summaryMaxTokens: limits.summaryMaxTokens,
			window: limits.window,
		},
	);
}

/** Background queue handler that generates and stages compacted `## Summary` rows with strict TOCTOU checks. */
export function createCompactionSummaryHandler(
	deps: DialogueDeps,
): HandlerDefinition<CompactPayload, CompactPrepared, Receipt> {
	function cancelRequest(tx: Database, jobId: string, requestId?: string) {
		const id =
			requestId ??
			deps.larm.requestFor?.(tx, `background:compact:${jobId}`, "llm");
		if (id) deps.larm.cancelRequestsInTransaction?.(tx, [id]);
	}

	return {
		kind: COMPACT_SUMMARY_KIND,
		payloadVersions: [1],
		schema: compactPayloadSchema,
		recovery: "interrupt",
		resourceKey: "inference.llm",
		prepareInTransaction(tx, claim) {
			const { conversationId, baseCutRevision, baseCutSeq } = claim.payload;
			if (!deps.larm.captureInTransaction || !deps.larm.executeRequest)
				return { status: "stale", reason: "inference_unavailable" };
			const store = deps.conversation.input;
			const cut = store.cutInTransaction(tx, conversationId);
			if (
				!cut ||
				cut.revision !== baseCutRevision ||
				(baseCutSeq !== undefined && cut.seq !== baseCutSeq) ||
				cut.due
			)
				return { status: "stale", reason: "cut_changed" };
			const staged = store.stagedSummaryInTransaction?.(
				tx,
				conversationId,
				cut.revision,
			);
			const shown = completedUtterances(deps, tx, conversationId, cut.seq);
			const limits =
				claim.payload.budget ?? limitsForConversation(deps, tx, conversationId);
			const throughSeq =
				claim.payload.throughSeq ?? keepNewestCut(shown, cut.seq, limits);
			const validStaged =
				staged &&
				staged.coveredThroughSeq > cut.seq &&
				summaryRefsValid(deps, tx, conversationId, staged.sourceRefs)
					? staged
					: null;
			const existing =
				validStaged ?? store.activeSummaryInTransaction(tx, conversationId);
			const current =
				existing &&
				summaryRefsValid(deps, tx, conversationId, existing.sourceRefs)
					? existing
					: null;
			const afterSeq = validStaged?.coveredThroughSeq ?? cut.seq;
			const batchLimit = Math.min(
				MAX_BATCH_TOKENS,
				Math.floor((limits.window ?? 32_768) / 3),
			);
			const batch = nextMaterial(
				deps,
				tx,
				conversationId,
				current,
				shown.filter((u) => u.seq > afterSeq && u.seq <= throughSeq),
				throughSeq,
				batchLimit,
			);
			if (!batch) return { status: "stale", reason: "nothing_to_compact" };
			if (!summaryRefsValid(deps, tx, conversationId, batch.sourceRefs))
				return { status: "stale", reason: "sources_forgotten" };
			const requestId = deps.larm.captureInTransaction(
				tx,
				`background:compact:${claim.jobId}`,
				"llm",
				Date.parse(deps.clock()) + COMPACT_TIMEOUT_MS,
			);
			return {
				status: "ready",
				input: {
					conversationId,
					baseCutRevision,
					baseCutSeq: cut.seq,
					coveredFromSeq: current?.coveredFromSeq ?? batch.dropped[0]!.seq,
					coveredThroughSeq: batch.end,
					coveredSeqs: batch.dropped.map((u) => u.seq),
					throughSeq,
					previousStagedId: staged?.id ?? null,
					sourceRefs: batch.sourceRefs,
					requestId,
					maxTokens: limits.summaryMaxTokens,
					prompt: formatCompactionPrompt(
						current,
						batch.dropped,
						limits.summaryMaxTokens,
						batchLimit,
					),
				},
			};
		},
		async execute(input, { signal }) {
			const system = systemContext(
				"dialogue.contexts.system.compact-summary",
				{},
			);
			const messageIds = input.sourceRefs.filter((ref) => !ref.includes(":"));
			const itemIds = input.sourceRefs
				.filter((ref) => ref.startsWith("memory:"))
				.map((ref) => ref.slice("memory:".length));
			const receipt = await deps.larm.executeRequest!(
				input.requestId,
				[
					{ role: "system", content: system },
					{ role: "user", content: input.prompt },
				],
				AbortSignal.any([signal, AbortSignal.timeout(COMPACT_TIMEOUT_MS)]),
				undefined,
				{
					sessionRole: "auxiliary",
					yields: true,
					outputLimit: input.maxTokens + 300,
					...(messageIds.length || itemIds.length
						? { refs: { messageIds, itemIds } }
						: {}),
				},
			);
			if (typeof receipt.value !== "string" || !receipt.value.trim())
				throw new Error("compact_summary_empty");
			return receipt;
		},
		settleInTransaction(tx, claim, input, outcome) {
			if (outcome.type !== "success" || !input) {
				cancelRequest(tx, claim.jobId, input?.requestId);
				if (outcome.type === "failed")
					log.warn("dialogue.compact_summary_failed", {
						reason: outcome.errorCode,
					});
				return "applied";
			}
			const store = deps.conversation.input;
			const cut = store.cutInTransaction(tx, input.conversationId);
			const reject = () => {
				cancelRequest(tx, claim.jobId, input.requestId);
				return "stale" as const;
			};
			if (
				!cut ||
				cut.revision !== input.baseCutRevision ||
				cut.seq !== input.baseCutSeq ||
				cut.due ||
				(store.stagedSummaryInTransaction(
					tx,
					input.conversationId,
					cut.revision,
				)?.id ?? null) !== input.previousStagedId ||
				!summaryRefsValid(deps, tx, input.conversationId, input.sourceRefs)
			)
				return reject();
			const standing = collapseClosedScreenUtterances(
				store.utterancesAfterInTransaction(tx, input.conversationId, cut.seq),
				deps.screens?.current(input.conversationId),
			);
			const expected = new Set(input.coveredSeqs);
			const { dropped } = summaryMaterial(
				deps,
				tx,
				input.conversationId,
				null,
				standing.filter((u) => expected.has(u.seq)),
			);
			const receipt = outcome.result;
			if (
				dropped.length !== expected.size ||
				receipt.requestId !== input.requestId ||
				typeof receipt.value !== "string" ||
				!deps.larm.acceptInTransaction?.(tx, receipt)
			)
				return reject();
			const text = headWithin(receipt.value.trim(), input.maxTokens).text;
			store.saveStagedSummaryInTransaction(tx, {
				id: deps.id(),
				conversationId: input.conversationId,
				baseCutRevision: input.baseCutRevision,
				coveredFromSeq: input.coveredFromSeq,
				coveredThroughSeq: input.coveredThroughSeq,
				text,
				sourceRefs: input.sourceRefs,
				tokenEstimate: estimateTextTokens(text),
				kind: "llm",
				at: deps.clock(),
			});
			log.info("dialogue.compact_summary_staged", {
				count: input.sourceRefs.length,
				promptTokens: estimateTextTokens(text),
			});
			enqueueBatch(
				deps,
				tx,
				input.conversationId,
				cut,
				input.throughSeq,
				input.coveredThroughSeq,
				claim.payload.budget,
			);
			return "applied";
		},
		cancelInTransaction(tx, job) {
			cancelRequest(tx, job.jobId);
		},
	};
}
