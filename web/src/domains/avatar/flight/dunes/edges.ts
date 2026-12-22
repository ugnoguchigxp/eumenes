import { type Dunes, LEE } from "./sand";

/** One smooth surface over a square of dunes: its height, and its slope along the square's sides. */
export type Face = {
	height: Float32Array;
	across: Float32Array;
	down: Float32Array;
};

/** Steeper than this the sand has slid: a slip face, as is a gentler lee side. (It comes to rest at 0.64.) */
const SLIDES = 0.5;
/** Cells round a crest that each side is carried on over, and that it is read from. */
const REACH = 5;
/** Cells from the other side within which a cell tells little of its own. */
const TORN = 1;
/** The mean round a cell this much of a cell off it: the ground bends there, and is no even slope. */
const BENT = 0.05;
/** The share of cells round about, near ones counting for more, that tell for sure how a side goes on. */
const SURE = 0.02;
const OPEN = 1;
const SLIP = 2;

/**
 * The dunes as two surfaces, the open sand and the slip faces, the lower of which is the ground.
 * On a grid a crest is as blunt as a cell is wide, and one aslant to it has steps. Here each side
 * is carried on past the crest as straight as it came, from cells clear of it, so the two cross
 * there and the crest is a line between the cells, as sharp as in the desert. Elsewhere the two
 * are the same.
 */
export function facesOf({ cells: n, metres, height: h }: Dunes): {
	open: Face;
	slip: Face;
	/** 1 by a crest, 0 where the two sides are the same. */
	both: Float32Array;
} {
	const across = new Float32Array(n * n);
	const down = new Float32Array(n * n);
	const side = new Uint8Array(n * n);
	for (let j = 0; j < n; j++) {
		const above = ((j + n - 1) % n) * n;
		const below = ((j + 1) % n) * n;
		for (let i = 0; i < n; i++) {
			const k = j * n + i;
			const x =
				(h[j * n + ((i + 1) % n)]! - h[j * n + ((i + n - 1) % n)]!) /
				(2 * metres);
			const z = (h[below + i]! - h[above + i]!) / (2 * metres);
			across[k] = x;
			down[k] = z;
			side[k] = x < -LEE || Math.hypot(x, z) > SLIDES ? SLIP : OPEN;
		}
	}
	/** How far a cell's own slope can be told from: 0 beside the other side, 1 clear of it. */
	const clear = new Float32Array(n * n).fill(1);
	const foot = new Uint8Array(n * n);
	/** Cells within reach of a crest. */
	const near = new Uint8Array(n * n);
	const round = (
		k: number,
		r: number,
		each: (at: number, far: number) => void,
	) => {
		const i = k % n;
		const j = (k - i) / n;
		for (let b = -r; b <= r; b++) {
			const row = ((j + b + n) % n) * n;
			for (let a = -r; a <= r; a++)
				each(row + ((i + a + n) % n), Math.max(Math.abs(a), Math.abs(b)));
		}
	};
	for (let k = 0; k < n * n; k++) {
		let far = TORN + 1;
		round(k, TORN, (at, d) => {
			if (side[at] !== side[k] && d < far) far = d;
		});
		if (far > TORN) continue;
		clear[k] = far === 1 ? 0 : 0.03;
		if (far > 1) continue;
		// At a foot the ground lies below the land round it: that stays the soft bend it is.
		let sum = 0;
		round(k, 1, (at) => {
			sum += h[at]!;
		});
		const bend = sum / 9 - h[k]!;
		if (bend > BENT * metres) foot[k] = 1;
		if (bend > -BENT * metres) continue;
		round(k, REACH, (at) => {
			near[at] = 1;
		});
	}
	/**
	 * The side `kind` carried on to a cell from the clear cells of it round about: the slip face
	 * from below, the open sand from up the slip face, so neither runs on past a foot or is taken
	 * from the next dune.
	 */
	const carried = (kind: number, k: number) => {
		const i = k % n;
		const j = (k - i) / n;
		let share = 0;
		let height = 0;
		let x = 0;
		let z = 0;
		for (let b = -REACH; b <= REACH; b++) {
			const row = ((j + b + n) % n) * n;
			for (let a = -REACH; a <= REACH; a++) {
				const at = row + ((i + a + n) % n);
				if (side[at] !== kind || !clear[at]) continue;
				const rise =
					kind === SLIP
						? -(a * across[at]! + b * down[at]!)
						: side[k] === SLIP
							? a * across[k]! + b * down[k]!
							: -a;
				if (rise < 0) continue;
				const w = clear[at]! / (a * a + b * b + 1) ** 2;
				share += w;
				x += w * across[at]!;
				z += w * down[at]!;
				height += w * (h[at]! - (a * across[at]! + b * down[at]!) * metres);
			}
		}
		if (share === 0) return undefined;
		const over = height / share - h[k]!;
		// Little of the side about, and it goes over into the ground; as it does where it would lie
		// lower than the ground, by a crest lower than the ground's steps are high.
		const sure =
			Math.min(1, share / SURE) *
			Math.min(1, Math.max(0, (clear[k] === 1 ? 1 : 3) + (over / metres) * 4));
		return {
			sure,
			height: h[k]! + sure * over,
			x: across[k]! + sure * (x / share - across[k]!),
			z: down[k]! + sure * (z / share - down[k]!),
		};
	};
	const both = Float32Array.from(near);
	const [open, slip] = [OPEN, SLIP].map((kind): Face => {
		const face = {
			height: h.slice(),
			across: across.slice(),
			down: down.slice(),
		};
		for (let k = 0; k < n * n; k++) {
			if (!near[k] || (side[k] === kind && clear[k] === 1)) continue;
			const on = foot[k] ? undefined : carried(kind, k);
			if (side[k] !== kind || foot[k]) both[k] = on?.sure ?? 0;
			if (!on) continue;
			face.height[k] = on.height;
			face.across[k] = on.x;
			face.down[k] = on.z;
		}
		return face;
	}) as [Face, Face];
	return { open, slip, both };
}
