import { MASSIF } from "./erosion";
import { cellHash } from "./roughness";
import type { MountainKind } from "./kinds";

/**
 * Where mountains stand: the land is cut into cells, and each holds one of the mountains in stock
 * or none, turned, mirrored, larger or smaller, a little off the cell's middle. A theme says how
 * by its own rules (`everywhere`, `fitting`, or a `site` of its own); reading and drawing
 * (./height.ts, ./glsl.ts) ask only for the layout.
 */

/** A mountain in stock: made once, set down as often as wanted. */
export type Stock = {
	kind: MountainKind;
	seed: number;
	/** Cells a side of its picture: 1024 for one drawn at its own size, 512 for a smaller one. */
	cells: 512 | 1024;
};

/** One mountain set down. */
export type Site = {
	/** Its middle, absolute metres. */
	x: number;
	z: number;
	/** Its turn: cosine and sine, both over its size (1: as large as in stock). */
	c: number;
	s: number;
	flip: 1 | -1;
	/** Its number in the stock. */
	which: number;
	/** How many times its height in stock it is. */
	tall: number;
	/** The height its foot stands at: below 0 it is sunk in the ground, or in the sea. */
	foot: number;
};

export type Layout = {
	/** Metres a side of a cell. */
	cell: number;
	/** Metres over which one mountain's slope runs into the next one's; 0: the higher shows. */
	meet: number;
	/** How many cells either side of a place are looked at: no mountain may reach further. */
	reach: 0 | 1;
	/** The height where no mountain stands. */
	none: number;
	site(i: number, j: number): Site | undefined;
};

/** The furthest any kind's foot lies from its middle, over the square's side. */
export const FOOT = 0.69;
/** How far off its cell's middle a mountain may stand, in cells. */
const OFF = 0.2;
/** The largest a mountain may be in cells of `cell` metres, seen from one cell away at most. */
export const largest = (cell: number) => ((1.5 - OFF) * cell) / (FOOT * MASSIF);
/** The circle that holds nearly all of a mountain (nine tenths of its land), over the square's side. */
const BODY = 0.4;

/** Numbers from 0 to 1 for a cell, by use. */
export type Roll = (use: number) => number;
const rolls =
	(seed: number, i: number, j: number): Roll =>
	(use) =>
		cellHash(i, j, seed * 131 + use);

/** One of the stock, each as often as `often` says against the others (0: never). */
function picked(often: readonly number[], roll: number) {
	let left = roll * often.reduce((sum, one) => sum + one, 0);
	let which = 0;
	for (let k = 0; k < often.length; k++) {
		if (often[k]! <= 0) continue;
		which = k;
		left -= often[k]!;
		if (left < 0) break;
	}
	return which;
}

/** Between the two, by `t` from 0 to 1. */
const within = ([a, b]: readonly [number, number], t: number) =>
	a + (b - a) * t;

/** Mountains without end: one in every cell. */
export function everywhere({
	seed,
	cell,
	often,
	size,
	tall,
	meet = 40,
}: {
	seed: number;
	cell: number;
	/** How often each of the stock stands, against the others. */
	often: readonly number[];
	/** The smallest and the largest, and how tall for their size: broad ones are the tall ones. */
	size: readonly [number, number];
	tall: readonly [number, number];
	meet?: number;
}): Layout {
	if (size[1] > largest(cell))
		throw new Error("Mountains too large for their cells");
	return {
		cell,
		meet,
		reach: 1,
		none: 0,
		site(i, j) {
			const roll = rolls(seed, i, j);
			const which = picked(often, roll(1));
			const turn = roll(2) * Math.PI * 2;
			const own = within(size, roll(3));
			return {
				x: (i + 0.5 + 2 * OFF * (roll(5) - 0.5)) * cell,
				z: (j + 0.5 + 2 * OFF * (roll(6) - 0.5)) * cell,
				c: Math.cos(turn) / own,
				s: Math.sin(turn) / own,
				flip: roll(7) < 0.5 ? 1 : -1,
				which,
				tall: own * within(tall, roll(4)),
				foot: 0,
			};
		},
	};
}

/** What a cell would hold, if there is room. */
export type Wish = {
	size: number;
	often: readonly number[];
	tall: readonly [number, number];
	/** How much of the mountain's body must clear what it keeps off, 0 to 1. */
	clear: number;
};

/**
 * Mountains where there is room for them, beside a road, a line or a sea: of a few places in the
 * cell the first with room for the mountain wished for, or else the roomiest, the mountain made
 * small enough for it; none where that would be too small.
 */
