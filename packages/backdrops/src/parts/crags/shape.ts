import { hash2, noise2 } from "../value-noise";
import {
	add,
	across,
	clamp,
	cross,
	mix,
	scale,
	smooth,
	sub,
	unit,
	type V,
} from "../vector";

/**
 * Bare rock too big to lie about as single rocks (../rocks): walls, stacks in the sea, arches, columns.
 * A face is parted by joints into blocks, each pushed out by a chance of its own, and those again into
 * smaller ones. Places are in metres, counted from wherever the caller likes.
 */
export type Crag = {
	position: number[];
	normal: number[];
	/** Height for its beds, shade, a chance, and how far it lies open (0 in a crack), as ../rocks/glsl.ts wants them. */
	rock: number[];
	index: number[];
};
export const crag = (): Crag => ({
	position: [],
	normal: [],
	rock: [],
	index: [],
});

/** How a face is broken. */
export type Breaks = {
	/** Metres along and up from one joint to the next, and how far a block stands out. */
	block: readonly [number, number];
	push: number;
	/** Metres from one corner of the mesh to the next. */
	step: number;
	seed: number;
};
export type Foot = {
	x: number;
	z: number;
	low: number;
	high: number;
	/** How far it lies from `x` and `z` at even steps from `low` to `high`; without it the wall leans on the whole. */
	back?: readonly (readonly [x: number, z: number])[];
	/** How much of the wall's `push` its blocks stand out there: all of it with 1, and without. */
	rough?: number;
};

/** The nearest block: points of a grid, each moved by chance; how far it is to the joint with the next one. */
function cell(u: number, v: number, seed: number) {
	const iu = Math.floor(u);
	const iv = Math.floor(v);
	let [best, next, bu, bv, du, dv] = [9, 9, 0, 0, 0, 0];
	for (let a = -1; a <= 1; a++)
		for (let b = -1; b <= 1; b++) {
			const [cu, cv] = [iu + a, iv + b];
			const pu = u - (cu + 0.15 + 0.7 * hash2(cu, cv, seed));
			const pv = v - (cv + 0.15 + 0.7 * hash2(cu, cv, seed + 1));
			// Measured square, so that joints run straight.
			const d = Math.max(
				Math.abs(pu) * 1.05 + 0.18 * Math.abs(pv),
				Math.abs(pv) * 1.05 + 0.12 * Math.abs(pu),
			);
			if (d < best) {
				next = best;
				[best, bu, bv, du, dv] = [d, cu, cv, pu, pv];
			} else if (d < next) next = d;
		}
	return { bu, bv, edge: next - best, du, dv };
}

/** How far a face stands out `l` metres along it and `h` up, and how open it lies there. */
function broken(l: number, h: number, { block, push, seed }: Breaks) {
	const w = 0.35 * (noise2(l / 5, h / 5, seed + 7) - 0.5) * block[0];
	const big = cell(
		(l + w + 0.22 * h) / block[0],
		(h - 0.1 * l) / block[1],
		seed,
	);
	const small = cell(
		(l + 0.1 * h) / (block[0] * 0.36),
		(h - 0.05 * l) / (block[1] * 0.4),
		seed + 11,
	);
	const chance = (use: number) => hash2(big.bu, big.bv, seed + use);
	const tiny = hash2(small.bu, small.bv, seed + 5);
	const crack = 1 - smooth(0, 0.16, big.edge);
	const split = 1 - smooth(0, 0.13, small.edge);
	const out =
		chance(3) +
		0.45 * (chance(9) - 0.5) * big.du -
		0.5 * (chance(10) - 0.35) * big.dv +
		0.26 * (tiny - 0.5) +
		0.12 * (tiny - 0.5) * small.dv -
		0.42 * crack -
		0.13 * split +
		0.9 * (noise2(l / 14, h / 11, seed + 8) - 0.5) +
		0.2 * (noise2(l / 1.7, h / 0.9, seed + 22) - 0.5);
	return {
		out:
			push * out +
			0.09 * Math.min(2, push) * (noise2(l / 0.55, h / 0.4, seed + 21) - 0.5),
		open: 1 - 0.55 * crack - 0.25 * split,
		tiny,
	};
}

