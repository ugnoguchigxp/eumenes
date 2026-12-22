import { plainAir, type Air, type Rgb, type Vec3 } from "./air";
import { modelOf, type Model } from "./model";

/** What the weather does to a clear sky: how far cloud greys it, how white the mist low down, and the share under cloud. */
export type Overcast = { grey: number; mist: number; cloud: number };
const openSky: Overcast = { grey: 0, mist: 0, cloud: 0 };

/**
 * A sky at one moment, all that drawing it takes (./dome.ts, ./stars.ts): where the sun and the moon stand, how
 * bright each makes the air for an eye used to that light, and what of the stars shows.
 */
export type SkyState = {
	air: Air;
	/** Towards the sun and the moon, y up: under the horizon too. */
	sun: Vec3;
	moon: Vec3;
	/** Where the sun stands for the sky's light: no deeper than the calculation holds (see DEEP). */
	sunLow: Vec3;
	/** The moon's month: 0 new, 0.5 full. */
	month: number;
	/** From the moon towards the sun: which side of it is lit. */
	moonLit: Vec3;
	/** How strongly each lights the air, and the night's own glow, as the eye is used to it. */
	sunLight: number;
	moonLight: Rgb;
	glow: Rgb;
	/** 0 by day to 1 in the dark, when the eye sees blue best. */
	dark: number;
	/** The faintest star's magnitude to be seen against this sky. */
	limit: number;
	/** The sun's disc for the screen; none under the horizon. How plainly the moon's shows. */
	sunDisc: Rgb;
	moonShows: number;
	over: Overcast;
	/** How bright the clear sky is on the screen low down, all round, and overhead: what a closed sky is evened to. */
	levels: [number, number];
};

const rad = Math.PI / 180;
const luma = (c: readonly number[]) =>
	0.2126 * c[0]! + 0.7152 * c[1]! + 0.0722 * c[2]!;
/** As the screen's colours weigh. */
const weight = (c: readonly number[]) =>
	0.3 * c[0]! + 0.59 * c[1]! + 0.11 * c[2]!;
const clamp = (x: number) => Math.min(1, Math.max(0, x));
const smooth = (a: number, b: number, x: number) => {
	const t = clamp((x - a) / (b - a));
	return t * t * (3 - 2 * t);
};
const heightOf = (v: Vec3) => Math.asin(Math.max(-1, Math.min(1, v[1]))) / rad;

/**
 * With the sun deeper than this many degrees the calculation grows dark too soon. From there on the
 * sky keeps the light it has at this depth, dimmed as twilight's zenith has been measured to: Patat
 * and others (2006), magnitudes per square arcsecond by the sun's distance from the zenith.
 */
const DEEP = -5;
const patat = (away: number) =>
	11.84 + 1.518 * (away - 95) - 0.057 * (away - 95) ** 2;
/** How much of the light at DEEP is left with the sun at `height` degrees; none after twilight's end. */
export function twilight(height: number) {
	if (height >= DEEP) return 1;
	const left = patat(Math.min(105, 90 - height)) - patat(90 - DEEP);
	return 10 ** (-0.4 * left) * clamp((18 + height) / 3);
}
/** The night sky's own light, as a share of the zenith's at DEEP: Patat's moonless zenith. */
const NIGHT = 10 ** (-0.4 * (patat(105.5) - patat(90 - DEEP)));
/** A full moon's light as a share of the sun's (Jensen and others 2001). */
const MOON = 2.1e-3 / 1.3e3;
/** Used to the dark, the eye sees less of the glow that haze throws round the moon than of the sun's by day. */
export const MOON_HALO = 0.2;
/** The faintest magnitude drawn on a moonless night, and how much of that a full moon hides. */
export const FAINTEST = 7.2;
/** (In nature nearly three magnitudes: here a night has its stars under a full moon too.) */
const MOON_HIDES = 0.3;

