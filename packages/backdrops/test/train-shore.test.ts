import { expect, test } from "bun:test";
import { crag, whole } from "../src/parts/crags/shape";
import { LAMP, lighthouse } from "../src/parts/works/lighthouse";
import { works } from "../src/parts/works/shape";
import { STRIDE } from "../src/themes/train/breakwater";
import { roofAt } from "../src/themes/train/birds";
import { buildChunk } from "../src/themes/train/city";
import { createLand, WATER } from "../src/themes/train/land";
import { CHUNK, createRoute } from "../src/themes/train/route";
import {
	highest,
	LAMP_STRIDE,
	lighthouses,
	moles,
	OUT,
	seamarks,
	skerry,
} from "../src/themes/train/seamarks";

/** (Lines that come by the sea in their first forty kilometres.) */
const seeds = [6, 977, 7];
const LONG = 40_000;

test("on every stretch by the sea a lighthouse stands on a rock of its own, whichever part is asked for", () => {
	for (const seed of seeds) {
		const land = createLand(createRoute(seed));
		const shores = land.shores(0, LONG);
		expect(shores.length).toBeGreaterThan(0);
		for (const { from, to } of shores)
			expect(lighthouses(land, from, to)).toHaveLength(1);
		const all = lighthouses(land, 0, LONG);
		const fresh = createLand(createRoute(seed));
		const parts = Array.from({ length: LONG / CHUNK }, (_, i) =>
			lighthouses(fresh, i * CHUNK, (i + 1) * CHUNK),
		).flat();
		expect(parts).toEqual(all);
		for (const { x, back } of all) {
			expect(back).toBeGreaterThanOrEqual(OUT[0]);
			expect(back).toBeLessThanOrEqual(OUT[1]);
			expect(land.sea(x)).toBeGreaterThan(0.8);
			expect(
				land.events(x - 60, x + 60).filter(({ kind }) => kind !== "station"),
			).toHaveLength(0);
		}
	}
});

test("by the sea all the way there is one lighthouse in two and a half to four kilometres", () => {
	for (const seed of [6, 42]) {
		const at = lighthouses(createLand(createRoute(seed, "sea")), 0, 60_000);
		const gaps = at.slice(1).map(({ x }, i) => x - at[i]!.x);
		expect(gaps.length).toBeGreaterThan(12);
		expect(Math.min(...gaps)).toBeGreaterThan(2500);
		expect(Math.max(...gaps)).toBeLessThan(4000);
	}
	for (const only of ["city", "fields", "mountains"] as const)
		expect(lighthouses(createLand(createRoute(6, only)), 0, LONG)).toEqual([]);
});

test("the rock stands on the sea's floor all round, six to nine metres out of the water, and its tower on it", () => {
	const land = createLand(createRoute(42, "sea"));
	for (const own of lighthouses(land, 0, LONG)) {
		const rock = crag();
		whole(skerry(rock, own));
		/** By the way round from its middle: how deep its foot goes, and where. */
		const feet = new Map<number, [x: number, y: number, z: number]>();
		let top = Number.NEGATIVE_INFINITY;
		for (let i = 0; i < rock.position.length; i += 3) {
			const [x, y, z] = rock.position.slice(i, i + 3) as [
				number,
				number,
				number,
			];
			top = Math.max(top, y);
			const way = Math.round(Math.atan2(z + own.back, x) * 8);
			if (y < (feet.get(way)?.[1] ?? 99)) feet.set(way, [x, y, z]);
		}
		expect(top - WATER).toBeGreaterThan(5.4);
		expect(top - WATER).toBeLessThan(9.2);
		for (const [x, y, z] of feet.values())
			expect(y).toBeLessThan(land.height(own.x + x, z));
		// Its terrace is no more than a step over the rock, and the tower 18 to 24 metres high.
		expect(own.foot + 1.2 - top).toBeLessThan(1.6);
		expect(highest(own) - own.foot).toBeGreaterThan(18);
		expect(highest(own) - own.foot).toBeLessThan(26);
	}
});

