import { half, halved } from "../../mountains/maps";
import { facesOf } from "./edges";
import { blurred, type Dunes } from "./sand";

/** What drawing and flying over one square of ground need. */
export type Pictures = {
	/**
	 * One picture or more, each with its smaller levels, four half floats a cell: the height, its
	 * slope along the square's two sides, and one more. Dunes have two, the lower of which is the
	 * ground (./edges.ts): the open sand, with the share of the small dunes that lies there, and
	 * the slip faces, with 1 where a crest is close by.
	 */
	layers: Uint16Array[][];
	/** The height alone, half as many cells a side; and for dunes the share of the small ones. */
	height: Float32Array;
	room?: Float32Array;
};

const smooth = (a: number, b: number, x: number) => {
	const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
	return t * t * (3 - 2 * t);
};

/**
 * Where the small dunes lie on the great ones, 0 to 1: not on the slip faces, where all sand
 * slides, nor on the tops, which the wind keeps clean.
 */
function room({ cells: n, metres, height: h }: Dunes) {
	const work = new Float32Array(n * n);
	const near = new Float32Array(n * n);
	const wide = new Float32Array(n * n);
	const r = Math.round(170 / metres);
	blurred(h, near, work, n, r);
	blurred(near, wide, work, n, r);
	const free = new Float32Array(n * n);
	for (let j = 0; j < n; j++)
		for (let i = 0; i < n; i++) {
			const k = j * n + i;
			const slope =
				Math.hypot(
					h[j * n + ((i + 1) % n)]! - h[j * n + ((i + n - 1) % n)]!,
					h[((j + 1) % n) * n + i]! - h[((j + n - 1) % n) * n + i]!,
				) /
				(2 * metres);
			free[k] =
				(1 - smooth(0.2, 0.4, slope)) * (1 - smooth(6, 26, h[k]! - wide[k]!));
		}
	const soft = Math.max(1, Math.round(24 / metres));
	blurred(free, near, work, n, soft);
	blurred(near, free, work, n, soft);
	return free;
}

/** A picture of four numbers a cell and its smaller levels, down to one cell. */
export function levelsOf(level: Float32Array, n: number) {
	const levels = [level];
	for (let m = n; m > 1; m /= 2) levels.push(halved(levels.at(-1)!, m, 4));
	return levels;
}

/** What drawing and flying over one square of dunes need; `great`: small dunes lie over them. */
export function picturesOf(dunes: Dunes, great: boolean): Pictures {
	const { cells: n, height: h } = dunes;
	const free = great ? room(dunes) : new Float32Array(n * n);
	const { open, slip, both } = facesOf(dunes);
	const layers = [open, slip].map((face) => {
		const { height, across, down } = face;
		const level = new Float32Array(n * n * 4);
		for (let k = 0; k < n * n; k++) {
			level[k * 4] = height[k]!;
			level[k * 4 + 1] = across[k]!;
			level[k * 4 + 2] = down[k]!;
			level[k * 4 + 3] = (face === slip ? both : free)[k]!;
		}
		return levelsOf(level, n).map((l) => Uint16Array.from(l, half));
	});
	return { layers, height: halved(h, n, 1), room: halved(free, n, 1) };
}