/** How much of its full light the moon gives, 0 new to 1 full, `month` being 0 at the new moon and 0.5 at the full (Jensen's formula 5). */
export function moonShare(month: number) {
	const away = Math.PI * Math.abs(1 - 2 * (month - Math.floor(month)));
	const p = Math.min(Math.PI - 1e-3, Math.max(1e-4, away));
	return Math.max(
		0,
		1 - Math.sin(p / 2) * Math.tan(p / 2) * Math.log(1 / Math.tan(p / 4)),
	);
}
/** How much of a full moon's light falls on the land from the moon of this sky: none once it is down. */
export const moonOn = (state: Pick<SkyState, "moon" | "month">) =>
	moonShare(state.month) * clamp((heightOf(state.moon) + 1) / 9);

/**
 * Where the light on the land comes from: towards each lamp, and its share. The rest is the night
 * sky's: from overhead, or as a scene has it.
 */
export type LandLamps = {
	sun: Vec3;
	moon: Vec3;
	bySun: number;
	byMoon: number;
	rest?: Vec3;
};
/** The one way that stands for all of it. The lamps are above the horizon, so there always is one. */
export function landLamp({
	sun,
	moon,
	bySun,
	byMoon,
	rest = [0, 1, 0],
}: LandLamps): Vec3 {
	const way = sun.map(
		(v, i) => v * bySun + moon[i]! * byMoon + rest[i]! * (1 - bySun - byMoon),
	) as Vec3;
	const long = Math.hypot(...way);
	return way.map((v) => v / long) as Vec3;
}
/** Where `date` stands in the moon's month: 0 at the new moon, 0.5 at the full, up to 1. */
export function monthOf(date: Date) {
	const days = (date.getTime() - Date.UTC(2000, 0, 6, 18, 14)) / 86400000;
	const months = days / 29.530588853;
	return months - Math.floor(months);
}

/** The light at the zenith, the lamp's being 1. */
const zenith = (model: Model, up: number) => model.sky(1, 0, up);

/**
 * How bright the zenith comes on the screen by how much light it really has (its logarithm): the
 * eye grows used to the dark, but not wholly. By day and at dusk as bright as the scenes' skies
 * were painted before this; all skies are measured by the plain air's.
 */
let used: { night: number; steps: [number, number][] } | undefined;
function eyes() {
	if (used) return used;
	const plain = modelOf(plainAir);
	const at = (height: number) =>
		luma(zenith(plain, Math.sin(Math.max(height, DEEP) * rad))) *
		twilight(height);
	const night = at(DEEP) * NIGHT;
	used = {
		night,
		steps: (
			[
				[night, 0.0035],
				[night + at(45) * MOON, 0.0065],
				[at(-7), 0.019],
				[at(0), 0.095],
				[at(24), 0.229],
				[at(70), 0.27],
			] as const
		).map(([light, seen]) => [Math.log10(light), Math.log10(seen)]),
	};
	return used;
}
function seenAs(light: number) {
	const { steps } = eyes();
	const x = Math.log10(light);
	let i = 0;
	while (i < steps.length - 2 && x > steps[i + 1]![0]) i++;
	const [x0, y0] = steps[i]!;
	const [x1, y1] = steps[i + 1]!;
	const t = Math.min(1.2, Math.max(-0.2, (x - x0) / (x1 - x0)));
	return 10 ** (y0 + (y1 - y0) * t);
}

/**
 * A colour for the screen, calmed as grey mixed into it would: the strongest of the three stays, the others
 * come up to it until the lowest is near half. Violet, which twilight is full of, is
 * drawn on towards blue and rose. `calmGlsl` is the same.
 */
