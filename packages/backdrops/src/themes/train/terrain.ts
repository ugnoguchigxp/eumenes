import { CUT, WATER, type Land } from "./land";
import type { WaterPart } from "../../parts/waters/open";

/**
 * The ground as height grids, in two rings: near (to 1.6 km, a tile every 600 m along the line)
 * and far (1.6 to 9 km, a tile every 3 km); long tiles keep the draws few. Rows are closer together near the window. A tile
 * starts 20 m behind the window, so no corner lies in the level camera's own plane. Where the
 * ground dips under the water a second grid at the water's height is kept, with how deep the water
 * is at each corner, and whether it is the sea's or a river's (or a pool's).
 */
export type Ring = {
	/** Metres along the line one tile covers, and how far back it reaches. */
	length: number;
	from: number;
	to: number;
	columns: number;
	rows: number;
	/** Rows bunch towards the window by this power. */
	bunch: number;
	/** Rows that stand elsewhere than that has them, by z: at the brink and the foot of the rock before a tunnel. */
	set?: Readonly<Record<number, number>>;
};
export const near: Ring = {
	length: 600,
	from: 20,
	to: -1600,
	columns: 61,
	rows: 82,
	bunch: 1.7,
	set: { 8: -CUT.near, 9: -CUT.far },
};
export const far: Ring = {
	length: 3000,
	from: -1560,
	to: -9000,
	columns: 65,
	rows: 55,
	bunch: 1.25,
};

export type Tile = {
	index: number;
	/** x, y, z from the tile's start; normals; per corner: town, forest, farm, village; sea, the global x, factories, terraces. */
	position: Float32Array;
	normal: Float32Array;
	land: Float32Array;
	extra: Float32Array;
	/**
	 * The mountains' share of the ground at each corner, 0 to 1, and the slope of all the rest in x
	 * and z: the mountains' own is read from their pictures for each picture element.
	 */
	range: Float32Array;
	indices: Uint32Array;
	/** The water over the dips, or null where the tile is dry. */
	water: {
		position: Float32Array;
		depth: Float32Array;
		/** 1 in the sea, 0 inland, and between the two where a river comes to the shore. */
		sea: Float32Array;
		/** The squares with any of the sea in them, those with any inland water, and how far from the line the nearest corner of each lies. */
		parts: Record<WaterPart, { indices: Uint32Array; near: number }>;
	} | null;
};

/** Metres inland from the sea's edge over which a river turns into the sea. */
const MOUTH = 70;

function rowZ(ring: Ring, k: number) {
	const set = ring.set?.[k];
	if (set !== undefined) return set;
	const t = k / (ring.rows - 1);
	return ring.from + (ring.to - ring.from) * t ** ring.bunch;
}

