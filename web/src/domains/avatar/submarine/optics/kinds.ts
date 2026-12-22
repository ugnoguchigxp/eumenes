import type { SubmarineWater } from "../environment";

export type Rgb = [number, number, number];

/**
 * What a kind of sea water does to light, a metre of it, for red (600 nm), green (550 nm) and
 * blue (450 nm): how much it takes away (`absorb`), how much it turns aside (`scatter`), and how
 * fast the daylight fades with depth (`sinks`). Measured values for Jerlov's water types, from
 * Solonenko & Mobley 2015 (https://doi.org/10.1364/ao.54.005392).
 */
export type WaterKind = {
	absorb: Rgb;
	scatter: Rgb;
	sinks: Rgb;
	/** How thick it is with what drifts in it, against the ordinary water. */
	snow: number;
};

/** The open sea's water (Jerlov IB), clearer (toward IA) and thicker (toward II), and the deep's (IA). */
export const waterKinds = {
	normal: {
		absorb: [0.228, 0.0623, 0.0235],
		scatter: [0.049, 0.0536, 0.068],
		sinks: [0.241, 0.0726, 0.0342],
		snow: 1,
	},
	clear: {
		absorb: [0.228, 0.0623, 0.0228],
		scatter: [0.0259, 0.0286, 0.0372],
		sinks: [0.2375, 0.0692, 0.0303],
		snow: 0.6,
	},
	murky: {
		absorb: [0.2288, 0.0648, 0.0332],
		scatter: [0.0793, 0.0845, 0.0998],
		sinks: [0.2483, 0.0795, 0.0412],
		snow: 1.8,
	},
	deep: {
		absorb: [0.228, 0.0622, 0.0221],
		scatter: [0.0028, 0.0035, 0.0063],
		sinks: [0.234, 0.0658, 0.0264],
		snow: 0.8,
	},
} satisfies Record<SubmarineWater | "deep", WaterKind>;

/** The depths over which the water near the surface turns into the deep's. */
const DEEP_FROM = 150;
const DEEP_BY = 400;

const blend = (a: Rgb, b: Rgb, t: number) =>
	a.map((v, i) => v + (b[i]! - v) * t) as Rgb;

/** The way from one water to another: `t` 0 is `a`, 1 is `b`. */
export const mixWater = (a: WaterKind, b: WaterKind, t: number): WaterKind => ({
	absorb: blend(a.absorb, b.absorb, t),
	scatter: blend(a.scatter, b.scatter, t),
	sinks: blend(a.sinks, b.sinks, t),
	snow: a.snow + (b.snow - a.snow) * t,
});

/** The water at `depth` metres under water of the kind `top`. */
export function waterAt(depth: number, top: WaterKind): WaterKind {
	const x = Math.min(
		1,
		Math.max(0, (depth - DEEP_FROM) / (DEEP_BY - DEEP_FROM)),
	);
	return mixWater(top, waterKinds.deep, x * x * (3 - 2 * x));
}

/**
 * How fast the sight of a thing fades with its distance. Half of what the water scatters goes on
 * within a few degrees of its way (Petzold 1972), which blurs a thing and does not hide it.
 */
export const seesThrough = ({ absorb, scatter }: WaterKind) =>
	absorb.map((a, i) => a + 0.5 * scatter[i]!) as Rgb;
