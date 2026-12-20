import { expect, test } from "bun:test";
import { pairs, pilot, type PairId } from "./evaluation/cases";
import { consult, runScenario } from "./evaluation/consultation";
import { expectedRouting, singleEffects } from "./evaluation/expectations";
import {
	routingExample,
	routingInputs,
	type Group,
} from "./evaluation/routing";
import { sha256Hex } from "../../infrastructure/digest";

const sides = ["A", "B"] as const;
const ids = Object.keys(pairs) as PairId[];
const fixed = {
	text: "根拠を確認します。",
	kind: "explain",
	basis: ["r1"],
	goalRef: null,
};

test("the frozen C14 inputs and independent routing key cover five distinct groups of ten", () => {
	const texts = new Set<string>();
	const snapshot = [];
	for (const group of Object.keys(routingInputs) as Group[]) {
		expect(routingInputs[group]).toHaveLength(10);
		expect(expectedRouting[group]).toHaveLength(10);
		for (let i = 0; i < 10; i++) {
			const input = routingExample(group, i);
			const key = expectedRouting[group][i]!;
			expect(Object.keys(input)).toEqual(["text", "context"]);
			expect(key.route === "ordinary").toBe(group === "ordinary");
			expect(key.clarify).toBe(group === "unclear");
			texts.add(input.text);
			snapshot.push([input, key]);
		}
	}
	expect(texts.size).toBe(50);
	expect(sha256Hex(JSON.stringify(snapshot))).toBe(
		"e710838009eed82ed85f36d6a1ee2520f2d60b5a781a0d5bb5253b44015469a4",
	);
});

test("the two sides of each pair differ in exactly one record or user turn", () => {
	expect(ids.filter((id) => id.startsWith("D"))).toHaveLength(12);
	expect(ids.filter((id) => id.startsWith("M"))).toEqual(
		Object.keys(singleEffects) as PairId[],
	);
	const snapshot = ids.map((id) => {
		const inputs = sides.map((side) => pairs[id](side));
		const rows = inputs.map(({ records, turns }) => [
			...records.map((r) => JSON.stringify(r)),
			...turns,
		]);
		expect(rows[0]).toHaveLength(rows[1]!.length);
		expect(rows[0]!.filter((row, i) => row !== rows[1]![i])).toHaveLength(1);
		return [id, inputs];
	});
	expect(sha256Hex(JSON.stringify([snapshot, singleEffects]))).toBe(
		"f14837e260c13bb9dcc38f1bd02f5ab641de499634862d473d41397b73f55702",
	);
});

test("each pilot uses the real reply loop, isolates the next conversation and discloses only evidence and actual turns", async () => {
	const seen: string[] = [];
	for (const id of pilot) {
		for (const side of sides) {
			const trial = pairs[id](side);
			const records = [...trial.records];
			const calls: string[] = [];
			await runScenario(
				trial,
				async (messages, schema) => {
					expect(messages.map((m) => m.role)).toEqual(["system", "user"]);
					expect(messages[0]!.content).toContain("目的や事実");
					expect(JSON.stringify(schema)).not.toContain("operation");
					const input = JSON.parse(messages[1]!.content);
					expect(input).toEqual({
						materials: records.map((m, i) => ({ ref: `r${i + 1}`, ...m })),
						input: {
							ref: `r${records.length + 1}`,
							text: trial.turns[calls.length],
						},
					});
					calls.push(input.input.text);
					return JSON.stringify({ ...fixed, text: `回答${calls.length}` });
				},
				(reply, index) => {
					records.push(
						{ kind: "user", text: trial.turns[index]! },
						{ kind: "assistant", text: reply.text },
					);
					seen.push(reply.text);
				},
				AbortSignal.timeout(2000),
			);
			expect(calls).toEqual(trial.turns);
			expect(trial.records.length).toBe(records.length - 2 * calls.length);
		}
	}
	expect(seen).toHaveLength(14);
});

test("out-of-scope evidence, side effects, and late results never become the next turn", async () => {
	for (const invalid of [
		{ ...fixed, basis: ["r99"] },
		{ ...fixed, goalRef: "unissued" },
		{ ...fixed, goalRef: "r3" },
		{ ...fixed, operation: "approve" },
		{ ...fixed, toolCalls: [] },
		{ ...fixed, text: " " },
	]) {
		const outputs: unknown[] = [];
		await expect(
			runScenario(
				pairs.D11("A"),
				async () => invalid,
				(a) => outputs.push(a),
				AbortSignal.timeout(1000),
			),
		).rejects.toThrow();
		expect(outputs).toEqual([]);
	}
	const controller = new AbortController();
	await expect(
		consult(
			pairs.D05("A").records,
			"次は？",
			async () => {
				controller.abort(new Error("cancelled"));
				return fixed;
			},
			controller.signal,
		),
	).rejects.toThrow("cancelled");
});
