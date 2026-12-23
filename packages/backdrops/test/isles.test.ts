import { beforeAll, expect, test } from "bun:test";
import { createCourse } from "../src/themes/flight/course";
import { TILE } from "../src/parts/noise";
import {
	heightAt,
	isles,
	ocean,
	setIsle,
	unseen,
} from "../src/themes/flight/ground";
import { ISLES_HIGH, isleStock } from "../src/themes/flight/isles";
import { siteIn } from "../src/parts/mountains";
import { MASSIF } from "../src/parts/mountains/erosion";
import { groundFragment, groundVertex } from "../src/themes/flight/shaders";
import { raiseCoarse } from "./coarse-mountains";

beforeAll(() => raiseCoarse(isleStock, setIsle), 30_000);

/** The sea or an island at absolute metres `x`, `z`. */
const at = (x: number, z: number) => {
	const tx = Math.floor(x / TILE);
	const tz = Math.floor(z / TILE);
	return heightAt("ocean", x - tx * TILE, z - tz * TILE, tx, tz);
};
/** The islands' mountains in a square of the sea: where each stands, and how high its top is. */
const standing = Array.from({ length: 24 * 24 }, (_, n) =>
	siteIn(isles, n % 24, Math.floor(n / 24)),
).filter((site) => site !== undefined);
const topOf = ({ x, z, c, s }: (typeof standing)[number]) => {
	const across = MASSIF / Math.hypot(c, s);
	let top = 0;
	for (let j = -16; j <= 16; j++)
		for (let i = -16; i <= 16; i++)
			top = Math.max(top, at(x + (i * across) / 40, z + (j * across) / 40));
	return top;
};

test("the islands are low, most of them, with a great one now and then, and little of the sea is land", () => {
	const tops = standing.map(topOf);
	const share = (from: number, to: number) =>
		tops.filter((top) => top >= from && top < to).length / tops.length;
	expect(tops.length).toBeGreaterThan(200);
	expect(share(0, 45)).toBeGreaterThan(0.75);
	expect(share(120, ISLES_HIGH)).toBeGreaterThan(0.03);
	expect(share(120, ISLES_HIGH)).toBeLessThan(0.2);
	// (The shadows and the picture are cut off at this height.)
	expect(share(ISLES_HIGH, Infinity)).toBe(0);
	let land = 0;
	const n = 300;
	for (let j = 0; j < n; j++)
		for (let i = 0; i < n; i++)
			if (at(i * 163.7, j * 163.7) > ocean.surface) land++;
	expect(land / (n * n)).toBeGreaterThan(0.01);
	expect(land / (n * n)).toBeLessThan(0.05);
}, 20_000);

test("no island is cut off: none reaches past the cells looked at, and the land goes down to the sea without a step", () => {
	for (const { x, z, c, s } of standing) {
		const across = MASSIF / Math.hypot(c, s);
		const half = (across / 2) * (Math.abs(c) + Math.abs(s)) * (across / MASSIF);
		for (const place of [x, z]) {
			const own = Math.floor(place / isles.cell);
			expect(place - half).toBeGreaterThan((own - 1) * isles.cell);
			expect(place + half).toBeLessThan((own + 2) * isles.cell);
		}
	}
	for (const { x, z, c, s } of standing.slice(0, 40)) {
		const across = MASSIF / Math.hypot(c, s);
		for (let k = 0; k < 8; k++) {
			let last = at(x, z);
			for (let d = 2; d < across * 0.8; d += 2) {
				const next = at(x + Math.cos(k) * d, z + Math.sin(k) * d);
				expect(Math.abs(next - last)).toBeLessThan(6);
				last = next;
			}
		}
	}
}, 20_000);

test("the flight goes by the great islands, not over them, and clears the low ones", () => {
	for (const seed of [5, 17, 30, 36]) {
		const course = createCourse("ocean", seed);
		let highest = 0;
		for (let t = 0; t < 260; t += 0.25) {
			course.step(0.25);
			const { tile, x, y, z } = course.pose();
			highest = Math.max(highest, y);
			expect(y - heightAt("ocean", x, z, ...tile)).toBeGreaterThan(
				unseen.ocean - 2,
			);
		}
		expect(highest, `seed ${seed}`).toBeLessThan(110);
	}
}, 20_000);

test("the shore is drawn from the island's own shape, in the grid and for each picture element", () => {
	for (const source of [groundVertex("ocean"), groundFragment("ocean")]) {
		expect(source.match(/vec4 isleAt\(/g)).toHaveLength(1);
		expect(source.match(/vec4 massifs\(/g)).toHaveLength(1);
	}
	expect(groundFragment("ocean")).toContain("isleAt(p, px, py, footprint");
});
