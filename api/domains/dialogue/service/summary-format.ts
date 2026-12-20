import type { Database } from "bun:sqlite";
import {
	estimateTextTokens,
	headWithin,
	TOKEN_ESTIMATE,
	type WindowPlan,
} from "../../../infrastructure/context-budget";
import { jstDisplay } from "../../../infrastructure/jst-time";
import type {
	ConversationCut,
	ConversationSummary,
	Utterance,
} from "../../conversation";
import type { DialogueDeps } from "./context";
import { lineText } from "./input-text";
import { inheritedHistorySources } from "./history-sources";
import { excludedOnlyIn } from "./memory-refs";
import {
	collapseClosedScreenUtterances,
	type CollapsedUtterance,
} from "./run-screen";
import { replayableCalls, toolHistory } from "./tool-exchange";

const MECHANICAL_MAX_TOKENS = 400;
const TOOL_RECORD_FRAMING = estimateTextTokens("[道具の記録]\n");

/** Default legacy cut bounds when no window-derived `WorkingLimits` are passed. */
export const RECENT = {
	hardCount: 20,
	hardTokens: 4000,
	keep: 4,
} as const;

/** The bounds of the working conversation between two cuts (`workingLimits`). */
export type WorkingLimits = {
	hardTokens: number;
	hardUsers?: number;
	softTokens: number;
	softUsers?: number;
	lowTokens: number;
	lowUtterances?: number;
	summaryMaxTokens: number;
	/** Known effective model capacity. Its thresholds start out as whole-input budgets. */
	window?: number;
};

/** An unknown connection uses the small history budget until its capacity is available. */
export function workingLimits(plan: WindowPlan, known = true): WorkingLimits {
	if (!known)
		return {
			hardTokens: 900,
			hardUsers: 5,
			softTokens: 600,
			softUsers: 3,
			lowTokens: 400,
			lowUtterances: 4,
			summaryMaxTokens: 150,
		};
	const hardTokens = Math.max(0, plan.planned - plan.output);
	return {
		window: plan.window,
		hardTokens,
		softTokens: Math.floor(hardTokens * 0.8),
		lowTokens: Math.floor(hardTokens * 0.5),
		summaryMaxTokens: Math.min(
			4096,
			Math.max(150, Math.floor(plan.room * 0.08)),
		),
	};
}

/** The part of each input threshold available for the history after the rest of the request is counted. */
export function historyLimits(
	limits: WorkingLimits,
	otherTokens: number,
): WorkingLimits {
	if (!limits.window) return limits;
	return {
		...limits,
		hardTokens: Math.max(0, limits.hardTokens - otherTokens),
		softTokens: Math.max(0, limits.softTokens - otherTokens),
		lowTokens: Math.max(0, limits.lowTokens - otherTokens),
	};
}

/** Per-utterance sizing includes the exact normalized tool record and the estimated message framing. */
export function utteranceTokens(u: Utterance): number {
	const words = u.estimatedTokens?.text ?? estimateTextTokens(u.text);
	const tools = !u.toolCalls.length
		? 0
		: u.estimatedTokens
			? u.estimatedTokens.tools + TOOL_RECORD_FRAMING
			: estimateTextTokens(toolHistory(u));
	return words + tools + TOKEN_ESTIMATE.messageOverheadTokens + 2;
}

export const tokensOf = (utterances: readonly Utterance[]) =>
	utterances.reduce((sum, u) => sum + utteranceTokens(u), 0);

export const userCountOf = (utterances: readonly Utterance[]) =>
	utterances.reduce((sum, u) => sum + (u.speaker === "user" ? 1 : 0), 0);

export function overHardLimit(
	utterances: readonly Utterance[],
	limits?: WorkingLimits,
): boolean {
	return limits
		? (limits.hardUsers !== undefined &&
				userCountOf(utterances) > limits.hardUsers) ||
				tokensOf(utterances) > limits.hardTokens
		: utterances.length > RECENT.hardCount ||
				tokensOf(utterances) > RECENT.hardTokens;
}

