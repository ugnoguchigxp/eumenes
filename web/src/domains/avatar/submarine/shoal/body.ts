import { BufferGeometry, Float32BufferAttribute } from "three";
import type { ShoalFish } from "./rules";

/** A share of the body's length at places along it, from the snout (0) to the tail's end (1). */
type Along = readonly (readonly [number, number])[];
type Build = {
	/** How far the back stands over the axis and the belly under it, and half the width. */
	back: Along;
	belly: Along;
	wide: Along;
	/** The tail's height, how deep it is forked, and where it starts. */
	tail: { span: number; fork: number; at: number };
	/** The fins along the back and the belly: from, to, and how high. */
	dorsal: readonly (readonly [number, number, number])[];
	anal: readonly [number, number, number];
};

/** The outlines: a herring's slim body, a lanternfish's blunt head and thin tail, a reef fish's deep one. */
const builds: Record<ShoalFish, Build> = {
	sardine: {
		back: [
			[0, 0.006],
			[0.05, 0.036],
			[0.14, 0.064],
			[0.36, 0.088],
			[0.6, 0.072],
			[0.8, 0.034],
			[0.88, 0.02],
			[0.93, 0.024],
		],
		belly: [
			[0, 0.008],
			[0.05, 0.038],
			[0.14, 0.072],
			[0.36, 0.104],
			[0.6, 0.08],
			[0.8, 0.034],
			[0.88, 0.02],
			[0.93, 0.024],
		],
		wide: [
			[0, 0.006],
			[0.05, 0.026],
			[0.16, 0.046],
			[0.36, 0.052],
			[0.6, 0.04],
			[0.8, 0.018],
			[0.93, 0.004],
		],
		tail: { span: 0.115, fork: 0.105, at: 0.87 },
		dorsal: [[0.4, 0.54, 0.075]],
		anal: [0.68, 0.79, 0.03],
	},
	lantern: {
		back: [
			[0, 0.03],
			[0.04, 0.07],
			[0.14, 0.095],
			[0.32, 0.1],
			[0.55, 0.07],
			[0.8, 0.034],
			[0.9, 0.03],
			[0.93, 0.03],
		],
		belly: [
			[0, 0.03],
			[0.04, 0.066],
			[0.14, 0.095],
			[0.32, 0.105],
			[0.55, 0.068],
			[0.8, 0.032],
			[0.9, 0.03],
			[0.93, 0.03],
		],
		wide: [
			[0, 0.018],
			[0.06, 0.05],
			[0.16, 0.058],
			[0.36, 0.05],
			[0.6, 0.032],
			[0.8, 0.016],
			[0.93, 0.004],
		],
		tail: { span: 0.12, fork: 0.07, at: 0.88 },
		dorsal: [
			[0.42, 0.58, 0.09],
			[0.74, 0.78, 0.025],
		],
		anal: [0.55, 0.74, 0.06],
	},
	reef: {
		back: [
			[0, 0.012],
			[0.05, 0.062],
			[0.15, 0.13],
			[0.36, 0.175],
			[0.6, 0.14],
			[0.78, 0.06],
			[0.86, 0.046],
			[0.92, 0.05],
		],
		belly: [
			[0, 0.014],
			[0.05, 0.055],
			[0.15, 0.115],
			[0.36, 0.165],
			[0.6, 0.13],
			[0.78, 0.058],
			[0.86, 0.045],
			[0.92, 0.05],
		],
		wide: [
			[0, 0.01],
			[0.05, 0.036],
			[0.16, 0.062],
			[0.36, 0.068],
			[0.6, 0.048],
			[0.8, 0.02],
			[0.92, 0.004],
		],
		tail: { span: 0.15, fork: 0.07, at: 0.86 },
		dorsal: [[0.26, 0.76, 0.075]],
		anal: [0.56, 0.77, 0.075],
	},
};

/** Between the places of a table, bending smoothly through each. */
export function read(table: Along, s: number) {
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

const RINGS = [0, 0.02, 0.05, 0.1, 0.17, 0.26, 0.36, 0.47, 0.59, 0.7, 0.8, 0.88, 0.93];
const AROUND = 8;

/**
 * A fish of a shoal, one unit long, its snout at x = 0.5: a closed body of rings, and its fins as
 * thin sheets. `aBody`: how far along it from the snout, how high on it (1 the back's ridge, -1
 * the belly's), and what it is part of (0 the body, 1 a fin).
 */
export function shoalBody(fish: ShoalFish) {
	const { back, belly, wide, tail, dorsal, anal } = builds[fish];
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
	RINGS.forEach((s, i) => {
		const [up, down, half] = [read(back, s), read(belly, s), read(wide, s)];
		const e = 0.015;
		const slope = (read(wide, s + e) - read(wide, Math.max(0, s - e))) / (2 * e);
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
	const root = tail.at;
	for (const way of [1, -1]) {
		const stem = way > 0 ? read(back, root) : -read(belly, root);
		sheet([
			[root, 0, 0],
			[root, stem, 0],
			[root + 0.05, way * tail.span * 0.52, 0],
			[1, way * tail.span, 0],
			[1 - tail.fork * 0.45, way * tail.span * 0.45, 0],
			[1 - tail.fork, 0, 0],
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
	along(anal, -1);
	// The pectoral fins, held out and back.
	for (const side of [1, -1]) {
		const w = read(wide, 0.21);
		const y = -read(belly, 0.21) * 0.45;
		sheet([
			[0.21, y, side * w * 0.9],
			[0.27, y - 0.012, side * (w + 0.045)],
			[0.34, y - 0.03, side * (w + 0.05)],
			[0.27, y - 0.03, side * w * 0.9],
		]);
	}
	const geometry = new BufferGeometry();
	geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
	geometry.setAttribute("normal", new Float32BufferAttribute(normals, 3));
	geometry.setAttribute("aBody", new Float32BufferAttribute(marks, 3));
	geometry.setIndex(index);
	return geometry;
}
