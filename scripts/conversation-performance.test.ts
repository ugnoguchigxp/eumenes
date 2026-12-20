import { expect, test } from "bun:test";
import { encodeSections } from "../api/domains/inference/service/input-sections";
import type { LogEntry } from "../api/infrastructure/log-reader";
import {
	conversationPerformance,
	readCodexUsage,
} from "./conversation-performance";

const start = Date.parse("2026-11-21T08:17:49+09:00");
const end = start + 10_000;
const instant = (offset: number) => new Date(start + offset).toISOString();
const event = (at: number, name: string, fields: LogEntry) => ({
	time: instant(at),
	event: name,
	...fields,
});
const usage = (
	id: string,
	inputTokens: number | null,
	cacheReadTokens: number | null,
) => ({
	id,
	started: instant(100),
	ended: instant(900),
	status: "succeeded",
	inputTokens,
	cacheReadTokens,
	outputTokens: 20,
	reasoningTokens: 11,
});

test("conversation timing uses the run and job, and usage uses the attempt", () => {
	const reply = { runId: "run-1", jobId: "job-1" };
	const attempt = {
		...reply,
		attemptId: "attempt-1",
		purpose: "llm",
		phase: "generation",
	};
	const cancelled = { runId: "run-2", jobId: "job-2" };
	const logs = [
		event(900, "queue.settled", { jobId: reply.jobId, status: "completed" }),
		event(100, "dialogue.accepted", reply),
		event(150, "dialogue.generation_started", reply),
		event(250, "dialogue.router_selection", { ...reply, durationMs: 100 }),
		event(240, "inference.router_usage", {
			...reply,
			durationMs: 90,
			promptTokens: 50,
			cachedTokens: 0,
		}),
		event(251, "inference.attempt_started", attempt),
		event(254, "inference.codex_thread", {
			attemptId: "attempt-1",
			mode: "reset",
		}),
		event(272, "inference.codex_usage_updated", { attemptId: "attempt-1" }),
		event(380, "inference.codex_usage_updated", { attemptId: "attempt-1" }),
		event(500, "dialogue.first_delta", { ...reply, kind: "streamed" }),
		event(520, "voice.first_chunk_ready", reply),
		event(600, "inference.attempt_succeeded", attempt),
		event(700, "inference.attempt_started", {
			attemptId: "agency-1",
			purpose: "llm",
			subjectId: "background:agency:step",
		}),
		event(200, "dialogue.accepted", cancelled),
		event(201, "inference.attempt_started", {
			...cancelled,
			attemptId: "attempt-2",
			purpose: "llm",
			phase: "generation",
		}),
		event(230, "dialogue.first_delta", { ...cancelled, kind: "streamed" }),
		event(233, "inference.codex_usage_updated", { attemptId: "attempt-2" }),
		event(240, "queue.settled", {
			jobId: cancelled.jobId,
			status: "cancelled",
		}),
		event(10_000, "dialogue.accepted", { runId: "outside" }),
	];
	const saved = [
		usage("attempt-1", 100, 80),
		usage("attempt-2", 90, null),
		usage("agency-1", 200, 0),
		usage("unknown", 10, 0),
	];
	const report = conversationPerformance(logs, start, end, saved);
	expect(report.accepted).toBe(2);
	expect(report.jobs).toMatchObject({ completed: 1, cancelled: 1 });
	expect(report.completedTimingMs).toMatchObject({
		acceptToStart: { count: 1, p50: 50 },
		acceptToFirstBody: { count: 1, p50: 400, p90: 400 },
		attemptToFirstBody: { count: 1, p50: 249 },
		acceptToAudioReady: { count: 1, p50: 420 },
		acceptToSettled: { count: 1, p50: 800 },
		firstBodyToSettled: { count: 1, p50: 400 },
		router: { count: 1, p50: 100 },
	});
	expect(report.attempts).toMatchObject({ reply: 2, background: 1 });
	expect(report.directRouter).toMatchObject({
		observedCalls: 1,
		inputTokens: 50,
		cacheReadTokens: 0,
	});
	expect(report.codex.reply).toMatchObject({
		modes: { reset: 1, append: 0 },
		usageUpdates: { observed: 3, attempts: 2, multipleUpdateAttempts: 1 },
		usage: {
			calls: 2,
			withCacheCounts: 1,
			inputTokens: 190,
			cacheMeasuredInputTokens: 100,
			uncachedInputTokens: 20,
			cacheReadShare: 0.8,
			outputTokens: 40,
			reasoningTokens: 22,
		},
	});
	expect(report.codex.background?.usage?.uncachedInputTokens).toBe(200);
	expect(report.codex.unlinked?.usage?.calls).toBe(1);
	const selected = conversationPerformance(
		logs,
		start,
		end,
		saved,
		new Set([reply.runId]),
	);
	expect(selected.codex.reply?.usage?.calls).toBe(1);
	expect(selected.codex.reply?.usageUpdates).toEqual({
		observed: 2,
		attempts: 1,
		multipleUpdateAttempts: 1,
	});
	expect(selected.codex.background?.usage?.calls).toBe(1);
});