export function exchangeStarts(shown: readonly Utterance[]): number[] {
	let sawUser = false;
	return shown.flatMap((u, i) => {
		if (u.speaker !== "user") return sawUser ? [] : [i];
		sawUser = true;
		return shown[i - 1]?.speaker === "user" ? [] : [i];
	});
}

/** The retained suffix begins at an exchange boundary and keeps the newest exchange, including an unanswered input. */
export function keepNewestCut(
	shown: readonly Utterance[],
	fallback: number,
	limits?: Pick<WorkingLimits, "lowUtterances" | "lowTokens">,
): number {
	if (limits && limits.lowUtterances === undefined) {
		const starts = exchangeStarts(shown);
		let used = 0;
		let from = starts.pop() ?? 0;
		used += tokensOf(shown.slice(from));
		for (let i = starts.length - 1; i >= 0; i--) {
			const start = starts[i]!;
			used += tokensOf(shown.slice(start, from));
			if (used > limits.lowTokens) break;
			from = start;
		}
		return from > 0 ? shown[from]!.seq - 1 : fallback;
	}
	const maxCount = limits?.lowUtterances ?? RECENT.keep;
	let at = Math.max(0, shown.length - maxCount);
	if (limits) {
		let used = 0;
		let chosen = shown.length;
		for (let i = shown.length - 1; i >= at; i--) {
			const cost = utteranceTokens(shown[i]!);
			if (chosen < shown.length && used + cost > limits.lowTokens) break;
			used += cost;
			chosen = i;
		}
		at = chosen;
	}
	while (at > 0 && shown[at]!.speaker !== "user") at--;
	return at > 0 ? shown[at]!.seq - 1 : fallback;
}

export const shortSummaryTime = (iso: string) =>
	jstDisplay(Date.parse(iso)).slice(5, 16);

/**
 * The span a summary covers, as its first line shows it: from the first words ever compacted (the start the summary
 * it replaces names) to the newest ones dropped now. A summary is cumulative, so its span starts where the
 * conversation's compacted part does: a read of that span reaches the conversation's beginning.
 */
export function summaryRange(
	existing: ConversationSummary | null,
	dropped: readonly Utterance[],
): string {
	const start =
		/^対象範囲: (\d{2}-\d{2} \d{2}:\d{2})〜/u.exec(existing?.text ?? "")?.[1] ??
		shortSummaryTime(dropped[0]!.at);
	return `対象範囲: ${start}〜${shortSummaryTime(dropped.at(-1)!.at)}`;
}

function summarizeToolCallLine(call: Utterance["toolCalls"][number]): string {
	const args = lineText(call.arguments).slice(0, 100);
	const res = lineText(call.result).slice(0, 120);
	return `${call.name}(${args}) -> ${res}`;
}

/** Keep the end of the exchange intact when earlier entries use up the allowance. */
function recentLines(lines: string[], count: number, budget: number) {
	const recent = lines.slice(-count);
	while (recent.length > 1 && estimateTextTokens(recent.join("\n")) > budget)
		recent.shift();
	return headWithin(recent.join("\n"), budget).text;
}

/**
 * Deterministic 0ms fallback summary used when Hard threshold is reached before a background LLM summary is ready
 * (or when the staged summary was invalidated or still leaves the working area over Hard limit).
 */
