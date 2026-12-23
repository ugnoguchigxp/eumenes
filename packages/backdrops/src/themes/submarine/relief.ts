import {
	everywhere,
	mountainKinds,
	rangeHeight,
	type Layout,
	type Stock,
} from "../../parts/mountains";
import { mixSeed } from "./noise";

/**
 * The hills and canyons of the sea floor: the shared mountains (../../parts/mountains), worn by running
 * water, set down small and close together. Mud running down a slope under the sea cuts it as
 * rivers cut the land, into valleys that branch and join, so the same shapes serve.
 */
export const seaStock: readonly Stock[] = [
	{ kind: mountainKinds.range, seed: 41, cells: 512 },
	{ kind: mountainKinds.old, seed: 53, cells: 512 },
	{ kind: mountainKinds.wall, seed: 54, cells: 512 },
];
/** Metres a side of a cell, each with one of them; the smallest and largest, 270 to 410 m across. */
const CELL = 220;
const SIZE = [0.033, 0.05] as const;
/** How tall for their size: the highest stands some 75 m over the valleys. */
const TALL = [0.62, 0.92] as const;
/** Metres over which one's slope runs into the next one's. */
export const MEET = 5;

const heights: (Float32Array | undefined)[] = [];
/** Takes one stock mountain's heights, once made. */
export function setSeaMassif(index: number, height: Float32Array) {
	heights[index] = height;
}

/** Where they stand on a voyage. */
export const seaLayout = (seed: number): Layout =>
	everywhere({
		seed: mixSeed(seed, 77) % 100003,
		cell: CELL,
		often: [0.45, 0.25, 0.3],
		size: SIZE,
		tall: TALL,
		meet: MEET,
	});

/** Their height at (x, z), metres over the valleys, before the voyage thins them out (./ground.ts). */
export const reliefAt = (layout: Layout, x: number, z: number) =>
	rangeHeight(layout, heights, x, z);
