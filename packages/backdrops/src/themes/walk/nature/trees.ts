import { hash2, noise2 } from "../../../parts/value-noise";
import { mix, smooth } from "../../../parts/vector";
import { groveOf, groves, type GroveName } from "./groves";
import type { Land } from "./land";

/** Each tree is eight numbers: its model (../../../parts/trees/species.ts), x, ground, z, height, turn, seed, shade. */
export const TREE_STRIDE = 8;
/** The woods stand on a grid of cells this wide, one tree at most to a cell, moved about in it. */
const SPACING = 5;

/**
 * Up to how many metres off trees are drawn. Past `thinned` only three in ten still stand, and those end between
 * `from` and `to`: so far off the ground's own colour shows the woods (./shaders.ts), and a tree adds nothing.
 */
export const SEEN = { thinned: 118, from: 220, to: 320 } as const;
/** Whether a tree is one of those that still stand further off, by its seed: as the shader has it (`cardVertex`). */
export const lasting = (seed: number) => seed % 10 >= 7;

/** Which grove a place is in. Two that meet do so along a winding line. */
export function groveAt(land: Land, x: number, z: number): GroveName {
	const { route, seed } = land;
	const winding = noise2(x / 60, z / 26, seed + 31) - 0.5;
	const p = route.atX(x + 34 * winding);
	const visit = route.visitAt(p.s);
	const own = groveOf(visit);
	if (Math.abs(z - p.z) + 26 * winding < own.reach) return own.name;
	const { main, other } = visit.country;
	if (visit.view === "seaside") {
		const { sea, side, shore } = land.viewsAt(x);
		return sea > 0.4 && z * side > shore - 70 + 40 * winding ? other : main;
	}
	return noise2(x / 150, z / 150, seed + 37) > 0.57 ? other : main;
}

/** The model that a tree of a grove has at a place: here and there a few of the second one stand together. */
export function modelAt(land: Land, name: GroveName, x: number, z: number) {
	const { models } = groves[name];
	const few = noise2(x / 17, z / 17, land.seed + 43) > 0.64;
	return models[few ? models.length - 1 : 0]!;
}

/** How high a tree so tall stands, by the ground's `height`: as low as the lowest side of its foot, lest that hang in the air. */
export function footOf(
	height: (x: number, z: number) => number,
	x: number,
	z: number,
	tall: number,
) {
	const wide = 0.045 * tall;
	return (
		Math.min(
			height(x, z),
			height(x - wide, z),
			height(x + wide, z),
			height(x, z - wide),
			height(x, z + wide),
		) - 0.15
	);
}

/** What a tile knows of the ground at one of its places. */
export type Footing = {
	h: number;
	path: number;
	woods: number;
	/** Trees keep off here, 0 to 1. */
	clear: number;
};

/**
 * The woods of a square of ground, from (x0, z0) `size` metres on: always the same trees; `far` off only those that
 * are still seen from there. `under` tells of the ground. The trees' places are counted from its corner.
 */
export function woodsOf(
	land: Land,
	x0: number,
	z0: number,
	size: number,
	far: boolean,
	under: (x: number, z: number) => Footing,
) {
	const out: number[] = [];
	const hash = (x: number, z: number, use: number) =>
		hash2(x, z, land.seed + use * 131);
	const [last, lastZ] = [x0, z0].map((v) =>
		Math.floor((v + size) / SPACING - 1e-6),
	);
	for (let cz = Math.ceil(z0 / SPACING); cz <= lastZ!; cz++)
		for (let cx = Math.ceil(x0 / SPACING); cx <= last!; cx++) {
			const seed = Math.floor(hash(cx, cz, 8) * 997);
			if (far && !lasting(seed)) continue;
			const x = (cx + 0.12 + 0.76 * hash(cx, cz, 2)) * SPACING;
			const z = (cz + 0.12 + 0.76 * hash(cx, cz, 3)) * SPACING;
			const { h, path, woods, clear } = under(x, z);
			// Now and then one in the open; none in the way's own trees (./sets/).
			if (hash(cx, cz, 1) > woods * 0.94 + (path > 34 ? 0.01 : 0)) continue;
			if (path < 5.4 || clear > 0.4) continue;
			const name = groveAt(land, x, z);
			const tall =
				groves[name].tall *
				mix(0.72, 1.24, hash(cx, cz, 5)) *
				(1 - 0.4 * smooth(260, 700, h));
			out.push(
				modelAt(land, name, x, z),
				x - x0,
				footOf((px, pz) => under(px, pz).h, x, z, tall),
				z - z0,
				tall,
				hash(cx, cz, 6) * Math.PI * 2,
				seed,
				0.86 + 0.26 * hash(cx, cz, 9),
			);
		}
	return out;
}
