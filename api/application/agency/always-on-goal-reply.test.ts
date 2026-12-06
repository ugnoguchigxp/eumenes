import { expect, test } from "bun:test";
import { z } from "zod";
import { MEMORY_REQUEST_TOOL } from "../../domains/dialogue";
import { goalMemoryTools } from "./always-on-goal-reply";
import { goalMemory } from "./goal-memory.fixture";

const design = { id: "goal-design-current", digest: "a".repeat(64) };

/** A goal host that records what it is asked: slot 1 is free, slot 2 holds a goal at revision 3 with a design. */
function goals(options: { memoryOffered?: boolean; design?: boolean } = {}) {
	const asked: unknown[][] = [];
	const passed: string[] = [];
	const slots = () => [
		{ slot: 1, goal: null, designNoteId: null, designDigest: null },
		{
			slot: 2,
			goal: { goalId: "g2", revision: 3 },
			designNoteId: options.design === false ? null : design.id,
			designDigest: options.design === false ? null : design.digest,
		},
	];
	const host = {
		list: slots,
		infoChanged() {},
		async register(slot: number | null, input: { desiredState: string }) {
			asked.push(["register", slot, input.desiredState]);
			return { id: "g2" };
		},
		async authorize(target: unknown, given: unknown) {
			asked.push(["authorize", target, given]);
		},
		async withdraw(target: unknown) {
			asked.push(["withdraw", target]);
		},
	};
	const user = "目標に登録して。README を直す。3番の設計で進めていいです。";
	const port = goalMemoryTools(
		{
			tools:
				options.memoryOffered === false
					? []
					: [{ name: "memory", description: "", parameters: {} }],
			async call(call) {
				passed.push(call.name);
				return { content: "passed" };
			},
		},
		host as never,
		() => ({ id: "m1", text: user }),
	);
	const call = async (name: string, args: unknown) =>
		JSON.parse(
			(
				await port.call(
					{ id: "c1", name, arguments: JSON.stringify(args) },
					new AbortController().signal,
				)
			).content,
		);
	const goal = (operation: Record<string, unknown>, quote?: string) => {
		const made = goalMemory(operation, quote);
		return call(made.name, made.args);
	};
	return { port, asked, passed, call, goal };
}

test("the goals are read and registered through `memory`, with no goal tool offered", async () => {
	const g = goals();
	expect(g.port.tools.map((tool) => tool.name)).toEqual(["memory"]);
	// Reading the slots needs no words of the user. The list holds the goals that are there, without what the host
	// resolves for the model, and the free slots by number.
	expect(await g.call("memory", { action: "goal_list" })).toEqual({
		slots: [
			{
				slot: 2,
				goal: { revision: 3 },
				designNoteId: design.id,
				progress: null,
			},
		],
		freeSlots: [1],
	});
	expect(
		await g.call("memory", {
			action: "goal_register",
			desiredState: "README を直す。",
			quote: "目標に登録して。README を直す。",
		}),
	).toMatchObject({ status: "registered" });
	expect(g.asked).toEqual([["register", null, "README を直す。"]]);
	// A change stands on the user's own words of this reply: the goal host's check, as before.
	expect(
		await g.goal({ action: "withdraw", slot: 2 }, "言っていない言葉"),
	).toEqual({ status: "refused", reason: "user_request_not_found" });
	expect(await g.goal({ action: "withdraw", slot: 2 })).toEqual({
		status: "refused",
		reason: "user_request_not_found",
	});
	expect(g.passed).toEqual([]);
});

test("flat permissions keep the request and scope quotes separate", async () => {
	const g = goals();
	const scope = {
		action: "goal_authorize_work",
		slot: 2,
		quote: "3番の設計で進めていいです。",
		workspaceRef: "fixture",
		workMode: "read",
		readablePaths: ["docs"],
		writablePaths: [],
		checkRefs: [],
	};
	expect(await g.call("memory", scope)).toMatchObject({
		reason: "invalid_goal_input",
		fields: [
			expect.objectContaining({ path: "permissionQuote", code: "required" }),
		],
	});
	expect(
		await g.call("memory", { ...scope, permissionQuote: "言っていない許可" }),
	).toEqual({
		status: "refused",
		reason: "permission_quote_not_found",
	});
	expect(
		await g.call("memory", { ...scope, permissionQuote: "進めていいです。" }),
	).toEqual({
		status: "refused",
		reason: "goal_worker_unavailable",
	});
	expect(g.asked).toEqual([]);
});

test("registration requires the desired outcome and the user's request before calling the goal host", async () => {
	const g = goals();
	const quote = "目標に登録して。README を直す。";
	for (const operation of [
		{ action: "register", slot: 1 },
		{ action: "register", slot: 1, desiredState: " " },
	])
		expect(await g.goal(operation, quote)).toEqual({
			status: "refused",
			reason: "invalid_goal_input",
		});
	const registration = {
		action: "register",
		slot: 1,
		desiredState: "README を更新し、初回起動手順が載っていれば達成。",
	};
	for (const forbiddenQuote of [undefined, "確認していない依頼"])
		expect(await g.goal(registration, forbiddenQuote)).toEqual({
			status: "refused",
			reason: "user_request_not_found",
		});
	expect(g.asked).toEqual([]);
	expect(await g.goal(registration, quote)).toMatchObject({
		status: "registered",
	});
	expect(g.asked).toEqual([["register", 1, registration.desiredState]]);
});

test("the model's memory schema requires desiredState for registration and accepts listing without it", () => {
	const schema = z.fromJSONSchema(MEMORY_REQUEST_TOOL.parameters);
	const register = (goal: Record<string, unknown>) => ({
		action: "goal_register",
		quote: "目標に登録してください",
		...goal,
	});
	expect(schema.safeParse(register({ slot: 1 })).success).toBe(false);
	expect(
		schema.safeParse(register({ desiredState: "受付票の確認を報告する" }))
			.success,
	).toBe(true);
	expect(schema.safeParse({ action: "goal_list" }).success).toBe(true);
});

