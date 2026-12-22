import type { MountainKind } from "./kinds";

/**
 * One mountain, made by the two things that make real ones: land rising, and rivers cutting into
 * it. The rate a stream cuts at grows with the land that drains through it and with its slope
 * (the stream power law, dh/dt = u - k √A s), so valleys branch upwards and what is left between
 * them is the ridges. Solved in one sweep from the river mouths up (Braun and Willett 2013;
 * Cordonnier and others 2016), on a coarse grid first and then on finer ones.
 */

/** Metres a side of the square a mountain stands in; its edge is always at height 0. */
export const MASSIF = 8192;
/** The grids, coarse to fine (cells a side), and the sweeps on each. */
const levels = [
	[64, 110],
	[128, 50],
	[256, 30],
	[512, 18],
	[1024, 9],
] as const;
/** On the finer grids the streams' courses hardly change from sweep to sweep: found again every so many. */
const keptFor = (n: number) => (n > 256 ? 3 : 1);
/** The steepest slope for an angle, ready worked out for every quarter of a degree. */
const steepness = Float32Array.from({ length: 90 * 4 }, (_, i) =>
	Math.tan((Math.min(76, Math.max(14, i / 4)) * Math.PI) / 180),
);
/** The land's own differences (uplift, hardness) are worked out this fine and read between. */
const FIELD = 256;

const smooth = (a: number, b: number, x: number) => {
	const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
	return t * t * (3 - 2 * t);
};

/** 0 up to 1 for a cell, the same for the same cell and seed. */
export function cellHash(x: number, y: number, seed: number) {
	let h = Math.imul(x, 0x8da6b343) ^ Math.imul(y, 0xd8163841) ^ seed;
	h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
	h = Math.imul(h ^ (h >>> 12), 0x297a2d39);
	return ((h ^ (h >>> 15)) >>> 0) / 4294967296;
}

