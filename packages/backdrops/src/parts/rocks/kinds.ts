/** What sets one kind of rock apart from another. Lengths are for a rock 2 across. */
export type RockKind = {
	/** Corners and edges broken off a block, and the least and most of a corner that goes. */
	chips: number;
	bite: readonly [number, number];
	/** How far a block's sides lean from square: rock parts along three directions nearly so. */
	lean: number;
	/** Height and depth for a width of 1, the least and the most. */
	high: readonly [number, number];
	deep: readonly [number, number];
	/** How wide the edges of a single rock are worn away; 0 leaves them sharp, for a third of the corners. */
	worn: number;
	/** Layers, the harder standing out: how many, how far a softer one has gone back, and their dip. */
	beds: {
		count: readonly [number, number];
		step: number;
		dip: number;
	} | null;
	/** Its colour, that of its patches, and that of its grains and cracks. */
	colour: readonly [number, number, number];
	patches: readonly [number, number, number];
	dark: readonly [number, number, number];
	/** 0 to 1: how much the grains show, bands of colour, cracks, and pits. */
	grain: number;
	bands: number;
	cracks: number;
	pits: number;
	/** How rough it is to the light, 0 (polished) to 1. */
	rough: number;
};

export const rockKinds = {
	/** Pale and speckled, split into blocks and worn round. */
	granite: {
		chips: 7,
		bite: [0.14, 0.44],
		lean: 0.5,
		high: [0.55, 0.85],
		deep: [0.7, 0.95],
		worn: 0.2,
		beds: null,
		colour: [0.5, 0.49, 0.47],
		patches: [0.42, 0.4, 0.37],
		dark: [0.2, 0.2, 0.2],
		grain: 1,
		bands: 0,
		cracks: 0.35,
		pits: 0,
		rough: 0.85,
	},
	/** Dark and close-grained, with clean sharp breaks. */
	basalt: {
		chips: 4,
		bite: [0.12, 0.36],
		lean: 0.32,
		high: [0.6, 1.05],
		deep: [0.65, 0.95],
		worn: 0,
		beds: null,
		colour: [0.27, 0.27, 0.28],
		patches: [0.34, 0.33, 0.31],
		dark: [0.13, 0.13, 0.14],
		grain: 0.25,
		bands: 0,
		cracks: 0.35,
		pits: 0.2,
		rough: 0.7,
	},
	/** Laid down in beds, the softer ones eaten back. */
	sandstone: {
		chips: 3,
		bite: [0.1, 0.32],
		lean: 0.22,
		high: [0.4, 0.62],
		deep: [0.65, 0.95],
		worn: 0,
		beds: { count: [4, 6], step: 0.13, dip: 0.12 },
		colour: [0.58, 0.52, 0.43],
		patches: [0.52, 0.44, 0.35],
		dark: [0.33, 0.28, 0.23],
		grain: 0.4,
		bands: 1,
		cracks: 0.3,
		pits: 0.1,
		rough: 0.95,
	},
	/** Pale, rounded and eaten into by water. */
	limestone: {
		chips: 9,
		bite: [0.14, 0.4],
		lean: 0.6,
		high: [0.45, 0.8],
		deep: [0.7, 0.95],
		worn: 0.22,
		beds: null,
		colour: [0.57, 0.55, 0.5],
		patches: [0.46, 0.45, 0.41],
		dark: [0.25, 0.25, 0.23],
		grain: 0.15,
		bands: 0.3,
		cracks: 0.3,
		pits: 1,
		rough: 0.9,
	},
	/** Granite that has lain about for ages: low and round, no two sides of it square to each other. */
	fieldstone: {
		chips: 12,
		bite: [0.24, 0.5],
		lean: 0.8,
		high: [0.36, 0.6],
		deep: [0.66, 0.95],
		worn: 0.34,
		beds: null,
		colour: [0.5, 0.49, 0.47],
		patches: [0.42, 0.4, 0.37],
		dark: [0.2, 0.2, 0.2],
		grain: 1,
		bands: 0,
		cracks: 0.2,
		pits: 0.15,
		rough: 0.9,
	},
} as const satisfies Record<string, RockKind>;
export type RockName = keyof typeof rockKinds;
