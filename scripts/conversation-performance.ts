import { existsSync } from "node:fs";
import { parseArgs } from "node:util";
import { z } from "zod";
import { jstIso, parseTimeJst } from "../api/infrastructure/jst-time";
import {
	createLogReader,
	defaultLogFile,
	type LogEntry,
	logGenerations,
	logTimeMs,
} from "../api/infrastructure/log-reader";
import { decodeSections } from "../api/domains/inference/service/input-sections";
import { dialogueSteps } from "../api/infrastructure/logger";
import {
	prefixBreaks,
	sdkGroups,
	sdkHeads,
	type PrefixInput,
} from "./conversation-prefix";
import { median } from "./verification-metrics";

const events =
	/dialogue\.(accepted|generation_started|router_selection|first_delta)|voice\.first_chunk_ready|queue\.settled|inference\.(attempt_(started|succeeded|failed)|input_sections|codex_input|codex_first_output|codex_thread|codex_usage_updated|prepared|router_usage)|performance\.stage|larm\.llm_timing/;
const attemptEvents = new Set([
	"inference.attempt_started",
	"inference.attempt_succeeded",
	"inference.attempt_failed",
]);
const terminal = new Set([
	"completed",
	"failed",
	"cancelled",
	"expired",
	"interrupted",
	"outcome_unknown",
]);
const stages = ["reply", "background", "unlinked"] as const;
const modes = ["new", "reset", "append"] as const;

const tokenCount = z.number().int().nonnegative().nullable();
const codexUsageRow = z.object({
	id: z.string(),
	started: z.iso.datetime({ offset: true }),
	ended: z.iso.datetime({ offset: true }).nullable(),
	status: z.string(),
	inputTokens: tokenCount,
	cacheReadTokens: tokenCount,
	outputTokens: tokenCount,
	reasoningTokens: tokenCount,
});
type Usage = z.infer<typeof codexUsageRow>;
type Stage = (typeof stages)[number];

function duration(value: unknown) {
	return typeof value === "number" && Number.isFinite(value) && value >= 0
		? value
		: null;
}

function stats(values: (number | null)[]) {
	const measured = values
		.filter((n): n is number => n !== null)
		.sort((a, b) => a - b);
	return {
		count: measured.length,
		p50: median(measured),
		p90: measured[Math.ceil(measured.length * 0.9) - 1] ?? null,
		max: measured.at(-1) ?? null,
	};
}

function sumReported(values: (number | null | undefined)[]) {
	const reported = values.filter(
		(value): value is number => typeof value === "number",
	);
	return reported.length
		? reported.reduce((sum, value) => sum + value, 0)
		: null;
}

function hasCacheCounts<
	T extends Pick<Usage, "inputTokens" | "cacheReadTokens">,
>(row: T): row is T & { inputTokens: number; cacheReadTokens: number } {
	return (
		row.inputTokens !== null &&
		row.cacheReadTokens !== null &&
		row.cacheReadTokens <= row.inputTokens
	);
}

function tokens(
	rows: (Pick<Usage, "inputTokens" | "cacheReadTokens"> &
		Partial<Pick<Usage, "outputTokens" | "reasoningTokens">>)[],
) {
	const measured = rows.filter(hasCacheCounts);
	const input = measured.reduce((n, r) => n + r.inputTokens, 0);
	const cached = measured.reduce((n, r) => n + r.cacheReadTokens, 0);
	return {
		withCacheCounts: measured.length,
		inputTokens: sumReported(rows.map((r) => r.inputTokens)),
		cacheMeasuredInputTokens: measured.length ? input : null,
		cacheReadTokens: measured.length ? cached : null,
		uncachedInputTokens: measured.length ? input - cached : null,
		cacheReadShare: input ? cached / input : null,
		outputTokens: sumReported(rows.map((r) => r.outputTokens)),
		reasoningTokens: sumReported(rows.map((r) => r.reasoningTokens)),
	};
}

/** Attempts that ended because the call was withdrawn, not because the provider failed. */
const interruptedReasons = new Set([
	"cancelled",
	"permission_revoked",
	"larm_preempted",
]);

/**
 * The kind of a background call from its subject (`background:<name>[:<id>...]`): the segments that look like an
 * ID or a time (any digit, or 16+ characters) are left out, the first two others name the kind.
 */
