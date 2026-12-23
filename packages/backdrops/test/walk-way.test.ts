import { expect, test } from "bun:test";
import { buildBlock } from "../src/parts/megacity/block";
import { BLOCK, sections } from "../src/parts/megacity/kinds";
import { createStrip } from "../src/parts/megacity/strip";
import { createStreet } from "../src/themes/walk/street";
import { createWalker } from "../src/themes/walk/walker";
import { cityWay } from "../src/themes/walk/way";

const seeds = [1, 1007, 54330];

test("in the city one keeps near the middle, to the closed side, and goes over without a jump", () => {
	let kept = 0;
	for (const seed of seeds) {
		const road = createStreet(seed);
		const way = cityWay(road);
		let before = way.keepAt(0, 4.8);
		for (let s = 0.5; s < 1500; s += 0.5) {
			const u = way.keepAt(s, 4.8);
			expect(Math.abs(u)).toBeLessThanOrEqual(0.2 + 1e-9);
			expect(Math.abs(u - before)).toBeLessThan(0.03);
			before = u;
			// Well within a district, on the side the houses are.
			if ([-7, 7].every((off) => road.at(s + off).open === road.at(s).open)) {
				kept++;
				expect(u).toBeCloseTo(-0.2 * road.at(s).open, 6);
			}
		}
	}
	expect(kept).toBeGreaterThan(5000);
});

test("before a bend and in it the eyes rest close by, on a straight as far as anywhere", () => {
	const road = createStreet(1);
	const way = cityWay(road);
	const bends = road.stretches(0, 1500).filter((g) => g.bend);
	expect(bends.length).toBeGreaterThan(10);
	for (const g of bends) {
		expect(way.aheadAt((g.from + g.to) / 2, 42)).toBe(17);
		expect(way.aheadAt(Math.max(0, g.from - 5), 42)).toBe(17);
	}
	for (let s = 0; s < 1500; s += 3) {
		const clear = road.stretches(s, s + 42).every((g) => !g.bend);
		if (clear) expect(way.aheadAt(s, 42)).toBe(42);
	}
});

test("one looks out over the water and the road, and not at a wall", () => {
	for (const seed of seeds) {
		const road = createStreet(seed);
		const way = cityWay(road);
		for (let s = 0; s < 1500; s += 7) {
			const { heading, open, district } = road.at(s);
			const to = (side: number) =>
				way.opennessAt(s, [0, 0, 0], heading + (side * Math.PI) / 2);
			expect(to(-open)).toBe(district === "bridge" ? 0.6 : 0);
			expect(to(open)).toBe(sections[district].far ? 0.6 : 0);
		}
	}
});

test("walking in the city, the eyes go on evenly and keep a person's height", () => {
	const road = createStreet(1007);
	const walker = createWalker(cityWay(road), 0, "jog");
	let before = walker.pose(0, true);
	for (let i = 0; i < 24 * 120; i++) {
		walker.step(1 / 24);
		const pose = walker.pose(1 / 24, false);
		const [x, y, z] = pose.eye;
		const moved = Math.hypot(x - before.eye[0], z - before.eye[2]);
		expect(moved).toBeLessThan(0.2);
		const high = y - road.at(walker.walked).y;
		expect(high).toBeGreaterThan(1.3);
		expect(high).toBeLessThan(1.9);
		expect(Math.abs(pose.yaw - before.yaw)).toBeLessThan(0.1);
		before = pose;
	}
	expect(walker.walked).toBeGreaterThan(200);
});

test("one looks out over the water or the tracks, but not so far that the companion leaves the walk", () => {
	/** Metres ahead at which the companion's feet show. */
	const AHEAD = 7.6;
	for (const only of ["bridge", "station", "quay"] as const) {
		const road = createStreet(3, only);
		const way = cityWay(road);
		const walker = createWalker(way);
		const { right, closed } = sections[only];
		let most = 0;
		for (let i = 0; i < 24 * 400; i++) {
			walker.step(1 / 24);
			const { yaw } = walker.pose(1 / 24, false);
			const { heading, bend, open } = road.at(walker.walked);
			if (bend || road.at(walker.walked + 17).bend) continue;
			const u = way.keepAt(walker.walked, 0) + Math.sin(yaw - heading) * AHEAD;
			most = Math.max(most, Math.abs(u));
			expect(u * open, only).toBeLessThan(right - 0.1);
			expect(-u * open, only).toBeLessThan(closed - 0.1);
		}
		expect(most, only).toBeGreaterThan(1.5);
	}
});

test("the walls light a walker from the side they are on, evenly along the way", () => {
	const road = createStreet(1, "market");
	const strip = createStrip();
	const blocks = Array.from({ length: 6 }, (_, i) =>
		buildBlock(road, i, false),
	);
	for (const [i, block] of blocks.entries())
		strip.write(
			road,
			block,
			[blocks[i - 1], blocks[i + 1]].filter((b) => !!b),
		);
	const mean = (s: number, side: -1 | 1) =>
		strip.lightAt(s, side).reduce((a, b) => a + b) / 3;
	let apart = 0;
	for (const side of [-1, 1] as const) {
		let before = mean(10, side);
		for (let s = 10.25; s < 5 * BLOCK; s += 0.25) {
			const now = mean(s, side);
			expect(now).toBeGreaterThan(0);
			expect(Math.abs(now - before)).toBeLessThan(0.02);
			before = now;
			if (Math.abs(now - mean(s, side === 1 ? -1 : 1)) > 0.02) apart++;
		}
	}
	expect(apart).toBeGreaterThan(50);
	// A wall without anything that shines gives none.
	const dark = createStrip();
	dark.write(road, { ...blocks[0]!, glows: [] }, []);
	expect(dark.lightAt(12, 1)).toEqual([0, 0, 0]);
	strip.dispose();
	dark.dispose();
});
