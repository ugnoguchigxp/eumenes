import { Vector3 } from "three";
import { expect, test } from "bun:test";
import { STEPS } from "../src/parts/creatures/poses";
import type { ShoalPlan } from "../src/parts/shoal/flock";
import { finned, looks } from "../src/parts/shoal/kinds";
import { createShoal, FISH_STRIDE } from "../src/parts/shoal/rules";
import { sortFish } from "../src/parts/shoal/sort";
import { TOP } from "../src/parts/shoal/steer";
import { cornersIn, creatureOf, posesOf } from "./creature-files";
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

/** Fish of one kind in a row away from the eye, a metre between them. */
function row(count: number) {
	const data = new Float32Array(count * FISH_STRIDE);
	for (let i = 0; i < count; i++)
		data.set([0, 0, -i, 0.2, 1, 0, 0, i, 0, 0, 1, i / count], i * FISH_STRIDE);
	return data;
}
const room = (count: number) => ({
	near: new Float32Array(count * FISH_STRIDE),
	far: new Float32Array(count * FISH_STRIDE),
});

test("each fish goes to the file its own number says, in the finer shape while it looks large", () => {
	const files = [room(9), room(9), room(9)];
	const view = { x: 0, y: 0, z: 0, wide: 1 };
	const counts = sortFish(row(9), 9, files, view);
	expect(counts).toEqual([
		// 0.2 m of a picture two metres wide a metre away: a tenth of it, and less farther off.
		{ near: 3, far: 0 },
		{ near: 0, far: 3 },
		{ near: 0, far: 3 },
	]);
	const whose = (numbers: Float32Array, many: number) =>
		Array.from({ length: many }, (_, i) => numbers[i * FISH_STRIDE + 7]);
	expect(whose(files[0]!.near, 3)).toEqual([0, 1, 2]);
	expect(whose(files[2]!.far, 3)).toEqual([6, 7, 8]);
	// Its numbers go with it, whole.
	expect([...files[1]!.far.subarray(FISH_STRIDE, FISH_STRIDE * 2)]).toEqual([
		...row(9).subarray(4 * FISH_STRIDE, 5 * FISH_STRIDE),
	]);
});

test("with one file of three missing its fish are left out, and the others stay as they are", () => {
	const files = [room(9), undefined, room(9)];
	const counts = sortFish(row(9), 9, files, undefined);
	expect(counts.map(({ near, far }) => near + far)).toEqual([3, 0, 3]);
});

test("every kind has its files, and in each the tail beats in a wave that runs back along a fish lying straight", async () => {
	for (const fish of finned)
		for (const id of looks[fish].files) {
			const { near, far, rig } = await creatureOf(id);
			const { bones, boneInverses } = rig!.skeleton;
			const [first, ...others] = bones.map((bone, i) =>
				bone.matrixWorld.clone().multiply(boneInverses[i]!),
			);
			// One matrix lays it straight, whichever bone a corner hangs on (shoal/three.ts).
			for (const other of others)
				other.elements.forEach((value, k) =>
					expect(value, id).toBeCloseTo(first!.elements[k]!, 5),
				);
			for (const shape of [near, far!]) {
				const weights = shape.getAttribute("skinWeight");
				for (let i = 0; i < weights.count; i++)
					expect(weights.getX(i) + weights.getY(i), id).toBeCloseTo(1, 1);
			}
			const poses = posesOf(id, rig!);
			const lying = Array.from(
				{ length: near.getAttribute("position").count },
				(_, i) =>
					new Vector3()
						.fromBufferAttribute(near.getAttribute("position"), i)
						.applyMatrix4(first!).x,
			);
			/** When in its beat (0 to 1) the body at `x` is farthest out to one side. */
			const crest = (x: number) => {
				let [best, when] = [-Infinity, 0];
				for (let step = 0; step < STEPS; step++) {
					const there = cornersIn(near, poses, step).filter(
						(_, i) => Math.abs(lying[i]! - x) < 0.06,
					);
					const side = there.reduce((sum, { z }) => sum + z, 0) / there.length;
					if (side > best) [best, when] = [side, step / STEPS];
				}
				return when;
			};
			const lag = (crest(-0.46) - crest(-0.22) + 1) % 1;
			expect(lag, id).toBeGreaterThan(0.03);
			expect(lag, id).toBeLessThan(0.5);
		}
}, 20_000);