test("logs alone preserve missing usage and skip held text", () => {
	const report = conversationPerformance(
		[
			event(100, "dialogue.accepted", { runId: "run", jobId: "job" }),
			event(200, "dialogue.first_delta", { runId: "run", kind: "held" }),
			event(300, "queue.settled", { jobId: "job", status: "completed" }),
		],
		start,
		end,
	);
	expect(report.codex.reply?.usage).toBeNull();
	expect(report.codex.reply?.usageUpdates).toBeNull();
	expect(report.completedTimingMs.acceptToFirstBody).toMatchObject({
		count: 0,
		p50: null,
	});
	expect(report.stageTimingMs).toEqual([]);
	expect(report.larmTimingMs.providerPrefill).toMatchObject({
		count: 0,
		p50: null,
	});
});

test("stage timings follow selected runs, separate outcomes and preserve missing provider metrics", () => {
	const stage = {
		component: "inference",
		phase: "provider",
		purpose: "llm",
		source: "larm",
	};
	const logs = [
		event(100, "dialogue.accepted", { runId: "run" }),
		event(110, "dialogue.accepted", { runId: "other" }),
		event(175, "performance.stage", {
			...stage,
			runId: "run",
			outcome: "ok",
			durationMs: 25,
		}),
		event(180, "performance.stage", {
			...stage,
			runId: "run",
			outcome: "ok",
			durationMs: 45,
		}),
		event(200, "performance.stage", {
			...stage,
			runId: "run",
			outcome: "error",
			durationMs: 90,
		}),
		event(201, "performance.stage", {
			...stage,
			runId: "run",
			outcome: "ok",
			durationMs: -5,
		}),
		event(210, "performance.stage", {
			...stage,
			runId: "other",
			outcome: "ok",
			durationMs: 900,
		}),
		event(211, "performance.stage", {
			...stage,
			outcome: "ok",
			durationMs: 900,
		}),
		event(220, "inference.prepared", { ...stage, runId: "run", durationMs: 0 }),
		event(225, "larm.llm_timing", {
			runId: "run",
			outcome: "ok",
			providerTtftMs: 30,
			providerPromptMs: 0,
		}),
	];
	const report = conversationPerformance(
		logs,
		start,
		end,
		undefined,
		new Set(["run"]),
	);
	expect(report.stageTimingMs).toMatchObject([
		{ ...stage, outcome: "error", count: 1, p50: 90, p90: 90 },
		{ ...stage, outcome: "ok", count: 2, p50: 35, p90: 45 },
		{ phase: "attempt_prepare", count: 1, p50: 0 },
	]);
	expect(report.larmTimingMs).toMatchObject({
		firstBodyAfterSend: { count: 1, p50: 30 },
		providerPrefill: { count: 1, p50: 0 },
		providerDecode: { count: 0, p50: null },
	});
});

