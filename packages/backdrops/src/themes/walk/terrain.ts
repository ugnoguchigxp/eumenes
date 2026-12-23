import { Kind } from "../../parts/trees/species";
import { APART, type RoadsideTree, roadsideTrees } from "./avenue";
import { HALF, VERGE, segmentsNear, shapeGround, type Road } from "./road";
import { rangeShare, walkRangeAt } from "./ranges";
import type { Place, World } from "./world";
import { smooth } from "../../parts/vector";

/**
 * The ground as tiles of a height grid in four rings round the walker: fine near the road, coarse
 * out to the far hills. A ring's tiles leave a hole where the finer ring lies (see shaders.ts).
 */
export type Ring = {
	name: string;
	/** A tile's side, in metres, and how many cells it has along a side. */
	size: number;
	cells: number;
	/** Tiles kept either side of the walker's tile. */
	reach: number;
	/** Road points per segment when shaping the ground: coarse rings need fewer. */
	stride: number;
	/** How far trees are planted in this ring's tiles (0: none). */
	trees: number;
};

export const rings: readonly Ring[] = [
	{ name: "near", size: 60, cells: 40, reach: 2, stride: 1, trees: 1 },
	{ name: "middle", size: 300, cells: 50, reach: 2, stride: 2, trees: 0.25 },
	// Past about 750 m only the lie of the land shows through the haze: coarse cells (40 m, then
	// 100 m) keep the hills' outline and cost a fraction of the triangles.
	{ name: "distant", size: 1000, cells: 25, reach: 2, stride: 4, trees: 0 },
	{ name: "far", size: 2000, cells: 20, reach: 3, stride: 6, trees: 0 },
];

/** What the ground shader is told about each corner. */
export type Tile = {
	position: Float32Array;
	normal: Float32Array;
	/** Distance to the road; woods; how much the road cut (positive) or filled (negative); the sea's nearness. */
	info: Float32Array;
	/** Which side of the nearest road each corner is: 1 its right (the pavement's), −1 its left (the ditch's). */
	side: Float32Array;
	index: Uint32Array;
	/**
	 * The big mountains' share of the ground at each corner, 0 to 1, and the slope of all the rest
	 * in x and z: the mountains' own is read from their pictures for each picture element.
	 */
	range: Float32Array;
	/** The water over the dips below sea level: corners and how deep each is. */
	water?: { position: Float32Array; depth: Float32Array; index: Uint32Array };
	/** Trees: their Kind, x, ground, z, height, turn, seed, shade, relative to the tile's corner. */
	trees: number[];
	/** The highest and lowest ground, for culling. */
	low: number;
	high: number;
};

/** How wooded the land is at a point, 0 to 1, before what stands there (road, rock, water) is taken out. */
export function woodsAt(world: World, place: Place, x: number, z: number) {
	const patches = world.fbm(x / 240, z / 240, 0);
	const clearings = world.noise(x / 55, z / 55, 1);
	const woods =
		place.forest *
		smooth(0.3, 0.55, patches + 0.25 * place.forest - 0.12) *
		(0.75 + 0.25 * clearings);
	// Out on the plains: lines of trees along the old field edges, with gaps.
	const line = Math.abs(world.noise(x / 420, z / 420, 5) - 0.5);
	const row =
		place.rows *
		(1 - smooth(0.006, 0.016, line)) *
		smooth(0.35, 0.5, clearings);
	return Math.max(woods, row);
}

