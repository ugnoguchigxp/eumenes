import { expect, test } from "bun:test";
import { buildBlock } from "../src/parts/megacity/block";
import { hallLong } from "../src/parts/megacity/hall";
import {
	BLOCK,
	Kind,
	STRIDE,
	sections,
	type Stretch,
} from "../src/parts/megacity/kinds";
import { createStrip } from "../src/parts/megacity/strip";
import { createStreet } from "../src/themes/walk/street";

/** Metres from the middle that nothing may stand in, below this height. */
const CLEAR = 1.2;
const HEAD = 2.2;
const isHall = (seg: Stretch) => sections[seg.district].roof !== undefined;
const rows = (values: number[]) =>
	Array.from({ length: values.length / STRIDE }, (_, i) =>
		values.slice(i * STRIDE, (i + 1) * STRIDE),
	);

/** Halls of both kinds, each with the blocks it lies in. */
const halls = [1, 3, 4, 5, 8].flatMap((seed) => {
	const road = createStreet(seed);
	return road
		.stretches(0, 3000)
		.filter((seg) => isHall(seg) && seg.to < 3000)
		.map((seg) => {
			const first = Math.floor(seg.from / BLOCK);
			const blocks = Array.from(
				{ length: Math.floor(seg.to / BLOCK) - first + 1 },
				(_, i) => buildBlock(road, first + i, false),
			);
			return { seed, road, seg, blocks };
		});
});

test("a hall is rare: either kind comes about once in four rounds, and one goes in from a neon street", () => {
	const seen = { bridge: 0, arcade: 0, station: 0 };
	for (let seed = 1; seed <= 40; seed++) {
		const order = createStreet(seed)
			.stretches(0, 4000)
			.filter((seg, i) => i === 0 || seg.begins);
		expect(isHall(order[0]!)).toBe(false);
		for (const [i, seg] of order.entries()) {
			if (seg.district in seen) seen[seg.district as keyof typeof seen]++;
			if (isHall(seg)) expect(order[i - 1]!.district).toBe("neon");
		}
	}
	// (There is one bridge to a round.)
	for (const kind of ["arcade", "station"] as const) {
		expect(seen[kind] / seen.bridge).toBeGreaterThan(0.15);
		expect(seen[kind] / seen.bridge).toBeLessThan(0.35);
	}
});

test("it is straight and level from end to end, and as long as its frames", () => {
	expect(new Set(halls.map(({ seg }) => seg.district)).size).toBe(2);
	expect(halls.length).toBeGreaterThan(5);
	for (const { road, seg } of halls) {
		const lengths = [0, 0.4, 0.99].map((roll) => hallLong(seg.district, roll));
		expect(
			lengths.some((long) => Math.abs(seg.to - seg.from - long) < 1e-6),
		).toBe(true);
		expect([seg.begins, seg.bend]).toEqual([true, 0]);
		const level = road.at(seg.from + 0.1).y;
		for (let s = seg.from + 0.1; s < seg.to; s += 4)
			expect(Math.abs(road.at(s).y - level)).toBeLessThan(0.02);
	}
});

test("no rain comes in anywhere, and out in the street it does", () => {
	for (const { road, seg, blocks } of halls) {
		const strip = createStrip();
		for (const [i, block] of blocks.entries())
			strip.write(
				road,
				block,
				[blocks[i - 1], blocks[i + 1]].filter((b) => !!b),
			);
		for (let s = Math.ceil(seg.from); s < seg.to; s++)
			expect(strip.coveredAt(s)).toBe(1);
		const before = Math.floor(seg.from) - 3;
		if (before >= blocks[0]!.index * BLOCK)
			expect(strip.coveredAt(before)).toBe(0);
		strip.dispose();
	}
});

test("nothing stands where one walks, or hangs into the way there", () => {
	const found: string[] = [];
	let low = 0;
	for (const { seed, road, seg, blocks } of halls)
		for (const row of blocks.flatMap((b) => [
			...rows(b.boxes),
			...rows(b.rounds),
			...rows(b.signs),
		])) {
			const [s, u] = [row[12]!, row[13]!];
			// (What is made of slanted parts across the way hangs high over it.)
			if (s < seg.from || s > seg.to) continue;
			const foot = row[1]! - road.at(s).y;
			if (foot > HEAD || foot + row[5]! < 0.05) continue;
			low++;
			const across = Math.abs(Math.sin(row[18]!)) > 0.7;
			const half = (across ? row[4]! : row[6]!) / 2;
			if (Math.abs(u) - half < CLEAR)
				found.push(`seed ${seed} ${seg.district}: ${row[7]} at ${s}, ${u}`);
		}
	expect(found).toEqual([]);
	expect(low).toBeGreaterThan(500);
});

test("its walls and its roof leave no gap from end to end", () => {
	for (const { seed, seg, blocks } of halls) {
		const all = blocks.flatMap((b) => rows(b.boxes));
		const { right, closed, far, roof } = sections[seg.district];
		/** Metres along it with none of those. */
		const gaps = (
			of: (row: number[]) => boolean,
			along: (r: number[]) => number,
		) => {
			const list = all
				.filter(of)
				.map((r) => [r[12]! - along(r) / 2, r[12]! + along(r) / 2] as const)
				.sort((a, b) => a[0] - b[0]);
			let [at, open] = [seg.from + 9, 0];
			for (const [from, to] of list) {
				open += Math.max(0, Math.min(from, seg.to - 9) - at);
				at = Math.max(at, to);
			}
			return open + Math.max(0, seg.to - 9 - at);
		};
		const where = `seed ${seed} ${seg.district} at ${seg.from}`;
		const [near, over] = [-seg.open * closed, seg.open * (far || right)];
		for (const u of [near, over])
			expect(
				gaps(
					(r) =>
						r[7] === Kind.wall &&
						r[5]! > 4 &&
						Math.abs(r[13]!) - r[6]! / 2 < Math.abs(u) + 0.6 &&
						Math.abs(r[13]!) + r[6]! / 2 > Math.abs(u) &&
						Math.sign(r[13]!) === Math.sign(u),
					(r) => r[4]!,
				),
				`${where}, the wall at ${u}`,
			).toBeLessThan(0.1);
		expect(roof).toBeGreaterThan(8);
	}
});