export function fitting({
	seed,
	cell,
	meet,
	least,
	wish,
	room,
}: {
	seed: number;
	cell: number;
	meet: number;
	/** Smaller than this none stands. */
	least: number;
	/** What the cell whose middle is at `x`, `z` should hold, if anything. */
	wish(x: number, z: number, roll: Roll): Wish | undefined;
	/** Metres from `x`, `z` to the nearest place no mountain may stand; 0 or less on one. */
	room(x: number, z: number): number;
}): Layout {
	return {
		cell,
		meet,
		reach: 1,
		none: 0,
		site(i, j) {
			const roll = rolls(seed, i, j);
			const wished = wish((i + 0.5) * cell, (j + 0.5) * cell, roll);
			if (!wished) return;
			const body = wished.clear * BODY * MASSIF;
			const size = Math.min(wished.size, largest(cell));
			let best = { x: 0, z: 0, room: -Infinity };
			for (let k = 0; k < 6; k++) {
				const x = (i + 0.5 + 2 * OFF * (roll(10 + k) - 0.5)) * cell;
				const z = (j + 0.5 + 2 * OFF * (roll(20 + k) - 0.5)) * cell;
				const free = room(x, z);
				if (free > best.room) best = { x, z, room: free };
				if (free >= size * body) break;
			}
			const own = Math.min(size, best.room / body);
			if (own < least) return;
			const turn = roll(2) * Math.PI * 2;
			return {
				x: best.x,
				z: best.z,
				c: Math.cos(turn) / own,
				s: Math.sin(turn) / own,
				flip: roll(7) < 0.5 ? 1 : -1,
				which: picked(wished.often, roll(1)),
				tall: own * within(wished.tall, roll(4)),
				foot: 0,
			};
		},
	};
}

/** The sites already worked out, and those last looked at: the same few are asked for over and over. */
type Kept = {
	sites: Map<string, Site | undefined>;
	i: number;
	j: number;
	near: Site[];
};
const kept = new WeakMap<Layout, Kept>();
function keptOf(layout: Layout) {
	let own = kept.get(layout);
	if (!own) {
		own = { sites: new Map(), i: Number.NaN, j: Number.NaN, near: [] };
		kept.set(layout, own);
	}
	return own;
}

/** The mountain in a cell, if it holds one. */
export function siteIn(layout: Layout, i: number, j: number) {
	const { sites } = keptOf(layout);
	const key = `${i},${j}`;
	if (!sites.has(key)) {
		if (sites.size > 1024) sites.clear();
		sites.set(key, layout.site(i, j));
	}
	return sites.get(key);
}

/** The mountains that may stand at absolute metres `x`, `z`, in the order the shaders take them. */
export function sitesNear(layout: Layout, x: number, z: number) {
	const own = keptOf(layout);
	const ci = Math.floor(x / layout.cell);
	const cj = Math.floor(z / layout.cell);
	if (ci !== own.i || cj !== own.j) {
		own.near = [];
		for (let j = cj - layout.reach; j <= cj + layout.reach; j++)
			for (let i = ci - layout.reach; i <= ci + layout.reach; i++) {
				const site = siteIn(layout, i, j);
				if (site) own.near.push(site);
			}
		own.i = ci;
		own.j = cj;
	}
	return own.near;
}

/** Cells a side of the square of sites round the eye handed to the shaders. */
export const SITES = 16;

/**
 * The sites round `x`, `z` (absolute metres) for the shaders, two texels each, places counted
 * from `fromX`, `fromZ` so they stay small; and the first cell's corner, counted from there too.
 */
export function sitesAround(
	layout: Layout,
	x: number,
	z: number,
	fromX: number,
	fromZ: number,
) {
	const { cell } = layout;
	const i0 = Math.floor(x / cell) - SITES / 2;
	const j0 = Math.floor(z / cell) - SITES / 2;
	const data = new Float32Array(SITES * SITES * 8);
	for (let j = 0; j < SITES; j++)
		for (let i = 0; i < SITES; i++) {
			const at = (j * SITES + i) * 8;
			const site = siteIn(layout, i0 + i, j0 + j);
			if (!site) {
				data[at + 5] = -1;
				continue;
			}
			const { c, s, flip, which, tall, foot } = site;
			data.set(
				[site.x - fromX, site.z - fromZ, c, s, flip, which, tall, foot],
				at,
			);
		}
	return {
		data,
		corner: [i0 * cell - fromX, j0 * cell - fromZ] as const,
	};
}
