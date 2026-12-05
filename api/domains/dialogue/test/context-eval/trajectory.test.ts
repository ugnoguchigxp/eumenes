import { expect, test } from "bun:test";
import { messageIssues } from "../../eval/context/message-invariants";
import { promptHash } from "../../eval/context/prefix-stability";
import {
	DEFAULT_TRAJECTORY,
	SMALL_WINDOW_TRAJECTORY,
	type TrajectoryCall,
	playTrajectory,
} from "../../eval/context/trajectory";
import { sectionLines } from "../generation.fixture";
import { openSeedWiring } from "./store-wiring";

async function play(trajectory: Parameters<typeof playTrajectory>[1]) {
	const wiring = await openSeedWiring();
	try {
		return await playTrajectory(wiring, trajectory);
	} finally {
		await wiring.close();
	}
}

/** The last message of a generation: `## State`, then `## Host notice` or `## User`. */
const lastOf = (call: TrajectoryCall): string =>
	call.input.messages.at(-1)!.content;
/** The lines of one `## ` section of a generation's last message. */
const sectionOf = (call: TrajectoryCall, heading: string): string[] =>
	sectionLines(lastOf(call), heading);
/** The `## Memory` lines a generation shows (its own message, or the head of the last one). */
const memoryOf = (call: TrajectoryCall): string[] =>
	call.input.messages.flatMap((m) => sectionLines(m.content, "Memory"));

test("the default trajectory is twelve generations that keep the message invariants", async () => {
	const calls = await play(DEFAULT_TRAJECTORY);
	expect(calls.map((c) => c.label)).toEqual(
		Array.from({ length: 12 }, (_, i) => `g${i + 1}`),
	);
	for (const call of calls) expect(messageIssues(call.input)).toEqual([]);
	// The same code gives the same messages.
	const again = await play(DEFAULT_TRAJECTORY);
	expect(again.map((c) => promptHash(c.input.messages))).toEqual(
		calls.map((c) => promptHash(c.input.messages)),
	);
});

test("the system part stays the same and the recent conversation stays within the epoch cut bound", async () => {
	const calls = await play(DEFAULT_TRAJECTORY);
	const system = calls[0]!.input.messages[0]!.content;
	for (const call of calls) {
		expect(call.input.messages[0]!.content).toBe(system);
		// Between the system part and the last message: `## Memory` (a user message of its own) and the working epoch.
		const window = call.input.messages
			.slice(1, -1)
			.filter((m) => !m.content.startsWith("## Memory\n"));
		// A cut comes once more than five exchanges are held (`workingLimits`).
		expect(window.filter((m) => m.role === "user").length).toBeLessThanOrEqual(
			call.input.harness.history.users ?? 5,
		);
	}
});

test("the fallback budget cuts after five exchanges and a long silence keeps the same summary", async () => {
	const calls = await play(DEFAULT_TRAJECTORY);
	expect(calls.map((c, i) => [`g${i + 1}`, c.cut?.reason ?? null])).toEqual(
		calls.map((_, i) => [`g${i + 1}`, i === 7 ? "over_limit" : null]),
	);
	// The gap is said in the state, once.
	expect(sectionOf(calls[8]!, "State")[0]).toMatch(/（前の発言から37分）$/);
	expect(sectionOf(calls[9]!, "State")[0]).not.toContain("前の発言から");
	const summary = (call: TrajectoryCall) =>
		call.input.messages.flatMap((message) =>
			sectionLines(message.content, "Summary"),
		);
	expect(summary(calls[7]!)).not.toHaveLength(0);
	expect(summary(calls[8]!)).toEqual(summary(calls[7]!));
});

test("a memory saved after the profile was drawn waits until a cut draws `## Memory` again", async () => {
	const calls = await play(DEFAULT_TRAJECTORY);
	for (const n of [3, 4, 5, 6, 7])
		expect(memoryOf(calls[n - 1]!).join("\n")).not.toContain("辛い物が好き");
	// The eighth generation is cut (past five exchanges): the waiting memory joins `## Memory` there.
	expect(memoryOf(calls[7]!).join("\n")).toContain("辛い物が好き");
});

test("a notice of the finished work and a timer are the host notice of their own generation", async () => {
	const calls = await play(DEFAULT_TRAJECTORY);
	// The work is the agent's own assignment: the state has no line of it, and a notice only talks.
	for (const call of calls)
		expect(
			sectionLines(call.input.routed?.state ?? "", "State").filter((line) =>
				/^- t\d+ /.test(line),
			),
		).toEqual([]);
	expect(calls[5]!.input.final).toEqual({ kind: "fixed" });
	expect(calls[5]!.input.routed).toBeUndefined();
	expect(sectionOf(calls[5]!, "Host notice")).toEqual([
		"- kind: notice",
		"- text: 頼まれた画像ができました",
	]);
	expect(calls[7]!.input.final).toEqual({ kind: "fixed" });
	expect(sectionOf(calls[7]!, "Host notice")).toEqual([
		"- kind: timer",
		"- text: 三分のタイマーが鳴りました",
	]);
});

test("long exchanges pass the hard limit and the host cuts the recent conversation to the newest few", async () => {
	const calls = await play(SMALL_WINDOW_TRAJECTORY);
	const reasons = calls.map((c) => c.cut?.reason ?? null);
	expect(reasons).toContain("over_limit");
	const at = reasons.indexOf("over_limit");
	expect(calls[at]!.input.messages.length).toBeLessThan(
		calls[at - 1]!.input.messages.length,
	);
	const last = calls
		.at(-1)!
		.input.messages.map((m) => m.content)
		.join("\n");
	expect(last).not.toMatch(/(^|\n)1件目の相談/);
	expect(last).toContain("19件目の相談");
	for (const call of calls) expect(messageIssues(call.input)).toEqual([]);
});