export function backgroundKind(subjectId: string) {
	const names = subjectId
		.split(":")
		.slice(1)
		.filter((part) => part && !/\d/.test(part) && part.length < 16);
	return names.length
		? `background:${names.slice(0, 2).join(":")}`
		: "background";
}

type CallAttempt = PrefixInput & {
	id: string;
	kind: string;
	startedAt?: number;
	attemptToSdkSendMs?: number | null;
	threadIdleMs?: number | null;
	durationMs: number | null;
};

function groupBy(
	calls: Iterable<CallAttempt>,
	key: (c: CallAttempt) => string,
) {
	const groups = new Map<string, CallAttempt[]>();
	for (const call of calls) {
		const id = key(call);
		const group = groups.get(id) ?? [];
		group.push(call);
		groups.set(id, group);
	}
	return groups;
}

function readCalls(
	entries: LogEntry[],
	attempts: ReadonlyMap<string, Stage | "excluded">,
) {
	const calls = new Map<string, CallAttempt>();
	const conversations = new Map<string, string>();
	const text = (value: unknown) => (typeof value === "string" ? value : null);
	// `inference.attempt_started` is debug detail: on an info-level log the start of a
	// finished attempt is derived from its terminal record and its duration instead.
	const starts = new Map<string, number>();
	for (const entry of entries) {
		const id = entry.attemptId;
		if (typeof id !== "string") continue;
		if (entry.event === "inference.attempt_started")
			starts.set(id, logTimeMs(entry));
		else if (
			(entry.event === "inference.attempt_succeeded" ||
				entry.event === "inference.attempt_failed") &&
			!starts.has(id)
		) {
			const elapsed = duration(entry.durationMs);
			if (elapsed !== null) starts.set(id, logTimeMs(entry) - elapsed);
		}
	}
	for (const entry of entries) {
		if (
			entry.event === "dialogue.accepted" &&
			typeof entry.runId === "string" &&
			typeof entry.conversationId === "string"
		)
			conversations.set(entry.runId, entry.conversationId);
		const id = entry.attemptId;
		if (
			typeof id !== "string" ||
			(entry.purpose !== "llm" &&
				entry.event !== "inference.codex_input" &&
				entry.event !== "inference.codex_thread")
		)
			continue;
		const stage = attempts.get(id);
		if (!stage || stage === "excluded") continue;
		const call: CallAttempt = calls.get(id) ?? {
			id,
			kind:
				stage === "background"
					? backgroundKind(text(entry.subjectId) ?? "")
					: stage,
			step: null,
			source: null,
			outcome: "unfinished",
			conversationId: null,
			bootId: null,
			durationMs: null,
		};
		call.source ??= text(entry.source);
		call.bootId ??= text(entry.bootId);
		call.conversationId ??=
			text(entry.conversationId) ??
			(stage === "reply"
				? (conversations.get(text(entry.runId) ?? "") ?? null)
				: null);
		call.startedAt ??= starts.get(id);
		if (stage === "reply" && !call.step)
			call.step =
				dialogueSteps.find((step) => step === entry.dialogueStep) ?? null;
		if (entry.event === "inference.attempt_succeeded") {
			call.outcome = "succeeded";
			call.durationMs = duration(entry.durationMs);
		}
		if (entry.event === "inference.attempt_failed")
			call.outcome = interruptedReasons.has(String(entry.reason))
				? "interrupted"
				: "failed";
		if (entry.event === "inference.input_sections")
			call.sections = decodeSections(text(entry.sections) ?? "");
		if (entry.event === "inference.codex_thread") {
			const slot = entry.sdkThreadSlot;
			if (typeof slot === "number" && Number.isSafeInteger(slot) && slot > 0)
				call.sdkThreadSlot = slot;
			call.threadIdleMs = duration(entry.sdkThreadIdleMs);
		}
		if (entry.event === "inference.codex_input") {
			if (call.startedAt !== undefined)
				call.attemptToSdkSendMs ??= duration(logTimeMs(entry) - call.startedAt);
			call.wireMode = modes.find((mode) => mode === entry.mode);
			const sections = decodeSections(text(entry.sections) ?? "");
			const split = sections.some((s) => s.label === "log");
			call.wire = sections.filter((s) => !(split && s.label === "prompt"));
		}
		calls.set(id, call);
	}
	// Older logs identify an SDK log payload, but cannot tell us which decisions preceded it.
	for (const call of calls.values())
		if (call.kind === "reply" && !call.step)
			call.step = call.wire?.some((s) => s.label === "log")
				? "unclassified_log"
				: "unclassified";

	return calls;
}

