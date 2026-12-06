import { expect, test } from "bun:test";
import type { Database } from "bun:sqlite";
import type { PlanItem } from "../../continuity";
import type { DialogueDeps } from "../service/context";
import {
	GOAL_LINE_CHARS,
	PLAN_TOKENS,
	planGoalFields,
} from "../service/state-plans";
import { estimateTextTokens } from "../../../infrastructure/context-budget";
import {
	stateLinesInTransaction,
	stateProjectionInTransaction,
} from "../service/state-text";

/** `## State`: the presented resources, the plans and the goals. The work is the agent's own (its assignments). */
const nowMs = Date.parse("2026-10-29T14:50:00.000Z");
/** The continuity's plan list: what `## State` reads of the plans (every read is the same list here). */
const noPlans = { plans: { listInTransaction: () => [] as PlanItem[] } };
const plansOf = (plans: PlanItem[]) => ({
	plans: { listInTransaction: () => plans },
});
function depsOf() {
	return { continuity: noPlans } as unknown as DialogueDeps;
}

const lines = (deps: DialogueDeps) =>
	stateLinesInTransaction(deps, {} as Database, {
		conversationId: "main",
		nowMs,
		lastAt: null,
		lastAgent: null,
		state: null,
	});

test("the resources the screen presents are named in display order, and none outside the frame", () => {
	const state = stateProjectionInTransaction(depsOf(), {} as Database, {
		conversationId: "main",
		nowMs,
		lastAt: null,
		lastAgent: null,
		state: null,
		run: { sourceKind: "scheduled" } as never,
		screenLines: [
			{ text: "- a4 画像「図 a11」", resource: "a4" },
			{ text: "- a3（直前の返事で示した）", resource: "a3" },
			{ text: "- 画面「a7」" },
			{
				text: "- [設計書](eumenes://documents/30000000-a314-4000-8000-000000000001)",
			},
			{ text: "- a5（表示枠外）", resource: "a5" },
		],
	});
	expect(state.lines.join("\n")).not.toContain("仕事:");
	expect(state.resources).toEqual(["a4", "a3"]);
});

const plan = (text: string, extra: Partial<PlanItem> = {}): PlanItem => ({
	id: text,
	conversationId: "main",
	kind: "plan",
	text,
	dueAt: null,
	state: "open",
	revision: 1,
	createdAt: "2026-10-29T10:00:00.000Z",
	lastTouchedAt: "2026-10-29T10:00:00.000Z",
	evidence: [],
	memoryItemIds: [],
	...extra,
});

test("`## State` lists the plans soonest first with their date and the goals by slot, after the other fields", () => {
	const deps = depsOf();
	Object.assign(deps, {
		continuity: plansOf([
			plan("水曜に歯医者", { dueAt: "2026-11-25" }),
			plan("先週の買い物", {
				dueAt: "2026-10-20",
				state: "awaiting_confirmation",
			}),
		]),
		agency: {
			goalSlotsInTransaction: () => [
				{ slot: 1, text: "毎朝ストレッチを続ける", state: "進行中" },
			],
		},
	});
	const text = lines(deps).join("\n");
	expect(text).toContain(
		"予定:\n- p1 水曜に歯医者（2026-11-25）\n- p2 先週の買い物（2026-10-20、確認待ち）",
	);
	expect(text).toContain("目標:\n- 枠1 毎朝ストレッチを続ける（進行中）");
	expect(text.indexOf("予定:")).toBeLessThan(text.indexOf("目標:"));
});

test("the plans keep within their tokens, and every goal slot is shown with its words cut to their head", () => {
	const deps = depsOf();
	const long = "目標の内容を長めに書いたもの。".repeat(20);
	Object.assign(deps, {
		continuity: plansOf(
			Array.from({ length: 40 }, (_, i) =>
				plan(`予定の内容その${i + 1}を少し長めに書いたもの`, {
					dueAt: `2026-11-${String((i % 28) + 1).padStart(2, "0")}`,
				}),
			),
		),
		agency: {
			goalSlotsInTransaction: () =>
				Array.from({ length: 10 }, (_, i) => ({
					slot: i + 1,
					text: i === 0 ? "短い目標" : long,
					state: "進行中",
				})),
		},
	});
	const text = lines(deps).join("\n");
	const plans = text.slice(text.indexOf("予定:"), text.indexOf("目標:"));
	expect(estimateTextTokens(plans.trimEnd())).toBeLessThanOrEqual(PLAN_TOKENS);
	expect(plans).toContain("- p1 ");
	expect(plans).not.toContain("- p40 ");
	// A full list of plans takes nothing from the goals: all ten slots are there.
	const goals = text.slice(text.indexOf("目標:")).split("\n").slice(1);
	expect(goals).toHaveLength(10);
	expect(goals[0]).toBe("- 枠1 短い目標（進行中）");
	expect(goals[9]).toBe(
		`- 枠10 ${long.slice(0, GOAL_LINE_CHARS - 1)}…（進行中）`,
	);
});

test("when memory cannot say which topics are suppressed, the plans and goals are not shown", () => {
	const deps = depsOf();
	Object.assign(deps, {
		continuity: plansOf([plan("歯医者", { dueAt: "2026-11-25" })]),
		memory: {
			suppressionsInTransaction: () => {
				throw new Error("memory_blocked");
			},
		},
		agency: {
			goalSlotsInTransaction: () => [
				{ slot: 1, text: "毎朝ストレッチ", state: "進行中" },
			],
		},
	});
	const text = lines(deps).join("\n");
	expect(text).not.toContain("予定:");
	expect(text).not.toContain("目標:");
	expect(text).toContain("今: ");
});

