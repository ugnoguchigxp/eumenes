import type { Vector4 } from "three";

/**
 * The flowers of the season, in beds beside the road: which bloom when, how tall they stand and in
 * what colours. A bed keeps its place all the year; what grows there changes with the season, and
 * between two flowers it is meadow like the rest. A clump of the meadow (./grass-shaders.ts) that
 * lies in a bed turns into the flower, so there are no more clumps than without.
 *
 * Seasons run 0 to 4 from the start of March, a month being a third.
 */
type Rgb = readonly [number, number, number];
/** Comes from the first to the second, goes from the third to the fourth; past 4 is the next year. */
type Span = readonly [number, number, number, number];

/** The first of the flowers' pictures, after the grass's own (./grass-atlas.ts). */
export const FIRST_FLOWER = 8;

type Flower = {
	/** When it is in flower. */
	blooms: Span;
	/** The share of a full bed's clumps that are this flower; the rest is grass. */
	thick: number;
	/** A clump's height and width in metres. */
	tall: number;
	wide: number;
	leaf: Rgb;
	/** Its flowers are of any colour from the one to the other, clump by clump. */
	petals: readonly [Rgb, Rgb];
	/** The middle of the flower. */
	eye: Rgb;
	/** How much of a bed in full flower is petals, seen from far off. */
	full: number;
	/** Its heads are there, green, before it flowers and after; else there are none. */
	green?: true;
};

/** In the order of their pictures (./flower-pictures.ts). All colours are greyed: they stand behind a figure. */
export const flowers = {
	/** 菜の花: February to April. */
	rape: {
		blooms: [3.72, 4.05, 4.52, 4.74],
		thick: 0.8,
		tall: 0.82,
		wide: 0.78,
		leaf: [0.42, 0.51, 0.33],
		petals: [
			[0.79, 0.7, 0.34],
			[0.76, 0.69, 0.39],
		],
		eye: [0.62, 0.62, 0.32],
		full: 0.36,
	},
	/** ネモフィラ: April and May. */
	nemophila: {
		blooms: [0.26, 0.46, 0.86, 1.04],
		thick: 0.92,
		tall: 0.27,
		wide: 0.68,
		leaf: [0.42, 0.52, 0.33],
		petals: [
			[0.5, 0.53, 0.72],
			[0.58, 0.6, 0.76],
		],
		eye: [0.83, 0.84, 0.83],
		full: 0.18,
	},
	/** 紫陽花: June and July; its leaves from April to November. */
	hydrangea: {
		blooms: [0.95, 1.17, 1.55, 1.8],
		thick: 0.42,
		tall: 1.05,
		wide: 1.2,
		leaf: [0.35, 0.44, 0.27],
		petals: [
			[0.41, 0.47, 0.61],
			[0.55, 0.45, 0.55],
		],
		eye: [0.66, 0.66, 0.68],
		full: 0.3,
		green: true,
	},
	/** ひまわり: July to September. */
	sunflower: {
		blooms: [1.28, 1.46, 2.08, 2.3],
		thick: 0.6,
		tall: 1.5,
		wide: 0.95,
		leaf: [0.36, 0.45, 0.27],
		petals: [
			[0.79, 0.64, 0.3],
			[0.76, 0.59, 0.28],
		],
		eye: [0.33, 0.25, 0.18],
		full: 0.28,
	},
	/** 彼岸花: the middle and the end of September. It flowers without a leaf. */
	spiderLily: {
		blooms: [2.08, 2.22, 2.32, 2.48],
		thick: 0.8,
		tall: 0.52,
		wide: 0.62,
		leaf: [0.4, 0.48, 0.3],
		petals: [
			[0.64, 0.27, 0.24],
			[0.59, 0.23, 0.22],
		],
		eye: [0.68, 0.36, 0.31],
		full: 0.3,
	},
	/** コスモス: September to November. */
	cosmos: {
		blooms: [1.96, 2.15, 2.78, 3.03],
		thick: 0.85,
		tall: 0.95,
		wide: 0.85,
		leaf: [0.41, 0.49, 0.31],
		petals: [
			[0.74, 0.47, 0.6],
			[0.86, 0.8, 0.81],
		],
		eye: [0.77, 0.65, 0.33],
		full: 0.24,
	},
	/** 水仙: December to March. */
	narcissus: {
		blooms: [2.97, 3.16, 4.12, 4.36],
		thick: 0.75,
		tall: 0.4,
		wide: 0.5,
		leaf: [0.4, 0.48, 0.3],
		petals: [
			[0.86, 0.85, 0.78],
			[0.85, 0.82, 0.68],
		],
		eye: [0.82, 0.64, 0.27],
		full: 0.22,
	},
} as const satisfies Record<string, Flower>;

type Name = keyof typeof flowers;
const names = Object.keys(flowers) as Name[];

/**
 * The kinds of bed: two in the open, one of shrubs, and drifts along the verge. What stands in each,
 * one after the other: when its plants come up, and when they go.
 */
