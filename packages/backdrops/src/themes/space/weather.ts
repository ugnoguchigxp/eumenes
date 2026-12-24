import type { Vec3 } from "./camera";

/** Seconds a cloud takes to swell with light, to hold it and to go dark, and the least pause after it. */
const swell = 1.4;
const fade = 2.8;
const cycle = 7.5;
/** How bright it is at most, of the screen's own scale. */
export const BRIGHTEST_STORM = 70 / 255;

const chance = (seed: number, run: number, use: number) => {
	const value =
		Math.sin((seed * 37.1 + run * 11.7 + use * 3.3) * 12.9898) * 43758.5453;
	return value - Math.floor(value);
};
const smooth = (t: number) => {
	const at = Math.min(1, Math.max(0, t));
	return at * at * (3 - 2 * at);
};

/** How much of its light a cloud gives so many seconds after it began: never a flash. */
export const stormLight = (since: number) =>
	smooth(since / swell) * (1 - smooth((since - swell) / fade));

/**
 * One of the two storms of a giant's night at this moment: where it stands on the half of the
 * world that is seen (right, up, towards the eye) and how bright it is. One follows the other, each
 * in another place, and only where it is night. `light`: which way the star lies, in the same axes.
 */
export function stormAt(
	seed: number,
	which: 0 | 1,
	strength: number,
	light: Vec3,
	clock: number,
): readonly [number, number, number, number] {
	const time = clock + which * cycle * 0.55 + seed;
	const run = Math.floor(time / cycle);
	const glow = stormLight(time - run * cycle);
	if (strength <= 0 || glow <= 0) return [0, 0, 1, 0];
	for (let i = 0; i < 24; i++) {
		const turn = chance(seed + which, run, i * 2) * Math.PI * 2;
		const out = Math.sqrt(chance(seed + which, run, i * 2 + 1)) * 0.9;
		const x = Math.cos(turn) * out;
		// Storms gather in the middle latitudes.
		const y = Math.sin(turn) * out * 0.7;
		const z = Math.sqrt(1 - x * x - y * y);
		if (x * light[0] + y * light[1] + z * light[2] < -0.2)
			return [x, y, z, glow * strength * BRIGHTEST_STORM];
	}
	return [0, 0, 1, 0];
}