/** The ground for tile (i, j) of `ring`: its corner is at (i × size, j × size). */
export function buildTile(
	world: World,
	road: Road,
	ring: Ring,
	i: number,
	j: number,
): Tile {
	const { size, cells } = ring;
	const step = size / cells;
	const x0 = i * size;
	const z0 = j * size;
	// One more corner each side than the tile has, so normals at its edges match the neighbours'.
	const wide = cells + 3;
	const heights = new Float64Array(wide * wide);
	const near = new Float32Array(wide * wide);
	const cut = new Float32Array(wide * wide);
	const sea = new Float32Array(wide * wide);
	const sides = new Float32Array(wide * wide);
	/** The big mountains' height, and how much of it stands. */
	const ranges = new Float32Array(wide * wide);
	const shares = new Float32Array(wide * wide);
	const segments = segmentsNear(
		road,
		x0 - step,
		z0 - step,
		x0 + size + step,
		z0 + size + step,
		ring.stride,
	);
	// The far rings are coarser than the road is wide: keep the ground there clear of it by a cell.
	const widen = ring.stride > 1 ? step * 0.9 : 0;
	const shaped = { distance: 0, level: 0, side: 1 };
	let low = Number.POSITIVE_INFINITY;
	let high = Number.NEGATIVE_INFINITY;
	for (let b = 0; b < wide; b++) {
		const z = z0 + (b - 1) * step;
		for (let a = 0; a < wide; a++) {
			const x = x0 + (a - 1) * step;
			const place = world.placeAt(x);
			// Only as fine as this ring draws, so its ground does not break into facets.
			const land = world.landAt(x, z, place, step);
			const k = b * wide + a;
			const share = rangeShare(x, z, place);
			if (share > 0) {
				shares[k] = share;
				ranges[k] = walkRangeAt(world.ranges, x, z);
			}
			const natural = land + share * ranges[k]!;
			const h = segments.length
				? shapeGround(segments, x, z, natural, widen, shaped)
				: natural;
			heights[k] = h;
			near[k] = segments.length ? Math.min(shaped.distance, 200) : 200;
			sides[k] = shaped.side;
			cut[k] = natural - h;
			sea[k] =
				place.sea * smooth(-30, 60, -(place.side * z + place.shore) + 60);
			if (a >= 1 && b >= 1 && a <= cells + 1 && b <= cells + 1) {
				low = Math.min(low, h);
				high = Math.max(high, h);
			}
		}
	}
	const count = (cells + 1) * (cells + 1);
	const position = new Float32Array(count * 3);
	const normal = new Float32Array(count * 3);
	const info = new Float32Array(count * 4);
	const side = new Float32Array(count);
	const range = new Float32Array(count * 3);
	const woods = new Float32Array(count);
	for (let b = 0; b <= cells; b++)
		for (let a = 0; a <= cells; a++) {
			const k = (b + 1) * wide + a + 1;
			const v = b * (cells + 1) + a;
			const x = a * step;
			const z = b * step;
			position.set([x, heights[k]!, z], v * 3);
			const dx = heights[k + 1]! - heights[k - 1]!;
			const dz = heights[k + wide]! - heights[k - wide]!;
			const n = [-dx, 2 * step, -dz];
			const l = Math.hypot(n[0]!, n[1]!, n[2]!);
			normal.set([n[0]! / l, n[1]! / l, n[2]! / l], v * 3);
			const wx = x0 + x;
			const wz = z0 + z;
			const place = world.placeAt(wx);
			const slope = 1 - n[1]! / l;
			const forest =
				woodsAt(world, place, wx, wz) *
				smooth(1.2, 4, heights[k]!) *
				// None on a cliff: the trees thin out on the steep and are gone where rock shows.
				(1 - smooth(0.2, 0.32, slope)) *
				smooth(HALF + VERGE + 1, HALF + VERGE + 6, near[k]!) *
				(1 - smooth(1500, 1800, heights[k]!));
			woods[v] = forest;
			info.set([near[k]!, forest, cut[k]!, sea[k]!], v * 4);
			// Where the road has shaped the ground, that is all there is to it.
			const share = cut[k] ? 0 : shares[k]!;
			range.set(
				[
					share,
					(dx - share * (ranges[k + 1]! - ranges[k - 1]!)) / (2 * step),
					(dz - share * (ranges[k + wide]! - ranges[k - wide]!)) / (2 * step),
				],
				v * 3,
			);
			side[v] = sides[k]!;
		}
	const index = new Uint32Array(cells * cells * 6);
	let o = 0;
	for (let b = 0; b < cells; b++)
		for (let a = 0; a < cells; a++) {
			const v = b * (cells + 1) + a;
			const w = v + cells + 1;
			// Split each cell along the diagonal that follows the ground best.
			const h00 = heights[(b + 1) * wide + a + 1]!;
			const h11 = heights[(b + 2) * wide + a + 2]!;
			const h10 = heights[(b + 1) * wide + a + 2]!;
			const h01 = heights[(b + 2) * wide + a + 1]!;
			if (Math.abs(h00 - h11) < Math.abs(h10 - h01))
				index.set([v, w, v + 1, v + 1, w, w + 1], o);
			else index.set([v, w, w + 1, v, w + 1, v + 1], o);
			o += 6;
		}

	// Water over every cell with a corner below the sea's level.
	let water: Tile["water"];
	if (low < 0.4) {
		const wp: number[] = [];
		const wd: number[] = [];
		const wi: number[] = [];
		const corner = new Int32Array(count).fill(-1);
		const use = (a: number, b: number) => {
			const v = b * (cells + 1) + a;
			if (corner[v]! < 0) {
				corner[v] = wp.length / 3;
				wp.push(a * step, 0, b * step);
				wd.push(-heights[(b + 1) * wide + a + 1]!);
			}
			return corner[v]!;
		};
		for (let b = 0; b < cells; b++)
			for (let a = 0; a < cells; a++) {
				const under =
					Math.min(
						heights[(b + 1) * wide + a + 1]!,
						heights[(b + 1) * wide + a + 2]!,
						heights[(b + 2) * wide + a + 1]!,
						heights[(b + 2) * wide + a + 2]!,
					) < 0.4;
				if (!under) continue;
				const p = use(a, b);
				const q = use(a + 1, b);
				const r = use(a, b + 1);
				const t = use(a + 1, b + 1);
				wi.push(p, r, q, q, r, t);
			}
		if (wi.length)
			water = {
				position: new Float32Array(wp),
				depth: new Float32Array(wd),
				index: new Uint32Array(wi),
			};
	}

	const trees: number[] = [];
	if (ring.trees > 0)
		plant(
			world,
			// (As far out as any keeps the wild ones off this tile.)
			roadsideTrees(
				road,
				x0 - APART,
				z0 - APART,
				x0 + size + APART,
				z0 + size + APART,
			),
			x0,
			z0,
			size,
			step,
			cells,
			heights,
			woods,
			near,
			ring.trees,
			trees,
		);
	return {
		position,
		normal,
		info,
		side,
		range,
		index,
		water,
		trees,
		low,
		high,
	};
}

