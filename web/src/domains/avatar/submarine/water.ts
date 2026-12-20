import type { Atmosphere } from "../train/sky";

export type Rgb = [number, number, number];

/**
 * How the water lights and colours everything at one depth: sunlight loses its red first, then
 * its green, then its blue (Beer–Lambert, a coefficient per colour), and below a few hundred
 * metres only the boat's own lamps light anything. Every colour is mixed with about 40 percent
 * grey, as the train window and the ribbons are, so nothing behind the figure shouts.
 */
export type Optics = {
	/** The eye is above the water. */
	air: boolean;
	/** The water's colour looking level: what distant things fade into. */
	water: Rgb;
	/** Looking straight up, and straight down. */
	up: Rgb;
	below: Rgb;
	/** The sunlight that reaches this depth (lights faces turned up), and the light all round. */
	sun: Rgb;
	ambient: Rgb;
	/** How much light each colour loses per metre of water. */
	absorb: Rgb;
	/** Metres at which most of a thing's colour has gone into the water's. */
	visibility: number;
	/** The boat's lamps, 0 off to 1. */
	lamps: number;
	caustics: number;
	shafts: number;
	/** The bright surface seen from below. */
	surface: number;
	/** The glow of plankton in shallow water at night, of the creatures of the deep, the drifting snow. */
	plankton: number;
	glow: number;
	snow: number;
	night: number;
	/** The sky above water. */
	sky: Atmosphere;
};

export const ABSORB: Rgb = [0.1, 0.03, 0.012];
/** The colour the water scatters back. */
const TINT: Rgb = [0.16, 0.42, 0.52];
/** Even the deepest water is not quite black, so a lamp's glow has something to stand on. */
const DARKEST: Rgb = [0.024, 0.036, 0.06];
export const LAMP: Rgb = [0.92, 0.87, 0.78];
/** No channel of a water colour goes above this. */
export const BRIGHTEST = 0.62;

const smooth = (a: number, b: number, x: number) => {
	const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
	return t * t * (3 - 2 * t);
};

/** Mixes about 40 percent grey into a colour and keeps it from glaring. */
export function muted(colour: Rgb, amount = 0.4): Rgb {
	const luma = colour[0] * 0.3 + colour[1] * 0.59 + colour[2] * 0.11;
	return colour.map((c) => Math.min(BRIGHTEST, c + (luma - c) * amount)) as Rgb;
}
/** A glowing colour with 40 percent grey mixed in, kept as bright as it is. */
export function greyed(colour: Rgb, amount = 0.4): Rgb {
	const luma = colour[0] * 0.3 + colour[1] * 0.59 + colour[2] * 0.11;
	return colour.map((c) => c + (luma - c) * amount) as Rgb;
}
/** Light to colour: dim water keeps some of its blue to the eye, as the eye adapts to it. */
const tone = (x: number) => 0.8 * (1 - Math.exp(-1.6 * x)) ** 0.6;

/** The light at `depth` metres (negative: the eye is above the water) under the given sky. */
/** `clarity`: how far one sees against the water as it is (1). */
export function opticsAt(depth: number, sky: Atmosphere, clarity = 1): Optics {
	const d = Math.max(0, depth);
	const strength = sky.sunStrength;
	const night = sky.night;
	const reach = ABSORB.map((k) => Math.exp(-k * d)) as Rgb;
	const light = reach.map((r) => r * strength) as Rgb;
	const colour = (scale: number): Rgb =>
		muted(
			TINT.map((t, i) =>
				Math.max(DARKEST[i]!, tone(t * light[i]! * scale)),
			) as Rgb,
		);
	const mean = (light[0] + light[1] + light[2]) / 3;
	const sun = muted(
		sky.sunColour.map(
			(c, i) => c * light[i]! * (0.85 + 0.15 * reach[i]!),
		) as Rgb,
		0.3,
	);
	const water = colour(1);
	return {
		air: depth < 0,
		water,
		up: colour(2.4),
		below: colour(0.35),
		sun,
		ambient: muted(water.map((c, i) => c * 0.8 + DARKEST[i]! * 0.5) as Rgb),
		absorb: ABSORB,
		// The deep water is clear: what hides things there is the dark, not the haze.
		visibility: (52 + 8 * smooth(0.02, 0.45, reach[2] * strength)) * clarity,
		// On in the dark of the deep, and in the shallows at night.
		lamps: Math.max(smooth(0.2, 0.06, mean), night * 0.6 * smooth(2, 6, d)),
		caustics: strength * smooth(36, 3, d) * (1 - night),
		shafts: strength * smooth(90, 4, d) * (1 - 0.75 * night),
		surface: strength * reach[2] * smooth(90, 0, d),
		plankton: night * smooth(40, 4, d),
		glow: smooth(220, 900, d),
		// Murky water is thick with what drifts in it, clear water thin.
		snow: Math.min(1, (0.45 + 0.55 * smooth(30, 320, d)) / clarity),
		night,
		sky,
	};
}

/**
 * Where the boat's two searchlights point at `time`, from the window's way `forward` and its
 * `right`: they sweep from side to side, out to about 45 degrees either way, the one going left
 * as the other goes right, each at a pace that slowly drifts so that the two never fall in step.
 * Up and down they move little, a little below level, on the water and the floor below.
 */
export function searchlights(
	time: number,
	forward: readonly [number, number, number],
	right: readonly [number, number, number],
): [Rgb, Rgb] {
	const aim = (i: number): Rgb => {
		// One sweep across and back in about half a minute, a little faster or slower by turns.
		const yaw =
			0.78 *
			Math.sin(
				time * 0.21 + i * Math.PI + 0.6 * Math.sin(time * 0.037 + i * 2.3),
			);
		const pitch = -0.3 + 0.12 * Math.sin(time * 0.053 + i * 1.9);
		const c = Math.cos(pitch);
		const v: Rgb = [0, 0, 0];
		for (let k = 0; k < 3; k++)
			v[k] =
				forward[k]! * c * Math.cos(yaw) +
				right[k]! * c * Math.sin(yaw) +
				(k === 1 ? Math.sin(pitch) : 0);
		const m = Math.hypot(...v) || 1;
		return [v[0] / m, v[1] / m, v[2] / m];
	};
	return [aim(0), aim(1)];
}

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
	const [r, g, b] = optics.up;
	const most = Math.max(r, g, b, 1e-3);
	const water: Rgb = [r / most, g / most, b / most];
	const amount = 0.3 * Math.min(1, most / 0.4);
	const lamp = optics.lamps;
	for (let i = 0; i < 3; i++)
		out[i] = water[i]! + (LAMP[i]! - water[i]!) * lamp;
	out[3] = amount + (0.16 - amount) * lamp;
	if (out.length >= 8) {
		out[4] = 0;
		out[5] = 0.8;
		out[6] = Math.min(0.85, Math.max(0.25, 0.25 + (1 - most / 0.4) * 0.65));
		out[7] = 0;
	}
	return out;
}
