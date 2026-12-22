import { seesThrough, type Rgb, type WaterKind } from "./kinds";

export type Vec3 = [number, number, number];

/**
 * How strongly the water sends light on the way it was going (Henyey–Greenstein). With nothing added
 * from all round, the light by direction is near what Tyler measured in 1958.
 */
export const FORWARD = 0.8;

/** The eye gets used to the dark as it goes down: this share of the blue that is lost, to this depth. */
const USED_TO = 0.85;
const USED_TO_BY = 700;
/** The red and the green lost on the way down are given back to these depths, as a diver's camera does. */
const BALANCED_TO = [30, 70, 0];

/** Where the sun (or the moon) stands seen from under water: bent toward the zenith, never past 48.6 degrees. */
export function sunInWater([x, y, z]: Readonly<Vec3>): Vec3 {
	const flat = Math.hypot(x, z);
	const whole = Math.hypot(flat, y) || 1;
	const bent = flat / whole / 1.33;
	const share = flat > 1e-6 ? bent / flat : 0;
	return [x * share, Math.sqrt(1 - bent * bent), z * share];
}

/**
 * The daylight at `depth` metres, of 1 at the surface, as the eye sees it: what the water has left
 * of each colour, brightened as the eye gets used to the dark, its red and green given back in
 * the first metres.
 */
export function daylightAt(depth: number, kind: WaterKind): Rgb {
	const d = Math.max(0, depth);
	const gained = eyeAt(d, kind);
	// One exponent for each colour: the parts alone run from 1e-60 to 1e+3.
	return kind.sinks.map((k, i) => Math.exp(gained[i]! - k * d)) as Rgb;
}

/** How much brighter than it is the eye sees each colour at `depth`, as an exponent. */
export function eyeAt(depth: number, { sinks }: WaterKind): Rgb {
	const blue = sinks[2];
	const used = USED_TO * blue * Math.min(depth, USED_TO_BY);
	return sinks.map(
		(k, i) => used + (k - blue) * Math.min(depth, BALANCED_TO[i]!),
	) as Rgb;
}

/** How fast the light still going straight from the sun falls behind the daylight as a whole. */
export function veilOf({ absorb, scatter, sinks }: WaterKind) {
	const lost = (i: 1 | 2) => absorb[i] + scatter[i] - sinks[i];
	return (lost(1) + lost(2)) / 2;
}

/** The distances at which a thing begins to be a mere shape against the water, and by which it is one. */
export function silhouetteOf(kind: WaterKind): [number, number] {
	const blue = seesThrough(kind)[2];
	return [Math.log(1 / 0.4) / blue, Math.log(1 / 0.1) / blue];
}

const phase = (cosine: number) =>
	(1 - FORWARD * FORWARD) /
	(4 * Math.PI * (1 + FORWARD * FORWARD - 2 * FORWARD * cosine) ** 1.5);
/** The integral of exp(-k x) from 0 to `far`. */
const along = (far: number, k: number) =>
	Math.abs(k * far) < 1e-3 ? far : (1 - Math.exp(-k * far)) / k;

/**
 * The light the water itself sends to the eye from the first `far` metres in the direction `way`:
 * the daylight coming down, turned aside once, and what the floor sends back up. After equation 9
 * of Monzon and others 2024 (https://graphics.unizar.es/projects/EG24Underwater/), its two ways of
 * light kept apart, as each fades at its own rate along a slanting line. The shaders hold the same
 * formula (./glsl.ts).
 */
export function waterBetween(
	kind: WaterKind,
	light: { sun: Rgb; floor: Rgb; sunWater: Vec3 },
	way: Readonly<Vec3>,
	far: number,
): Rgb {
	const sees = seesThrough(kind);
	const toSun =
		way[0] * light.sunWater[0] +
		way[1] * light.sunWater[1] +
		way[2] * light.sunWater[2];
	const turned = phase(toSun);
	return sees.map((c, i) => {
		const rise = kind.sinks[i]! * way[1];
		return (
			kind.scatter[i]! *
			(light.sun[i]! * turned * along(far, c - rise) +
				(light.floor[i]! / (4 * Math.PI)) * along(far, c + rise))
		);
	}) as Rgb;
}