/** Keep totals by kind and compare only like steps within the foreground. */
function callKinds(
	calls: ReadonlyMap<string, CallAttempt>,
	usage: ReadonlyMap<string, Usage> | undefined,
	firstOutputs: ReadonlyMap<string, number | null>,
) {
	function summarize(group: CallAttempt[]) {
		const rows = group.flatMap((c) => usage?.get(c.id) ?? []);
		const count = (outcome: CallAttempt["outcome"]) =>
			group.filter((c) => c.outcome === outcome).length;
		const observed = group.flatMap((c) => (c.sections ? [c.sections] : []));
		const total = observed.reduce(
			(n, s) => n + s.reduce((sum, x) => sum + x.tokens, 0),
			0,
		);
		return {
			calls: group.length,
			succeeded: count("succeeded"),
			failed: count("failed"),
			interrupted: count("interrupted"),
			unfinished: count("unfinished"),
			usage: usage ? { calls: rows.length, ...tokens(rows) } : null,
			inputSections: {
				observed: observed.length,
				meanEstimatedInputTokens: observed.length
					? Math.round(total / observed.length)
					: null,
			},
			prefix: prefixBreaks(group, "sections"),
			wirePrefix: prefixBreaks(group, "wire"),
		};
	}
	return [...groupBy(calls.values(), (c) => c.kind)]
		.map(([kind, group]) => ({
			kind,
			...summarize(group),
			...(kind === "reply"
				? {
						steps: [...groupBy(group, (c) => c.step!)].map(([step, calls]) => ({
							step,
							...summarize(calls),
							attemptMs: stats(calls.map((c) => c.durationMs)),
							attemptToSdkSendMs: stats(
								calls.map((c) => c.attemptToSdkSendMs ?? null),
							),
							firstSdkOutputMs: stats(
								calls.map((c) => firstOutputs.get(c.id) ?? null),
							),
						})),
					}
				: {}),
		}))
		.sort((a, b) => b.calls - a.calls || a.kind.localeCompare(b.kind));
}

function dialogueRuns(entries: LogEntry[], runIds?: ReadonlySet<string>) {
	const runs = new Map<string, LogEntry[]>();
	const jobs = new Map<string, string>();
	for (const entry of entries) {
		const runId = entry.runId;
		if (typeof runId !== "string" || (runIds && !runIds.has(runId))) continue;
		if (entry.event === "dialogue.accepted") runs.set(runId, []);
		if (
			(entry.event === "dialogue.accepted" ||
				entry.event === "dialogue.generation_started") &&
			typeof entry.jobId === "string"
		)
			jobs.set(entry.jobId, runId);
	}
	for (const entry of entries) {
		const id =
			entry.event === "queue.settled" && typeof entry.jobId === "string"
				? jobs.get(entry.jobId)
				: entry.runId;
		if (typeof id === "string") runs.get(id)?.push(entry);
	}
	return runs;
}

