import { add, dot, mix, scale, unit, type V } from "../vector";
import { facesOf, plane, type Plane } from "./cut";
import type { RockKind } from "./kinds";

/** How far in the sides of a block may stand. */
const SHORT = 0.24;

const within = ([low, high]: readonly [number, number], t: number) =>
	mix(low, high, t);

/**
 * The planes of one rock of a kind about the origin, 1 to either side: a block that has parted
 * along three directions nearly square to one another, and then lost corners and edges. With
 * `upper` it goes on down into the ground, and has lost only those over its middle.
 */
export function blockOf(
	kind: RockKind,
	next: () => number,
	upper: boolean,
): Plane[] {
	const planes: Plane[] = [];
	const leaning = () => (next() * 2 - 1) * kind.lean;
	const off = () => 1 - next() * SHORT;
	for (const side of [1, -1]) {
		planes.push(plane([side, leaning(), leaning()], off()));
		if (side > 0 || !upper)
			planes.push(plane([leaning() * 0.7, side, leaning() * 0.7], off()));
		planes.push(plane([leaning(), leaning(), side], off()));
	}
	// Turned on a golden angle, so that the breaks go all round it.
	const from = next() * Math.PI * 2;
	for (let k = 0; k < kind.chips; k++) {
		const angle = from + k * 2.4 + next() * 0.6;
		const high = upper ? 0.15 + 0.95 * next() : next() * 1.9 - 0.8;
		const way: V = [Math.cos(angle), high, Math.sin(angle)];
		const corner = Math.abs(way[0]) + Math.abs(way[1]) + Math.abs(way[2]);
		planes.push(plane(way, corner * (1 - within(kind.bite, next()))));
	}
	return planes;
}

/** How high and deep a rock of a kind is for a width of 1. */
export const proportionsOf = (kind: RockKind, next: () => number) =>
	[within(kind.high, next()), within(kind.deep, next())] as const;

/** Of a rock's height: a bed thinner than this above the ground is one with the bed under it. */
const THIN = 0.12;
/**
 * How far a bed goes on into the one above it: the shortest edge a bed keeps (./shape.ts), since its
 * corners move by less than that when the shorter ones are drawn together.
 */
const LAP = 0.05;

/**
 * A rock parted into its beds, lowest first, the softer ones gone back; the rock itself without
 * beds. `ground`: how high the ground comes on it.
 */
export function bedsOf(
	kind: RockKind,
	planes: readonly Plane[],
	ground: number,
	next: () => number,
): Plane[][] {
	const { beds } = kind;
	if (!beds) return [[...planes]];
	const up = unit([
		(next() * 2 - 1) * beds.dip,
		1,
		(next() * 2 - 1) * beds.dip,
	]);
	const heights = facesOf(planes).flatMap((ring) =>
		ring.map(({ at }) => dot(at, up)),
	);
	const low = Math.min(...heights);
	const high = Math.max(...heights);
	const count = Math.round(within(beds.count, next()));
	// Thick and thin by turns, never two of a thickness.
	const thick = Array.from({ length: count }, (_, k) =>
		k % 2 ? 0.45 + 0.4 * next() : 0.8 + 0.6 * next(),
	);
	const all = thick.reduce((sum, t) => sum + t, 0);
	let at = low;
	const tops = thick
		.map((t) => (at += ((high - low) * t) / all))
		.filter((top) => top > ground + (high - ground) * THIN);
	return tops.map((top, k) => {
		const back = beds.step * (k % 2 ? 0.55 + 0.45 * next() : 0.3 * next());
		return [
			...planes.map(({ way, most }) => ({
				way,
				// Only what faces out goes back, not the top it was laid down with.
				most: most - back * (1 - Math.abs(dot(way, up))),
			})),
			{ way: up, most: top + LAP },
			...(k ? [{ way: scale(up, -1), most: -tops[k - 1]! }] : []),
		];
	});
}

/** The axes of something stood along `up` and turned `yaw` about it. */
export function axesOf(up: V, yaw: number): [V, V, V] {
	const [c, s] = [Math.cos(yaw), Math.sin(yaw)];
	// The way it faces, laid down square to `up`.
	const ahead: V = [s, 0, c];
	const z = unit(add(ahead, up, -dot(ahead, up)));
	const x: V = [
		up[1] * z[2] - up[2] * z[1],
		up[2] * z[0] - up[0] * z[2],
		up[0] * z[1] - up[1] * z[0],
	];
	return [x, up, z];
}