/** Each tree is eight numbers (see Tile.trees). */
export const TREE_STRIDE = 8;
/** Trees stand on a grid of cells this wide, one at most to a cell, jittered. */
const SPACING = 4.6;

/**
 * Trees on a tile: those `beside` the road, all of them in every ring, and the wild ones, from a grid that is
 * the same for every ring: a coarser ring keeps only some of the cells (`share`), and those stand exactly
 * where the finer ring puts them.
 */
function plant(
	world: World,
	beside: readonly RoadsideTree[],
	x0: number,
	z0: number,
	size: number,
	step: number,
	cells: number,
	heights: Float64Array,
	woods: Float32Array,
	near: Float32Array,
	share: number,
	out: number[],
) {
	const wide = cells + 3;
	const first = Math.ceil(x0 / SPACING);
	const firstZ = Math.ceil(z0 / SPACING);
	/** The place in the grid round (x, z): its corner, the way across it, and the drawn ground's height there. */
	const under = (x: number, z: number) => {
		const fa = (x - x0) / step;
		const fb = (z - z0) / step;
		const a = Math.min(cells - 1, Math.floor(fa));
		const b = Math.min(cells - 1, Math.floor(fb));
		const ta = fa - a;
		const tb = fb - b;
		const k = (b + 1) * wide + a + 1;
		const h0 = heights[k]! + (heights[k + 1]! - heights[k]!) * ta;
		const h1 =
			heights[k + wide]! + (heights[k + wide + 1]! - heights[k + wide]!) * ta;
		return { a, b, ta, tb, k, ground: h0 + (h1 - h0) * tb };
	};
	for (const { x, z, tall, turn, seed, shade } of beside) {
		if (x < x0 || x >= x0 + size || z < z0 || z >= z0 + size) continue;
		const { ground } = under(x, z);
		out.push(
			Kind.roadsideCherry,
			x - x0,
			ground - 0.15,
			z - z0,
			tall,
			turn,
			seed,
			shade,
		);
	}
	const last = Math.floor((x0 + size) / SPACING - 1e-6);
	const lastZ = Math.floor((z0 + size) / SPACING - 1e-6);
	for (let cz = firstZ; cz <= lastZ; cz++)
		for (let cx = first; cx <= last; cx++) {
			const pick = world.noise(cx * 0.913 + 0.5, cz * 0.877 + 0.5, 4);
			const roll = hash(cx, cz, 1);
			if (hash(cx, cz, 7) > share) continue;
			const x = (cx + 0.15 + 0.7 * hash(cx, cz, 2)) * SPACING;
			const z = (cz + 0.15 + 0.7 * hash(cx, cz, 3)) * SPACING;
			// The ground and the woods at the tree's foot, from the grid round it.
			const { a, b, ta, tb, k, ground } = under(x, z);
			const v = b * (cells + 1) + a;
			const w0 = woods[v]! + (woods[v + 1]! - woods[v]!) * ta;
			const w1 =
				woods[v + cells + 1]! +
				(woods[v + cells + 2]! - woods[v + cells + 1]!) * ta;
			const wooded = w0 + (w1 - w0) * tb;
			const roadNear = Math.min(
				near[k]!,
				near[k + 1]!,
				near[k + wide]!,
				near[k + wide + 1]!,
			);
			// Thinner at the woods' edge; now and then a lone tree in the open, never on the road.
			if (roll > wooded * 0.92 + (roadNear > 14 ? 0.012 : 0)) continue;
			if (roadNear < HALF + VERGE + 1.8) continue;
			if (ground < 1.5) continue;
			if (beside.some((t) => Math.hypot(t.x - x, t.z - z) < APART)) continue;
			const place = world.placeAt(x);
			const kind = speciesAt(world, place, x, z, ground, pick);
			const tall =
				tallness[kind] *
				(0.7 + 0.55 * hash(cx, cz, 4)) *
				(1 - 0.35 * smooth(900, 1600, ground));
			out.push(
				kind,
				x - x0,
				ground - 0.15,
				z - z0,
				tall,
				hash(cx, cz, 5) * Math.PI * 2,
				Math.floor(hash(cx, cz, 6) * 997),
				0.86 + 0.26 * hash(cx, cz, 8),
			);
		}
}