export function calm(c: Rgb): Rgb {
	const high = Math.max(...c);
	if (high <= 1e-6) return c;
	const green = c[1] + Math.max(0, Math.min(c[0], c[2]) - c[1]) * 0.8;
	const full = 1 - Math.min(c[0], green, c[2]) / high;
	if (full < 0.4) return [c[0], green, c[2]];
	const k = (0.4 + 0.15 * (1 - Math.exp(-(full - 0.4) / 0.15))) / full;
	return [
		high - (high - c[0]) * k,
		high - (high - green) * k,
		high - (high - c[2]) * k,
	];
}
export const calmGlsl = /* glsl */ `
vec3 skyCalm(vec3 c) {
	float high = max(c.r, max(c.g, c.b));
	c.g += max(0.0, min(c.r, c.b) - c.g) * 0.8;
	float full = 1.0 - min(c.r, min(c.g, c.b)) / max(high, 1e-6);
	if (full < 0.4) return c;
	return high - (high - c) * ((0.4 + 0.15 * (1.0 - exp(-(full - 0.4) / 0.15))) / full);
}
`;

/** Turned about the upright by as much as `v`, at the height whose sine is `up`. */
function raised(v: Vec3, up: number): Vec3 {
	const flat = Math.hypot(v[0], v[2]) || 1;
	const across = Math.sqrt(Math.max(0, 1 - up * up));
	return [(v[0] / flat) * across, up, (v[2] / flat) * across];
}
/** The cosine of the turn from one to the other, about the upright. */
const turnFrom = (a: Vec3, b: Vec3) =>
	(a[0] * b[0] + a[2] * b[2]) /
	Math.max(1e-6, Math.hypot(a[0], a[2]) * Math.hypot(b[0], b[2]));

/** The clear sky along `d` for the screen. As skyClear in ./dome.ts. */
function clearAt(state: SkyState, d: Vec3): Rgb {
	const model = modelOf(state.air);
	const up = Math.max(0, d[1]);
	const sun =
		state.sunLight > 0
			? model.sky(up, turnFrom(d, state.sunLow), state.sunLow[1])
			: ([0, 0, 0] as Rgb);
	const moon =
		state.moonLight[0] > 0
			? model.sky(up, turnFrom(d, state.moon), state.moon[1], MOON_HALO)
			: ([0, 0, 0] as Rgb);
	const low = 1 + 0.8 * (1 - up) ** 3;
	const x = sun.map(
		(v, i) =>
			v * state.sunLight +
			moon[i]! * state.moonLight[i]! +
			state.glow[i]! * low,
	);
	// All three by the strongest, so a sunset keeps its colour instead of going pale.
	const most = 1 + Math.max(...x);
	const c = x.map((v) => (v / most) ** (1 / 2.2)) as Rgb;
	const y = weight(c);
	const blue = 0.45 * state.dark;
	return calm(
		c.map((v, i) => v + (y * [0.72, 0.9, 1.38][i]! - v) * blue) as Rgb,
	);
}
/** Greyed, evened and whitened by the weather. As skyOver in ./dome.ts. */
function overcast(state: SkyState, c: Rgb, up: number): Rgb {
	const { grey, mist } = state.over;
	const high = smooth(0, 0.6, up);
	const y = weight(c);
	const [low, top] = state.levels;
	const even = y + (low + (top - low) * high - y) * grey;
	const amount = grey * (0.8 + 0.05 * high);
	const dim = 1 - grey * (0.18 + 0.12 * high);
	const greyed = c.map((v) => (v + (even - v) * amount) * dim) as Rgb;
	const white = Math.min(0.86, weight(greyed) * 1.08 + 0.08);
	const share = mist * 0.7 * (1 - high);
	return greyed.map((v) => v + (white - v) * share) as Rgb;
}
/** The sky along `d` for the screen, without the discs, the stars and the clouds themselves. */
export const skyAt = (state: SkyState, d: Vec3): Rgb =>
	overcast(state, clearAt(state, d), Math.max(0, d[1]));

/** Eight ways round, a little over the horizon. */
const LOW = Math.sin(2 * rad);
const round = Array.from({ length: 8 }, (_, i): Vec3 => {
	const a = ((i + 0.5) * Math.PI) / 4;
	return raised([Math.sin(a), 0, -Math.cos(a)], LOW);
});
const mean = (colours: Rgb[]): Rgb =>
	[0, 1, 2].map(
		(i) => colours.reduce((sum, c) => sum + c[i]!, 0) / colours.length,
	) as Rgb;