export function buildMechanicalSummary(
	existing: ConversationSummary | null,
	dropped: readonly Utterance[],
	summaryLimit = MECHANICAL_MAX_TOKENS,
): string {
	if (!dropped.length) return existing?.text ?? "";
	const heading = `${summaryRange(existing, dropped)}（圧縮済み履歴の簡易記録。詳細は read_history で確認可）`;
	const toolLines: string[] = [];
	const userLines: string[] = [];
	const replyLines: string[] = [];
	for (const u of dropped) {
		if (u.screenScope) continue;
		if (u.text.trim()) {
			const lines = u.speaker === "user" ? userLines : replyLines;
			const who = u.speaker === "user" ? "利用者" : "Eumenes";
			lines.push(
				`- ${who}(${shortSummaryTime(u.at)}): ${headWithin(lineText(u.text), 60).text}`,
			);
		}
		for (const call of replayableCalls(u)) {
			toolLines.push(
				`- 道具(${shortSummaryTime(u.at)}): ${summarizeToolCallLine(call)}`,
			);
		}
	}
	const previous = existing?.text.replace(/^対象範囲:.*\n?/u, "").trim() ?? "";
	const maxTokens = Math.max(MECHANICAL_MAX_TOKENS, summaryLimit);
	const available = maxTokens - estimateTextTokens(heading) - 8;
	const users = recentLines(userLines, 4, 160);
	const tools = headWithin(toolLines.slice(-4).join("\n"), 125).text;
	// Use spare space for the replies before clipping the latest request's outcome.
	const replyBudget = Math.max(
		65,
		available - estimateTextTokens([previous, users, tools].join("\n")),
	);
	const newNotes = [users, recentLines(replyLines, 3, replyBudget), tools]
		.filter(Boolean)
		.join("\n");
	const previousLimit = Math.max(0, available - estimateTextTokens(newNotes));
	return headWithin(
		[heading, headWithin(previous, previousLimit).text, newNotes]
			.filter(Boolean)
			.join("\n"),
		maxTokens,
	).text;
}

/** Collect text and provenance together. A reply whose manifest was purged or excluded cannot be summarized. */
export function summaryMaterial(
	deps: DialogueDeps,
	tx: Database,
	conversationId: string,
	existing: ConversationSummary | null,
	candidates: readonly CollapsedUtterance[],
) {
	const refs = new Set(existing?.sourceRefs);
	// Active play is transient too. A compaction during a long game must not preserve it past closure.
	const ordinary = candidates.filter((u) => !u.screenScope);
	const withheld = excludedOnlyIn(
		deps,
		tx,
		ordinary.flatMap((u) => (u.messageId ? [u.messageId] : [])),
	);
	const dropped: CollapsedUtterance[] = [];
	for (const u of ordinary) {
		if (!u.messageId || withheld.has(u.messageId)) continue;
		const sources = inheritedHistorySources(
			deps,
			tx,
			conversationId,
			u,
			!!deps.memory || !!deps.agency?.inputForMessageInTransaction,
		);
		if (!sources) continue;
		dropped.push(u);
		refs.add(u.messageId);
		for (const ref of sources) refs.add(ref);
	}
	return {
		dropped: collapseClosedScreenUtterances(
			dropped,
			deps.screens?.current(conversationId),
		),
		sourceRefs: [...refs],
	};
}

export function summaryRefsValid(
	deps: DialogueDeps,
	tx: Database,
	conversationId: string,
	refs: readonly string[],
): boolean {
	if (
		deps.agency?.isCurrentInputInTransaction?.(
			tx,
			{ sources: refs, complete: true },
			conversationId,
		) === false
	)
		return false;
	if (!deps.memory) return true;
	if (deps.memory.referenceInputs.staleInTransaction(tx, refs).length > 0)
		return false;
	const msgRefs = refs.filter((ref) => !ref.includes(":"));
	if (excludedOnlyIn(deps, tx, msgRefs).size > 0) return false;
	const blocked = new Set(
		deps.memory.blockedMessageIdsOfConversationInTransaction(
			tx,
			conversationId,
		),
	);
	return !refs.some((ref) => blocked.has(ref));
}

/**
 * Moves the history boundary with a valid staged summary, filling an uncovered range with the mechanical summary.
 * A session boundary has an exact target. Budget compaction can use an earlier complete exchange boundary.
 */
