/**
 * Where the pictures of the deep stores (./store-glsl.ts) lie on the sheet that ./rooms.ts paints: the
 * upper 1600 rows are theirs, the older rooms' 1024 are below them.
 */
export const SHEET = { wide: 2048, high: 2624, rooms: 1024 } as const;
/** Metres of stone over a boutique's windows, where the others have a board. */
export const BOUTIQUE_BAND = 1.25;
/** From the upper left in pixels: left, top, width, height; and how many metres that is across and up. */
export type Cell = readonly [
	x: number,
	y: number,
	w: number,
	h: number,
	wide: number,
	high: number,
];
export const cells = {
	/** Along the back of a convenience store: cold cases. */
	fridge: [0, 0, 512, 512, 3, 3.2],
	shelves: [512, 0, 512, 512, 3, 3.2],
	/** A boutique's back, with a thing or two in lit niches, and its sides. */
	niches: [1024, 0, 512, 512, 3, 3.2],
	mirrors: [1536, 0, 512, 512, 3, 3.2],
	/** A coffee shop's back and sides. */
	menu: [0, 512, 512, 512, 3, 3.2],
	lounge: [512, 512, 512, 512, 3, 3.2],
	/** The back of a drugstore. */
	medicine: [1024, 512, 512, 512, 3, 3.2],
	/** The long sides of shelves that stand in rows. */
	gondola: [1536, 512, 512, 240, 3, 1.4],
	chemist: [1536, 752, 512, 272, 3, 1.6],
	/** Four figures without heads, a metre each. */
	figures: [0, 1024, 1024, 512, 4, 2],
	garments: [1024, 1024, 640, 267, 3, 1.25],
	seats: [1024, 1291, 640, 245, 3, 1.15],
	till: [1664, 1024, 384, 96, 4, 1],
	cakes: [1664, 1120, 384, 148, 3, 1.15],
	/** Four cards that hang from the ceiling, 0.6 m each. */
	cards: [1664, 1268, 384, 160, 2.4, 1],
	cups: [1664, 1428, 384, 52, 3, 0.4],
	/** Six bags, half a metre each. */
	bags: [1664, 1480, 384, 56, 3, 0.44],
	/** Four names of houses of fashion, 3 m by 0.375 m each. */
	names: [0, 1536, 2048, 64, 12, 0.375],
} as const satisfies Record<string, Cell>;
export type CellName = keyof typeof cells;