/** The ground of tile `index` of `ring`: the same land and index always give the same ground. */
export function buildTile(land: Land, ring: Ring, index: number): Tile {
	const { columns, rows } = ring;
	const start = index * ring.length;
	const step = ring.length / (columns - 1);
	const count = columns * rows;
	// Heights with a border of one, for the normals at the edges.
	const W = columns + 2;
	const H = rows + 2;
	const heights = new Float32Array(W * H);
	const ranges = new Float32Array(W * H);
	const shares = new Float32Array(W * H);
	const raised = { range: 0, share: 0 };
	const zs = new Float32Array(H);
	for (let k = 1; k < H - 1; k++) zs[k] = rowZ(ring, k - 1);
	zs[0] = 2 * zs[1]! - zs[2]!;
	zs[H - 1] = 2 * zs[H - 2]! - zs[H - 3]!;
	const position = new Float32Array(count * 3);
	const normal = new Float32Array(count * 3);
	const looks = new Float32Array(count * 4);
	const extra = new Float32Array(count * 4);
	const range = new Float32Array(count * 3);
	const sea = new Float32Array(count);
	for (let i = 0; i < W; i++) {
		const x = start + (i - 1) * step;
		const column = land.column(x);
		for (let k = 0; k < H; k++) {
			heights[k * W + i] = land.height(x, zs[k]!, column, raised);
			ranges[k * W + i] = raised.range;
			shares[k * W + i] = raised.share;
		}
		if (i === 0 || i === W - 1) continue;
		const { look } = column;
		for (let k = 1; k < H - 1; k++) {
			const v = (k - 1) * columns + (i - 1);
			const z = zs[k]!;
			// The far ring's first rows lie under the near ring's last, a little lower, so the two
			// never fight over the same depth.
			const h = heights[k * W + i]! - (ring.from < -1000 && k <= 2 ? 4 : 0);
			position.set([x - start, h, z], v * 3);
			const { town, forest, farm, village, steps } = land.cover(
				x,
				z,
				h,
				column,
			);
			looks.set([town, forest, farm, village], v * 4);
			extra.set([look.sea, x, look.works, steps], v * 4);
			sea[v] = Math.min(1, Math.max(0, 1 - (column.edge + z) / MOUTH));
		}
	}
	for (let k = 1; k < H - 1; k++)
		for (let i = 1; i < W - 1; i++) {
			const v = (k - 1) * columns + (i - 1);
			const dx = heights[k * W + i + 1]! - heights[k * W + i - 1]!;
			const dz = heights[(k + 1) * W + i]! - heights[(k - 1) * W + i]!;
			const sx = 2 * step;
			const sz = zs[k + 1]! - zs[k - 1]!;
			// The slope's normal: (-dh/dx, 1, -dh/dz).
			const nx = -dx / sx;
			const nz = -dz / sz;
			const length = Math.hypot(nx, 1, nz);
			normal.set([nx / length, 1 / length, nz / length], v * 3);
			const at = k * W + i;
			const share = shares[at]!;
			range.set(
				[
					share,
					(dx - share * (ranges[at + 1]! - ranges[at - 1]!)) / sx,
					(dz - share * (ranges[at + W]! - ranges[at - W]!)) / sz,
				],
				v * 3,
			);
		}
	const quads: number[] = [];
	for (let k = 0; k < rows - 1; k++)
		for (let i = 0; i < columns - 1; i++) {
			const a = k * columns + i;
			const b = a + 1;
			const c = a + columns;
			const d = c + 1;
			// Counter-clockwise seen from above: z runs away from the window.
			quads.push(a, b, c, b, d, c);
		}
	const indices = Uint32Array.from(quads);
	// The water over the dips: only the squares with a wet corner.
	const wet = {
		sea: { indices: [] as number[], near: Number.POSITIVE_INFINITY },
		river: { indices: [] as number[], near: Number.POSITIVE_INFINITY },
	};
	for (let k = 0; k < rows - 1; k++)
		for (let i = 0; i < columns - 1; i++) {
			const a = k * columns + i;
			const corners = [a, a + 1, a + columns, a + columns + 1];
			if (!corners.some((v) => position[v * 3 + 1]! < WATER)) continue;
			for (const [part, holds] of [
				[wet.sea, corners.some((v) => sea[v]! > 0)],
				[wet.river, corners.some((v) => sea[v]! < 1)],
			] as const) {
				if (!holds) continue;
				part.indices.push(a, a + 1, a + columns);
				part.indices.push(a + 1, a + columns + 1, a + columns);
				part.near = Math.min(part.near, Math.max(0, -position[a * 3 + 2]!));
			}
		}
	let water: Tile["water"] = null;
	if (wet.sea.indices.length || wet.river.indices.length) {
		const flat = position.slice();
		const depth = new Float32Array(count);
		for (let v = 0; v < count; v++) {
			flat[v * 3 + 1] = WATER;
			depth[v] = WATER - position[v * 3 + 1]!;
		}
		const part = ({ indices, near }: { indices: number[]; near: number }) => ({
			indices: Uint32Array.from(indices),
			near,
		});
		water = {
			position: flat,
			depth,
			sea,
			parts: { sea: part(wet.sea), river: part(wet.river) },
		};
	}
	return {
		index,
		position,
		normal,
		land: looks,
		extra,
		range,
		indices,
		water,
	};
}
