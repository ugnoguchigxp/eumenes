/**
 * The outlines of what is turned or moulded: one round and one box become domes, lanterns, cornices
 * and roofs in the vertex shader (./shape-glsl.ts), which reads them from a small picture, a row to a
 * kind. Corners lie where the outline turns, so a thin ledge costs no more than a wide one. Afar the
 * pieces are taken two by two: a flat top must begin with a pair of its own, or it becomes a cone.
 */
import { Kind, type KindName } from "./kinds";

/** Its height, 0 to 1, and how far out it reaches, 0 to 1. Two at one height make a ledge. */
export type Point = readonly [high: number, out: number];
type Mould = {
	points: readonly Point[];
	/** How high it usually is next to how far it reaches: its edges are smoothed by that. */
	like: number;
};
/** An outline is made of as many pieces at the most. */
export const PIECES = 12;
/** Numbers to a corner: its height and reach, and its normal outward and up. */
export const DEPTH = 4;
/** Corners to a row: each piece has its own two, for hard edges. */
export const COLUMNS = PIECES * 2;

const curve = (
	from: number,
	to: number,
	steps: number,
	out: (share: number) => number,
): Point[] =>
	Array.from({ length: steps + 1 }, (_, i) => [
		from + ((to - from) * i) / steps,
		out(i / steps),
	]);
const bulging = (share: number) =>
	0.05 + 0.93 * Math.sqrt(Math.max(0, 1 - share ** 2.2));

export const moulds: Partial<Record<KindName, Mould>> = {
	turret: {
		like: 9,
		points: [
			[0, 1.08],
			[0.02, 1.08],
			[0.02, 1],
			[0.5, 1],
			[0.93, 1],
			[0.93, 1.07],
			[0.955, 1.07],
			[0.955, 1.14],
			[1, 1.14],
			[1, 0],
		],
	},
	corbel: {
		like: 1,
		points: [
			[0, 0],
			[0, 0.16],
			[0.16, 0.2],
			[0.3, 0.42],
			[0.36, 0.42],
			[0.36, 0.5],
			[0.6, 0.74],
			[0.66, 0.74],
			[0.66, 0.83],
			[0.86, 0.98],
			[0.86, 1.06],
			[1, 1.06],
		],
	},
	dome: {
		like: 1.5,
		points: [
			[0, 1],
			[0.08, 1],
			...[0, 0.2, 0.4, 0.58, 0.73, 0.85, 0.93, 0.98, 1].map((share): Point => [
				0.08 + 0.92 * share,
				bulging(share),
			]),
		],
	},
	/** Flat above, and rolled where its side goes over into its crown. */
	holder: {
		like: 1.4,
		points: [
			[0, 1],
			[0.45, 1],
			[0.8, 1],
			[0.8, 1.02],
			[0.83, 1.02],
			[0.83, 1],
			[0.86, 0.985],
			[0.9, 0.9],
			[0.94, 0.74],
			[0.98, 0.45],
			[1, 0.12],
			[1, 0.06],
			[1, 0],
		],
	},
	spire: {
		like: 4,
		points: [
			[0, 1],
			[0.04, 1],
			...curve(0.04, 1, 5, (share) => 0.9 - 0.87 * share ** 0.72),
		],
	},
	chimney: {
		like: 12,
		points: [
			[0, 1.08],
			[0.45, 0.99],
			[0.9, 0.9],
			[0.9, 1.1],
			[0.93, 1.1],
			[0.96, 0.95],
			[0.97, 1.24],
			[0.985, 1.24],
			[1, 1.24],
			[1, 0.7],
			[0.97, 0.7],
		],
	},
	post: {
		like: 18,
		points: [
			[0, 1],
			[0.05, 1],
			[0.055, 0.66],
			[0.19, 0.44],
			[0.2, 0.6],
			[0.225, 0.6],
			[0.23, 0.3],
			[0.61, 0.24],
			[0.625, 0.42],
			[0.64, 0.24],
			[0.9, 0.2],
			[0.93, 0.4],
			[1, 0.62],
		],
	},
	lantern: {
		like: 4,
		points: [
			[0, 0.4],
			[0.07, 0.5],
			[0.07, 0.62],
			[0.66, 1],
			[0.66, 1.14],
			[0.7, 1.14],
			[0.78, 0.72],
			[0.88, 0.3],
			[0.9, 0.42],
			[0.92, 0.16],
			[1, 0.05],
		],
	},
	glasshouse: {
		like: 1.1,
		points: [
			[0, 1],
			[0.12, 1],
			...[0, 0.16, 0.32, 0.48, 0.62, 0.75, 0.86, 0.94, 1].map(
				(share): Point => [0.12 + 0.88 * share, bulging(share)],
			),
		],
	},
	/** Three metres of it, with a flange every one and a half. */
	tube: {
		like: 16,
		points: [
			[0, 1.24],
			[0.025, 1.24],
			[0.025, 1],
			[0.475, 1],
			[0.475, 1.24],
			[0.525, 1.24],
			[0.525, 1],
			[0.975, 1],
			[0.975, 1.24],
			[1, 1.24],
		],
	},
	/** A shaft, the same from end to end. */
	rod: {
		like: 40,
		points: [
			[0, 1],
			[0.5, 1],
			[1, 1],
		],
	},
	/** From the wall outwards: what is 1 stands furthest over the street. */
	cornice: {
		like: 1,
		points: [
			[0, 0.2],
			[0.34, 0.44],
			[0.36, 0.52],
			[0.5, 0.52],
			[0.54, 0.68],
			[0.62, 0.84],
			[0.64, 0.9],
			[0.8, 0.9],
			[0.82, 1],
			[1, 1],
		],
	},
	/** Its height counts for its reach too: steep, and then nearly flat. */
	roof: {
		like: 1,
		points: [
			...curve(
				0,
				0.78,
				6,
				(share) =>
					1 - 0.187 * share - 0.1 * (1 - (1 - Math.min(1, share)) ** 2),
			),
			[1, 0.14],
		],
	},
	awning: {
		like: 0.6,
		points: [
			[0, 1],
			[1, 0.02],
		],
	},
};
/** Any other is as wide above as below. */
const straight: Mould = {
	like: 4,
	points: [
		[0, 1],
		[0.5, 1],
		[1, 1],
		[1, 0],
	],
};