test("usage uses the last cumulative counters, even on cancellation, and distinguishes zero and missing", () => {
	const rows = readCodexUsage([
		event(200, "inference.codex_usage_updated", {
			attemptId: "a",
			promptTokens: 10,
			cachedTokens: 7,
			completionTokens: 4,
		}),
		event(110, "inference.codex_usage_updated", {
			attemptId: "a",
			promptTokens: 8,
			cachedTokens: 0,
			completionTokens: 1,
		}),
		...["a", "b", "c", "absent"].map((attemptId) =>
			event(100, "inference.attempt_started", { attemptId }),
		),
		event(240, "inference.attempt_failed", { attemptId: "a" }),
		event(210, "inference.codex_usage_updated", {
			attemptId: "b",
			promptTokens: 8,
			cachedTokens: 0,
		}),
		event(220, "inference.codex_usage_updated", {
			attemptId: "c",
			promptTokens: 8,
		}),
	]);
	expect(rows).toMatchObject([
		{
			id: "a",
			inputTokens: 10,
			cacheReadTokens: 7,
			outputTokens: 4,
			status: "failed",
		},
		{ id: "b", cacheReadTokens: 0 },
		{ id: "c", cacheReadTokens: null },
	]);
});

test("usage without an attempt_started record derives the start from the terminal record", () => {
	const rows = readCodexUsage([
		event(200, "inference.codex_usage_updated", {
			attemptId: "a",
			promptTokens: 10,
			cachedTokens: 7,
			completionTokens: 4,
		}),
		event(500, "inference.attempt_succeeded", {
			attemptId: "a",
			durationMs: 350,
		}),
	]);
	expect(rows).toMatchObject([
		{ id: "a", started: instant(150), status: "succeeded", inputTokens: 10 },
	]);
});