function runTiming(entries: LogEntry[]) {
	const first = (event: string) =>
		entries.find((entry) => entry.event === event);
	const accepted = logTimeMs(first("dialogue.accepted")!);
	const generation = first("dialogue.generation_started");
	const lastJob =
		entries.findLast(
			(e) =>
				e.event === "dialogue.generation_started" &&
				typeof e.jobId === "string",
		)?.jobId ?? first("dialogue.accepted")!.jobId;
	const settled = entries.findLast(
		(e) => e.event === "queue.settled" && e.jobId === lastJob,
	);
	const delta = entries.find(
		(e) => e.event === "dialogue.first_delta" && e.kind === "streamed",
	);
	const isGenerationAttempt = (e: LogEntry) =>
		e.purpose === "llm" && e.phase === "generation";
	const firstStarted = entries.find(
		(e) => e.event === "inference.attempt_started" && isGenerationAttempt(e),
	);
	const firstTerminal = entries.find(
		(e) =>
			(e.event === "inference.attempt_succeeded" ||
				e.event === "inference.attempt_failed") &&
			isGenerationAttempt(e),
	);
	// On an info-level log the attempt start is derived from the terminal record.
	const firstAttemptMs = firstStarted
		? logTimeMs(firstStarted)
		: firstTerminal
			? logTimeMs(firstTerminal) - (duration(firstTerminal.durationMs) ?? 0)
			: undefined;
	const elapsed = (entry: LogEntry | undefined, from = accepted) =>
		entry ? duration(logTimeMs(entry) - from) : null;
	const router = entries.filter(
		(e) =>
			e.event === "dialogue.router_selection" ||
			e.event === "dialogue.router_selection_failed",
	);
	const selections = router.map((e) => duration(e.durationMs));
	const status = String(settled?.status ?? "");
	return {
		outcome: terminal.has(status) ? status : "unsettled",
		acceptToStartMs: elapsed(generation),
		routerMs:
			selections.length && selections.every((n) => n !== null)
				? selections.reduce((a, b) => a + b, 0)
				: null,
		attemptToFirstBodyMs:
			firstAttemptMs !== undefined && delta
				? duration(logTimeMs(delta) - firstAttemptMs)
				: null,
		acceptToFirstBodyMs: elapsed(delta),
		acceptToAudioReadyMs: elapsed(first("voice.first_chunk_ready")),
		acceptToSettledMs: terminal.has(status) ? elapsed(settled) : null,
		firstBodyToSettledMs: delta ? elapsed(settled, logTimeMs(delta)) : null,
	};
}

/** Include the stages of failed and cancelled turns as well as completed ones. */
function stageTimings(entries: LogEntry[]) {
	const bins = new Map<
		string,
		{
			component: string;
			phase: string;
			purpose: string | null;
			source: string | null;
			kind: string | null;
			mode: string | null;
			outcome: "ok" | "error";
			times: number[];
		}
	>();
	const label = (value: unknown) => (typeof value === "string" ? value : null);
	for (const entry of entries) {
		const prepared = entry.event === "inference.prepared";
		if (!prepared && entry.event !== "performance.stage") continue;
		const component = label(entry.component);
		const phase = prepared ? "attempt_prepare" : label(entry.phase);
		const outcome = prepared ? "ok" : entry.outcome;
		const ms = duration(entry.durationMs);
		if (
			!component ||
			!phase ||
			(outcome !== "ok" && outcome !== "error") ||
			ms === null
		)
			continue;
		const group = {
			component,
			phase,
			purpose: label(entry.purpose),
			source: label(entry.source),
			kind: label(entry.kind),
			mode: label(entry.mode),
			outcome,
		};
		const key = JSON.stringify(group);
		const bin = bins.get(key);
		if (bin) bin.times.push(ms);
		else bins.set(key, { ...group, outcome, times: [ms] });
	}
	return [...bins.values()]
		.map(({ times, ...group }) => ({ ...group, ...stats(times) }))
		.sort((a, b) => (b.p90 ?? 0) - (a.p90 ?? 0));
}

/** Keep the first reported read separate from any subsequent model request in the same attempt. */
function stepUsage(
	rows: Usage[],
	firstOutputs: ReadonlyMap<string, number | null>,
) {
	const measured = rows.filter(hasCacheCounts);
	const misses = measured.filter((r) => r.cacheReadTokens === 0);
	const waits = (reads: Usage[]) =>
		stats(reads.map((r) => firstOutputs.get(r.id) ?? null));
	return {
		...tokens(rows),
		zeroReads: measured.length ? misses.length : null,
		firstSdkOutputWithReadMs: waits(
			measured.filter((r) => r.cacheReadTokens > 0),
		),
		firstSdkOutputZeroReadMs: waits(misses),
	};
}

