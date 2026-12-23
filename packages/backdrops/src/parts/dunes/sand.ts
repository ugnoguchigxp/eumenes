/**
 * Dunes as the wind lays them: swells of sand across it, one after another without flat ground
 * between them. Each leans over downwind and where its front would be steeper than sand can lie it
 * has slid down: a slip face, always on the lee side. The crests wander, and the low parts of one
 * run ahead of the high ones, which bends it into crescents; where it catches up with the next the
 * two become one. No crest ends or forks of itself: there the ground would be creased. The wind
 * blows toward +x.
 *
 * The square repeats without a seam: every edge meets the opposite one. The same seed lays the
 * same dunes.
 */

/** One size of swell. */
export type Swell = {
	/** Metres from crest to crest, about, and from hollow to the highest crests. */
	length: number;
	high: number;
	/** How much lower the lowest parts are than the highest, 0 to 1. */
	uneven: number;
	/** How far, in lengths, the low parts run ahead. */
	horns: number;
	/** How far, in lengths, the crests wander up and down the wind. */
	wander: number;
};

export type DuneKind = {
	/** Metres a side of the square, and cells a side. */
	size: number;
	cells: number;
	/** The swells that lie over one another. */
	swells: readonly Swell[];
	/** How far a crest leans downwind, in lengths. */
	lean: number;
};

/** Dunes laid: `cells` a side, heights in metres. */
export type Dunes = { cells: number; metres: number; height: Float32Array };

/** The steepest that sand lies. */
const REPOSE = Math.tan((32.5 * Math.PI) / 180);
/** The steepest that sand rises to the wind: steeper, and it is banked up in front. */
const RISE = 0.3;
/** Cells from crest to crest that the swells' shapes are drawn at, at least. */
const FINE = 10;
/** How a coarse surface is read for a finer grid: a smooth curve through four cells. */
const BETWEEN = [-0.0703125, 0.8671875, 0.2265625, -0.0234375] as const;

/** `coarser`: laid on a grid so many times coarser, sooner. */
export function grow(kind: DuneKind, seed: number, coarser = 1): Dunes {
	const n = kind.cells / coarser;
	const cell = kind.size / n;
	let state = seed >>> 0 || 1;
	const random = () => {
		state = (Math.imul(state ^ (state >>> 15), 0x2c1b3c6d) + 0x6d2b79f5) >>> 0;
		return state / 4294967296;
	};
	const swells = kind.swells.map(({ length, high, uneven, horns, wander }) => {
		let m = 32;
		while ((length / kind.size) * m < FINE) m *= 2;
		const wave = (length / kind.size) * m;
		const loud = patches(m, wave * 1.3, random);
		const far = patches(m, wave * 2.6, random);
		const near = patches(m, wave * 1.2, random);
		const drawn = (field: Float32Array) => {
			let out = field;
			for (let size = m; size < n; size *= 2) out = finer(out, size);
			return out;
		};
		return {
			waves: Math.max(1, Math.round(kind.size / length)),
			lean: kind.lean * length,
			high: drawn(loud.map((v) => high * (1 - uneven + uneven * v))),
			ahead: drawn(
				loud.map(
					(v, k) =>
						length *
						(horns * (1 - v) + wander * (0.8 * far[k]! + 0.2 * near[k]!)),
				),
			),
		};
	});
	const h = laid(swells, n, cell);
	bank(h, n, cell);
	slide(h, n, cell);
	soften(h, n);
	round(h, n, cell);
	return { cells: n, metres: cell, height: h };
}

/** Soft patches about `wide` cells across, 0 to 1. */
function patches(n: number, wide: number, random: () => number) {
	const a = Float32Array.from({ length: n * n }, random);
	const b = new Float32Array(n * n);
	const work = new Float32Array(n * n);
	const r = Math.max(1, Math.round(wide / 3));
	for (let pass = 0; pass < 2; pass++) {
		blurred(a, b, work, n, r);
		blurred(b, a, work, n, r);
	}
	const sorted = a.toSorted();
	const low = sorted[Math.floor(sorted.length * 0.04)]!;
	const high = sorted[Math.floor(sorted.length * 0.96)]!;
	return a.map(
		(v) => 0.5 + 0.5 * Math.tanh((2.4 * (v - low)) / (high - low) - 1.2),
	);
}

/** The mean over `r` cells to both sides across the wind. */
export function along(
	from: Float32Array,
	to: Float32Array,
	n: number,
	r: number,
) {
	for (let i = 0; i < n; i++) {
		let sum = 0;
		for (let j = -r; j <= r; j++) sum += from[((j + n) % n) * n + i]!;
		for (let j = 0; j < n; j++) {
			to[j * n + i] = sum / (2 * r + 1);
			sum +=
				from[((j + r + 1) % n) * n + i]! - from[((j - r + n) % n) * n + i]!;
		}
	}
}