/**
 * The sky for a sun and a moon standing where they do, `month` telling how much of the moon is lit
 * (monthOf).
 */
export function skyOf(
	air: Air,
	{ sun, moon, month }: { sun: Vec3; moon: Vec3; month: number },
	over: Overcast = openSky,
): SkyState {
	const model = modelOf(air);
	const { night } = eyes();
	const height = heightOf(sun);
	const sunLow = raised(sun, Math.max(sun[1], Math.sin(DEEP * rad)));
	const bySun = twilight(height);
	const moonHeight = heightOf(moon);
	const byMoon = MOON * moonShare(month) * smooth(-3, 1, moonHeight);
	const glow: Rgb = [night * 0.75, night * 0.95, night * 1.45];
	const fromSun = bySun > 0 ? luma(zenith(model, sunLow[1])) * bySun : 0;
	const fromMoon = byMoon > 0 ? luma(zenith(model, moon[1])) * byMoon : 0;
	const light = fromSun + fromMoon + luma(glow);
	const seen = seenAs(light);
	const exposure = seen / (1 - seen) / light;
	const dark = clamp(
		(Math.log10(0.03) - Math.log10(seen)) /
			(Math.log10(0.03) - Math.log10(0.0065)),
	);
	const lamp = model.lampLight(Math.max(0, sun[1]));
	const most = Math.max(...lamp, 1e-9);
	const shown = smooth(-1, 0.2, height) * (1 - smooth(0.4, 0.8, over.cloud));
	const disc = calm(lamp.map((v) => (v / most) ** (1 / 2.2)) as Rgb);
	const bright = Math.min(1, 0.35 + 0.65 * (most / 0.6) ** 0.3) * shown;
	// The moon is lit from where the sun is; how much of it shows is the month's, whatever way
	// round a scene has the two stand.
	const away = 2 * Math.PI * month;
	const facing = sun[0] * moon[0] + sun[1] * moon[1] + sun[2] * moon[2];
	const side = sun.map((v, i) => v - moon[i]! * facing) as Vec3;
	const long = Math.hypot(...side) || 1;
	const state: SkyState = {
		air,
		sun,
		moon,
		month,
		sunLow,
		moonLit: moon.map(
			(v, i) =>
				v * Math.cos(away) + (side[i]! / long) * Math.abs(Math.sin(away)),
		) as Vec3,
		sunLight: bySun * exposure,
		moonLight: [
			byMoon * exposure,
			byMoon * exposure * 0.96,
			byMoon * exposure * 0.88,
		],
		glow: glow.map((v) => v * exposure) as Rgb,
		dark,
		// The sun's last glow hides stars as it does in nature: first magnitude at 6 degrees down.
		limit:
			FAINTEST -
			1.68 * Math.log10(1 + fromSun / luma(glow)) -
			MOON_HIDES * Math.min(1, byMoon / MOON),
		sunDisc: disc.map((v) => v * bright) as Rgb,
		// Pale by day, when the sky is as bright as it.
		moonShows:
			smooth(-0.6, 0.8, moonHeight) *
			(1 - 0.65 * smooth(-8, 4, height)) *
			(1 - smooth(0.4, 0.8, over.cloud)),
		over,
		levels: [0, 0],
	};
	if (over.grey > 0)
		state.levels = [
			weight(mean(round.map((d) => clearAt(state, d)))),
			weight(clearAt(state, [0, 1, 0])),
		];
	return state;
}

/** Colours for the land's light, out of the same sky: overhead, low down (the mean all round) and the sunlight's. */
export function lightOf(state: SkyState) {
	const top = skyAt(state, [0, 1, 0]);
	const horizon = mean(round.map((d) => skyAt(state, d)));
	const lamp = modelOf(state.air).lampLight(Math.max(0, state.sun[1]));
	const most = Math.max(...lamp, 1e-9);
	return {
		top,
		horizon,
		sun: calm(lamp.map((v) => (v / most) ** (1 / 2.2)) as Rgb),
	};
}