/** Below this the outline turns a corner; above, two pieces of it pass smoothly into each other. */
const SMOOTH = 0.72;

/** A row for each kind: `COLUMNS` corners of `DEPTH` numbers. */
export function layMoulds() {
	const names = Object.keys(Kind) as KindName[];
	const values = new Float32Array(names.length * COLUMNS * DEPTH);
	for (const name of names) {
		const { points, like } = moulds[name] ?? straight;
		if (points.length > PIECES + 1) throw new Error(`${name} has too many`);
		const pieces = points.slice(1).map((to, i) => {
			const from = points[i]!;
			const normal = [(to[0] - from[0]) * like, from[1] - to[1]] as const;
			const long = Math.hypot(...normal) || 1;
			return {
				from,
				to,
				normal: [normal[0] / long, normal[1] / long] as const,
			};
		});
		for (let i = 0; i < PIECES; i++) {
			const piece = pieces[i];
			for (const end of [0, 1]) {
				const last = pieces.at(-1)!;
				const point = piece ? (end ? piece.to : piece.from) : last.to;
				const own = (piece ?? last).normal;
				const beside = pieces[i + (end ? 1 : -1)]?.normal;
				const close =
					piece && beside && own[0] * beside[0] + own[1] * beside[1] > SMOOTH;
				const normal = close
					? [own[0] + beside[0], own[1] + beside[1]]
					: [...own];
				values.set(
					[point[0], point[1], normal[0]! / like, normal[1]!],
					(Kind[name] * COLUMNS + i * 2 + end) * DEPTH,
				);
			}
		}
	}
	return { values, rows: names.length };
}

/** Corners of a unit shape: `position.y` is a column of the picture, not a height. */
export type Unit = { position: number[]; normal: number[]; index: number[] };

/** Round its middle, half a metre out. `every` 2 leaves out every other corner of the outline, for afar. */
export function turnedUnit(sides: number, every: 1 | 2 = 1): Unit {
	const unit: Unit = { position: [], normal: [], index: [] };
	for (let piece = 0; piece < PIECES; piece += every) {
		const start = unit.position.length / 3;
		for (let k = 0; k <= sides; k++) {
			const angle = (k / sides) * Math.PI * 2;
			const [x, z] = [Math.cos(angle) / 2, Math.sin(angle) / 2];
			for (const column of [piece * 2, (piece + every - 1) * 2 + 1]) {
				unit.position.push(x, column, z);
				unit.normal.push(x * 2, 0, z * 2);
			}
		}
		for (let k = 0; k < sides; k++) {
			const a = start + k * 2;
			unit.index.push(a, a + 1, a + 2, a + 2, a + 1, a + 3);
		}
	}
	return unit;
}

/** A box a metre each way about its middle, its four sides cut where the outline turns. */
export function mouldedUnit(every: 1 | 2 = 1): Unit {
	const unit: Unit = { position: [], normal: [], index: [] };
	const top = COLUMNS - 1;
	const quad = (
		corners: readonly (readonly [number, number, number])[],
		normal: readonly [number, number, number],
	) => {
		const a = unit.position.length / 3;
		for (const corner of corners) {
			unit.position.push(...corner);
			unit.normal.push(...normal);
		}
		unit.index.push(a, a + 1, a + 2, a, a + 2, a + 3);
	};
	for (let piece = 0; piece < PIECES; piece += every) {
		const [low, high] = [piece * 2, (piece + every - 1) * 2 + 1];
		for (const [x, z] of [
			[0, 1],
			[1, 0],
			[0, -1],
			[-1, 0],
		] as const) {
			// Along the side as it is seen from outside, from its left to its right.
			const [left, right] = [
				[(x - z) / 2, (z + x) / 2],
				[(x + z) / 2, (z - x) / 2],
			] as const;
			quad(
				[
					[left[0], low, left[1]],
					[right[0], low, right[1]],
					[right[0], high, right[1]],
					[left[0], high, left[1]],
				],
				[x, 0, z],
			);
		}
	}
	for (const [column, up] of [
		[top, 1],
		[0, -1],
	] as const) {
		const ring = [
			[-0.5, 0.5],
			[0.5, 0.5],
			[0.5, -0.5],
			[-0.5, -0.5],
		] as const;
		const corners = (up > 0 ? ring : [...ring].reverse()).map(
			([x, z]) => [x, column, z] as const,
		);
		quad(corners, [0, up, 0]);
	}
	return unit;
}