/** The surface taken over by a grid twice as fine. */
function finer(h: Float32Array, n: number) {
	const m = n * 2;
	const rows = new Float32Array(m * n);
	const out = new Float32Array(m * m);
	for (let j = 0; j < n; j++)
		for (let i = 0; i < n; i++) {
			let a = 0;
			let b = 0;
			for (let k = 0; k < 4; k++) {
				a += BETWEEN[k]! * h[j * n + ((i + 1 - k + n) % n)]!;
				b += BETWEEN[k]! * h[j * n + ((i - 1 + k + n) % n)]!;
			}
			rows[j * m + 2 * i] = a;
			rows[j * m + 2 * i + 1] = b;
		}
	for (let j = 0; j < n; j++)
		for (let i = 0; i < m; i++) {
			let a = 0;
			let b = 0;
			for (let k = 0; k < 4; k++) {
				a += BETWEEN[k]! * rows[((j + 1 - k + n) % n) * m + i]!;
				b += BETWEEN[k]! * rows[((j - 1 + k + n) % n) * m + i]!;
			}
			out[2 * j * m + i] = a;
			out[(2 * j + 1) * m + i] = b;
		}
	return out;
}

/** One size of swell drawn: crests to the square, metres each leans, and in every cell its height and way ahead. */
type Laid = {
	waves: number;
	lean: number;
	high: Float32Array;
	ahead: Float32Array;
};
/** Points followed from one cell to the next, along the wind and across it: a crest lies between cells. */
const BETWEEN_CELLS = 4;
/**
 * The swells as sand. Each rises to a sharp crest, moved downwind by its lean and by its own way
 * ahead; the higher counts where one comes over another, and from a brink the sand falls away as
 * steeply as it lies.
 *
 * Millions of points are followed: what is the same in every line is worked out once, and cells
 * past an edge are found by the bits of their number (`n` is a power of two), not by a division.
 */
function laid(swells: readonly Laid[], n: number, cell: number) {
	const out = new Float32Array(n * n).fill(-Infinity);
	const fall = REPOSE * cell;
	const last = n - 1;
	const points = n * BETWEEN_CELLS;
	const h = new Float32Array(points + 1);
	const x = new Float64Array(points + 1);
	const shapes = swells.map(({ waves }) => {
		// 1 at the crest, falling evenly to either side, and 0 in the hollow.
		const up = Float64Array.from({ length: points + 1 }, (_, i) => {
			const along = ((i / points) * waves) % 1;
			return 1 - Math.abs(2 * along - 1);
		});
		return { up, tall: up.map((v) => v ** 1.35) };
	});
	for (let line = 0; line < points; line++) {
		const j = Math.floor(line / BETWEEN_CELLS);
		const w = line / BETWEEN_CELLS - j;
		const row = j * n;
		const below = ((j + 1) & last) * n;
		h.fill(0);
		for (let i = 0; i <= points; i++) x[i] = i / BETWEEN_CELLS;
		for (let s = 0; s < swells.length; s++) {
			const { lean, high, ahead } = swells[s]!;
			const { up, tall } = shapes[s]!;
			for (let i = 0; i <= points; i++) {
				const c = Math.floor(i / BETWEEN_CELLS);
				const v = i / BETWEEN_CELLS - c;
				const here = c & last;
				const next = (c + 1) & last;
				const rises =
					(high[row + here]! * (1 - v) + high[row + next]! * v) * (1 - w) +
					(high[below + here]! * (1 - v) + high[below + next]! * v) * w;
				const runs =
					(ahead[row + here]! * (1 - v) + ahead[row + next]! * v) * (1 - w) +
					(ahead[below + here]! * (1 - v) + ahead[below + next]! * v) * w;
				h[i]! += rises * tall[i]!;
				x[i]! += (lean * up[i]! + runs) / cell;
			}
		}
		for (let i = 0; i < points; i++) {
			const x0 = x[i]!;
			const h0 = h[i]!;
			const wide = x[i + 1]! - x0;
			const drop = h0 - h[i + 1]!;
			if (w === 0 && wide > 0)
				for (let to = Math.ceil(x0); to <= x0 + wide; to++) {
					const k = row + (to & last);
					const y = h0 - (drop * (to - x0)) / wide;
					if (y > out[k]!) out[k] = y;
				}
			if (drop <= fall * wide) continue;
			// A brink: the cells round it, each as far below it as the sand falls on the way there.
			const from = Math.floor(x0) - 1;
			for (let b = -1; b <= 2; b++) {
				const at = ((j + b) & last) * n;
				const down = b - w;
				for (let a = 0; a < 4; a++) {
					const k = at + ((from + a) & last);
					const over = from + a - x0;
					const y = h0 - Math.sqrt(over * over + down * down) * fall;
					if (y > out[k]!) out[k] = y;
				}
			}
		}
	}
	return out;
}

/** Sand laid before what rises too steeply to the wind; twice round, as each row meets itself. */
function bank(h: Float32Array, n: number, cell: number) {
	const rise = RISE * cell;
	for (let j = 0; j < n; j++) {
		const row = j * n;
		for (let i = 2 * n - 1; i >= 0; i--) {
			const least = h[row + ((i + 1) % n)]! - rise;
			if (least > h[row + (i % n)]!) h[row + (i % n)] = least;
		}
	}
}

