import { expect, test } from "bun:test";
import { flowerPainters } from "../src/parts/grass/flower-pictures";
import {
	bedsOf,
	FIRST_FLOWER,
	flowers,
	rota,
} from "../src/parts/grass/flowers";
import { grassOf, meadowOf } from "../src/parts/grass/season";

test("grass: short in spring, full in summer, drying in autumn, all but gone in winter", () => {
	const spring = grassOf(0.5);
	const summer = grassOf(1.6);
	const autumn = grassOf(2.6);
	const winter = grassOf(3.5);
	expect(spring.height).toBeLessThan(summer.height / 2);
	expect(autumn.height).toBeGreaterThan(spring.height);
	expect(autumn.dry).toBeGreaterThan(0.5);
	expect(summer.dry).toBeLessThan(0.1);
	expect(winter.height).toBeLessThan(0.1);
	// Round the year without a jump.
	expect(grassOf(3.999).height).toBeCloseTo(grassOf(0).height, 2);
});

test("the meadow's flowers and plumes keep their seasons, and no look of it jumps", () => {
	const spring = meadowOf(0.6);
	const summer = meadowOf(1.6);
	const autumn = meadowOf(2.6);
	const winter = meadowOf(3.9);
	expect(spring.dandelions).toBe(1);
	expect(summer.dandelions).toBe(0);
	expect(summer.fleabane).toBe(1);
	expect(summer.foxtails).toBe(1);
	expect([spring, summer, winter].map((m) => m.plumes)).toEqual([0, 0, 0]);
	expect(autumn.plumes).toBe(1);
	expect(autumn.reed).toBeGreaterThan(2 * spring.reed);
	// Dead blades show less while the grass grows.
	expect(summer.deadShare).toBeLessThan(autumn.deadShare);
	// All that shows of it: the plumes' colour only as far as they are out.
	const shown = (s: number) => {
		const { plume, ...rest } = meadowOf(s);
		return [
			...Object.values(rest).flat(),
			...plume.map((c) => c * rest.plumes),
		];
	};
	// From one day to the next, the turn of the year (the 1st of March) included.
	const day = 4 / 365;
	for (let s = 0; s < 4; s += day) {
		const next = shown(s + day);
		shown(s).forEach((v, i) =>
			expect(Math.abs(next[i]! - v)).toBeLessThan(0.09),
		);
	}
	const end = shown(3.9999);
	shown(0).forEach((v, i) => expect(v).toBeCloseTo(end[i]!, 2));
});

test("some flower of the season is out in every month, one at a time in each kind of bed", () => {
	const names = Object.keys(flowers);
	const out = (season: number) =>
		bedsOf(season).flatMap((bed) =>
			bed && bed.share > 0.8 && bed.open > 0.8
				? [names[bed.picture - FIRST_FLOWER]!]
				: [],
		);
	// The middle of each month, from March on.
	const year = Array.from({ length: 12 }, (_, m) => out((m + 0.5) / 3));
	for (const month of year) expect(month.length).toBeGreaterThan(0);
	// The seasons one can choose for good: mid April, July, October and January.
	expect(out(0.5)).toEqual(["rape", "nemophila"]);
	expect(out(1.5)).toEqual(["sunflower", "hydrangea"]);
	expect(out(2.5)).toEqual(["cosmos", "cosmos"]);
	expect(out(3.5)).toEqual(["narcissus"]);
	expect(out(2.27)).toContain("spiderLily");
	expect(flowerPainters.length).toBe(names.length);
	// Two flowers of one kind of bed never stand there at once.
	for (const turns of rota) {
		const spans = turns
			.map(({ grows }) => [grows[0], grows[3]] as const)
			.sort((a, b) => a[0] - b[0]);
		spans.forEach(([, end], i) => {
			const next = spans[(i + 1) % spans.length]![0];
			expect(end).toBeLessThanOrEqual(i + 1 < spans.length ? next : next + 4);
		});
	}
});

test("the beds of flowers change little by little, over the turn of the year too", () => {
	const day = 4 / 365;
	for (let s = 0; s < 4; s += day) {
		const today = bedsOf(s);
		bedsOf(s + day).forEach((next, i) => {
			const now = today[i];
			// What comes up or goes does so from nothing.
			const step = Math.abs((next?.share ?? 0) - (now?.share ?? 0));
			expect(step).toBeLessThan(0.1);
			if (!now || !next || now.picture !== next.picture) return;
			expect(Math.abs(next.open - now.open)).toBeLessThan(0.13);
			expect(Math.abs(next.tall - now.tall)).toBeLessThan(0.05);
			next.far.forEach((c, k) =>
				expect(Math.abs(c - now.far[k]!)).toBeLessThan(0.04),
			);
		});
	}
});

test("the field turns to winter stubble clump by clump, and back in spring", () => {
	expect(grassOf(2.9).stubble).toBe(0);
	expect(grassOf(3.5).stubble).toBe(1);
	expect(grassOf(0.3).stubble).toBe(0);
	const day = 4 / 365;
	let least = 1;
	let changing = 0;
	for (let s = 0; s < 4; s += day) {
		const share = grassOf(s).stubble;
		const step = Math.abs(grassOf(s + day).stubble - share);
		expect(step).toBeLessThan(0.08);
		if (step > 0.001) changing++;
		if (s > 3.31 || s < 0.02) least = Math.min(least, share);
	}
	// All winter through, over the turn of the season's count too.
	expect(least).toBeGreaterThan(0.9);
	// About three weeks each way.
	expect(changing).toBeGreaterThan(35);
	expect(changing).toBeLessThan(55);
});
