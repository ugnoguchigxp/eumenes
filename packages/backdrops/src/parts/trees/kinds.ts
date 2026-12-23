import type { BarkKind } from "./bark";
import type { Habit } from "./grow";
import type { Falling, Foliage } from "./mesh";
import type { SprayPicture } from "./sprays";

/** The kinds of tree, by the number they are planted with. */
export const Kind = {
	broad: 0,
	cedar: 1,
	cherry: 2,
	pine: 3,
	roadsideCherry: 4,
	maple: 5,
	birch: 6,
	ginkgo: 7,
	larch: 8,
} as const;
export type Kind = (typeof Kind)[keyof typeof Kind];

export type Rgb = readonly [number, number, number];

/**
 * A kind's year, on the seasons' scale (0 the start of March, 1 of June, 2 of September, 3 of
 * December): when each thing begins and ends. A tree without `fall` keeps its leaves; giving any
 * kind one, conifers too, makes it turn and go bare.
 */
export type Year = {
	/** The leaves come out. */
	flush?: readonly [number, number];
	/** They turn, all the way through the colours of `turn`. */
	turn?: readonly [number, number];
	/** They fall, the first to the last. */
	fall?: readonly [number, number];
	/** Flowers open, and drop again. */
	bloom?: readonly [number, number, number, number];
	/** An evergreen's winter colour, 0 to 1 of the first of `turn`. */
	bronze?: number;
	/** The share of its leaves a tree lacks at any time: an old or weak one's thin crown. */
	bare?: number;
};

export type Look = {
	/** Leaves when new and in summer; then, as they turn, the first colour, the full one and the last. */
	fresh: Rgb;
	leaf: Rgb;
	turn: readonly [Rgb, Rgb, Rgb];
	flower?: Rgb;
	/** How much light comes through the leaves. */
	through: number;
	/** From below one sees the day through its flowers and leaves, if no further off than this, in metres. */
	glows?: number;
	bark: {
		kind: BarkKind;
		dark: Rgb;
		pale: Rgb;
		/** Furrows to a metre round the trunk and along it. */
		grain: readonly [number, number];
		/** Bands across (birch, cherry), plates (pine), and optional rings at stem nodes, 0 to 1. */
		bands: number;
		plates: number;
		rings: number;
		/** The colour up in the crown, and the height at which it has taken over; none if 0. */
		upper: Rgb;
		above: number;
		/** How dark and rough the foot is. */
		foot: number;
	};
};

export type Species = {
	kind: Kind;
	seed: number;
	habit: Habit;
	foliage: Foliage;
	falling: Falling;
	year: Year;
	look: Look;
	spray: SprayPicture;
	flowers?: SprayPicture;
};

/** One stem from the root. */
export const single = { count: 1, apart: 0, lean: 0 } as const;

/** Grey-brown bark in long furrows; other kinds change what differs. */
export const furrowed = {
	kind: "furrowed",
	dark: [0.2, 0.185, 0.17],
	pale: [0.42, 0.39, 0.35],
	grain: [26, 2.2],
	bands: 0,
	plates: 0,
	rings: 0,
	upper: [0.4, 0.38, 0.35],
	above: 0,
	foot: 0.25,
} as const satisfies Look["bark"];