/** The sharp fold at a slip face's foot filled in a little; crests are left as they are. */
function soften(h: Float32Array, n: number) {
	const mean = new Float32Array(n * n);
	const work = new Float32Array(n * n);
	for (let pass = 0; pass < 3; pass++) {
		blurred(h, mean, work, n, 1);
		for (let k = 0; k < n * n; k++) if (mean[k]! > h[k]!) h[k] = mean[k]!;
	}
}

/** Down the wind steeper than this is the lee side of a crest. */
export const LEE = 0.22;
/**
 * Lee sides too narrow for the grid to tell their edges (a cell or two: the lowest dunes, and the
 * ends of others) rounded off, or their crests would have teeth.
 */
function round(h: Float32Array, n: number, cell: number) {
	const lee = new Float32Array(n * n);
	const wide = new Float32Array(n * n);
	const work = new Float32Array(n * n);
	for (let j = 0; j < n; j++)
		for (let i = 0; i < n; i++)
			lee[j * n + i] =
				h[j * n + ((i + n - 1) % n)]! - h[j * n + ((i + 1) % n)]! >
				2 * LEE * cell
					? 1
					: 0;
	// Whole where all the cells round it are lee side too, and the cells about such a one.
	blurred(lee, wide, work, n, 1);
	for (let k = 0; k < n * n; k++) wide[k] = wide[k]! > 0.99 ? 1 : 0;
	blurred(wide, wide, work, n, 3);
	for (let k = 0; k < n * n; k++)
		lee[k] = lee[k]! > 0 && wide[k]! < 0.01 ? 1 : 0;
	blurred(lee, lee, work, n, 2);
	blurred(h, wide, work, n, 2);
	blurred(wide, wide, work, n, 1);
	for (let k = 0; k < n * n; k++)
		h[k]! += (wide[k]! - h[k]!) * Math.min(1, 4 * lee[k]!);
}

/**
 * What is steeper than sand lies is filled up from above, swept by turns from either corner until
 * nothing slides any more: from the cells beside each, those aslant, and those a knight's move off.
 * Written out cell by cell, with no list of steps to go through: it looks at sixteen cells for each
 * of a million, some times over. (`n` is a power of two.)
 */
function slide(h: Float32Array, n: number, cell: number) {
	const last = n - 1;
	const beside = REPOSE * cell;
	const aslant = Math.hypot(1, 1) * beside;
	const knight = Math.hypot(2, 1) * beside;
	for (let pass = 0; pass < 6; pass++) {
		let slid = false;
		for (let jj = 0; jj < n; jj++) {
			const j = pass % 2 ? last - jj : jj;
			const row = j * n;
			const up = ((j - 1) & last) * n;
			const up2 = ((j - 2) & last) * n;
			const down = ((j + 1) & last) * n;
			const down2 = ((j + 2) & last) * n;
			for (let ii = 0; ii < n; ii++) {
				const i = pass % 2 ? last - ii : ii;
				const left = (i - 1) & last;
				const left2 = (i - 2) & last;
				const right = (i + 1) & last;
				const right2 = (i + 2) & last;
				const here = h[row + i]!;
				const least = Math.max(
					Math.max(h[row + left]!, h[row + right]!, h[up + i]!, h[down + i]!) -
						beside,
					Math.max(
						h[up + left]!,
						h[up + right]!,
						h[down + left]!,
						h[down + right]!,
					) - aslant,
					Math.max(
						h[up + left2]!,
						h[up + right2]!,
						h[down + left2]!,
						h[down + right2]!,
						h[up2 + left]!,
						h[up2 + right]!,
						h[down2 + left]!,
						h[down2 + right]!,
					) - knight,
				);
				if (least <= here) continue;
				h[row + i] = least;
				// (Kept as a coarser number, it may be what it was.)
				if (h[row + i] !== here) slid = true;
			}
		}
		if (!slid) return;
	}
}

/** The mean over a square `r` cells to every side, by running sums. */
export function blurred(
	from: Float32Array,
	to: Float32Array,
	work: Float32Array,
	n: number,
	r: number,
) {
	const share = 1 / (2 * r + 1);
	for (let j = 0; j < n; j++) {
		const row = j * n;
		let sum = 0;
		for (let i = -r; i <= r; i++) sum += from[row + ((i + n) % n)]!;
		for (let i = 0; i < n; i++) {
			work[row + i] = sum * share;
			const a = i + r + 1;
			const b = i - r;
			sum +=
				from[row + (a >= n ? a - n : a)]! - from[row + (b < 0 ? b + n : b)]!;
		}
	}
	const sums = new Float64Array(n);
	for (let j = -r; j <= r; j++) {
		const row = ((j + n) % n) * n;
		for (let i = 0; i < n; i++) sums[i]! += work[row + i]!;
	}
	for (let j = 0; j < n; j++) {
		const row = j * n;
		const a = ((j + r + 1) % n) * n;
		const b = ((j - r + n) % n) * n;
		for (let i = 0; i < n; i++) {
			to[row + i] = sums[i]! * share;
			sums[i]! += work[a + i]! - work[b + i]!;
		}
	}
}