/** Number by acceptance order within the observation period, independently of warm/cold status. */
function observedTurns(
	runs: Map<string, LogEntry[]>,
	usage: Map<string, Usage>,
	firstUsage: Map<string, Usage>,
	firstOutputs: Map<string, number | null>,
	attempts: ReadonlyMap<string, CallAttempt>,
) {
	const heads = sdkHeads(attempts);
	const position = new Map<string, number>();
	const rows = [...runs.values()].map((entries) => {
		const first = entries.find((e) => e.event === "dialogue.accepted")!;
		const conversation = entries.find(
			(e) => typeof e.conversationId === "string",
		)?.conversationId;
		const ordinal =
			typeof conversation === "string"
				? (position.get(conversation) ?? 0) + 1
				: 0;
		if (typeof conversation === "string") position.set(conversation, ordinal);
		// Attempts are counted from their start (debug) or terminal (info) records, once each.
		const callIds = [
			...new Set(
				entries.flatMap((e) =>
					attemptEvents.has(String(e.event)) &&
					e.phase === "generation" &&
					e.purpose === "llm" &&
					typeof e.attemptId === "string"
						? [e.attemptId]
						: [],
				),
			),
		];
		const counts = callIds.flatMap((id) =>
			usage.has(id) ? [usage.get(id)!] : [],
		);
		const starts = counts.flatMap(({ id }) =>
			firstUsage.has(id) ? [firstUsage.get(id)!] : [],
		);
		const firstOutput = callIds.map((id) => firstOutputs.get(id) ?? null);
		const measured = tokens(counts);
		const timing = runTiming(entries);
		return {
			group:
				ordinal === 0
					? "unlinked"
					: ordinal === 1
						? "first"
						: ordinal === 2
							? "second"
							: "later",
			voice: !!first.utteranceId,
			ids: callIds,
			calls: callIds.length,
			counts,
			starts,
			firstOutput,
			measured:
				measured.withCacheCounts === callIds.length && callIds.length
					? measured
					: null,
			...timing,
		};
	});
	return ["first", "second", "later", "unlinked"].flatMap((group) =>
		[false, true].flatMap((voice) => {
			const batch = rows.filter((r) => r.group === group && r.voice === voice);
			if (!batch.length) return [];
			const delivered = batch.filter(
				(r) => r.outcome === "completed" && r.acceptToFirstBodyMs !== null,
			);
			return [
				{
					group,
					voice,
					accepted: batch.length,
					cacheByStep: sdkGroups(
						batch.flatMap((t) => t.ids),
						heads,
					).map(({ ids, ...group }) => {
						return {
							...group,
							calls: ids.length,
							threadIdleMs: stats(
								ids.map((id) => attempts.get(id)?.threadIdleMs ?? null),
							),
							...stepUsage(
								ids.flatMap((id) => usage.get(id) ?? []),
								firstOutputs,
							),
							firstUsage: stepUsage(
								ids.flatMap((id) => firstUsage.get(id) ?? []),
								firstOutputs,
							),
						};
					}),
					streamed: delivered.length,
					oneCall: batch.filter((t) => t.calls === 1).length,
					attempts: batch.reduce((n, t) => n + t.calls, 0),
					fullyMeasured: batch.filter((t) => t.measured).length,
					acceptToFirstBodyMs: stats(
						delivered.map((t) => t.acceptToFirstBodyMs),
					),
					inputTokens: stats(batch.map((t) => t.measured?.inputTokens ?? null)),
					uncachedInputTokens: stats(
						batch.map((t) => t.measured?.uncachedInputTokens ?? null),
					),
					firstSdkOutputMs: stats(batch.flatMap((t) => t.firstOutput)),
					firstUsage: tokens(batch.flatMap((t) => t.starts)),
					usage: tokens(batch.flatMap((t) => t.counts)),
				},
			];
		}),
	);
}
export function conversationPerformance(
	logs: LogEntry[],
	since: number,
	until: number,
	usage?: readonly Usage[],
	runIds?: ReadonlySet<string>,
) {
	const inPeriod = (at: number) => at >= since && at < until;
	const entries = logs
		.filter((e) => inPeriod(logTimeMs(e)))
		.sort((a, b) => logTimeMs(a) - logTimeMs(b));
	const runs = dialogueRuns(entries, runIds);
	const turns = [...runs.values()].map(runTiming);
	const completed = turns.filter((t) => t.outcome === "completed");
	const runEntries = [...runs.values()].flat();
	const larmTiming = runEntries.filter(
		(e) => e.event === "larm.llm_timing" && e.outcome === "ok",
	);
	const attempts = new Map<string, Stage | "excluded">();
	const threadModes = new Map<string, string>();
	const usageUpdates = new Map<string, number>();
	const firstOutputs = new Map<string, number | null>();
	for (const entry of entries) {
		if (typeof entry.attemptId !== "string") continue;
		if (
			entry.event === "inference.codex_thread" &&
			typeof entry.mode === "string"
		)
			threadModes.set(entry.attemptId, entry.mode);
		if (
			entry.event === "inference.codex_first_output" &&
			!firstOutputs.has(entry.attemptId)
		)
			firstOutputs.set(entry.attemptId, duration(entry.durationMs));
		if (entry.event === "inference.codex_usage_updated")
			usageUpdates.set(
				entry.attemptId,
				(usageUpdates.get(entry.attemptId) ?? 0) + 1,
			);
		if (!attemptEvents.has(String(entry.event)) || entry.purpose !== "llm")
			continue;
		const stage =
			entry.phase === "generation" && typeof entry.runId === "string"
				? runIds && !runIds.has(entry.runId)
					? "excluded"
					: "reply"
				: typeof entry.subjectId === "string" &&
					  entry.subjectId.startsWith("background:")
					? "background"
					: "unlinked";
		if (stage !== "unlinked" || !attempts.has(entry.attemptId))
			attempts.set(entry.attemptId, stage);
	}
	const directRouter = entries.filter(
		(e) =>
			e.event === "inference.router_usage" &&
			typeof e.runId === "string" &&
			runs.has(e.runId),
	);
	const savedUsage = new Map<string, Usage>();
	for (const row of usage ?? [])
		if (
			row.ended &&
			inPeriod(Date.parse(row.started)) &&
			inPeriod(Date.parse(row.ended))
		)
			savedUsage.set(row.id, row);
	const calls = readCalls(entries, attempts);
	return {
		period: { since: jstIso(since), until: jstIso(until) },
		accepted: turns.length,
		observedTurns: observedTurns(
			runs,
			savedUsage,
			new Map(
				usage
					? readCodexUsage(entries, "first").map((row) => [row.id, row])
					: [],
			),
			firstOutputs,
			calls,
		),
		jobs: Object.fromEntries(
			[...terminal, "unsettled"].map((status) => [
				status,
				turns.filter((t) => t.outcome === status).length,
			]),
		),
		completedTimingMs: {
			acceptToStart: stats(completed.map((t) => t.acceptToStartMs)),
			router: stats(completed.map((t) => t.routerMs)),
			attemptToFirstBody: stats(completed.map((t) => t.attemptToFirstBodyMs)),
			acceptToFirstBody: stats(completed.map((t) => t.acceptToFirstBodyMs)),
			acceptToAudioReady: stats(completed.map((t) => t.acceptToAudioReadyMs)),
			acceptToSettled: stats(completed.map((t) => t.acceptToSettledMs)),
			firstBodyToSettled: stats(completed.map((t) => t.firstBodyToSettledMs)),
		},
		stageTimingMs: stageTimings(runEntries),
		larmTimingMs: {
			firstBodyAfterSend: stats(
				larmTiming.map((e) => duration(e.providerTtftMs)),
			),
			providerPrefill: stats(
				larmTiming.map((e) => duration(e.providerPromptMs)),
			),
			providerDecode: stats(
				larmTiming.map((e) => duration(e.providerDecodeMs)),
			),
		},
		callKinds: callKinds(
			calls,
			usage === undefined ? undefined : savedUsage,
			firstOutputs,
		),
		attempts: Object.fromEntries(
			stages.map((stage) => [
				stage,
				[...attempts.values()].filter((s) => s === stage).length,
			]),
		),
		directRouter: {
			observedCalls: directRouter.length,
			timingMs: stats(directRouter.map((e) => duration(e.durationMs))),
			...tokens(
				directRouter.map((e) => ({
					inputTokens: duration(e.promptTokens),
					cacheReadTokens: duration(e.cachedTokens),
					outputTokens: duration(e.completionTokens),
				})),
			),
		},
		codex: Object.fromEntries(
			stages.map((stage) => {
				const modeCounts = modes.map(
					(mode) =>
						[...threadModes].filter(
							([id, name]) =>
								name === mode && (attempts.get(id) ?? "unlinked") === stage,
						).length,
				);
				const rows = [...savedUsage.values()].filter(
					(r) => (attempts.get(r.id) ?? "unlinked") === stage,
				);
				const updates = [...usageUpdates].flatMap(([id, count]) =>
					(attempts.get(id) ?? "unlinked") === stage ? [count] : [],
				);
				return [
					stage,
					{
						modes: Object.fromEntries(
							modes.map((mode, i) => [mode, modeCounts[i]]),
						),
						usageUpdates: updates.length
							? {
									observed: updates.reduce((sum, count) => sum + count, 0),
									attempts: updates.length,
									multipleUpdateAttempts: updates.filter((count) => count > 1)
										.length,
								}
							: null,
						usage: usage
							? {
									calls: rows.length,
									succeeded: rows.filter((r) => r.status === "succeeded")
										.length,
									...tokens(rows),
								}
							: null,
					},
				];
			}),
		),
	};
}