/** Smooth noise, 0 to 1. */
export function valueNoise(x: number, y: number, seed: number) {
	const ix = Math.floor(x);
	const iy = Math.floor(y);
	const fx = x - ix;
	const fy = y - iy;
	const u = fx * fx * (3 - 2 * fx);
	const v = fy * fy * (3 - 2 * fy);
	const a = cellHash(ix, iy, seed);
	const b = cellHash(ix + 1, iy, seed);
	const c = cellHash(ix, iy + 1, seed);
	const d = cellHash(ix + 1, iy + 1, seed);
	return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

/** Octaves of it, 0 to 1, each turned so none lines up with the grid. */
function layered(x: number, y: number, seed: number, octaves = 4) {
	let sum = 0;
	let amplitude = 0.5;
	let total = 0;
	for (let i = 0; i < octaves; i++) {
		sum += amplitude * valueNoise(x, y, seed + i * 101);
		total += amplitude;
		amplitude *= 0.5;
		[x, y] = [1.6 * x - 1.2 * y + 7.3, 1.2 * x + 1.6 * y - 3.1];
	}
	return sum / total;
}

/** A square grid read between its cells' middles. */
function resample(from: Float32Array, n: number, to: number) {
	if (n === to) return from.slice();
	const out = new Float32Array(to * to);
	const at = (i: number) =>
		Math.min(n - 1.001, Math.max(0, ((i + 0.5) * n) / to - 0.5));
	for (let y = 0; y < to; y++) {
		const v = at(y);
		const j = v | 0;
		const b = v - j;
		for (let x = 0; x < to; x++) {
			const u = at(x);
			const i = u | 0;
			const a = u - i;
			const k = j * n + i;
			out[y * to + x] =
				(from[k]! * (1 - a) + from[k + 1]! * a) * (1 - b) +
				(from[k + n]! * (1 - a) + from[k + n + 1]! * a) * b;
		}
	}
	return out;
}

/** What differs from place to place: how raised the land is (0 to 1), how soft, how steep it holds. */
function fieldsOf(kind: MountainKind, seed: number) {
	const n = FIELD;
	const raised = new Float32Array(n * n);
	const soft = new Float32Array(n * n);
	const holds = new Float32Array(n * n);
	const turn = cellHash(1, 2, seed) * Math.PI;
	const c = Math.cos(turn);
	const s = Math.sin(turn);
	const long = Math.sqrt(kind.long);
	// A cone is little bent, a range much.
	const bend = kind.built === "cone" ? 0.16 : 0.62;
	for (let y = 0; y < n; y++)
		for (let x = 0; x < n; x++) {
			const i = y * n + x;
			const u = ((x + 0.5) / n) * 2 - 1;
			const v = ((y + 0.5) / n) * 2 - 1;
			const wu = u + bend * (layered(u * 1.7 + 9, v * 1.7, seed + 1) - 0.5);
			const wv = v + bend * (layered(u * 1.7, v * 1.7 + 5, seed + 2) - 0.5);
			const p = (wu * c + wv * s) / long;
			const q = (wv * c - wu * s) * long;
			const r = Math.hypot(p, q) * 1.12;
			const inside =
				(1 - smooth(0.88, 0.97, Math.max(Math.abs(u), Math.abs(v)))) *
				(1 - smooth(0.82, 0.93, r));
			if (kind.built === "cone") {
				// Steepening to the top; the crater is let into it at the end.
				raised[i] = Math.max(0, 1 - r / 0.93) ** 2.1 * inside;
			} else {
				const broad = 1 - smooth(0.25, 0.93, r);
				const point = Math.max(0, 1 - r / 0.93) ** 2.4 * 1.5;
				raised[i] =
					(broad + (point - broad) * kind.single) *
					(0.1 + 1.8 * layered(u * 2.9, v * 2.9, seed + 3)) *
					inside;
			}
			soft[i] = 0.45 + 1.1 * layered(u * 9, v * 9, seed + 4);
			holds[i] = layered(u * 15, v * 15, seed + 5) - 0.5;
		}
	return { raised, soft, holds, dip: [c * 0.14, s * 0.14] as const };
}

const stepX = [1, 1, 0, -1, -1, -1, 0, 1];
const stepY = [0, 1, 1, 1, 0, -1, -1, -1];

export type Massif = {
	/** Cells a side, and the height at each cell's middle, metres (row by row). */
	size: number;
	height: Float32Array;
};

/** The mountain of this kind for this seed; `finest` stops at a coarser grid (tests). */
export function erode(
	kind: MountainKind,
	seed: number,
	finest: number = levels.at(-1)![0],
): Massif {
	const fields = fieldsOf(kind, seed);
	const lifted = kind.built === "uplift";
	/** The beds of rock, one after another up the mountain: harder ones hold steeper. */
	const beds = new Float32Array(256);
	for (let i = 0; i < 256; i++)
		beds[i] =
			(smooth(0.35, 0.65, valueNoise(i / 4, 0.5, seed + 9)) * 2 - 1) *
			kind.beds;
	let h = new Float32Array(0);
	let from = 0;
	/** Metres the land rises a sweep, and how fast streams cut; set to give the peak asked for. */
	let rise = kind.peak / 30;
	const cut = lifted ? 1 : 0.022;
	for (const [n, sweeps] of levels) {
		if (n > finest) break;
		const cells = n * n;
		const cell = MASSIF / n;
		const raised = resample(fields.raised, FIELD, n);
		const soft = resample(fields.soft, FIELD, n);
		const holds = resample(fields.holds, FIELD, n);
		h = from
			? resample(h, from, n)
			: lifted
				? new Float32Array(cells)
				: raised.map((r) => r * kind.peak);
		// A little roughness of the grid's own size, for the finer streams to begin in.
		for (let y = 0; y < n; y++)
			for (let x = 0; x < n; x++) {
				const i = y * n + x;
				const edge = x === 0 || y === 0 || x === n - 1 || y === n - 1;
				if (edge || raised[i]! <= 0) {
					raised[i] = 0;
					h[i] = 0;
					continue;
				}
				const rough = cellHash(x, y, seed + n) - 0.5;
				h[i] = Math.max(0.01, h[i]! + rough * cell * 0.16);
				holds[i]! += 0.35 * (valueNoise(x / 3.1, y / 3.1, seed + 11) - 0.5);
			}
		const to = new Int32Array(cells);
		const away = new Float32Array(cells);
		const drained = new Float32Array(cells);
		const first = new Int32Array(cells + 1);
		const fill = new Int32Array(cells + 1);
		const givers = new Int32Array(cells);
		const order = new Int32Array(cells);
		const next = stepX.map((dx, d) => dx + stepY[d]! * n);
		const far = stepX.map((dx, d) => Math.hypot(dx, stepY[d]!) * cell);
		let count = 0;
		/** Where every cell's water goes, in which order that is worked through, and how much there is. */
		const route = () => {
			// Each cell drains to its steepest neighbour below; none below, it keeps its water.
			for (let i = 0; i < cells; i++) {
				to[i] = i;
				if (raised[i]! <= 0) continue;
				const here = h[i]!;
				let steepest = 0;
				for (let d = 0; d < 8; d++) {
					const slope = (here - h[i + next[d]!]!) / far[d]!;
					if (slope > steepest) {
						steepest = slope;
						to[i] = i + next[d]!;
						away[i] = far[d]!;
					}
				}
			}
			// From the mouths up: every cell comes after the one it drains to.
			first.fill(0);
			for (let i = 0; i < cells; i++) first[to[i]! + 1]!++;
			for (let i = 0; i < cells; i++) first[i + 1]! += first[i]!;
			fill.set(first);
			for (let i = 0; i < cells; i++) givers[fill[to[i]!]!++] = i;
			count = 0;
			// (The flat land that nothing drains to is left out.)
			for (let i = 0; i < cells; i++)
				if (to[i] === i && (raised[i]! > 0 || first[i + 1]! - first[i]! > 1))
					order[count++] = i;
			for (let a = 0; a < count; a++) {
				const i = order[a]!;
				for (let e = first[i]!; e < first[i + 1]!; e++)
					if (givers[e] !== i) order[count++] = givers[e]!;
			}
			drained.fill(cell * cell);
			for (let a = count - 1; a >= 0; a--) {
				const i = order[a]!;
				if (to[i] !== i) drained[to[i]!]! += drained[i]!;
			}
			for (let a = 0; a < count; a++)
				drained[order[a]!] = Math.sqrt(drained[order[a]!]!);
		};
		const once = () => {
			for (let a = 0; a < count; a++) {
				const i = order[a]!;
				if (raised[i]! <= 0) continue;
				const up = h[i]! + (lifted ? rise * raised[i]! : 0);
				if (to[i] === i) {
					h[i] = up;
					continue;
				}
				const below = h[to[i]!]!;
				const f = (cut * soft[i]! * drained[i]!) / (away[i]! * 26);
				let y = (up + f * below) / (1 + f);
				// Steeper than loose rock holds, it falls: how steep depends on the bed it is in.
				const x = i % n;
				const bed =
					(y + (x * fields.dip[0] + ((i / n) | 0) * fields.dip[1]) * cell) /
						(kind.bed * 0.25) +
					holds[i]! * 5;
				const angle =
					kind.rest[0] +
					(kind.rest[1] - kind.rest[0]) * smooth(0.1, 0.75, y / kind.peak) +
					beds[(bed | 0) & 255]! +
					holds[i]! * 34;
				const most =
					steepness[Math.min(359, Math.max(0, (angle * 4) | 0))]! * away[i]!;
				if (y - below > most) y = below + most;
				h[i] = y;
			}
			if (kind.round > 0) {
				const w = 0.2 * kind.round * Math.min(1, (32 / cell) ** 2);
				const old = h.slice();
				for (let i = n; i < cells - n; i++)
					if (raised[i]! > 0)
						h[i] =
							old[i]! +
							w *
								(old[i - 1]! +
									old[i + 1]! +
									old[i - n]! +
									old[i + n]! -
									4 * old[i]!);
			}
		};
		for (let s = 0; s < sweeps; s++) {
			if (s % keptFor(n) === 0) route();
			once();
		}
		// The peak asked for: the shape scales with the land's rise, so set both by the coarse grid.
		if (n === levels[1][0] && lifted) {
			let top = 0;
			for (const y of h) top = Math.max(top, y);
			const by = kind.peak / top;
			rise *= by;
			for (let i = 0; i < cells; i++) h[i]! *= by;
		}
		from = n;
	}
	settle(h, from);
	if (kind.built === "cone") crater(h, from, seed);
	if (kind.step > 0) stair(h, from, kind, seed);
	if (kind.sharp !== 1) {
		let top = 0;
		for (const y of h) top = Math.max(top, y);
		for (let i = 0; i < h.length; i++) h[i] = top * (h[i]! / top) ** kind.sharp;
	}
	if (kind.ice > 0) lay(h, from, kind);
	return { size: from, height: h };
}

/** The mean over a square `reach` cells either way of each cell. */
export function blurred(h: Float32Array, n: number, reach: number) {
	const across = new Float32Array(n * n);
	const out = new Float32Array(n * n);
	const width = reach * 2 + 1;
	for (let y = 0; y < n; y++) {
		let sum = 0;
		for (let x = -reach; x < n; x++) {
			if (x + reach < n) sum += h[y * n + x + reach]!;
			if (x - reach > 0) sum -= h[y * n + x - reach - 1]!;
			if (x >= 0) across[y * n + x] = sum / width;
		}
	}
	for (let x = 0; x < n; x++) {
		let sum = 0;
		for (let y = -reach; y < n; y++) {
			if (y + reach < n) sum += across[(y + reach) * n + x]!;
			if (y - reach > 0) sum -= across[(y - reach - 1) * n + x]!;
			if (y >= 0) out[y * n + x] = sum / width;
		}
	}
	return out;
}

/**
 * Loose rock slides into the cuts one cell wide the streams leave on the finest grid, which would
 * show as black slots down a slope; the ridges keep their edge.
 */
function settle(h: Float32Array, n: number) {
	for (let pass = 0; pass < 2; pass++) {
		const old = h.slice();
		for (let y = 1; y < n - 1; y++)
			for (let x = 1; x < n - 1; x++) {
				const i = y * n + x;
				if (old[i]! <= 0) continue;
				const mean =
					(old[i - 1]! + old[i + 1]! + old[i - n]! + old[i + n]!) / 4;
				if (mean > old[i]!) h[i] = old[i]! + 0.7 * (mean - old[i]!);
			}
	}
}

/** The top blown off to an uneven rim, and a bowl within it. */
function crater(h: Float32Array, n: number, seed: number) {
	let top = 0;
	for (let i = 0; i < h.length; i++) if (h[i]! > h[top]!) top = i;
	const cx = top % n;
	const cy = (top / n) | 0;
	const cell = MASSIF / n;
	const rim = 260;
	for (let y = 0; y < n; y++)
		for (let x = 0; x < n; x++) {
			const r = Math.hypot(x - cx, y - cy) * cell;
			if (r > rim * 2) continue;
			const edge =
				h[top]! - 150 + 90 * layered((x / n) * 22, (y / n) * 22, seed + 17, 3);
			const most =
				edge - 170 * (1 - smooth(0.25, 0.95, r / rim)) + Math.max(0, r - rim);
			const i = y * n + x;
			h[i] = Math.min(h[i]!, most);
		}
}

/** Level beds, hard over soft: a cliff at each hard one, scree and a bench under it, the top cut off flat. */
function stair(h: Float32Array, n: number, kind: MountainKind, seed: number) {
	for (let y = 0; y < n; y++)
		for (let x = 0; x < n; x++) {
			const i = y * n + x;
			if (h[i]! <= 0) continue;
			const bent =
				26 * (layered((x / n) * 11, (y / n) * 11, seed + 13, 3) - 0.5);
			const at = (h[i]! + bent) / kind.step;
			const whole = Math.floor(at);
			const part = at - whole;
			// Two thirds of a step's way is scree rising to the cliff; the cliff takes the rest.
			const stepped =
				(whole +
					0.3 * smooth(0, 0.62, part) +
					0.62 * smooth(0.6, 0.78, part) +
					0.08 * smooth(0.78, 1, part)) *
					kind.step -
				bent;
			const foot = smooth(0, kind.step * 0.5, h[i]!);
			let to = h[i]! + (stepped - h[i]!) * foot;
			if (kind.cap > 0) {
				const k = 16;
				const over = kind.cap + bent * 0.4;
				const t = Math.min(1, Math.max(0, 0.5 + (0.5 * (over - to)) / k));
				to = over + (to - over) * t - k * t * (1 - t);
			}
			h[i] = Math.max(0.01, to);
		}
}

/** Ice in the high valleys: a smooth floor over their beds, as a glacier leaves them. */
function lay(h: Float32Array, n: number, kind: MountainKind) {
	const reach = Math.round(150 / (MASSIF / n));
	const broad = blurred(blurred(h, n, reach), n, reach);
	for (let i = 0; i < h.length; i++) {
		const high = smooth(0.24, 0.42, broad[i]! / kind.peak);
		if (high <= 0) continue;
		const ice = broad[i]! - 210 + kind.ice * high * 1.6;
		const k = 14;
		const t = Math.min(1, Math.max(0, 0.5 + (0.5 * (ice - h[i]!)) / k));
		h[i] = h[i]! + (ice - h[i]!) * t + k * t * (1 - t);
	}
}