/** Adds a grid of corners, `rows` to a column, with their normals; `round`: the last column meets the first. */
function* addGrid(
	out: Crag,
	grid: readonly V[],
	open: readonly number[],
	rows: number,
	seed: number,
	flip: boolean,
	round = false,
): Generator<void> {
	const columns = grid.length / rows;
	const first = out.position.length / 3;
	const at = (i: number, j: number) => {
		const c = round
			? (i + columns - 1) % (columns - 1)
			: Math.min(columns - 1, Math.max(0, i));
		return grid[c * rows + Math.min(rows - 1, Math.max(0, j))]!;
	};
	let since = 0;
	for (let i = 0; i < columns; i++) {
		if ((since += rows) > 700) {
			since = 0;
			yield;
		}
		for (let j = 0; j < rows; j++) {
			const p = grid[i * rows + j]!;
			const n = unit(
				cross(sub(at(i, j + 1), at(i, j - 1)), sub(at(i + 1, j), at(i - 1, j))),
			);
			out.position.push(...p);
			out.normal.push(...(flip ? scale(n, -1) : n));
			out.rock.push(p[1], 1, seed, open[i * rows + j]!);
			if (i + 1 >= columns || j + 1 >= rows) continue;
			const k = first + i * rows + j;
			out.index.push(
				...(flip
					? [k, k + rows, k + 1, k + 1, k + rows, k + rows + 1]
					: [k, k + 1, k + rows, k + 1, k + rows + 1, k + rows]),
			);
		}
	}
}

/** Does all of what is done bit by bit. */
export function whole(steps: Generator<void>) {
	while (!steps.next().done);
}

/**
 * A wall along `feet`, from `low` to `high` at each, that faces the left of one who goes along it (with
 * `flip` the right). It leans back by `lean` for each metre up, or as its feet have it, and at the top runs in
 * under the ground.
 * Made bit by bit: a long one takes longer than one picture has time for.
 */
export function* wall(
	out: Crag,
	feet: readonly Foot[],
	breaks: Breaks & { lean: number },
	flip = false,
): Generator<void> {
	const { push, step, lean, seed } = breaks;
	const lengths = [0];
	feet.forEach((f, i) => {
		if (i)
			lengths.push(
				lengths[i - 1]! +
					Math.hypot(f.x - feet[i - 1]!.x, f.z - feet[i - 1]!.z),
			);
	});
	const total = lengths.at(-1)!;
	const columns = Math.max(2, Math.round(total / step));
	const tallest = Math.max(...feet.map((f) => f.high - f.low));
	const rows = Math.max(2, Math.round((tallest * 1.12) / step));
	const lies = ({ back }: Foot, t: number, axis: 0 | 1) => {
		if (!back) return 0;
		const k = clamp(t, 0, 1) * (back.length - 1);
		const i = Math.min(back.length - 2, Math.floor(k));
		return mix(back[i]![axis], back[i + 1]![axis], k - i);
	};
	const point = (l: number) => {
		let i = 0;
		while (i + 2 < feet.length && lengths[i + 1]! < l) i++;
		const t = (l - lengths[i]!) / (lengths[i + 1]! - lengths[i]! || 1);
		const [a, b] = [feet[i]!, feet[i + 1]!];
		return {
			x: mix(a.x, b.x, t),
			z: mix(a.z, b.z, t),
			low: mix(a.low, b.low, t),
			high: mix(a.high, b.high, t),
			rough: mix(a.rough ?? 1, b.rough ?? 1, t),
			/** Where it lies from there, at a share of its height. */
			back: (share: number, axis: 0 | 1) =>
				mix(lies(a, share, axis), lies(b, share, axis), t),
		};
	};
	const grid: V[] = [];
	const open: number[] = [];
	const side = flip ? -1 : 1;
	for (let i = 0; i <= columns; i++) {
		const l = (total * i) / columns;
		const p = point(l);
		const a = point(Math.max(0, l - 1.2));
		const b = point(Math.min(total, l + 1.2));
		const long = Math.hypot(b.x - a.x, b.z - a.z) || 1;
		const nx = ((b.z - a.z) / long) * side;
		const nz = (-(b.x - a.x) / long) * side;
		for (let j = 0; j <= rows; j++) {
			const t = j / rows;
			const h = mix(p.low, p.high, Math.min(1, t * 1.1));
			const face = broken(l, h, breaks);
			const over = smooth(0.86, 1, t);
			const d =
				face.out * p.rough - lean * (h - p.low) - over * (1.5 + push * 0.6);
			const share = (h - p.low) / (p.high - p.low || 1);
			grid.push([
				p.x + p.back(share, 0) + nx * d,
				h - over * 0.55 + 0.12 * (face.tiny - 0.5) * (1 - over),
				p.z + p.back(share, 1) + nz * d,
			]);
			open.push(face.open);
		}
		if (i % 6 === 5) yield;
	}
	yield* addGrid(out, grid, open, rows + 1, seed, flip);
}

