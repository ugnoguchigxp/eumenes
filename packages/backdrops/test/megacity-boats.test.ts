import { expect, test } from "bun:test";
import { BARGE, createBoats } from "../src/parts/megacity/boats";
import {
	sections,
	STRIDE,
	VIADUCT,
	type Side,
	type Stretch,
} from "../src/parts/megacity/kinds";
import { createStreet } from "../src/themes/walk/street";

const canal = (seg?: Stretch) =>
	!!seg && sections[seg.district].beyond === "canal";

test("one barge goes to and fro on the water near by, clear of its banks, its pillars and its ends", () => {
	let bridged = 0;
	for (const seed of [1, 1007, 54330]) {
		const road = createStreet(seed);
		const all = road.stretches(0, 3000);
		/** From where the water begins to where it ends: a bridge and the quay it leads to have one water. */
		const waters = all.flatMap((seg, i) => {
			if (!canal(seg) || canal(all[i - 1])) return [];
			const on = all.slice(i);
			const end = on.findIndex((one) => !canal(one));
			return end < 0 ? [] : [on.slice(0, end)];
		});
		expect(waters.length).toBeGreaterThan(0);
		for (const water of waters) {
			const [from, to] = [water[0]!.from, water.at(-1)!.to];
			const quay = water.find((seg) => seg.district === "quay")!;
			if (water.some((seg) => seg.district === "bridge")) bridged++;
			const boats = createBoats(road);
			// (Seen from afar first: how long the water is must not hang on that.)
			boats.at(Math.max(0, from - 230), 240, 0);
			const [first, on] = [new Set<number>(), new Set<number>()];
			let last: number | undefined;
			let stains: number[] | undefined;
			for (let clock = 0; clock < 900; clock += 0.75) {
				const found = boats.at(from + 2, 240, clock);
				expect(found).toBeDefined();
				const { s, u, block } = found!;
				expect(s - BARGE[0]).toBeGreaterThan(from);
				expect(s + BARGE[0]).toBeLessThan(to);
				const open = Math.sign(u) as Side;
				expect(open).toBe(quay.open);
				expect(Math.abs(u) - BARGE[1]).toBeGreaterThan(
					sections.bridge.right + 0.5,
				);
				expect(Math.abs(u) + BARGE[1]).toBeLessThan(VIADUCT - 2);
				// It floats on the water, however high the bridge is there.
				const { y, lift } = road.at(s);
				expect(block.boxes[1]).toBeCloseTo(y - lift! - 2.12, 0);
				// It neither leaps nor races.
				if (last !== undefined) expect(Math.abs(s - last)).toBeLessThan(2);
				last = s;
				on.add(Math.round(s));
				first.add(block.boxes.length);
				// Its stains stay where they are on it.
				const seeds = block.boxes.filter((_, i) => i % STRIDE === 11);
				stains ??= seeds;
				expect(seeds).toEqual(stains);
			}
			expect(Math.max(...on) - Math.min(...on)).toBeGreaterThan(
				to - from - 2 * BARGE[0] - 8,
			);
			expect(first.size).toBe(1);
		}
	}
	expect(bridged).toBeGreaterThan(3);
});

test("no barge is on the water where there is none", () => {
	const boats = createBoats(createStreet(3, "neon"));
	expect(boats.at(100, 240, 5)).toBeUndefined();
});
