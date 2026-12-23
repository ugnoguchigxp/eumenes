import type { Atmosphere } from "../../../parts/climate/atmosphere";
import {
	daylightAt,
	eyeAt,
	silhouetteOf,
	sunInWater,
	veilOf,
	waterBetween,
	type Vec3,
} from "./daylight";
import { waterAt, type Rgb, type WaterKind } from "./kinds";

/** The light and the water round the eye, for one picture. All of it in amounts of light. */
export type Optics = {
	/** The eye is above the water. */
	air: boolean;
	kind: WaterKind;
	/** How much brighter than it is the eye, used to the dark, sees what comes from above. */
	seen: Rgb;
	/** The daylight on a white thing at the eye's depth, facing it. */
	sunLight: Rgb;
	/** The way to the sun (at night, the moon) under water. */
	sunWater: Vec3;
	/** What the floor sends back up of it, at the eye's depth. */
	floorLight: Rgb;
	/** How fast the light straight from the sun, which shadows and light webs need, falls behind the rest. */
	veil: number;
	/** The distances over which a thing turns into a mere shape against the water. */
	silhouette: [number, number];
	/** The craft's lamps, 0 off to 1. */
	lamps: number;
	/** The sun's shadows and its light webs, 0 none to 1. */
	shadows: number;
	caustics: number;
	/** The glow of plankton in the shallows at night, of the creatures of the deep, the drifting snow. */
	plankton: number;
	glow: number;
	snow: number;
	night: number;
	sky: Atmosphere;
};

/** How brightly a white thing in the full sun at the surface is lit: with room above it for the webs' bright lines. */
const SUNNY = 2.1;
/** The share of the light that pale sand and the deep's mud send back. */
const SAND = 0.3;
const MUD = 0.08;
/** The share of each colour that deep water, with no floor in sight, sends back up of itself. */
const OCEAN: Rgb = [0.007, 0.045, 0.075];
/**
 * The water's own light against that of a lit thing. By the numbers it is 4.4 (a surface sends its
 * light into half a globe, and light turned aside more than once adds some 40 percent); half of
 * that lets things tell from the haze before them, and less of the red, which the eye's balance
 * has given back, keeps the open water blue.
 */
export const SCATTERED: Rgb = [0.9, 1.75, 2.1];

const smooth = (a: number, b: number, x: number) => {
	const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
	return t * t * (3 - 2 * t);
};

/**
 * The light at `depth` metres (negative: the eye is above the water) in water of the kind `top`
 * under the given sky; `floor`: the depth of the floor below, null where there is none near.
 */
export function opticsAt(
	depth: number,
	sky: Atmosphere,
	top: WaterKind,
	floor: number | null,
): Optics {
	const d = Math.max(0, depth);
	const { night } = sky;
	const kind = waterAt(d, top);
	const sunLight = daylightAt(d, kind).map(
		(v, i) => v * SUNNY * sky.sunStrength * sky.sunColour[i]!,
	) as Rgb;
	const below = floor === null ? Infinity : Math.max(0, floor - d);
	const back = floor !== null && floor < 120 ? SAND : MUD;
	const clear = (1 - night) * (1 - 0.82 * sky.cloud);
	const dark = smooth(20, 80, d);
	return {
		air: depth < 0,
		kind,
		seen: eyeAt(d, kind).map(Math.exp) as Rgb,
		sunLight,
		sunWater: sunInWater(sky.sun),
		floorLight: sunLight.map(
			(v, i) =>
				v *
				Math.PI *
				Math.max(OCEAN[i]!, back * Math.exp(-2 * kind.sinks[i]! * below)),
		) as Rgb,
		veil: veilOf(kind),
		silhouette: silhouetteOf(kind),
		// Never out under water: whole in the dark of the deep and at night, about a third by day.
		lamps:
			depth < 0 ? 0 : Math.max(dark, 0.3 + 0.7 * night) * smooth(0, 1.5, d),
		shadows: 1 - smooth(30, 45, d),
		caustics: clear * (1 - smooth(45, 65, d)),
		plankton: night * smooth(40, 4, d),
		glow: smooth(220, 900, d),
		// Murky water is thick with what drifts in it, clear water thin.
		snow: Math.min(1, (0.45 + 0.55 * smooth(30, 320, d)) * kind.snow),
		night,
		sky,
	};
}

/** The colour of the lamps' light on the figure. */
const LAMP: Rgb = [0.92, 0.87, 0.78];

/** What the water throws on the figure: r, g, b, amount, and (when length >= 8) dirX, dirY, darkness, floorShadow. */
export function figureLight(optics: Optics, out: Float32Array) {
	if (optics.air) {
		const { sunColour, night, sun } = optics.sky;
		out[0] = sunColour[0];
		out[1] = sunColour[1];
		out[2] = sunColour[2];
		out[3] = 0.22 + (0.1 - 0.22) * night;
		if (out.length >= 8) {
			out[4] = Math.max(-1, Math.min(1, sun[0]));
			out[5] = sun[1];
			out[6] = Math.min(1, night * 0.7);
			out[7] = 0.6;
		}
		return out;
	}
	const above = waterBetween(
		optics.kind,
		{ sun: optics.sunLight, floor: [0, 0, 0], sunWater: optics.sunWater },
		[0, 1, 0],
		60,
	).map((v, i) => v * SCATTERED[i]!) as Rgb;
	const most = Math.max(...above, 1e-6);
	const water = above.map((v) => 0.4 + (0.6 * v) / most) as Rgb;
	const share = Math.min(1, most);
	const { lamps } = optics;
	for (let i = 0; i < 3; i++)
		out[i] = water[i]! + (LAMP[i]! - water[i]!) * lamps;
	out[3] = 0.3 * share + (0.16 - 0.3 * share) * lamps;
	if (out.length >= 8) {
		out[4] = 0;
		out[5] = 0.8;
		out[6] = 0.25 + 0.6 * (1 - share);
		out[7] = 0;
	}
	return out;
}