export function compactHistoryInTransaction(
	deps: DialogueDeps,
	tx: Database,
	conversationId: string,
	existing: ConversationCut,
	shown: readonly Utterance[],
	at: string,
	{ limits, through }: { limits?: WorkingLimits; through?: number },
): number {
	const plan = planHistory(deps, tx, conversationId, existing, shown, at, {
		limits,
		through,
	});
	plan.apply(tx);
	return plan.seq;
}

type SummaryView = Pick<ConversationSummary, "id" | "text" | "sourceRefs">;
/** Planning is read-only. A staged summary can be consumed only by the writer that adopts this boundary. */
export function planHistory(
	deps: DialogueDeps,
	tx: Database,
	conversationId: string,
	existing: ConversationCut,
	shown: readonly Utterance[],
	at: string,
	{ limits, through }: { limits?: WorkingLimits; through?: number },
): { seq: number; summary: SummaryView | null; apply(writer: Database): void } {
	const activate = (
		summary: ConversationSummary,
		seq = summary.coveredThroughSeq,
	) => ({
		seq,
		summary,
		apply: (writer: Database) =>
			store.activateStagedSummaryInTransaction?.(
				writer,
				conversationId,
				summary.id,
				at,
			),
	});
	const store = deps.conversation.input;
	const staged = store.stagedSummaryInTransaction?.(
		tx,
		conversationId,
		existing.revision,
	);
	const targetSeq = through ?? keepNewestCut(shown, existing.seq, limits);
	const validStaged =
		staged &&
		staged.coveredThroughSeq > existing.seq &&
		staged.coveredThroughSeq <= targetSeq &&
		summaryRefsValid(deps, tx, conversationId, staged.sourceRefs)
			? staged
			: null;
	if (validStaged) {
		const boundary = shown.findIndex(
			(u) => u.seq > validStaged.coveredThroughSeq,
		);
		if (
			(through !== undefined && validStaged.coveredThroughSeq === through) ||
			(through === undefined &&
				exchangeStarts(shown).includes(boundary) &&
				!overHardLimit(shown.slice(boundary), limits))
		) {
			return activate(validStaged);
		}
	}
	const candidates = shown.filter(
		(u) =>
			u.seq <= targetSeq &&
			u.seq > (validStaged?.coveredThroughSeq ?? existing.seq),
	);
	if (candidates.length && store.replaceActiveSummaryInTransaction) {
		const current =
			store.activeSummaryInTransaction?.(tx, conversationId) ?? null;
		const validCurrent =
			validStaged ??
			(current && summaryRefsValid(deps, tx, conversationId, current.sourceRefs)
				? current
				: null);
		const { dropped, sourceRefs } = summaryMaterial(
			deps,
			tx,
			conversationId,
			validCurrent,
			candidates,
		);
		if (!dropped.length) {
			if (validStaged) return activate(validStaged, targetSeq);
			return {
				seq: targetSeq,
				summary: validCurrent,
				apply(writer) {
					if (!validCurrent)
						store.clearSummariesInTransaction?.(writer, conversationId);
					else
						store.clearStagedSummariesInTransaction?.(writer, conversationId);
				},
			};
		}
		const text = buildMechanicalSummary(
			validCurrent,
			dropped,
			validCurrent && limits?.window
				? limits.summaryMaxTokens
				: MECHANICAL_MAX_TOKENS,
		);
		if (text && summaryRefsValid(deps, tx, conversationId, sourceRefs)) {
			const summary = {
				id: deps.id(),
				conversationId,
				baseCutRevision: existing.revision,
				coveredFromSeq: validCurrent?.coveredFromSeq ?? dropped[0]!.seq,
				coveredThroughSeq: targetSeq,
				text,
				sourceRefs,
				tokenEstimate: estimateTextTokens(text),
				kind: "mechanical" as const,
				at,
			};
			return {
				seq: targetSeq,
				summary,
				apply: (writer) =>
					store.replaceActiveSummaryInTransaction!(writer, summary),
			};
		}
	}
	return {
		seq: targetSeq,
		summary: store.activeSummaryInTransaction?.(tx, conversationId) ?? null,
		apply() {},
	};
}