/** Each update is cumulative for one SDK attempt, including upstream retries. */
export function readCodexUsage(
	entries: LogEntry[],
	update: "first" | "last" = "last",
): Usage[] {
	const ledger = new Map<
		string,
		{ start?: LogEntry; last?: LogEntry; end?: LogEntry }
	>();
	for (const event of [...entries].sort(
		(a, b) => logTimeMs(a) - logTimeMs(b),
	)) {
		const id = event.attemptId;
		if (typeof id !== "string") continue;
		const call = ledger.get(id) ?? {};
		switch (event.event) {
			case "inference.attempt_started":
				call.start = event;
				break;
			case "inference.codex_usage_updated":
				if (update === "last" || !call.last) call.last = event;
				break;
			case "inference.attempt_succeeded":
			case "inference.attempt_failed":
				call.end = event;
				break;
			default:
				continue;
		}
		ledger.set(id, call);
	}
	return [...ledger].flatMap(([id, { start, last, end }]) => {
		// Without a debug-level `attempt_started`, the start is derived from the terminal record.
		const startMs = start
			? logTimeMs(start)
			: end
				? logTimeMs(end) - (duration(end.durationMs) ?? 0)
				: null;
		if (startMs === null || !last) return [];
		const inputTokens = duration(last.promptTokens);
		const cached = duration(last.cachedTokens);
		return [
			codexUsageRow.parse({
				id,
				started: new Date(startMs).toISOString(),
				ended: new Date(logTimeMs(end ?? last)).toISOString(),
				status:
					end?.event === "inference.attempt_succeeded"
						? "succeeded"
						: end
							? "failed"
							: "incomplete",
				inputTokens,
				cacheReadTokens:
					cached !== null && inputTokens !== null && cached <= inputTokens
						? cached
						: null,
				outputTokens: duration(last.completionTokens),
				reasoningTokens: null,
			}),
		];
	});
}

