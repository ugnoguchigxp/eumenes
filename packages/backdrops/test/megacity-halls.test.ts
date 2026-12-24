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
			...rows(b.shops),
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
	for (const { seed, road, blocks } of halls)
		for (const block of blocks)
			for (const { name, s, u, at } of block.props)
				if (
					sections[road.at(s).district].roof &&
					at[1] - road.at(s).y < HEAD &&
					Math.abs(u) < CLEAR + 1
				)
					found.push(`seed ${seed}: a ${name} at ${s}, ${u}`);
	expect(found).toEqual([]);
	expect(low).toBeGreaterThan(500);
});

/** Metres from `from` to `to` along which none of the `list` stands: each where it begins and ends. */
function gaps(list: (readonly [number, number])[], from: number, to: number) {
	let [at, open] = [from, 0];
	for (const [a, b] of list.sort((a, b) => a[0] - b[0])) {
		open += Math.max(0, Math.min(a, to) - at);
		at = Math.max(at, b);
	}
	return open + Math.max(0, to - at);
}

test("its walls, its roof and the platform over there leave no gap from end to end", () => {
	for (const { seed, road, seg, blocks } of halls) {
		const { right, closed, far, roof } = sections[seg.district];
		const boxes = blocks
			.flatMap((b) => rows(b.boxes))
			.map((r) => {
				const across = Math.abs(Math.sin(r[18]!)) > 0.7;
				const long = across ? r[6]! : r[4]!;
				const foot = r[1]! - road.at(r[12]!).y;
				return {
					kind: r[7]!,
					along: [r[12]! - long / 2, r[12]! + long / 2] as const,
					u: r[13]!,
					half: (across ? r[4]! : r[6]!) / 2,
					foot,
					top: foot + r[5]!,
				};
			});
		const where = `seed ${seed} ${seg.district} at ${seg.from}`;
		const bare = (holds: (box: (typeof boxes)[number]) => boolean) =>
			gaps(
				boxes.filter(holds).map(({ along }) => along),
				seg.from,
				seg.to,
			);
		const covers = (box: (typeof boxes)[number], u: number) =>
			Math.abs(box.u - u) < box.half;
		for (const u of [
			-seg.open * (closed + 0.3),
			seg.open * ((far || right) + 0.3),
		])
			expect(
				bare((b) => b.top - b.foot > 4 && b.foot < 0.1 && covers(b, u)),
				`${where}, the wall at ${u}`,
			).toBeLessThan(0.1);
		// Glass and concrete alike, or at either end the floors over the way in.
		for (const u of [-3, 0.05, 3])
			expect(
				bare(
					(b) =>
						(b.kind === Kind.glass || b.kind === Kind.wall) &&
						b.foot > 6 &&
						b.foot < roof! &&
						covers(b, u),
				),
				`${where}, the roof over ${u}`,
			).toBeLessThan(0.1);
		if (seg.district === "station")
			expect(
				bare((b) => Math.abs(b.top) < 0.01 && covers(b, seg.open * 15)),
				`${where}, the other platform`,
			).toBeLessThan(0.1);
	}
});

test("where one hall follows another, either has its way in below its upper floors", () => {
	const road = createStreet(3, "arcade");
	const [, second] = road.stretches(0, 400).filter((g, i) => !i || g.begins);
	const at = second!.from;
	const over = [-1, 0]
		.map((off) => buildBlock(road, Math.floor(at / BLOCK) + off, false))
		.flatMap((b) => rows(b.boxes))
		.filter((r) => r[7] === Kind.wall && r[4] === 8 && r[5]! > 25)
		.map((r) => r[12]! - at);
	expect(over.sort((a, b) => a - b)).toEqual([-4, 4]);
});

test("even its fullest blocks keep within their share", () => {
	for (const [seed, index] of [
		[142, 209],
		[152, 42],
		[13, 126],
	] as const) {
		const road = createStreet(seed);
		expect(
			road
				.stretches(index * BLOCK, (index + 1) * BLOCK - 1)
				.map(({ district }) => district),
		).toContain("arcade");
		const block = buildBlock(road, index, false);
		const made = [block.boxes, block.rounds, block.signs, block.shops];
		expect(
			made.reduce((sum, list) => sum + list.length, 0) / STRIDE,
		).toBeLessThanOrEqual(460);
	}
});