export const rota: readonly (readonly { flower: Name; grows: Span }[])[] = [
	[
		{ flower: "rape", grows: [3.45, 3.75, 4.58, 4.8] },
		{ flower: "sunflower", grows: [0.8, 1.2, 2.08, 2.28] },
		{ flower: "cosmos", grows: [2.28, 2.46, 2.9, 3.15] },
	],
	[
		{ flower: "nemophila", grows: [0, 0.28, 0.95, 1.15] },
		{ flower: "cosmos", grows: [1.5, 1.85, 2.9, 3.15] },
	],
	// (A hydrangea has its leaves from April to November.)
	[{ flower: "hydrangea", grows: [0.3, 0.6, 2.7, 3] }],
	[
		{ flower: "spiderLily", grows: [1.98, 2.18, 2.4, 2.6] },
		{ flower: "narcissus", grows: [2.85, 3.1, 4.5, 4.8] },
	],
];

const smooth = (from: number, to: number, x: number) => {
	const t = Math.min(1, Math.max(0, (x - from) / (to - from)));
	return t * t * (3 - 2 * t);
};
const mixed = (a: Rgb, b: Rgb, t: number): Rgb => [
	a[0] + (b[0] - a[0]) * t,
	a[1] + (b[1] - a[1]) * t,
	a[2] + (b[2] - a[2]) * t,
];
/** `season` as counted from before `span` begins. */
const countedIn = ([from]: Span, season: number) =>
	season < from ? season + 4 : season;
const during = (span: Span, season: number) => {
	const s = countedIn(span, season);
	return smooth(span[0], span[1], s) * (1 - smooth(span[2], span[3], s));
};

const STRAW: Rgb = [0.6, 0.54, 0.42];

/** What stands in each kind of bed at `season`. */
export function bedsOf(season: number) {
	const s = ((season % 4) + 4) % 4;
	return rota.map((turns) => {
		const turn = turns.find(({ grows }) => during(grows, s) > 0);
		if (!turn) return undefined;
		const { grows } = turn;
		const flower: Flower = flowers[turn.flower];
		const { blooms, petals } = flower;
		const now = countedIn(grows, s);
		/** The share of the bed's clumps that have come up, and of those the share in flower. */
		const share = during(grows, s);
		const open = during(blooms, s);
		// Its leaves turn to straw as it goes over.
		const leaf = mixed(
			flower.leaf,
			STRAW,
			0.8 * smooth(grows[2] - 0.12, grows[3], now),
		);
		return {
			picture: FIRST_FLOWER + names.indexOf(turn.flower),
			share,
			open,
			thick: flower.thick,
			tall:
				flower.tall *
				(0.5 + 0.5 * smooth(grows[0], Math.max(grows[1], blooms[1]), now)),
			wide: flower.wide,
			leaf,
			petals,
			eye: flower.eye,
			green: flower.green ? 1 : 0,
			/** The bed from far off. */
			far: mixed(
				mixed(leaf, [0, 0, 0], 0.18),
				mixed(petals[0], petals[1], 0.5),
				flower.full * open,
			),
		};
	});
}

const fourOf = <T>(make: () => T) => rota.map(make);

/** The uniforms (./looks.ts) that carry the beds to the shaders, each a value for each kind of bed. */
export const bedUniforms = (zero: () => Vector4) => ({
	/** The picture, the share of the clumps, their height and width. */
	uBedPlant: { value: fourOf(zero) },
	uBedLeaf: { value: fourOf(zero) },
	/** The petals' colour, and how far they are out; their other colour, and the flower's share of a full bed. */
	uBedPetal: { value: fourOf(zero) },
	uBedOther: { value: fourOf(zero) },
	/** The colour of their eyes; 1 where the heads stay, green, when the flowers are not out. */
	uBedEye: { value: fourOf(zero) },
	/** The bed's colour from far off, and how much of it there is. */
	uBedFar: { value: fourOf(zero) },
});
export type Beds = ReturnType<typeof bedUniforms>;

export function setBeds(to: Beds, season: number) {
	for (const [i, bed] of bedsOf(season).entries()) {
		if (!bed) {
			to.uBedPlant.value[i]!.set(0, 0, 1, 1);
			to.uBedFar.value[i]!.set(0, 0, 0, 0);
			continue;
		}
		to.uBedPlant.value[i]!.set(bed.picture, bed.share, bed.tall, bed.wide);
		to.uBedLeaf.value[i]!.set(...bed.leaf, 1);
		to.uBedPetal.value[i]!.set(...bed.petals[0], bed.open);
		to.uBedOther.value[i]!.set(...bed.petals[1], bed.thick);
		to.uBedEye.value[i]!.set(...bed.eye, bed.green);
		to.uBedFar.value[i]!.set(...bed.far, bed.share * (0.4 + 0.6 * bed.thick));
	}
}