test("call kinds count outcomes and name the section where the prefix broke", () => {
	const section = (
		role: string,
		label: string,
		tokens: number,
		hash: string,
	) => ({
		role,
		label,
		tokens,
		hash,
	});
	const system = section("system", "system", 1000, "s1");
	const memory = (hash: string) => section("user", "Memory", 300, hash);
	const state = (hash: string) => section("user", "State", 50, hash);
	const call = (
		at: number,
		attemptId: string,
		fields: LogEntry,
		sections: ReturnType<typeof section>[],
		end: "inference.attempt_succeeded" | "inference.attempt_failed" | null,
		reason?: string,
		bootId = "boot-1",
	) => {
		const base = { attemptId, purpose: "llm", source: "larm", ...fields };
		return [
			event(at, "inference.attempt_started", base),
			event(at + 1, "inference.input_sections", {
				...base,
				bootId,
				conversationId: "conv-1",
				count: sections.length,
				sections: encodeSections(sections),
			}),
			...(end ? [event(at + 50, end, { ...base, reason })] : []),
		];
	};
	const replyOf = (n: number) => ({
		runId: `run-${n}`,
		jobId: `job-${n}`,
		phase: "generation",
	});
	const logs = [
		...[1, 2, 3, 4].map((n) =>
			event(n * 1000, "dialogue.accepted", {
				runId: `run-${n}`,
				jobId: `job-${n}`,
			}),
		),
		...call(
			1000,
			"r1",
			replyOf(1),
			[system, memory("m1"), state("t1")],
			"inference.attempt_succeeded",
		),
		// The state changed: the prefix matches through Memory.
		...call(
			2000,
			"r2",
			replyOf(2),
			[system, memory("m1"), state("t2")],
			"inference.attempt_succeeded",
		),
		// The memory changed: only the system section matches.
		...call(
			3000,
			"r3",
			replyOf(3),
			[system, memory("m2"), state("t3")],
			"inference.attempt_failed",
			"network_unavailable",
		),
		...call(
			4000,
			"r4",
			replyOf(4),
			[system, memory("m2"), state("t3"), section("user", "text", 20, "u1")],
			"inference.attempt_failed",
			"cancelled",
		),
		...call(
			5000,
			"b1",
			{ subjectId: "background:warm:1763700000000" },
			[system, memory("m1")],
			"inference.attempt_succeeded",
		),
		...call(
			6000,
			"b2",
			{ subjectId: "background:warm:1763700006000" },
			[system, memory("m1")],
			"inference.attempt_succeeded",
		),
		// Another process hashes with its own key: it is not compared with the calls above.
		...call(
			6500,
			"b4",
			{ subjectId: "background:warm:1763700006500" },
			[system, memory("m1")],
			"inference.attempt_succeeded",
			undefined,
			"boot-2",
		),
		...call(
			6800,
			"b5",
			{ subjectId: "background:warm:1763700006800" },
			[system, memory("m1")],
			null,
		),
		...call(
			7000,
			"b3",
			{ subjectId: "background:prewarm:1763700007000" },
			[system],
			"inference.attempt_succeeded",
		),
	];
	const report = conversationPerformance(logs, start, end, [
		usage("r1", 1000, 600),
		usage("r2", 1000, 900),
	]);
	const kinds = Object.fromEntries(report.callKinds.map((k) => [k.kind, k]));
	expect(Object.keys(kinds).sort()).toEqual([
		"background:prewarm",
		"background:warm",
		"reply",
	]);
	expect(kinds.reply).toMatchObject({
		calls: 4,
		succeeded: 2,
		failed: 1,
		interrupted: 1,
		unfinished: 0,
		usage: {
			calls: 2,
			inputTokens: 2000,
			cacheReadTokens: 1500,
			uncachedInputTokens: 500,
		},
		inputSections: { observed: 4, meanEstimatedInputTokens: 1355 },
	});
	// Only succeeded calls are compared (r1, r2): the failed r3 and the withdrawn r4 are left out.
	expect(kinds.reply!.prefix).toEqual({
		pairs: 1,
		breaks: [
			{
				label: "State",
				count: 1,
				meanMatchedTokens: 1300,
				meanInputTokens: 1350,
			},
		],
	});
	expect(kinds["background:warm"]).toMatchObject({
		calls: 4,
		succeeded: 3,
		unfinished: 1,
		usage: { calls: 0 },
	});
	expect(kinds["background:warm"]!.prefix.breaks).toEqual([
		{
			label: "(identical)",
			count: 1,
			meanMatchedTokens: 1300,
			meanInputTokens: 1300,
		},
	]);
	// A single call has nothing to be compared with.
	expect(kinds["background:prewarm"]!.prefix).toEqual({ pairs: 0, breaks: [] });
	// Without usage the token side is absent, not zero.
	expect(
		conversationPerformance(logs, start, end).callKinds[0]!.usage,
	).toBeNull();
});