/** A rock that stands alone, `wide` metres to its side and `high` over `low`: longer one way by `stretch`, that way turned by `turn`. */
export function* stack(
	out: Crag,
	asked: {
		x: number;
		z: number;
		low: number;
		high: number;
		wide: number;
		stretch?: number;
		turn?: number;
	},
	breaks: Breaks,
): Generator<void> {
	const { x, z, low, high, wide, stretch = 1, turn = 0 } = asked;
	const { step, push, seed } = breaks;
	const around = 2 * Math.PI * wide * Math.sqrt((1 + stretch * stretch) / 2);
	const columns = Math.max(12, Math.round(around / step));
	const up = Math.max(4, Math.round((high * 1.1 + wide * 0.6) / step));
	const grid: V[] = [];
	const open: number[] = [];
	const [c, s] = [Math.cos(turn), Math.sin(turn)];
	for (let i = 0; i <= columns; i++) {
		const a = ((i % columns) / columns) * Math.PI * 2;
		const [ca, sa] = [Math.cos(a), Math.sin(a)];
		const swell = 0.82 + 0.36 * noise2(ca * 1.6 + 5, sa * 1.6 + 5, seed);
		const top = high * (0.8 + 0.3 * noise2(ca + 9, sa + 9, seed + 1));
		for (let j = 0; j <= up; j++) {
			const t = j / up;
			// Up its side, and then in over its head.
			const side = Math.min(1, t / 0.8);
			const head = Math.max(0, (t - 0.8) / 0.2);
			const h = low + top * side + 0.1 * wide * Math.sin(head * 1.4);
			// (Along it both ways round, so that the ends meet.)
			const along = (around / 4) * ca + (around / 4) * 1.7 * sa;
			const face = broken(along, h, breaks);
			const r =
				(wide * swell * (1 - 0.3 * side) + face.out * (1 - 0.7 * head)) *
				(1 - head ** 1.5);
			const [px, pz] = [ca * r * stretch, sa * r];
			grid.push([
				x + px * c - pz * s,
				h + 0.3 * push * (face.tiny - 0.5) * head,
				z + px * s + pz * c,
			]);
			open.push(face.open);
		}
		if (i % 12 === 11) yield;
	}
	yield* addGrid(out, grid, open, up + 1, seed, false, true);
}

/** Rock all round a line through `line` (each place, and its radius): an arch, or a fallen pillar. */
export function* limb(
	out: Crag,
	line: readonly (readonly [V, number])[],
	breaks: Breaks,
): Generator<void> {
	const { step, seed } = breaks;
	const most = Math.max(...line.map(([, r]) => r));
	const around = Math.max(10, Math.round((2 * Math.PI * most) / step));
	const lengths = [0];
	line.forEach(([p], i) => {
		if (i)
			lengths.push(lengths[i - 1]! + Math.hypot(...sub(p, line[i - 1]![0])));
	});
	const total = lengths.at(-1)!;
	const along = Math.max(4, Math.round(total / step));
	const at = (l: number) => {
		let i = 0;
		while (i + 2 < line.length && lengths[i + 1]! < l) i++;
		const t = (l - lengths[i]!) / (lengths[i + 1]! - lengths[i]! || 1);
		const [[a, ra], [b, rb]] = [line[i]!, line[i + 1]!];
		return { p: add(scale(a, 1 - t), b, t), r: mix(ra, rb, smooth(0, 1, t)) };
	};
	const grid: V[] = [];
	const open: number[] = [];
	const steady = across(unit(sub(at(total).p, at(0).p)))[0];
	for (let j = 0; j <= around; j++) {
		const a = ((j % around) / around) * Math.PI * 2;
		for (let i = 0; i <= along; i++) {
			const l = (total * i) / along;
			const { p, r } = at(l);
			const d = unit(
				sub(at(Math.min(total, l + 0.3)).p, at(Math.max(0, l - 0.3)).p),
			);
			const right = unit(cross(d, steady));
			const up = cross(right, d);
			const face = broken(
				l,
				Math.cos(a) * r * 1.6 + Math.sin(a) * r * 2.3,
				breaks,
			);
			const own = r + face.out;
			grid.push(add(add(p, right, Math.cos(a) * own), up, Math.sin(a) * own));
			open.push(face.open);
		}
		if (j % 6 === 5) yield;
	}
	yield* addGrid(out, grid, open, along + 1, seed, true, true);
}

