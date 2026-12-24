import { expect, test } from "bun:test";
import { createRandom } from "../src/parts/backdrop-gl";
import { building } from "../src/parts/buildings/build";
import { cuts, type District } from "../src/parts/buildings/kinds";
import { planTown } from "../src/parts/buildings/plans";
import { layBlocks } from "../src/parts/buildings/town";
import {
	createWriter,
	Kind,
	STRIDE,
	TREE_STRIDE,
	walledKinds,
	type Stand,
} from "../src/parts/buildings/writer";

const districts = Object.keys(cuts) as District[];
const lay = (district: District, seed = 5) =>
	layBlocks({
		from: -120,
		to: 120,
		front: [4, 8],
		back: 150,
		district,
		urban: () => 0.6,
		random: createRandom(seed),
	});
/** A stretch of town with no line and no land: only what the part itself is given. */
function town(district: District, stand?: Stand, seed = 5) {
	const out = createWriter();
	const to = stand ? out.turned(stand) : out;
	const lots = lay(district, seed);
	planTown(lots, { near: (lot) => lot.band === 0 }).forEach((plan, i) => {
		if (plan) building(to, plan, createRandom(lots[i]!.seed));
	});
	return out;
}
const rows = (values: number[], stride: number) =>
	Array.from({ length: values.length / stride }, (_, i) =>
		values.slice(i * stride, (i + 1) * stride),
	);

test.each(districts)(
	"%s: plots fill their stretch without one lying on another, the same for the same seed",
	(district) => {
		const lots = lay(district);
		expect(lots).toEqual(lay(district));
		expect(lots).not.toEqual(lay(district, 6));
		expect(lots.length).toBeGreaterThan(3);
		for (const [i, a] of lots.entries()) {
			expect(a.x0).toBeGreaterThanOrEqual(-120);
			expect(a.x1).toBeLessThanOrEqual(120);
			expect(a.front).toBeLessThanOrEqual(-4);
			for (const b of lots.slice(i + 1))
				expect(
					Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0) > 1e-6 &&
						Math.min(a.front, b.front) - Math.max(a.back, b.back) > 1e-6,
				).toBe(false);
		}
	},
);

test.each(districts)(
	"%s: buildings stand on the ground, on their own plots",
	(district) => {
		const lots = lay(district);
		const walls = rows(town(district).values.box, STRIDE).filter(
			(box) => walledKinds.includes(box[7]!) && box[1] === 0,
		);
		expect(walls.length).toBeGreaterThan(0);
		for (const [x, , z, , w, , d] of walls as [
			number,
			number,
			number,
			number,
			number,
			number,
			number,
		][])
			expect(
				lots.some(
					(lot) =>
						x - w / 2 > lot.x0 - 0.6 &&
						x + w / 2 < lot.x1 + 0.6 &&
						z + d / 2 < lot.front + 0.6 &&
						z - d / 2 > lot.back - 0.6,
				),
			).toBe(true);
	},
);

test("a town turned and moved is the same town, every box, roof and tree of it carried round", () => {
	const yaw = 0.7;
	const at = [30, 2, -12] as const;
	const [c, s] = [Math.cos(yaw), Math.sin(yaw)];
	for (const district of ["suburb", "shopping", "office", "country"] as const) {
		const plain = town(district);
		const turned = town(district, { at, yaw });
		const check = (a: number[], b: number[]) => {
			const [x, y, z] = a as [number, number, number];
			expect(b[0]).toBeCloseTo(at[0] + x * c + z * s, 6);
			expect(b[1]).toBeCloseTo(at[1] + y, 6);
			expect(b[2]).toBeCloseTo(at[2] - x * s + z * c, 6);
		};
		for (const shape of ["box", "prism", "cylinder"] as const) {
			const before = rows(plain.values[shape], STRIDE);
			const after = rows(turned.values[shape], STRIDE);
			expect(after).toHaveLength(before.length);
			for (const [i, a] of before.entries()) {
				check(a, after[i]!);
				expect(after[i]!.slice(3, 16)).toEqual(a.slice(3, 16));
				expect(a.slice(16)).toEqual([1, 0]);
				expect(after[i]!.slice(16)).toEqual([c, s]);
			}
		}
		const before = rows(plain.trees, TREE_STRIDE);
		const after = rows(turned.trees, TREE_STRIDE);
		expect(after).toHaveLength(before.length);
		for (const [i, a] of before.entries()) {
			check(a, after[i]!);
			// (A tree's own turn goes from x towards z: see rotY in ../src/parts/trees/shaders.ts.)
			expect(after[i]![4]).toBeCloseTo(a[4]! - yaw, 6);
		}
	}
	expect(town("suburb").trees.length).toBeGreaterThan(0);
});

test("turned twice is turned once by both", () => {
	const out = createWriter();
	const put = (to: typeof out) =>
		to.put("box", [3, 1, -2, 0], [1, 2, 1, Kind.plain], [1, 1, 1]);
	put(
		out.turned({ at: [5, 1, 0], yaw: 0.4 }).turned({ at: [2, 0, 1], yaw: 0.5 }),
	);
	const [c, s] = [Math.cos(0.4), Math.sin(0.4)];
	put(out.turned({ at: [5 + 2 * c + s, 1, -2 * s + c], yaw: 0.9 }));
	const [once, twice] = rows(out.values.box, STRIDE);
	for (const [i, value] of once!.entries())
		expect(value).toBeCloseTo(twice![i]!, 9);
});
