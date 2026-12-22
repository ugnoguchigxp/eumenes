import { expect, test } from "vitest";
import { shoalBody } from "../shoal/body";
import type { ShoalPlan } from "../shoal/flock";
import { shoalFish } from "../shoal/kinds";
import { createShoal, FISH_STRIDE } from "../shoal/rules";
import { TOP } from "../shoal/steer";
import { away, none, plan, STEP } from "./shoals";

test("a travelling shoal swims one way, a ball circles, and the fish of a reef go each their own", () => {
	const run = (over: Partial<ShoalPlan>) => {
		const shoal = createShoal(plan(over));
		const seen: ReturnType<typeof shoal.measure>[] = [];
		for (let k = 1; k <= 24 * 14; k++) {
			shoal.step(STEP, k * STEP, away, none);
			if (k > 24 * 6) seen.push(shoal.measure());
		}
		const middle = (list: number[]) =>
			list.toSorted((a, b) => a - b)[list.length >> 1]!;
		return {
			order: middle(seen.map((m) => m.order)),
			swirl: middle(seen.map((m) => m.swirl)),
			spread: middle(seen.map((m) => m.spread)),
		};
	};
	const travel = run({});
	expect(travel.order).toBeGreaterThan(0.8);
	const ball = run({
		mood: "ball",
		count: 1100,
		half: [2.8, 2.8, 2.8],
		apart: 1,
	});
	expect(ball.swirl).toBeGreaterThan(0.6);
	expect(ball.order).toBeLessThan(0.3);
	expect(ball.spread).toBeLessThan(3.5);
	const reef = run({ mood: "reef", fish: "reef", count: 200, half: [5, 2, 4] });
	expect(reef.order).toBeLessThan(0.5);
	expect(reef.spread).toBeLessThan(6);
}, 20_000);

test("a fright runs through the shoal as a wave, from fish to fish", () => {
	const shoal = createShoal(plan({ count: 1500, half: [7, 2.4, 2.4] }));
	for (let k = 1; k <= 48; k++) shoal.step(STEP, k * STEP, away, none);
	// All calm again, but for the few at one end.
	shoal.since.fill(1e6);
	const from = [
		Math.max(...Array.from(shoal.places).filter((_, i) => i % 3 === 0)),
		0,
		0,
	] as const;
	expect(shoal.startle(...from, 1.6, [-1, 0.1, 0])).toBeGreaterThan(2);
	let reached = 0;
	for (let k = 1; k <= 12; k++) {
		shoal.step(STEP, 2 + k * STEP, away, none);
		shoal.since.forEach((since, i) => {
			if (since > 40) return;
			reached = Math.max(
				reached,
				Math.hypot(
					shoal.places[i * 3]! - from[0],
					shoal.places[i * 3 + 1]!,
					shoal.places[i * 3 + 2]!,
				),
			);
		});
	}
	// Half a second on it is metres away, much farther than any of them has swum.
	expect(reached).toBeGreaterThan(3);
});

test("the same number gives the same shoal, and none leaves the water, however near its top", () => {
	const swum = (over: Partial<ShoalPlan>) => {
		const shoal = createShoal(plan({ count: 300, at: [0, -1.2, 0], ...over }));
		for (let k = 1; k <= 24 * 4; k++) shoal.step(STEP, k * STEP, away, none);
		const out = new Float32Array(300 * FISH_STRIDE);
		shoal.write(out, 0);
		return out;
	};
	const fish = swum({});
	expect(swum({})).toEqual(fish);
	expect(swum({ seed: 12 })).not.toEqual(fish);
	for (let i = 1; i < fish.length; i += FISH_STRIDE)
		expect(fish[i]!).toBeLessThanOrEqual(TOP + 1e-5);
});

test("a fish's body is whole: unit length, normals of length one, no corner missing", () => {
	for (const fish of shoalFish) {
		const { positions, normals, marks, index } = shoalBody(fish);
		const corners = positions.length / 3;
		expect(marks.length / 3).toBe(corners);
		const xs = positions.filter((_, i) => i % 3 === 0);
		expect(Math.max(...xs)).toBeCloseTo(0.5, 5);
		expect(Math.min(...xs)).toBeCloseTo(-0.5, 5);
		for (let i = 0; i < corners; i++)
			expect(Math.hypot(...normals.slice(i * 3, i * 3 + 3))).toBeCloseTo(1, 5);
		expect(Math.max(...index)).toBeLessThan(corners);
		expect(index.length % 3).toBe(0);
		// Few enough that thousands of them are drawn at once; those that live by the way fewer.
		expect(index.length / 3).toBeLessThanOrEqual(
			fish === "bream" || fish === "rattail" ? 160 : 260,
		);
	}
});