/**
 * Six-sided columns side by side along `feet`, `deep` rows of them, each `wide` across and broken off at a
 * height of its own; they face as a wall's do.
 */
export function columns(
	out: Crag,
	feet: readonly Foot[],
	{ wide, deep, seed }: { wide: number; deep: number; seed: number },
	flip = false,
) {
	const side = flip ? -1 : 1;
	let l = 0;
	let k = 0;
	for (let i = 0; i + 1 < feet.length; i++) {
		const [a, b] = [feet[i]!, feet[i + 1]!];
		const long = Math.hypot(b.x - a.x, b.z - a.z);
		const [dx, dz] = [(b.x - a.x) / long, (b.z - a.z) / long];
		for (; l < long; l += wide * 0.87, k++)
			for (let row = 0; row < deep; row++) {
				const t = l / long;
				const chance = (use: number) => hash2(k, row, seed + use);
				const back = (row + (k % 2) * 0.5) * wide * 0.75;
				const x = mix(a.x, b.x, t) - dz * side * back;
				const z = mix(a.z, b.z, t) + dx * side * back;
				const low = mix(a.low, b.low, t);
				const high =
					mix(
						low,
						mix(a.high, b.high, t),
						(0.5 + 0.5 * ((row + 0.6) / deep)) ** 0.8,
					) -
					1.1 * chance(1);
				const shade = 0.84 + 0.3 * chance(2);
				column(
					out,
					[x, low, z],
					high,
					wide * 0.505,
					Math.atan2(dz, dx),
					shade,
					seed + (k % 90),
				);
			}
		l -= long;
	}
}

/** One six-sided column from `foot` up to `high`, parted across here and there. */
function column(
	out: Crag,
	foot: V,
	high: number,
	r: number,
	turn: number,
	shade: number,
	seed: number,
) {
	const corner = (k: number, y: number, own = r): V => {
		const a = turn + Math.PI / 6 + (k * Math.PI) / 3;
		return [foot[0] + Math.cos(a) * own, y, foot[2] + Math.sin(a) * own];
	};
	const put = (p: V, n: V, open: number) => {
		out.position.push(...p);
		out.normal.push(...n);
		out.rock.push(p[1], shade, seed, open);
		return out.position.length / 3 - 1;
	};
	const tilt = 0.12 * (hash2(seed, 3, 5) - 0.5);
	const top = (k: number) => high + tilt * Math.cos((k * Math.PI) / 3) * r * 2;
	for (let k = 0; k < 6; k++) {
		const a = turn + Math.PI / 3 + (k * Math.PI) / 3;
		const n: V = [Math.cos(a), 0, Math.sin(a)];
		// (Its edges are worn: darker down the joint, and turned a little to the next face.)
		const at = [0, 0.12, 0.88, 1].map((t) => {
			const [p, q] = [corner(k, 0), corner(k + 1, 0)];
			const y = mix(top(k), top(k + 1), t);
			const edge = t === 0 ? -0.5 : t === 1 ? 0.5 : 0;
			const own: V = unit(add(n, [-Math.sin(a), 0, Math.cos(a)], edge));
			const [x, z] = [mix(p[0], q[0], t), mix(p[2], q[2], t)];
			const open = edge ? 0.35 : 1;
			return [put([x, foot[1], z], own, open), put([x, y, z], own, open)];
		});
		for (let i = 0; i < 3; i++) {
			const [[p, q], [u, v]] = [at[i]!, at[i + 1]!] as [number[], number[]];
			out.index.push(p!, q!, u!, u!, q!, v!);
		}
	}
	const middle = put([foot[0], high + 0.02, foot[2]], [0, 1, 0], 1);
	const rim = Array.from({ length: 6 }, (_, k) =>
		put(corner(k, top(k)), [0, 1, 0], 0.8),
	);
	rim.forEach((v, k) => out.index.push(middle, rim[(k + 1) % 6]!, v));
}