test("a plan or goal that names a topic the user asked not to be brought up is not shown", () => {
	const deps = depsOf();
	Object.assign(deps, {
		continuity: plansOf([plan("元カノと食事"), plan("歯医者")]),
		memory: {
			suppressionsInTransaction: () => ({ terms: ["元カノ"], facts: [] }),
		},
		agency: {
			goalSlotsInTransaction: () => [
				{ slot: 2, text: "元カノに連絡する", state: "進行中" },
			],
		},
	});
	const text = lines(deps).join("\n");
	expect(text).toContain("歯医者");
	expect(text).not.toContain("元カノ");
	expect(text).not.toContain("目標:");
});

test("the plans `## State` shows are named, and `planIds` names them", () => {
	const deps = depsOf();
	const plans = Array.from({ length: 40 }, (_, i) =>
		plan(`予定の内容その${i + 1}を少し長めに書いたもの`, {
			dueAt: `2026-11-${String((i % 28) + 1).padStart(2, "0")}`,
		}),
	);
	Object.assign(deps, { continuity: plansOf(plans) });
	const { lines: shown, planIds } = planGoalFields(deps, {} as Database);
	// The ids are of the plan lines kept within the bound, in the order shown.
	expect(planIds.length).toBe(
		shown.filter((line) => /^- p\d+ /.test(line)).length,
	);
	expect(planIds.length).toBeGreaterThan(0);
	expect(planIds.length).toBeLessThan(plans.length);
	expect(planIds[0]).toBe(plans.find((p) => p.dueAt === "2026-11-01")!.id);
	// Goals have no plan id.
	expect(planGoalFields(depsOf(), {} as Database)).toEqual({
		lines: [],
		planIds: [],
	});
});

test("terminalState returning null adds zero lines under 仕事", () => {
	const minimalDeps = depsOf();
	const baseInput = {
		conversationId: "c1",
		nowMs: Date.UTC(2026, 11, 6, 12, 0),
		lastAt: null,
		lastAgent: null,
		state: null,
		agencyLines: [],
	};
	const baseline = stateLinesInTransaction(
		minimalDeps,
		{} as Database,
		baseInput,
	);
	const withNull = stateLinesInTransaction(
		{ ...minimalDeps, terminalState: () => null },
		{} as Database,
		baseInput,
	);
	expect(withNull).toEqual(baseline);
});

test("terminalState renders live activity and bounded recent events under 仕事", () => {
	const deps = {
		...depsOf(),
		terminalState: () => ({
			alive: true,
			activity: "working",
			activePrompt: "一行目\n二行目",
			recentEvents: [
				{
					seq: 1,
					kind: "stopped",
					source: "request",
					attemptId: "req-1",
					reason: "interrupted_by_person",
					summary: null,
					files: [],
				},
				{
					seq: 2,
					kind: "steered",
					source: "manual",
					attemptId: "req-1",
					reason: "manual_correction",
					summary: "ぷにぷにドロップのルールで直して",
					files: [],
				},
				{
					seq: 3,
					kind: "completed",
					source: "manual",
					attemptId: "req-1",
					reason: null,
					summary: "x".repeat(250),
					files: ["a.ts", "b.ts", "c.ts", "d.ts"],
				},
			],
		}),
	} as unknown as DialogueDeps;
	const lines = stateLinesInTransaction(deps, {} as Database, {
		conversationId: "c1",
		nowMs: Date.UTC(2026, 11, 6, 12, 0),
		lastAt: null,
		lastAgent: null,
		state: null,
		agencyLines: [],
	});
	expect(lines).toContain("仕事:");
	expect(
		lines.some((l) => l.includes("対話端末: 作業中（一行目 二行目）")),
	).toBe(true);
	expect(lines.some((l) => l.includes("停止/依頼/interrupted_by_person"))).toBe(
		true,
	);
	expect(lines.some((l) => l.includes("Steer/手動/manual_correction"))).toBe(
		true,
	);
	const completedLine = lines.find((l) => l.includes("完了/手動"))!;
	expect(completedLine).toContain("[変更4件: a.ts, b.ts, c.ts など]");
	expect(completedLine).not.toContain("x".repeat(205));
});

test("terminalState keeps newest events and never evicts handoff when exceeding STATE_LIMITS.work", () => {
	const deps = {
		...depsOf(),
		terminalState: () => ({
			alive: true,
			activity: "idle",
			activePrompt: null,
			recentEvents: Array.from({ length: 8 }, (_, idx) => ({
				seq: idx + 1,
				kind: "completed" as const,
				source: "manual" as const,
				attemptId: null,
				reason: null,
				summary: `ev-${idx + 1}`,
				files: [],
			})),
		}),
	} as unknown as DialogueDeps;
	const lines = stateLinesInTransaction(deps, {} as Database, {
		conversationId: "c-budget",
		nowMs: Date.UTC(2026, 11, 6, 12, 0),
		lastAt: null,
		lastAgent: null,
		state: null,
		agencyLines: [],
		handoff: "引き継ぎ中の作業",
	});
	expect(lines).toContain("- 引き継ぎ中の作業");
	// 8 work lines max: 1 handoff + 1 status + 5 events (newest: ev-4..ev-8, max 5 events)
	expect(lines.some((l) => l.includes("ev-8"))).toBe(true);
	expect(lines.some((l) => l.includes("ev-1"))).toBe(false);
});