/** How tall each kind usually stands here, in metres. */
const tallness: Record<ReturnType<typeof speciesAt>, number> = {
	[Kind.broad]: 12,
	[Kind.cedar]: 18,
	[Kind.cherry]: 9,
	[Kind.pine]: 11,
	[Kind.maple]: 9.5,
	[Kind.birch]: 12,
	[Kind.ginkgo]: 13,
	[Kind.larch]: 16,
};

/** Which tree grows where: pines along the sea, cedar plantations up the slopes, broadleaf woods between. */
function speciesAt(
	world: World,
	place: Place,
	x: number,
	z: number,
	ground: number,
	pick: number,
): Exclude<Kind, typeof Kind.roadsideCherry> {
	if (place.sea > 0.4 && place.side * z + place.shore < 200 && pick > 0.25)
		return Kind.pine;
	const stand = world.noise(x / 160, z / 160, 3);
	if (place.relief > 0.5 && stand > 0.55) return Kind.cedar;
	if (pick > 0.93 && place.relief < 0.9) return Kind.cherry;
	if (ground > 1100 && pick > 0.4) return Kind.pine;
	// Larch stands in blocks on the high ground, gold in autumn and bare in winter.
	if (ground > 380 && stand > 0.36 && stand < 0.5) return Kind.larch;
	if (ground > 450 && pick > 0.62) return Kind.birch;
	if (ground < 220 && pick > 0.87 && place.sea < 0.4) return Kind.ginkgo;
	if (pick > 0.68 && place.sea < 0.5) return Kind.maple;
	return pick < 0.18 ? Kind.cedar : Kind.broad;
}

/** 0 up to 1 for a cell and a use. */
function hash(x: number, z: number, use: number) {
	let h =
		Math.imul(x | 0, 374761393) ^
		Math.imul(z | 0, 668265263) ^
		Math.imul(use, 2246822519);
	h = Math.imul(h ^ (h >>> 13), 1274126177);
	h ^= h >>> 16;
	return (h >>> 0) / 4294967296;
}