async function main() {
	const { values } = parseArgs({
		options: {
			file: { type: "string" },
			since: { type: "string" },
			until: { type: "string" },
			"run-id": { type: "string", multiple: true },
			"with-usage": { type: "boolean" },
		},
	});
	const since = parseTimeJst(values.since ?? "");
	const until = parseTimeJst(values.until ?? "");
	if (!Number.isFinite(since) || !Number.isFinite(until) || since >= until)
		throw new Error(
			"Specify --since and --until (JST by default). Other options: --file, --run-id, --with-usage.",
		);
	const file = values.file ?? defaultLogFile();
	if (!file || !logGenerations(file).some(existsSync))
		throw new Error("conversation_log_unavailable");
	const entries: LogEntry[] = [];
	const reader = createLogReader(file);
	await reader.read((entry) => {
		const at = logTimeMs(entry);
		if (at >= since && at < until) entries.push(entry);
	}, events);
	const usage = values["with-usage"] ? readCodexUsage(entries) : undefined;
	const selected = values["run-id"] ? new Set(values["run-id"]) : undefined;
	console.log(
		JSON.stringify(
			{
				...conversationPerformance(entries, since, until, usage, selected),
				invalidLogLines: reader.invalid,
			},
			null,
			2,
		),
	);
}

if (import.meta.main) {
	await main().catch((error: unknown) => {
		console.error(
			error instanceof Error
				? error.message
				: "conversation_performance_failed",
		);
		process.exitCode = 1;
	});
}
