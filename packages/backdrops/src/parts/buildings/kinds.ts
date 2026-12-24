/** What a town is made of: its districts, how they are cut into plots, and what is built when. */
export type District =
	"office" | "shopping" | "dense" | "redevelop" | "suburb" | "country";
export type Era = "old" | "mid" | "new";
/** What may have a whole block to itself: a school, a hospital, a town hall, an estate of flats. */
export type Ground = "school" | "hospital" | "hall" | "estate";
/** What the buildings of one block share: when they were built and what they are clad in. */
export type Style = { era: Era; walls: number[][]; storey: number };

/** How a district is cut up, all in metres. */
export type Cut = {
	block: [number, number];
	lot: [number, number];
	lotDepth: [number, number];
	blockDepth: [number, number];
	/** Share of the streets between blocks that are narrow alleys. */
	alley: number;
};
export const cuts: Record<District, Cut> = {
	office: {
		block: [50, 110],
		lot: [16, 36],
		lotDepth: [18, 28],
		blockDepth: [34, 56],
		alley: 0.15,
	},
	shopping: {
		block: [28, 60],
		lot: [5, 11],
		lotDepth: [11, 18],
		blockDepth: [24, 38],
		alley: 0.45,
	},
	dense: {
		block: [26, 52],
		lot: [6, 12],
		lotDepth: [9, 14],
		blockDepth: [20, 32],
		alley: 0.4,
	},
	redevelop: {
		block: [110, 180],
		lot: [110, 180],
		lotDepth: [60, 80],
		blockDepth: [60, 80],
		alley: 0,
	},
	suburb: {
		block: [40, 80],
		lot: [9, 15],
		lotDepth: [12, 17],
		blockDepth: [26, 38],
		alley: 0.2,
	},
	country: {
		block: [60, 140],
		lot: [10, 16],
		lotDepth: [12, 18],
		blockDepth: [30, 56],
		alley: 0,
	},
};

/** Wall colours by era: tile and concrete, then grey panels, then pale stone and metal. */
export const palettes: Record<Era, number[][]> = {
	old: [
		[0.66, 0.62, 0.54],
		[0.6, 0.56, 0.5],
		[0.58, 0.48, 0.43],
		[0.62, 0.62, 0.6],
		[0.7, 0.66, 0.58],
		[0.52, 0.5, 0.48],
	],
	mid: [
		[0.62, 0.63, 0.62],
		[0.54, 0.57, 0.6],
		[0.68, 0.66, 0.62],
		[0.44, 0.46, 0.5],
		[0.6, 0.54, 0.5],
	],
	new: [
		[0.76, 0.75, 0.72],
		[0.68, 0.7, 0.72],
		[0.5, 0.53, 0.56],
		[0.72, 0.68, 0.62],
		[0.4, 0.42, 0.45],
	],
};
export const eras: Record<District, [number, number]> = {
	// Shares of old and of mid; the rest is new.
	office: [0.32, 0.43],
	shopping: [0.55, 0.35],
	dense: [0.5, 0.35],
	redevelop: [0, 0],
	suburb: [0.45, 0.45],
	country: [0.6, 0.4],
};

/** Share of the blocks past the first row that one place has to itself, by district. */
const civic: readonly (readonly [Ground, number])[] = [
	["school", 0.035],
	["hospital", 0.028],
	["hall", 0.02],
];
export const grounds: Record<District, readonly (readonly [Ground, number])[]> =
	{
		office: civic,
		shopping: civic,
		dense: civic,
		redevelop: [],
		suburb: civic,
		country: [],
	};

/** Gaps either side of a building and how far it stands back from its street, by district. */
export const spacing: Record<
	District,
	{ gap: [number, number]; setback: [number, number] }
> = {
	office: { gap: [0.6, 3], setback: [0, 3] },
	shopping: { gap: [0.1, 0.5], setback: [0, 0.3] },
	dense: { gap: [0.4, 1.2], setback: [0.5, 2] },
	redevelop: { gap: [0, 0], setback: [0, 0] },
	suburb: { gap: [1.5, 4], setback: [2, 4] },
	country: { gap: [3, 6], setback: [3, 6] },
};
