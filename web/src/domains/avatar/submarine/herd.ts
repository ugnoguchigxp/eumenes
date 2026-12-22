import type { Rgb } from "./optics/kinds";

/** x, y, z, size; direction x, y, z, phase; r, g, b, beat. */
export const LIFE_STRIDE = 12;
/** One kind of animal's numbers for its instanced draw, and how many are filled. */
export type Herd = { data: Float32Array; count: number };

/** Adds one animal; past the herd's room it is left out. */
export function write(
	herd: Herd,
	x: number,
	y: number,
	z: number,
	size: number,
	dx: number,
	dy: number,
	dz: number,
	phase: number,
	tint: Rgb,
	beat: number,
) {
	if (herd.count >= herd.data.length / LIFE_STRIDE) return;
	const o = herd.count++ * LIFE_STRIDE;
	const d = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1;
	const data = herd.data;
	data[o] = x;
	data[o + 1] = y;
	data[o + 2] = z;
	data[o + 3] = size;
	data[o + 4] = dx / d;
	data[o + 5] = dy / d;
	data[o + 6] = dz / d;
	data[o + 7] = phase;
	data[o + 8] = tint[0];
	data[o + 9] = tint[1];
	data[o + 10] = tint[2];
	data[o + 11] = beat;
}
