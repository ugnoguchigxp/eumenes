import { expect, test } from "bun:test";
import {
	evaluateUpdate,
	planningCanStart,
	validatePreparedPlan,
	validatePreparation,
	type PreparationDocument,
} from "../preparation";

const a = "a".repeat(64);
const b = "b".repeat(64);
function materials(): PreparationDocument {
	return {
		sourceRevision: a,
		basis: a,
		scope: ["limit.ts"],
		requirements: [
			{
				id: "R1",
				source: crypto.randomUUID(),
				excerpt: "100を拒否",
				condition: "100を拒否",
				mandatory: true,
			},
		],
		internal: [
			{
				id: "I1",
				path: "limit.ts",
				symbol: "accepts",
				start: 1,
				end: 1,
				digest: a,
				fact: "境界",
			},
		],
		assessment: [],
		external: [],
		externalStatus: "不要",
		design: "保存前の判定",
		outside: [],
		unknowns: [],
		decisions: [{ id: "D1", text: "境界を修正", basis: ["R1", "I1"] }],
		instruction: "計画を作成",
	};
}
function draft() {
	const base = {
		assignee: "claude-code",
		workspaceRef: "test",
		conditions: ["R1"],
		readablePaths: ["limit.ts"],
	};
	return {
		design: "境界",
		plan: "変更と検査",
		conditions: [{ id: "R1", text: "100は拒否" }],
		tasks: [
			{
				...base,
				id: "edit",
				label: "実装",
				mode: "edit",
				after: [],
				writablePaths: ["limit.ts"],
			},
			{
				...base,
				id: "verify",
				label: "検査",
				mode: "verify",
				after: ["edit"],
				writablePaths: [],
				checks: [["test", "./limit.test.ts"]],
			},
		],
		delegations: [],
	};
}

test("adoption requires issued evidence, every mandatory condition and one ordered assignee", () => {
	const body = materials();
	expect(validatePreparation(body)).toEqual(body);
	expect(() =>
		validatePreparation({
			...body,
			decisions: [{ id: "D1", text: "修正", basis: ["F9"] }],
		}),
	).toThrow();
	expect(validatePreparedPlan(draft(), body, "claude-code").tasks).toHaveLength(
		2,
	);
	expect(() => validatePreparedPlan(draft(), body, "codex-cli")).toThrow();
	const unordered = draft();
	unordered.tasks[1]!.after = [];
	expect(() => validatePreparedPlan(unordered, body, "claude-code")).toThrow(
		"project_plan_invalid",
	);
	const dropped = draft();
	dropped.conditions[0]!.id = "other";
	for (const task of dropped.tasks) task.conditions = ["other"];
	expect(() => validatePreparedPlan(dropped, body, "claude-code")).toThrow();
	const unread = draft();
	unread.tasks.pop();
	expect(() => validatePreparedPlan(unread, body, "claude-code")).toThrow();
	const external = {
		...unread,
		conditions: [{ id: "R1", text: "変更しない", verification: "external" }],
	};
	expect(
		validatePreparedPlan(external, body, "claude-code").conditions[0],
	).toEqual({
		id: "R1",
		text: "100を拒否",
		verification: "external",
		mandatory: true,
	});
});

test("plan-only, changed contact and an elapsed expiry grant no implementation", () => {
	const plan = validatePreparedPlan(draft(), materials(), "claude-code");
	const ref = {
		id: crypto.randomUUID(),
		sessionRef: crypto.randomUUID(),
		digest: a,
		assignee: "claude-code",
		expiresAt: 100,
		contactGeneration: 2,
	} as const;
	expect(
		planningCanStart({ ...plan, preparation: { ...ref, goal: "plan" } }, 99, 2),
	).toBe(false);
	for (const [now, generation, allowed] of [
		[99, 2, true],
		[100, 2, false],
		[101, 2, false],
		[99, 3, false],
	] as const) {
		expect(
			planningCanStart(
				{ ...plan, preparation: { ...ref, goal: "implementation" } },
				now,
				generation,
			),
		).toBe(allowed);
	}
});

test("evaluate changed findings and new findings independently and do not refresh unrelated evidence", () => {
	const first = evaluateUpdate(
		null,
		{ "limit.ts": a, "other.ts": a },
		"v1",
		[],
		[
			{
				id: "F1",
				path: "limit.ts",
				symbol: "accepts",
				text: "境界",
				dependencies: [],
			},
			{
				id: "F2",
				path: "other.ts",
				symbol: "save",
				text: "永続化",
				dependencies: [],
			},
		],
	);
	const next = evaluateUpdate(
		first.snapshot,
		{ "limit.ts": b, "other.ts": a },
		"v2",
		[{ id: "F1", verdict: "resolved", observation: "100を拒否" }],
		[
			{
				id: "F3",
				path: "limit.ts",
				symbol: "accepts",
				text: "NaN",
				dependencies: [],
			},
		],
	);
	expect(next.changes.map(({ id, state }) => [id, state])).toEqual([
		["F1", "resolved"],
		["F3", "open"],
	]);
	expect(next.snapshot.findings.find(({ id }) => id === "F2")).toEqual(
		first.snapshot.findings[1],
	);
	expect(
		evaluateUpdate(
			next.snapshot,
			{ "limit.ts": b, "other.ts": a },
			"v2",
			[],
			[],
		).changes,
	).toEqual([]);
	const missing = evaluateUpdate(
		next.snapshot,
		{ "other.ts": a },
		"v3",
		[],
		[],
	);
	expect(missing.snapshot.findings.find(({ id }) => id === "F1")?.state).toBe(
		"recheck",
	);
});
