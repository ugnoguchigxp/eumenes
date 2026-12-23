import { noise2 } from "../../../parts/value-noise";
import type { Near } from "./route";

/** What the ground is like at a place: its height, and what covers it, 0 to 1 but where said. */
export type Soil = {
	h: number;
	/** Metres to the middle of the way, 200 at the most. */
	path: number;
	/** The same to where a path PATH_HALF to a side would have its middle: a road is wider. */
	verge: number;
	/** How far under trees: leaf litter and moss, and trees. */
	woods: number;
	/** Metres to the edge of a stream or a pond, less than 0 in it; 99 at the most. */
	bank: number;
	/** Bare sand, shingle and rock by the sea. */
	sand: number;
	/** Whether grass grows, and silver grass in its place. */
	grass: number;
	silver: number;
	/** Wild flowers: white, violet and yellow ones. */
	bloom: [number, number, number];
	/** Trees keep off, though it lies in the woods. */
	clear: number;
	/** The sea lies there. */
	sea: number;
};
export const bare = (): Soil => ({
	h: 0,
	path: 200,
	verge: 200,
	woods: 0,
	bank: 99,
	sand: 0,
	grass: 1,
	silver: 0,
	bloom: [0, 0, 0],
	clear: 0,
	sea: 0,
});

/** Evenly from -1 to 1, in patches of `size` metres. */
export const lumps = (x: number, z: number, size: number, seed: number) =>
	noise2(x / size, z / size, seed) * 2 - 1;
/** The same, with smaller ones on them. */
export const rolling = (x: number, z: number, size: number, seed: number) =>
	0.55 * lumps(x, z, size, seed) +
	0.3 * lumps(x, z, size / 2.1, seed + 1) +
	0.15 * lumps(x, z, size / 4.3, seed + 2);

/** Puts into `soil` how the ground lies by the way in one scene: `at` is the place from the way. */
export type Lie = (soil: Soil, at: Near, x: number, z: number) => void;
/** Changes what the ground has become: a stream's bed, a pond. */
export type Carve = (soil: Soil, x: number, z: number, at?: Near) => void;
