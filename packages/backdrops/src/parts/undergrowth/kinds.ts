import { mix, smooth } from "../vector";

/** Low plants one passes close by, that are neither grass (../grass) nor trees. Metres are for a plant of size 1. */
export const plantNames = [
	"fern",
	"sasa",
	"shrub",
	"silver",
	"white",
	"violet",
	"yellow",
	"reed",
	"lily",
	"needles",
] as const;
export type PlantName = (typeof plantNames)[number];

/** A share of the year on the seasons' scale (0 the start of March, 1 of June …): comes, is there, begins to go, is gone. */
type Span = readonly [number, number, number, number];
type PlantKind = {
	/** Its leaves in the picture (./atlas.ts), 0 to 1: from and to, along and up. Its flowers are half the picture up. */
	spot: readonly [number, number, number, number];
	/** Blades or stalks to a plant, and parts along each: near by, and further off. */
	many: readonly [number, number];
	parts: readonly [number, number];
	/** How long a blade is, how wide for its length, how steeply it leaves the ground (radians) and how far it bends over. */
	long: readonly [number, number];
	wide: number;
	from: readonly [number, number];
	bend: readonly [number, number];
	/** How far a blade's sides hang. */
	hang: number;
	/** Metres from the plant's middle that its blades spring from. */
	foot: readonly [number, number];
	/** When it is green, and when in flower; without `green` always, without `flowers` never. */
	green?: Span;
	flowers?: Span;
	/** How far it withers when it is not green, 0 to 1; without it wholly. */
	withers?: number;
	/**
	 * Its height of the summer's: what stands of it through the winter, and in April, when that is down and it has
	 * just come up anew.
	 */
	winter: number;
	spring: number;
	/** Metres off that it is drawn: only near by, but what stands tall or has a colour of its own a little further. */
	reach: number;
};

const stalks = {
	many: [6, 3],
	parts: [3, 1],
	long: [0.8, 1.15],
	wide: 0.3,
	from: [1.3, 1.62],
	bend: [0.1, 0.35],
	hang: 0.1,
	foot: [0, 0.12],
	winter: 0.45,
	spring: 0.5,
	reach: 30,
} as const;

export const plantKinds: Record<PlantName, PlantKind> = {
	fern: {
		spot: [0, 0.25, 0, 0.5],
		many: [9, 5],
		parts: [6, 3],
		long: [0.75, 1.15],
		wide: 0.5,
		from: [1.12, 1.32],
		bend: [1.6, 2],
		hang: 0.22,
		foot: [0.02, 0.04],
		green: [0.1, 0.5, 2.7, 3.2],
		winter: 0.34,
		spring: 0.36,
		reach: 24,
	},
	sasa: {
		spot: [0.25, 0.375, 0, 0.5],
		many: [7, 4],
		parts: [3, 2],
		long: [0.64, 0.98],
		wide: 0.52,
		from: [1.2, 1.52],
		bend: [0.35, 0.65],
		hang: 0.22,
		foot: [0, 0.16],
		// (A dwarf bamboo keeps its leaves, pale and dry at the edges, pressed down by the snow.)
		green: [0.2, 0.7, 2.7, 3.2],
		withers: 0.6,
		winter: 0.5,
		spring: 0.55,
		reach: 24,
	},
	shrub: {
		spot: [0.375, 0.5, 0, 0.5],
		many: [8, 4],
		parts: [3, 2],
		long: [0.64, 0.98],
		wide: 0.52,
		from: [1.1, 1.5],
		bend: [0.35, 0.65],
		hang: 0.22,
		foot: [0, 0.16],
		green: [0.15, 0.6, 2.1, 2.9],
		winter: 0.42,
		spring: 0.5,
		reach: 26,
	},
	silver: {
		spot: [0.5, 0.625, 0, 0.5],
		many: [9, 4],
		parts: [5, 2],
		long: [0.8, 1.15],
		wide: 0.34,
		from: [1.12, 1.5],
		bend: [0.45, 0.85],
		hang: 0.08,
		foot: [0.02, 0.17],
		green: [0.05, 0.35, 2, 2.9],
		flowers: [1.95, 2.2, 4.05, 4.3],
		winter: 0.6,
		spring: 0.2,
		reach: 36,
	},
	white: {
		...stalks,
		spot: [0.625, 0.75, 0, 0.5],
		green: [0.05, 0.4, 2.7, 3.1],
		flowers: [0.2, 0.5, 2.6, 2.95],
	},
	violet: {
		...stalks,
		spot: [0.75, 0.875, 0, 0.5],
		green: [0.05, 0.4, 2.7, 3.1],
		flowers: [0.35, 0.8, 2.7, 3],
	},
	yellow: {
		...stalks,
		spot: [0.875, 1, 0, 0.5],
		green: [0, 0.3, 2.7, 3.1],
		flowers: [0.1, 0.35, 2.5, 2.9],
	},
	reed: {
		spot: [0.25, 0.375, 0.5, 1],
		many: [8, 4],
		parts: [3, 1],
		long: [0.8, 1.15],
		wide: 0.3,
		from: [1.42, 1.6],
		bend: [0.1, 0.4],
		hang: 0.05,
		foot: [0, 0.16],
		green: [0.05, 0.4, 2.05, 2.6],
		winter: 0.8,
		spring: 0.3,
		reach: 40,
	},
	lily: {
		spot: [0, 0.25, 0.5, 0.75],
		many: [7, 4],
		parts: [1, 1],
		long: [0.24, 0.4],
		wide: 1,
		from: [0, 0.02],
		bend: [0, 0],
		hang: 0,
		foot: [0.1, 0.8],
		green: [0.05, 0.35, 2.5, 2.9],
		winter: 0,
		spring: 0.7,
		reach: 36,
	},
	needles: {
		spot: [0, 0.25, 0.75, 1],
		many: [9, 5],
		parts: [1, 1],
		long: [0.8, 1.1],
		wide: 1,
		from: [0.05, 1.5],
		bend: [0, 0.1],
		hang: 0.1,
		foot: [0, 0.05],
		winter: 1,
		spring: 1,
		reach: 24,
	},
};

/** How far into a span the time `s` is, 0 to 1; a span may run on past the year's end. */
const during = ([a, b, c, d]: Span, s: number) =>
	Math.max(
		smooth(a, b, s) * (1 - smooth(c, d, s)),
		smooth(a, b, s + 4) * (1 - smooth(c, d, s + 4)),
	);

/** What the season makes of a kind: how withered it is, how many are in flower (0 to 1 each), and its height of the summer's. */
export function plantAt(name: PlantName, season: number) {
	const { green, flowers, withers = 1, winter, spring } = plantKinds[name];
	const s = ((season % 4) + 4) % 4;
	const alive = green ? during(green, s) : 1;
	// Up from April to the height of summer; from autumn on what is left; that goes down as the new comes up.
	const grown = mix(spring, 1, smooth(0.5, 1.5, s));
	const left = mix(1, winter, smooth(2.7, 3.2, s));
	const height =
		s > 1.5 ? left : mix(winter, grown, green ? smooth(0, 0.3, s) : 1);
	return {
		withered: withers * (1 - alive),
		flowering: flowers ? during(flowers, s) : 0,
		height,
	};
}
