import { builds, type Along, type Finned } from "./kinds";

/** Between the places of a table, bending smoothly through each. */
function read(table: Along, s: number) {
	if (s <= table[0]![0]) return table[0]![1];
	for (let i = 1; i < table.length; i++) {
		const [b, vb] = table[i]!;
		if (s > b) continue;
		const [a, va] = table[i - 1]!;
		const before = table[i - 2] ?? table[i - 1]!;
		const after = table[i + 1] ?? table[i]!;
		const run = b - a;
		const ma = ((vb - before[1]) / (b - before[0] || 1)) * run;
		const mb = ((after[1] - va) / (after[0] - a || 1)) * run;
		const t = (s - a) / run;
		const t2 = t * t;
		const t3 = t2 * t;
		return Math.max(
			0.002,
			va * (2 * t3 - 3 * t2 + 1) +
				ma * (t3 - 2 * t2 + t) +
				vb * (3 * t2 - 2 * t3) +
				mb * (t3 - t2),
		);
	}
	return table.at(-1)![1];
}

const RINGS = [
	0, 0.02, 0.05, 0.1, 0.17, 0.26, 0.36, 0.47, 0.59, 0.7, 0.8, 0.88, 0.93,
];

/**
 * A fish of a shoal, one unit long, its snout at x = 0.5: a closed body of rings, and its fins as
 * thin sheets. `marks`: how far along it from the snout, how high on it (1 the back's ridge, -1
 * the belly's), and what it is part of (0 the body, 1 a fin).
 */
export function shoalBody(fish: Finned) {
	/** Corners round it: a fish as large as a man shows more of them. */
	const AROUND = fish === "tuna" ? 16 : 8;
	const { back, belly, wide, tail, dorsal, anal, hems = [] } = builds[fish];
	const rings = builds[fish].rings ?? RINGS;
	const positions: number[] = [];
	const normals: number[] = [];
	const marks: number[] = [];
	const index: number[] = [];
	const point = (
		s: number,
		y: number,
		z: number,
		normal: readonly [number, number, number],
		high: number,
		part: number,
	) => {
		positions.push(0.5 - s, y, z);
		const l = Math.hypot(...normal) || 1;
		normals.push(normal[0] / l, normal[1] / l, normal[2] / l);
		marks.push(s, high, part);
		return marks.length / 3 - 1;
	};
	rings.forEach((s, i) => {
		const [up, down, half] = [read(back, s), read(belly, s), read(wide, s)];
		const e = 0.015;
		const slope =
			(read(wide, s + e) - read(wide, Math.max(0, s - e))) / (2 * e);
		for (let j = 0; j <= AROUND; j++) {
			// (Closer together at the back and the belly, where it is keenest.)
			const a = (j / AROUND) * Math.PI * 2;
			const c = Math.cos(a);
			const w = Math.sin(a);
			const tall = c > 0 ? up : down;
			point(
				s,
				c * tall,
				w * half,
				[slope, (c * half) / Math.max(tall, half), w],
				c,
				0,
			);
		}
		if (!i) return;
		for (let j = 0; j < AROUND; j++) {
			const a = (i - 1) * (AROUND + 1) + j;
			const b = a + AROUND + 1;
			index.push(a, b, a + 1, b, b + 1, a + 1);
		}
	});
	/** A thin sheet through its corners, fanned out from the first. */
	const sheet = (corners: readonly (readonly [number, number, number])[]) => {
		const at = corners.map(([s, y, z]) => point(s, y, z, [0, 0, 1], 0, 1));
		for (let k = 1; k + 1 < at.length; k++)
			index.push(at[0]!, at[k]!, at[k + 1]!);
	};
	for (const way of tail ? [1, -1] : []) {
		const { at: root, span, fork } = tail!;
		const stem = way > 0 ? read(back, root) : -read(belly, root);
		sheet([
			[root, 0, 0],
			[root, stem, 0],
			[root + 0.05, way * span * 0.52, 0],
			[1, way * span, 0],
			[1 - fork * 0.45, way * span * 0.45, 0],
			[1 - fork, 0, 0],
		]);
	}
	const along = (
		[from, to, high]: readonly [number, number, number],
		way: 1 | -1,
	) => {
		const edge = way > 0 ? back : belly;
		const at = (s: number) => way * read(edge, s) * 0.92;
		sheet([
			[from, at(from), 0],
			[from + (to - from) * 0.3, at(from) + way * high, 0],
			[to, at(to) + way * high * 0.35, 0],
			[to, at(to), 0],
		]);
	};
	for (const fin of dorsal) along(fin, 1);
	for (const fin of anal) along(fin, -1);
	for (const [from, to, first, last, way] of hems) {
		const edge = way > 0 ? back : belly;
		const [a, b] = [read(edge, from) * 0.9, read(edge, to) * 0.9];
		sheet([
			[from, way * a, 0],
			[from, way * (a + first), 0],
			[to, way * (b + last), 0],
			[to, way * b, 0],
		]);
	}
	// The pectoral fins, held out and back.
	for (const side of [1, -1]) {
		const w = read(wide, 0.21);
		const long = fish === "tuna" ? 2.1 : 1;
		const y = -read(belly, 0.21) * 0.45;
		sheet([
			[0.21, y, side * w * 0.9],
			[0.21 + 0.06 * long, y - 0.012, side * (w + 0.045)],
			[0.21 + 0.13 * long, y - 0.03, side * (w + 0.05)],
			[0.27, y - 0.03, side * w * 0.9],
		]);
	}
	return { positions, normals, marks, index };
}
