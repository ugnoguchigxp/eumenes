import type { Layout } from "../../../parts/mountains";
import { clamp, smooth } from "../../../parts/vector";
import { groves } from "./groves";
import type { Land } from "./land";
import { rangeShare, walkRangeAt } from "./ranges";
import { bare } from "./soil";
import { groveAt, woodsOf, type Footing } from "./trees";

/**
 * The ground as tiles of a height grid in rings round the walker: fine by the way, coarse out to the far
 * hills. A ring leaves a hole where the finer one lies.
 */
export type Ring = {
	/** A tile's side, in metres, and how many cells it has along a side. */
	size: number;
	cells: number;
	/** Tiles kept on every side of the walker's, and behind them. */
	reach: number;
	behind: number;
};
export const rings: readonly Ring[] = [
	{ size: 20, cells: 40, reach: 2, behind: 2 },
	{ size: 60, cells: 40, reach: 2, behind: 2 },
	{ size: 300, cells: 50, reach: 2, behind: 1 },
	{ size: 1000, cells: 25, reach: 2, behind: 1 },
	{ size: 3000, cells: 30, reach: 3, behind: 1 },
];
/** The rings whose ground is seen from so near that one tells the leaves on it apart. */
export const NEAR_RINGS = 2;
/** The ring that has all its trees, drawn whole near by. The next has some, as far as they are seen (./ground.ts). */
export const WOODS_RING = 1;
/** The sides of the squares that the trees of that next ring are planted in, in metres: three to one of its tiles. */
export const FAR_WOODS = 100;

/** A tile's row and column are counted from here: the way keeps to the middle of a row of the coarse ones. */
export const cornerOf = ({ size }: Pick<Ring, "size">, i: number, j: number) =>
	[i * size, (j - 0.5) * size] as const;
export const tileOver = ({ size }: Pick<Ring, "size">, x: number, z: number) =>
	[Math.floor(x / size), Math.floor(z / size + 0.5)] as const;

/** What the ground shader (./shaders.ts) is told about each corner. Places are counted from the tile's own. */
export type Tile = {
	position: Float32Array;
	normal: Float32Array;
	/** Metres to the path's edge and PATH_HALF, woods, metres to a brook or pond, sand. */
	info: Float32Array;
	/** White, violet and yellow flowers, silver grass. */
	grown: Float32Array;
	/**
	 * The big mountains' share of the ground, 0 to 1, and the slope of all the rest in x and z: the
	 * mountains' own is read from their pictures for each picture element. And whether its woods are evergreen.
	 */
	range: Float32Array;
	/** Whether grass grows there, for the meadow's blades. */
	grows: Float32Array;
	index: Uint32Array;
	/** The sea over the ground that lies below it: corners and how deep each is. */
	water?: { position: Float32Array; depth: Float32Array; index: Uint32Array };
	/** Its trees (./trees.ts), if it is of the woods' ring. */
	trees: number[];
	/** The ground's own of a place on it. */
	under: (x: number, z: number) => Footing;
};

/** The sea over every cell of a grid with a corner below it. */
function seaOver(
	heights: Float32Array,
	sea: Float32Array,
	wide: number,
	cells: number,
	step: number,
): Tile["water"] {
	const position: number[] = [];
	const depth: number[] = [];
	const index: number[] = [];
	const corner = new Int32Array((cells + 1) ** 2).fill(-1);
	const at = (a: number, b: number) => (b + 1) * wide + a + 1;
	const use = (a: number, b: number) => {
		const v = b * (cells + 1) + a;
		if (corner[v]! < 0) {
			corner[v] = depth.length;
			position.push(a * step, 0, b * step);
			depth.push(-heights[at(a, b)]!);
		}
		return corner[v]!;
	};
	for (let b = 0; b < cells; b++)
		for (let a = 0; a < cells; a++) {
			const four = [at(a, b), at(a + 1, b), at(a, b + 1), at(a + 1, b + 1)];
			// (A hollow inland may lie as low: it is dry.)
			if (!four.some((k) => sea[k]! > 0 && heights[k]! < 0.4)) continue;
			const [p, q, r, t] = [
				use(a, b),
				use(a + 1, b),
				use(a, b + 1),
				use(a + 1, b + 1),
			];
			index.push(p, r, q, q, r, t);
		}
	return index.length
		? {
				position: new Float32Array(position),
				depth: new Float32Array(depth),
				index: new Uint32Array(index),
			}
		: undefined;
}

const evergreen = (land: Land, x: number, z: number) =>
	groves[groveAt(land, Math.max(0, x), z)].evergreen;

