import { siteIn } from "../mountains";
import { TILE, noise, type Octave } from "../noise";
import { ROCK_CELL, outcropGlsl, rocksOver, withRock } from "./outcrops";
import { sandGlsl, sandHeight } from "./sea";
import type { DuneHeights } from "./textures";

/**
 * The sand sea as land without end: the dunes (./sea.ts) on a floor that rolls gently, with rock
 * standing out of them here and there (./outcrops.ts). The same sums twice: for the page, which asks
 * how high the ground is, and for the shaders, which draw it.
 */

/** The floor the sand lies on. */
const floor: Octave = { m: 3, a: 26 };
/** Shifts the dunes a little, so a square of them repeated does not look the same. */
const warp: readonly [Octave, Octave] = [
	{ m: 6, a: 44 },
	{ m: 7, a: 44 },
];
/** Shifts where the fields of dunes meet, so they do not along straight lines. */
const border: readonly [Octave, Octave] = [
	{ m: 2, a: 2600 },
	{ m: 3, a: 2600 },
];

/** The land's heights for the page, from those the pictures were made with; places are absolute metres. */
export function createDuneLand({ dunes, rocks }: DuneHeights) {
	/** The floor, and the sand's height over it. */
	function layers(x: number, z: number) {
		const tx = Math.floor(x / TILE);
		const tz = Math.floor(z / TILE);
		const n = ({ m, a }: Octave) =>
			a * noise(x - tx * TILE, z - tz * TILE, tx, tz, m);
		return {
			floor: n(floor),
			sand: sandHeight(
				dunes,
				x + n(warp[0]),
				z + n(warp[1]),
				x + n(border[0]),
				z + n(border[1]),
			),
		};
	}
	/** The sand's top, as if no rock stood in it. */
	function sandAt(x: number, z: number) {
		const { floor, sand } = layers(x, z);
		return floor + sand;
	}
	const standing = rocksOver(rocks, sandAt, (x, z) => layers(x, z).floor);
	/** The rock in one cell of ROCK_CELL metres, if it holds any. */
	const rockAt = (i: number, j: number) => siteIn(standing, i, j);
	return {
		sandAt,
		/** Where its rocks stand. */
		standing,
		rockAt,
		/** The ground, sand or rock. */
		heightAt(x: number, z: number) {
			const { floor, sand } = layers(x, z);
			const rock = rockAt(Math.floor(x / ROCK_CELL), Math.floor(z / ROCK_CELL));
			return rock
				? withRock(standing, rocks, rock, x, z, floor, sand)
				: floor + sand;
		},
	};
}
export type DuneLand = ReturnType<typeof createDuneLand>;

const f = (x: number) => (Number.isInteger(x) ? `${x}.0` : String(x));
const shift = (by: readonly [Octave, Octave]) =>
	`vec2(${by.map(({ m, a }) => `${f(a)} * ${m === floor.m ? "low" : `noised(p, ${m})`}.x`).join(", ")})`;

/**
 * GLSL: `vec3 dunesAt(p, dx, dy, bare, dunes)`, read as finely as the step dx, dy asks for: height
 * and slope; how far the rock stands above the sand (below 0 under it); and the dunes' height over
 * their floor. Needs `landNoiseGlsl` (../noise.ts).
 */
export const duneLandGlsl = /* glsl */ `
${sandGlsl}
${outcropGlsl}
const float BANK = 5.0;
vec3 dunesAt(vec2 p, vec2 dx, vec2 dy, out float bare, out float dunes) {
	vec3 low = noised(p, ${floor.m});
	vec2 warp = ${shift(warp)};
	vec2 border = ${shift(border)};
	vec4 s = sandAt(p + warp, p + border, dx, dy);
	float left = sandLeft(p);
	vec4 rock = massifs(p, dx, dy);
	vec3 h = ${f(floor.a)} * low + s.xyz * left;
	dunes = s.x * left;
	bare = rock.x - h.x;
	// Sand banks up against the rock over a few metres.
	float t = clamp(0.5 + 0.5 * bare / BANK, 0.0, 1.0);
	return mix(h, rock.xyz, t) + vec3(BANK * t * (1.0 - t), 0.0, 0.0);
}
`;