test("observed turns include cold and missing attempts, ordered by conversation even across thread changes", () => {
	const events = [1, 2, 3, 4].flatMap((n) => {
		const ids = { conversationId: "same", runId: "r" + n, jobId: "j" + n };
		const call = {
			...ids,
			attemptId: "a" + n,
			phase: "generation",
			purpose: "llm",
		};
		const ms = 100 * n;
		return [
			event(ms, "dialogue.accepted", ids),
			event(ms + 10, "inference.attempt_started", call),
			event(ms + 11, "inference.codex_first_output", {
				...call,
				durationMs: 1,
			}),
			...(n === 2
				? [
						event(ms + 11, "inference.codex_usage_updated", {
							...call,
							promptTokens: 70,
							cachedTokens: 0,
						}),
					]
				: []),
			event(ms + 11, "inference.codex_input", {
				...call,
				sections: "wire:format:5:1|wire:log:4:" + n,
			}),
			...(n === 4
				? []
				: [
						event(ms + 12, "inference.codex_usage_updated", {
							...call,
							promptTokens: 200,
							cachedTokens: n === 2 ? 0 : 180,
						}),
					]),
			event(ms + 20, "dialogue.first_delta", { ...ids, kind: "streamed" }),
			event(ms + 22, "inference.attempt_succeeded", call),
			event(ms + 25, "queue.settled", { ...ids, status: "completed" }),
		];
	});
	const report = conversationPerformance(
		events,
		start,
		end,
		readCodexUsage(events),
	);
	expect(
		report.observedTurns.map((t) => [
			t.group,
			t.accepted,
			t.fullyMeasured,
			t.usage.cacheReadShare,
		]),
	).toEqual([
		["first", 1, 1, 0.9],
		["second", 1, 1, 0],
		["later", 2, 1, 0.9],
	]);
	expect(report.observedTurns[1]).toMatchObject({
		firstSdkOutputMs: { p50: 1 },
		firstUsage: { inputTokens: 70 },
		usage: { inputTokens: 200 },
	});
	expect(report.callKinds[0]?.wirePrefix.breaks[0]?.label).toBe("log");
});

test("foreground measurements compare the same step across turns and keep all usage exactly once", () => {
	const logs: LogEntry[] = [];
	const rows: ReturnType<typeof usage>[] = [];
	const stages = [
		"intake",
		"intake_history",
		"intake_repair",
		"reply",
		"after_tool",
	];
	for (const n of [1, 2]) {
		const ids = { runId: "r" + n, jobId: "j" + n, bootId: "boot" };
		logs.push(
			event(n * 1000, "dialogue.accepted", { ...ids, conversationId: "main" }),
		);
		for (const [index, step] of stages.entries()) {
			const at = n * 1000 + index * 100;
			const attemptId = step + n;
			const fields = {
				...ids,
				attemptId,
				purpose: "llm",
				phase: "generation",
				source: "cloud",
			};
			const body = step === "reply" || step === "after_tool";
			const sections =
				"wire:instructions:100:" +
				step +
				"|wire:" +
				(body ? "log" : "prompt") +
				":5:" +
				n;
			logs.push(
				event(at, "inference.attempt_started", {
					...fields,
					dialogueStep: step,
				}),
				event(at + 1, "inference.input_sections", { ...fields, sections }),
				event(at + 2, "inference.codex_input", { attemptId, sections }),
				event(at + 3, "inference.codex_first_output", {
					attemptId,
					durationMs: index + 1,
				}),
				event(at + 4, "inference.attempt_succeeded", {
					...fields,
					durationMs: 10 + index,
				}),
			);
			rows.push(usage(attemptId, 100, n === 1 ? 0 : 80));
		}
	}
	const report = conversationPerformance(logs, start, end, rows);
	const reply = report.callKinds[0]!;
	expect(reply).toMatchObject({
		kind: "reply",
		calls: 10,
		succeeded: 10,
		usage: {
			calls: 10,
			inputTokens: 1000,
			cacheReadTokens: 400,
			cacheReadShare: 0.4,
		},
		prefix: { pairs: 5 },
		wirePrefix: {
			pairs: 5,
			breaks: [
				{ label: "prompt", count: 3 },
				{ label: "log", count: 2 },
			],
		},
	});
	expect(reply.steps).toHaveLength(stages.length);
	for (const [index, step] of stages.entries()) {
		expect(reply.steps?.find((s) => s.step === step)).toMatchObject({
			calls: 2,
			usage: { calls: 2, cacheReadTokens: 80, uncachedInputTokens: 120 },
			attemptMs: { count: 2, p50: 10 + index },
			attemptToSdkSendMs: { count: 2, p50: 2 },
			firstSdkOutputMs: { count: 2, p50: 1 + index },
			prefix: { pairs: 1, breaks: [{ meanMatchedTokens: 100 }] },
			wirePrefix: { pairs: 1, breaks: [{ meanMatchedTokens: 100 }] },
		});
	}
});

