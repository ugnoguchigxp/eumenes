import type { Rgb } from "./optics/kinds";

/**
 * x, y, z, length; the way it swims, and how far on in its motion (whole rounds; the tuna's in
 * radians); r, g, b that its colours are taken times, and which build; its body's bend to the right
 * and up, how much it hangs still, and its lean to the right.
 */
export const LIFE_STRIDE = 16;
/** One kind of animal's numbers for its instanced draw, and how many are filled. */
export type Herd = { data: Float32Array; count: number };

type Triple = readonly [number, number, number];
export type One = {
	at: Triple;
	size: number;
	way: Triple;
	phase: number;
	tint: Rgb;
	build?: number;
	bend?: readonly [right: number, up: number];
	still?: number;
	lean?: number;
};

/** Adds one animal; past the herd's room it is left out. */
export function write(
	herd: Herd,
	{
		at,
		size,
		way,
		phase,
		tint,
		build = 0,
		bend = [0, 0],
		still = 0,
		lean = 0,
	}: One,
) {
	if (herd.count >= herd.data.length / LIFE_STRIDE) return;
	const d = Math.hypot(...way) || 1;
	herd.data.set(
		[
			...at,
			size,
			way[0] / d,
			way[1] / d,
			way[2] / d,
			phase,
			...tint,
			build,
			...bend,
			still,
			lean,
		],
		herd.count++ * LIFE_STRIDE,
	);
}
