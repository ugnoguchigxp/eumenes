import { expect, test } from "bun:test";
import { createRingRoad } from "../src/parts/ringtown/kinds";
import { plan } from "../src/parts/steamtown/kinds";
import { beginningOf } from "../src/themes/walk/beginning";
import { createStreet, createTownStreet } from "../src/themes/walk/street";

const seeds = Array.from({ length: 300 }, (_, seed) => seed * 331);
/** How often a walk begins in each district. */
function begun(kindAt: (seed: number, s: number) => string) {
	const counts = new Map<string, number>();
	for (const seed of seeds) {
		const kind = kindAt(seed, beginningOf(seed));
		counts.set(kind, (counts.get(kind) ?? 0) + 1);
	}
	return counts;
}

test.each([
	[
		"the megacity",
		7,
		(seed: number, s: number) => createStreet(seed).at(s).district,
	],
	[
		"the old town",
		5,
		(seed: number, s: number) => createTownStreet(plan, seed).at(s).district,
	],
	[
		"the ring in space",
		9,
		(seed: number, s: number) => createRingRoad(seed).at(s).district,
	],
] as const)("a walk through %s begins anywhere in it", (_, kinds, kindAt) => {
	const counts = begun(kindAt);
	expect(counts.size).toBeGreaterThanOrEqual(kinds);
	expect(Math.max(...counts.values())).toBeLessThan(seeds.length / 2);
});

test("the same number begins at the same place, and others elsewhere", () => {
	expect(beginningOf(7)).toBe(beginningOf(7));
	expect(new Set(seeds.map(beginningOf)).size).toBeGreaterThan(280);
});