test("untagged inputs stay apart by SDK shape, conversation, boot and source, and never imply a decision", () => {
	const logs = [
		["main", "b", "cloud", "log", null],
		["main", "b", "cloud", "prompt", null],
		["main", "b", "cloud", "log", "unknown-private-value"],
		["other", "b", "cloud", "log", null],
		["main", "b2", "cloud", "log", null],
		["main", "b", "other", "log", null],
		["main", "b", "cloud", "log", "reply"],
	].flatMap(([conversationId, bootId, source, shape, dialogueStep], i) => {
		const ids = { runId: "run" + i, bootId, jobId: "job" + i };
		const call = {
			...ids,
			attemptId: "a" + i,
			source,
			purpose: "llm",
			phase: "generation",
		};
		return [
			event(i * 10, "dialogue.accepted", { ...ids, conversationId }),
			event(i * 10 + 1, "inference.attempt_started", { ...call, dialogueStep }),
			event(i * 10 + 2, "inference.codex_input", {
				attemptId: call.attemptId,
				sections: "wire:" + shape + ":5:" + i,
			}),
			event(i * 10 + 3, "inference.attempt_succeeded", call),
		];
	});
	const [reply] = conversationPerformance(logs, start, end).callKinds;
	expect(reply?.wirePrefix).toMatchObject({
		pairs: 1,
		breaks: [{ label: "log", count: 1 }],
	});
	expect(reply?.steps?.map((s) => s.step)).toEqual([
		"unclassified_log",
		"unclassified",
		"reply",
	]);
	expect(JSON.stringify(reply)).not.toContain("unknown-private-value");
});

test("cache diagnostics separate a zero read with identical instructions and format from new inputs and missing usage", () => {
	const rows: ReturnType<typeof usage>[] = [];
	function turn(
		n: number,
		instructions: string,
		format: string,
		cached: number | null,
		failed = false,
		bootId = "boot",
	) {
		const ids = { runId: "run" + n, jobId: "job" + n, bootId };
		const attemptId = "private-attempt" + n;
		const at = n * 100;
		const call = {
			...ids,
			attemptId,
			source: "cloud",
			purpose: "llm",
			phase: "generation",
			dialogueStep: "intake",
		};
		if (cached !== null) rows.push(usage(attemptId, 100, cached));
		return [
			event(at, "dialogue.accepted", { ...ids, conversationId: "main" }),
			event(at + 1, "inference.attempt_started", call),
			event(at + 2, "inference.codex_input", {
				attemptId,
				mode: n === 1 || n === 3 ? "new" : "reset",
				sections:
					"wire:instructions:10:" +
					instructions +
					"|wire:format:2:" +
					format +
					"|wire:prompt:5:" +
					n,
			}),
			event(
				at + 3,
				failed ? "inference.attempt_failed" : "inference.attempt_succeeded",
				call,
			),
		];
	}
	const events = [
		...turn(1, "private-i", "f", 0),
		...turn(2, "private-i", "f", 0),
		...turn(3, "private-i", "g", 0, true),
		...turn(4, "private-i", "f", 90),
		...turn(5, "private-i", "f", null),
		...turn(6, "other", "f", null),
		...turn(7, "other", "f", 0, false, "restart"),
	];
	const report = conversationPerformance(events, start, end, rows);
	const [first, second, later] = report.observedTurns;
	expect(first!.cacheByStep).toMatchObject([
		{ step: "intake", head: "first_seen", mode: "new" },
	]);
	expect(second!.cacheByStep).toMatchObject([
		{
			step: "intake",
			head: "same",
			mode: "reset",
			calls: 1,
			zeroReads: 1,
			cacheReadShare: 0,
		},
	]);
	expect(later!.cacheByStep).toMatchObject([
		{ head: "format", mode: "new", zeroReads: 1 },
		{
			head: "same",
			mode: "reset",
			calls: 2,
			withCacheCounts: 1,
			zeroReads: 0,
			cacheReadShare: 0.9,
		},
		{
			head: "instructions",
			withCacheCounts: 0,
			zeroReads: null,
			cacheReadShare: null,
		},
		{ head: "first_seen", mode: "reset", zeroReads: 1 },
	]);
	expect(JSON.stringify(report)).not.toContain("private-");
});