test("a breakwater leaves dry land out of the window's sight, turns, and runs on along the shore with a light at its end", () => {
	let many = 0;
	for (const seed of [6, 42]) {
		const land = createLand(createRoute(seed, "sea"));
		for (const { line, high } of moles(land, 0, LONG)) {
			many++;
			const [root, turn, end] = line;
			expect(land.height(root[0], root[2])).toBeGreaterThan(WATER);
			expect(-root[2]).toBeLessThan(28.9);
			for (const [x, , z] of [turn, end])
				expect(land.height(x, z)).toBeLessThan(WATER - 2);
			expect(Math.abs(end[0] - turn[0])).toBeGreaterThan(50);
			expect(Math.abs(end[2] - turn[2])).toBeLessThan(10);
			expect(high).toBeGreaterThanOrEqual(6);
			expect(high).toBeLessThanOrEqual(8);
			const from = root[0] - 10;
			const built = works();
			const { blocks, lamps } = seamarks(land, from, root[0] + 10, built);
			const lamp = lamps.findIndex(
				(x, i) => i % LAMP_STRIDE === 0 && Math.abs(x - (end[0] - from)) < 0.01,
			);
			expect(lamps[lamp + 1]! - WATER).toBeGreaterThan(high - 1);
			// Its walls go down into the sea's floor, or what is left of the land.
			let gap = Number.NEGATIVE_INFINITY;
			for (let i = 0; i < built.position.length; i += 3) {
				const [x, y, z] = built.position.slice(i, i + 3) as [
					number,
					number,
					number,
				];
				if (y < WATER - 6) gap = Math.max(gap, y - land.height(x + from, z));
			}
			expect(gap).toBeLessThan(0);
			// The blocks lie round its end, and before it: some nearer to the window than it is.
			let before = 0;
			for (let i = 0; i < blocks.length; i += STRIDE)
				if (
					Math.abs(blocks[i]! + from - end[0]) < 14 &&
					blocks[i + 2]! > end[2] + 2.5
				)
					before++;
			expect(before).toBeGreaterThan(6);
		}
	}
	expect(many).toBeGreaterThan(20);
});

test("a chunk has its lighthouse whole, with its lamp, and birds keep over it", () => {
	const route = createRoute(42, "sea");
	const land = createLand(route);
	for (const own of lighthouses(land, 0, 10_000)) {
		const index = Math.floor(own.x / CHUNK);
		const chunk = buildChunk(route, index);
		const [x, y, , turns] = chunk.lamps.slice(-LAMP_STRIDE);
		expect(x! + index * CHUNK).toBeCloseTo(own.x, 1);
		expect(turns).toBe(1);
		expect(y! - own.foot - 1.2).toBeCloseTo(LAMP * own.size, 1);
		expect(roofAt(chunk, own.x - index * CHUNK, -own.back)).toBeGreaterThan(
			highest(own) - 6,
		);
		for (const beside of [index - 1, index + 1])
			for (let i = 3; i < buildChunk(route, beside).lamps.length; i += 5)
				expect(buildChunk(route, beside).lamps[i]).toBe(0);
	}
});

test("the walk's lighthouse is corner for corner the one it was before the train had it too", () => {
	const built = works();
	lighthouse(built, [12, 5.4, -30], 0.7);
	const mark = (list: number[]) =>
		list.reduce(
			(sum, value, i) => (sum * 31 + Math.round(value * 1000) + i) % 1_000_003,
			7,
		);
	expect(built.position).toHaveLength(1133 * 3);
	expect(built.index).toHaveLength(1652 * 3);
	expect([
		mark(built.position),
		mark(built.normal),
		mark(built.look),
		mark(built.grain),
		mark(built.index),
	]).toEqual([-610874, 321615, 539676, -347209, 428157]);
});
