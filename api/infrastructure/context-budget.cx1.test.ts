import { expect, test } from "bun:test";
import {
	EVENT_SHARE_OF_LOG,
	estimateJsonTokens,
	estimateMessageTokens,
	estimateTextTokens,
	exchangeEnd,
	headWithin,
	logTargets,
	planWindow,
} from "./context-budget";

const lookup = [
	{
		id: "call-1",
		type: "function",
		function: { name: "lookup", arguments: '{"id":"r2"}' },
	},
];

test.each([
	["", 0],
	["漢字かなカナ、Ａ", 8],
	["abcd", 1],
	["abcde", 2],
	["😀", 1],
	["a語😀", 3],
] as const)("estimates text %j as %i tokens", (text, tokens) => {
	expect(estimateTextTokens(text)).toBe(tokens);
});

test.each([
	[undefined, 0],
	["", 1],
	[{}, 1],
	[["", {}], 4],
	[{ text: "文😀" }, 7],
	[{ text: 'a"b\n' }, 7],
	[lookup, 34],
] as const)("estimates JSON %j as %i tokens", (value, tokens) => {
	expect(estimateJsonTokens(value)).toBe(tokens);
});

test("message estimates include request framing, per-message framing, images and tool calls", () => {
	expect(estimateMessageTokens([])).toBe(3);
	expect(estimateMessageTokens([{ content: "" }])).toBe(7);
	expect(estimateMessageTokens([{ content: "a" }, { content: "b" }])).toBe(13);
	expect(
		estimateMessageTokens([{ content: "", images: [{}, { name: "map.png" }] }]),
	).toBe(3_207);
	expect(estimateMessageTokens([{ content: "", tool_calls: lookup }])).toBe(41);
});

const explicitReserve = { window: 32_768, output: 8_192 };
const smallPlanningWindow = {
	...explicitReserve,
	planned: 26_214,
	workMin: 6_553,
};

test("the CX1 reference plan fixes the rounded budgets and log targets", () => {
	expect(planWindow({ ...explicitReserve, fixed: 2_048 })).toEqual({
		...smallPlanningWindow,
		fixed: 2_048,
		room: 9_421,
		sections: {
			profile: 2_355,
			episode: 753,
			log: 4_522,
			state: 753,
			now: 1_036,
		},
		log: { cap: 4_522, high: 4_522, low: 2_261, keep: 2_261 },
		usable: true,
	});
});

test("one more fixed token crosses the usable room boundary", () => {
	expect(planWindow({ ...explicitReserve, fixed: 3_469 })).toEqual({
		...smallPlanningWindow,
		fixed: 3_469,
		room: 8_000,
		sections: {
			profile: 2_000,
			episode: 640,
			log: 3_840,
			state: 640,
			now: 880,
		},
		log: { cap: 3_840, high: 3_840, low: 1_920, keep: 1_920 },
		usable: true,
	});
	expect(planWindow({ ...explicitReserve, fixed: 3_470 })).toEqual({
		...smallPlanningWindow,
		fixed: 3_470,
		room: 7_999,
		sections: {
			profile: 1_999,
			episode: 639,
			log: 3_839,
			state: 639,
			now: 879,
		},
		log: { cap: 3_839, high: 3_839, low: 1_919, keep: 1_919 },
		usable: false,
	});
});

test("an absent or null output reserve uses the default with capped sections", () => {
	const input = { window: 262_144, fixed: 3_000 };
	const expected = {
		...input,
		planned: 209_715,
		output: 8_192,
		workMin: 52_428,
		room: 146_095,
		sections: {
			profile: 12_000,
			episode: 2_000,
			log: 20_000,
			state: 2_000,
			now: 3_000,
		},
		log: { cap: 20_000, high: 10_000, low: 5_000, keep: 4_000 },
		usable: true,
	};
	expect(planWindow(input)).toEqual(expected);
	expect(planWindow({ ...input, output: null })).toEqual(expected);
});

test("an explicit zero output reserve is honored", () => {
	expect(planWindow({ window: 32_768, fixed: 2_048, output: 0 })).toEqual({
		...smallPlanningWindow,
		output: 0,
		fixed: 2_048,
		room: 17_613,
		sections: {
			profile: 4_403,
			episode: 1_409,
			log: 8_454,
			state: 1_409,
			now: 1_937,
		},
		log: { cap: 8_454, high: 8_454, low: 4_227, keep: 4_000 },
		usable: true,
	});
});

test("an exhausted window clamps the room and every section to zero", () => {
	expect(planWindow({ window: 100, fixed: 0 })).toEqual({
		window: 100,
		planned: 80,
		output: 8_192,
		fixed: 0,
		workMin: 20,
		room: 0,
		sections: { profile: 0, episode: 0, log: 0, state: 0, now: 0 },
		log: { cap: 0, high: 0, low: 0, keep: 0 },
		usable: false,
	});
});