test("a reset can use another thread, and only observed reads contribute to the corresponding wait", () => {
	const rows: ReturnType<typeof usage>[] = [];
	function turn(
		n: number,
		slot: number | undefined,
		cached: number | null,
		bootId = "one",
	) {
		const at = n * 100;
		const ids = { runId: "r" + n, jobId: "j" + n, bootId };
		const attemptId = "call" + n;
		const call = {
			...ids,
			attemptId,
			phase: "generation",
			purpose: "llm",
			source: "cloud",
			dialogueStep: "reply",
		};
		rows.push(usage(attemptId, 120, cached));
		return [
			event(at, "dialogue.accepted", { ...ids, conversationId: "main" }),
			event(at + 1, "inference.attempt_started", call),
			event(at + 2, "inference.codex_thread", {
				attemptId,
				mode: "reset",
				sdkThreadSlot: slot,
				sdkThreadIdleMs: n * 11,
			}),
			event(at + 3, "inference.codex_input", {
				attemptId,
				mode: "reset",
				sections: "wire:instructions:2:i|wire:format:1:f|wire:prompt:5:" + n,
			}),
			event(at + 4, "inference.codex_first_output", {
				attemptId,
				durationMs: n * 7,
			}),
			...(n === 5
				? [
						event(at + 4, "inference.codex_usage_updated", {
							...call,
							promptTokens: 40,
							cachedTokens: 0,
						}),
						event(at + 5, "inference.codex_usage_updated", {
							...call,
							promptTokens: 120,
							cachedTokens: 75,
						}),
					]
				: []),
			event(at + 5, "inference.attempt_succeeded", call),
		];
	}
	const events = [
		...turn(1, 268712, 0),
		...turn(2, 268712, 0),
		...turn(3, 268714, 110),
		...turn(4, 268714, 0),
		...turn(5, 268714, 75),
		...turn(6, 268714, null),
		...turn(7, undefined, 95),
		...turn(8, 268714, 0, "restart"),
	];
	const report = conversationPerformance(events, start, end, rows);
	const [first, second, later] = report.observedTurns;
	expect(first!.cacheByStep[0]!.sameThread).toBeNull();
	expect(second!.cacheByStep).toMatchObject([
		{
			sameThread: true,
			zeroReads: 1,
			head: "same",
			threadIdleMs: { p50: 22 },
			firstUsage: { withCacheCounts: 0, zeroReads: null },
			firstSdkOutputZeroReadMs: { p50: 14 },
			firstSdkOutputWithReadMs: { count: 0 },
		},
	]);
	expect(later!.cacheByStep).toMatchObject([
		{
			sameThread: false,
			head: "same",
			mode: "reset",
			calls: 1,
			firstSdkOutputWithReadMs: { p50: 21 },
		},
		{
			sameThread: true,
			calls: 3,
			withCacheCounts: 2,
			threadIdleMs: { p50: 55 },
			firstUsage: {
				withCacheCounts: 1,
				inputTokens: 40,
				zeroReads: 1,
				firstSdkOutputZeroReadMs: { count: 1, p50: 35 },
				firstSdkOutputWithReadMs: { count: 0 },
			},
			firstSdkOutputWithReadMs: { count: 1, p50: 35 },
			firstSdkOutputZeroReadMs: { count: 1, p50: 28 },
		},
		{ sameThread: null, head: "same" },
		{ sameThread: null, head: "first_seen" },
	]);
	expect(JSON.stringify(report)).not.toContain("26871");
});