/** The ground of the tile (i, j) of `ring`; `ranges`: where the big mountains stand. */
export function buildTile(
	land: Land,
	ranges: Layout,
	ring: Ring,
	i: number,
	j: number,
): Tile {
	const { size, cells } = ring;
	const step = size / cells;
	const [x0, z0] = cornerOf(ring, i, j);
	// One more corner on each side than the tile has, so that its edges' normals are the neighbours' too.
	const wide = cells + 3;
	const count = (cells + 1) ** 2;
	const heights = new Float32Array(wide * wide);
	const big = new Float32Array(wide * wide);
	const shares = new Float32Array(wide * wide);
	const sea = new Float32Array(wide * wide);
	const info = new Float32Array(count * 4);
	const grown = new Float32Array(count * 4);
	const grows = new Float32Array(count);
	const clear = new Float32Array(count);
	const soil = bare();
	const far = Math.max(Math.abs(z0), Math.abs(z0 + size)) > 1000;
	for (let a = 0; a < wide; a++) {
		const x = x0 + (a - 1) * step;
		const views = far ? land.viewsAt(x) : undefined;
		for (let b = 0; b < wide; b++) {
			const z = z0 + (b - 1) * step;
			const k = b * wide + a;
			land.soil(x, z, soil);
			const share = views ? rangeShare(z, views) : 0;
			if (share > 0) {
				shares[k] = share;
				big[k] = walkRangeAt(ranges, x, z);
			}
			heights[k] = soil.h + share * big[k]!;
			sea[k] = soil.sea;
			if (a < 1 || b < 1 || a > cells + 1 || b > cells + 1) continue;
			const v = (b - 1) * (cells + 1) + a - 1;
			const { woods, bank, sand, verge } = soil;
			info.set([verge, woods, Math.min(99, bank), sand], v * 4);
			grown.set([...soil.bloom, soil.silver], v * 4);
			clear[v] = soil.sea > 0 ? 1 : soil.clear;
			grows[v] = soil.sea > 0 ? 0 : soil.grass * (1 - smooth(0.36, 0.5, woods));
		}
	}
	const position = new Float32Array(count * 3);
	const normal = new Float32Array(count * 3);
	const range = new Float32Array(count * 4);
	for (let b = 0; b <= cells; b++)
		for (let a = 0; a <= cells; a++) {
			const k = (b + 1) * wide + a + 1;
			const v = b * (cells + 1) + a;
			position.set([a * step, heights[k]!, b * step], v * 3);
			const dx = heights[k + 1]! - heights[k - 1]!;
			const dz = heights[k + wide]! - heights[k - wide]!;
			const l = Math.hypot(dx, 2 * step, dz);
			const up = (2 * step) / l;
			normal.set([-dx / l, up, -dz / l], v * 3);
			const share = shares[k]!;
			range.set(
				[
					share,
					(dx - share * (big[k + 1]! - big[k - 1]!)) / (2 * step),
					(dz - share * (big[k + wide]! - big[k - wide]!)) / (2 * step),
					Number(evergreen(land, x0 + a * step, z0 + b * step)),
				],
				v * 4,
			);
			// The trees thin out on the steep and are gone where rock shows; so does the grass.
			info[v * 4 + 1]! *= 1 - smooth(0.24, 0.36, 1 - up);
			grows[v]! *= 1 - smooth(0.2, 0.3, 1 - up);
		}
	const index = new Uint32Array(cells * cells * 6);
	for (let b = 0, o = 0; b < cells; b++)
		for (let a = 0; a < cells; a++, o += 6) {
			const v = b * (cells + 1) + a;
			const w = v + cells + 1;
			// Each cell is split along the diagonal that follows the ground best.
			const k = (b + 1) * wide + a + 1;
			const along = Math.abs(heights[k]! - heights[k + wide + 1]!);
			const against = Math.abs(heights[k + 1]! - heights[k + wide]!);
			if (along < against) index.set([v, w, w + 1, v, w + 1, v + 1], o);
			else index.set([v, w, v + 1, v + 1, w, w + 1], o);
		}
	const under = (x: number, z: number) => {
		const [fa, fb] = [(x - x0) / step, (z - z0) / step];
		const a = clamp(Math.floor(fa), 0, cells - 1);
		const b = clamp(Math.floor(fb), 0, cells - 1);
		const [ta, tb] = [fa - a, fb - b];
		const v = b * (cells + 1) + a;
		const mean = (list: Float32Array, wide: number, off: number) => {
			const at = (k: number) => list[k * wide + off]!;
			const low = at(v) * (1 - ta) + at(v + 1) * ta;
			const high = at(v + cells + 1) * (1 - ta) + at(v + cells + 2) * ta;
			return low * (1 - tb) + high * tb;
		};
		return {
			h: mean(position, 3, 1),
			path: mean(info, 4, 0),
			woods: mean(info, 4, 1),
			clear: mean(clear, 1, 0),
		};
	};
	return {
		position,
		normal,
		info,
		grown,
		range,
		grows,
		index,
		water: seaOver(heights, sea, wide, cells, step),
		trees:
			ring === rings[WOODS_RING]
				? woodsOf(land, x0, z0, size, false, under)
				: [],
		under,
	};
}