test.each([
	[7_999, 7_999, 3_999, 3_999],
	[8_000, 8_000, 4_000, 4_000],
	[8_002, 8_002, 4_001, 4_000],
	[9_999, 9_999, 4_999, 4_000],
	[10_000, 10_000, 5_000, 4_000],
	[10_001, 10_000, 5_000, 4_000],
] as const)(
	"log cap %i gives high %i, low %i and keep %i",
	(cap, high, low, keep) => {
		expect(logTargets(cap)).toEqual({ cap, high, low, keep });
	},
);

test.each([
	["", 0, undefined, "", false],
	["字", 0, undefined, "…", true],
	["字", 0, "", "", true],
	["あいうえ", 2, undefined, "あ…", true],
	["あいうえ", 3, undefined, "あい…", true],
	["あいうえ", 4, undefined, "あいうえ", false],
	["あいうえ", 5, undefined, "あいうえ", false],
	["a😀bcde", 1, "", "a", true],
	["a😀bcde", 2, undefined, "a😀…", true],
	// When even the marker exceeds the budget, the legacy result is the marker alone.
	["日本", 1, "省略", "省略", true],
] as const)(
	"cuts %j at %i tokens with marker %j to %j (cut %j)",
	(input, limit, marker, text, cut) => {
		expect(headWithin(input, limit, marker)).toEqual({ text, cut });
	},
);

test("exchange boundaries keep tool replies with their exchange and respect the supplied end", () => {
	const roles = [
		"assistant",
		"user",
		"user",
		"assistant",
		"tool",
		"assistant",
		"user",
	];
	expect(exchangeEnd(roles, 0, roles.length)).toBe(1);
	expect(exchangeEnd(roles, 1, roles.length)).toBe(2);
	expect(exchangeEnd(roles, 2, roles.length)).toBe(6);
	expect(exchangeEnd(roles, 2, 5)).toBe(5);
	expect(exchangeEnd(roles, 6, roles.length)).toBe(7);
});

test("a synthetic conversation combines planning, exchange boundaries, event cuts and estimates", () => {
	type FixtureMessage = Parameters<typeof estimateMessageTokens>[0][number] & {
		role: string;
		ref: string;
		tool_call_id?: string;
	};
	const reply = {
		role: "assistant",
		content: `${"資料".repeat(192)}😀`,
		ref: "a2",
	};
	const messages: FixtureMessage[] = [
		{ role: "assistant", content: "前置き", ref: "a0" },
		{ role: "user", content: "保留", ref: "u1" },
		{ role: "user", content: "確認", ref: "u2" },
		{ role: "assistant", content: "", tool_calls: lookup, ref: "a2-call" },
		{ role: "tool", content: "資料 r2", tool_call_id: "call-1", ref: "r2" },
		reply,
		{ role: "user", content: "次は？", images: [{}], ref: "u3" },
	];
	const roles = messages.map(({ role }) => role);
	const firstEnd = exchangeEnd(roles, 0, roles.length);
	const secondEnd = exchangeEnd(roles, firstEnd, roles.length);
	const exchangeEndIndex = exchangeEnd(roles, secondEnd, roles.length);
	expect([firstEnd, secondEnd, exchangeEndIndex]).toEqual([1, 2, 6]);

	const { log, usable } = planWindow({ ...explicitReserve, fixed: 3_469 });
	const eventLimit = Math.floor(log.cap * EVENT_SHARE_OF_LOG);
	expect({ usable, eventLimit }).toEqual({ usable: true, eventLimit: 384 });
	const cutReply = headWithin(reply.content, eventLimit);
	const retainedText = `${"資料".repeat(191)}資…`;
	expect(cutReply).toEqual({ text: retainedText, cut: true });

	const retained: FixtureMessage[] = [
		...messages.slice(secondEnd, exchangeEndIndex - 1),
		{ ...reply, content: cutReply.text },
		...messages.slice(exchangeEndIndex),
	];
	expect(retained).toEqual([
		{ role: "user", content: "確認", ref: "u2" },
		{ role: "assistant", content: "", tool_calls: lookup, ref: "a2-call" },
		{ role: "tool", content: "資料 r2", tool_call_id: "call-1", ref: "r2" },
		{ role: "assistant", content: retainedText, ref: "a2" },
		{ role: "user", content: "次は？", images: [{}], ref: "u3" },
	]);
	expect(estimateMessageTokens(messages)).toBe(2_063);
	expect(estimateMessageTokens(retained)).toBe(2_049);
});
