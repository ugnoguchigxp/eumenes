import { floorAt, type Floor } from "../ground";
import { fbm2 } from "../noise";

/**
 * Where sea grass grows on the sand, 0 to 1: written twice, for those who plant it and for the
 * floor's shader, which goes on with its colour where the blades are too far off to be drawn.
 */

/** Metres from one patch of grass to the next, the noise's own number, and where a patch begins and is full. */
const PATCH = 23;
const NUMBER = 61;
const EDGE = [0.5, 0.6] as const;
/** The depths it needs: none above the first, full from the second to the third, none past the fourth. */
const LIGHT = [3, 6, 28, 40] as const;

const smooth = (a: number, b: number, x: number) => {
	const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
	return t * t * (3 - 2 * t);
};

/** `down`: the depth; `lies`: 1 where the floor lies flat enough for sand, 0 where it is rock. */
export const meadowAt = (
	x: number,
	z: number,
	seed: number,
	down: number,
	lies: number,
) =>
	smooth(EDGE[0], EDGE[1], fbm2(x / PATCH, z / PATCH, seed + NUMBER)) *
	smooth(LIGHT[0], LIGHT[1], down) *
	(1 - smooth(LIGHT[2], LIGHT[3], down)) *
	lies;

/** Metres between the places whose heights give the slope, and the slopes that part the grounds. */
const RUN = 1.5;
const RUBBLE = 0.45;
const ROCK = 0.9;

export type Bed = "sand" | "rubble" | "rock";

/** What the floor is made of at (x, z) and how much light and grass it has, from its height alone. */
export function spotAt(floor: Floor, x: number, z: number) {
	const y = floorAt(floor, x, z);
	const slope =
		Math.hypot(floorAt(floor, x + RUN, z) - y, floorAt(floor, x, z + RUN) - y) /
		RUN;
	const ground: Bed =
		slope < RUBBLE ? "sand" : slope > ROCK ? "rock" : "rubble";
	return {
		depth: -y,
		slope,
		ground,
		meadow: meadowAt(x, z, floor.to.seed, -y, 1 - smooth(RUBBLE, ROCK, slope)),
	};
}

const f = (n: number) => n.toFixed(4);
/** Uses the noise's `fbm2` and the floor's `uSeed`. */
export const meadowGlsl = /* glsl */ `
float meadowAt(vec2 p, float down, float lies) {
	return smoothstep(${f(EDGE[0])}, ${f(EDGE[1])}, fbm2(p / ${f(PATCH)}, uSeed + ${NUMBER}u)) * smoothstep(${f(LIGHT[0])}, ${f(LIGHT[1])}, down) * (1.0 - smoothstep(${f(LIGHT[2])}, ${f(LIGHT[3])}, down)) * lies;
}
`;