test("a change names the slot only: the host fills the goal's id, its revision and the design's digest", async () => {
	const g = goals();
	const quote = "3番の設計で進めていいです。";
	expect(
		await g.goal(
			{ action: "authorize_mock", slot: 2, design: `note:${design.id}` },
			quote,
		),
	).toMatchObject({ status: "updated", action: "authorize_mock" });
	expect(g.asked).toEqual([
		["authorize", { slot: 2, goalId: "g2", revision: 3 }, design],
	]);
	// A design that is not the current one (or none named) is not permitted: the current note is told.
	for (const given of [{ design: "goal-design-old" }, {}])
		expect(
			await g.goal({ action: "authorize_mock", slot: 2, ...given }, quote),
		).toEqual({
			status: "refused",
			reason: "design_not_current",
			designNoteId: design.id,
		});
	expect(g.asked).toHaveLength(1);
	expect(await g.goal({ action: "withdraw", slot: 1 }, quote)).toEqual({
		status: "refused",
		reason: "goal_slot_empty",
	});
	expect(await g.goal({ action: "withdraw" }, quote)).toEqual({
		status: "refused",
		reason: "invalid_goal_input",
	});
});

test("a goal with no design yet is permitted with none, but not on a design the slot does not hold", async () => {
	const g = goals({ design: false });
	const quote = "3番の設計で進めていいです。";
	// The user was shown a design the slot no longer holds (it is being made again): no permission passes on to
	// whichever design comes next.
	expect(
		await g.goal(
			{ action: "authorize_mock", slot: 2, design: design.id },
			quote,
		),
	).toEqual({
		status: "refused",
		reason: "design_not_current",
		designNoteId: null,
	});
	expect(g.asked).toEqual([]);
	await g.goal({ action: "authorize_mock", slot: 2 }, quote);
	expect(g.asked).toEqual([
		["authorize", { slot: 2, goalId: "g2", revision: 3 }, null],
	]);
});

test("a goal operation is a `memory` request and nothing else: another operation or an unknown field is refused here", async () => {
	const g = goals();
	const base = goalMemory({ action: "list" }).args;
	for (const args of [
		{ ...base, operation: "read" },
		{ ...base, goalId: "g2" },
		{ ...base, goal: null },
	])
		expect(await g.call("memory", args)).toEqual({
			status: "refused",
			reason: "invalid_goal_input",
		});
	expect(g.passed).toEqual([]);
});

test("any other call is the conversation's, and `memory` is offered for the goals when the conversation offers none", async () => {
	const g = goals();
	const remember = { operation: "request", kind: "remember", what: "好み" };
	const said = { operation: "request", kind: "goal", what: "毎朝走りたい" };
	// A goal the user spoke of, with no operation, is the steward's as before.
	for (const args of [remember, said]) {
		const result = await g.port.call(
			{ id: "c", name: "memory", arguments: JSON.stringify(args) },
			new AbortController().signal,
		);
		expect(result.content).toBe("passed");
	}
	expect(g.passed).toEqual(["memory", "memory"]);

	const alone = goals({ memoryOffered: false });
	expect(alone.port.tools.map((tool) => tool.name)).toEqual(["memory"]);
	expect((await alone.goal({ action: "list" })).freeSlots).toEqual([1]);
	expect(await alone.call("memory", remember)).toEqual({
		status: "refused",
		reason: "memory_unavailable",
	});
	expect(alone.passed).toEqual([]);
});

test("the list keeps what a reply reads of a goal's progress: its state and questions, the heads of the attempt and reports, no evidence references", async () => {
	const long = "観測した内容。".repeat(100);
	const port = goalMemoryTools(
		{
			tools: [{ name: "memory", description: "", parameters: {} }],
			call: async () => ({ content: "" }),
		},
		{
			list: () => [
				{
					slot: 1,
					goal: { goalId: "g1", scopeKey: "s", revision: 2, status: "adopted" },
					designNoteId: null,
					designDigest: null,
					progressVersion: 9,
					progress: {
						state: "waiting",
						questions: [{ ref: "q1", question: "どちらにしますか？" }],
						attempt: {
							id: "a",
							request: "調べる",
							outcome: "partial",
							observed: long,
						},
						evidence: [{ ref: "e1", version: "1" }],
						reports: [
							{ id: "r1", text: "一つ目" },
							{ id: "r2", text: "二つ目" },
							{ id: "r3", text: long },
						],
					},
				},
			],
		} as never,
		() => undefined,
	);
	const listed = JSON.parse(
		(
			await port.call(
				{
					id: "c",
					name: "memory",
					arguments: JSON.stringify(goalMemory({ action: "list" }).args),
				},
				new AbortController().signal,
			)
		).content,
	);
	expect(listed.freeSlots).toEqual([]);
	const [slot] = listed.slots;
	expect(slot.goal).toEqual({ revision: 2, status: "adopted" });
	expect(slot).not.toHaveProperty("progressVersion");
	expect(slot.progress.state).toBe("waiting");
	expect(slot.progress.questions).toEqual([
		{ ref: "q1", question: "どちらにしますか？" },
	]);
	expect(slot.progress).not.toHaveProperty("evidence");
	expect(slot.progress.attempt).toEqual({
		request: "調べる",
		outcome: "partial",
		observed: `${long.slice(0, 299)}…`,
	});
	expect(slot.progress.reports).toEqual(["二つ目", `${long.slice(0, 299)}…`]);
});
