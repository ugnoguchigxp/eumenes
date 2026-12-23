import {
	rangeGlsl,
	rangeHeight,
	type Layout,
	type MountainKind,
	type Site,
	type Stock,
} from "../mountains";
import { MASSIF } from "../mountains/erosion";
import { cellHash } from "../mountains/roughness";
import { SITES } from "../mountains/layout";

/**
 * Bare rock standing out of the sand here and there: the mountains' own shapes (../mountains),
 * small and sunk to their shoulders. Each cell of the land holds one or none, in the lowest place
 * of a few, and the wind keeps the sand low round it.
 */

/** Metres a side of a cell, the share of the cells that hold rock, and how far from the edge it keeps. */
export const ROCK_CELL = 3276.8;
const SHARE = 0.35;
const EDGE = 520;
/** What wears the rocks: as the mountains' kinds, tall and steep with no ice, in their own metres. */
const worn = {
	built: "uplift",
	round: 0,
	ice: 0,
	step: 0,
	cap: 0,
	sharp: 1,
} as const;
const rockKinds = {
	/** Pinnacles and blades crowded together. */
	crags: {
		...worn,
		peak: 2100,
		long: 1.5,
		single: 0.3,
		rest: [42, 58],
		beds: 9,
		bed: 150,
	},
	/** A row of peaks along one ridge. */
	ridge: {
		...worn,
		peak: 1500,
		long: 2.6,
		single: 0.1,
		rest: [37, 48],
		beds: 11,
		bed: 130,
	},
} as const satisfies Record<string, MountainKind>;
/** The rocks in stock. */
export const rockStock: readonly Stock[] = [
	{ kind: rockKinds.crags, seed: 23, cells: 1024 },
	{ kind: rockKinds.ridge, seed: 3, cells: 1024 },
	{ kind: rockKinds.crags, seed: 31, cells: 1024 },
];
/** The share of a rock's height that is under the sand. */
const SUNK = 0.42;
/** How far round it the sand is kept low, in its widths, and how much of the sand's height is gone there. */
const SWEPT = [0.2, 0.55] as const;
const SCOUR = 0.8;

/** A rock ends well inside its cell and meets no other: only the place's own cell is looked at. */
const alone = { cell: ROCK_CELL, meet: 0, reach: 0, none: -1000 } as const;

/** Heights at absolute metres. */
export type HeightAt = (x: number, z: number) => number;

/**
 * Where the rocks stand; `heights` are those in stock, `sand` and `floor` the ground
 * without rock.
 */
export function rocksOver(
	heights: readonly Float32Array[],
	sand: HeightAt,
	floor: HeightAt,
): Layout {
	const tops = heights.map((grid) => grid.reduce((a, b) => Math.max(a, b), 0));
	return {
		...alone,
		site(i, j) {
			const roll = (use: number) => cellHash(i, j, 907 * 131 + use);
			if (roll(0) >= SHARE) return;
			let best = { x: 0, z: 0, low: Infinity };
			for (let k = 0; k < 10; k++) {
				const x =
					(i + 0.5) * ROCK_CELL + (roll(10 + k) - 0.5) * (ROCK_CELL - 2 * EDGE);
				const z =
					(j + 0.5) * ROCK_CELL + (roll(30 + k) - 0.5) * (ROCK_CELL - 2 * EDGE);
				const low =
					sand(x, z) +
					sand(x + 160, z) +
					sand(x - 160, z) +
					sand(x, z + 160) +
					sand(x, z - 160);
				if (low < best.low) best = { x, z, low };
			}
			const turn = roll(1) * Math.PI * 2;
			const which = Math.floor(roll(3) * rockStock.length);
			// Metres across its square; and from its foot, under the sand, to its top: the broad ones
			// are the tall ones, give or take.
			const across = 420 + 480 * roll(2);
			const rise = (55 + 60 * roll(2) + 20 * roll(4)) / (1 - SUNK);
			return {
				x: best.x,
				z: best.z,
				c: (Math.cos(turn) * MASSIF) / across,
				s: (Math.sin(turn) * MASSIF) / across,
				flip: 1,
				which,
				tall: rise / tops[which]!,
				foot: floor(best.x, best.z) - rise * SUNK,
			};
		},
	};
}
/** Metres across a rock's square. */
export const acrossOf = (rock: Site) => MASSIF / Math.hypot(rock.c, rock.s);

/** How low the sand lies at a place `d` metres off a rock's middle: the share of its height gone. */
const scour = (rock: Site, d: number) => {
	const t = Math.min(
		1,
		Math.max(0, (d / acrossOf(rock) - SWEPT[0]) / (SWEPT[1] - SWEPT[0])),
	);
	return SCOUR * (1 - t * t * (3 - 2 * t));
};

/** The ground at `x`, `z` with the cell's rock in it: `sand` metres of dunes over the floor `floor`. */
export const withRock = (
	standing: Layout,
	heights: readonly Float32Array[],
	rock: Site,
	x: number,
	z: number,
	floor: number,
	sand: number,
) =>
	Math.max(
		floor + sand * (1 - scour(rock, Math.hypot(x - rock.x, z - rock.z))),
		rangeHeight(standing, heights, x, z),
	);

/**
 * The same rocks for the shaders: `massifs` (../mountains/glsl.ts), far below everything where
 * there is none; and `sandLeft(p)`, the share of the sand's height the wind has left there.
 */
export const outcropGlsl = /* glsl */ `
${rangeGlsl(alone)}
float sandLeft(vec2 p) {
	ivec2 k = ivec2(floor((p - uSiteCells.xy) / uSiteCells.z));
	if (min(k.x, k.y) < 0 || max(k.x, k.y) >= ${SITES}) return 1.0;
	if (texelFetch(uSites, ivec2(k.x * 2 + 1, k.y), 0).y < 0.0) return 1.0;
	vec4 a = texelFetch(uSites, ivec2(k.x * 2, k.y), 0);
	float d = length(p - a.xy) * length(a.zw) / ${MASSIF}.0;
	return 1.0 - ${SCOUR} * (1.0 - smoothstep(${SWEPT[0]}, ${SWEPT[1]}, d));
}
`;
