import { noise2 } from "../noise";

/**
 * Where grit and small stones lie thick on the floor, 0 to 1: written twice, for those who lay the
 * larger stones among them and for the floor's shader, which draws the small ones.
 */

/** To a metre: how often the two noises turn; their own numbers; and where stones begin and lie thickest. */
const OFTEN = [0.13, 0.41] as const;
const NUMBERS = [41, 42] as const;
const EDGE = [0.42, 0.75] as const;
/** How much the broad one counts; the other makes up the rest. */
const BROAD = 0.65;

export function gravelAt(x: number, z: number, seed: number) {
	const n =
		noise2(x * OFTEN[0], z * OFTEN[0], seed + NUMBERS[0]) * BROAD +
		noise2(x * OFTEN[1], z * OFTEN[1], seed + NUMBERS[1]) * (1 - BROAD);
	const t = Math.min(1, Math.max(0, (n - EDGE[0]) / (EDGE[1] - EDGE[0])));
	return t * t * (3 - 2 * t);
}

/** Uses the noise's `noise2` and the floor's `uSeed`. */
export const gravelGlsl = /* glsl */ `
float gravelAt(vec2 p) {
	return smoothstep(${EDGE[0]}, ${EDGE[1]}, mix(noise2(p * ${OFTEN[1]}, uSeed + ${NUMBERS[1]}u), noise2(p * ${OFTEN[0]}, uSeed + ${NUMBERS[0]}u), ${BROAD}));
}
`;
