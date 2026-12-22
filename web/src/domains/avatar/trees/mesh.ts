import { createRandom } from "../backdrop-gl";
import type { Habit, Skeleton } from "./grow";
import {
	across,
	add,
	anyway,
	clamp,
	cross,
	dot,
	leaning,
	length,
	mix,
	scale,
	sub,
	unit,
	type V,
} from "../vector";

/** How a kind bears its foliage: leafy twigs ("sprays"), each a picture (sprays.ts) growing out of a branch. */
export type Foliage = {
	/** A spray's length and width, in metres. */
	long: number;
	wide: number;
	/** Branches thinner than this many twigs' radius bear sprays; how many at a node, besides one at each end. */
	within: number;
	per: number;
	/** Away from the branch, in degrees; how far a spray hangs down or (less than 0) lifts; how level it lies, 0 to 1. */
	angle: number;
	hang: number;
	level: number;
	/** How far it droops along its own length. */
	droop: number;
	/** Short bare spurs along the branches at each node, seen only close by (cherry, ginkgo, larch). */
	spurs?: number;
	/** Two pictures across each other: foliage all round its twig, as full from any side. */
	crossed?: boolean;
};

/** What decides when a spray turns and drops its leaves among the others of its tree. */
export type Falling = {
	/** 1: the leaves in the light go first (beech, oak, maple); −1: the shaded ones inside do (birch) (Koike 1990). */
	outer: number;
	/** The top of the crown before its foot (wind), and the share left to chance. */
	top: number;
	chance: number;
};

export type Build = {
	position: Float32Array;
	normal: Float32Array;
	uv: Float32Array;
	/**
	 * Bark: 0, a number for the limb, light, way along (metres, or nodes for a culm).
	 * Sprays: 1, when its leaves go (0 first, 1 last), light, a number for the spray.
	 */
	part: Float32Array;
	/** Bark: from the axis out to the surface, and 0. Sprays: where it grows from, and its rank: the last ones thin out first with distance. */
	stem: Float32Array;
	index: Uint32Array;
};

export type TreeModel = {
	/** For within a few steps, near by, and further off. */
	close: Build;
	full: Build;
	light: Build;
	half: number;
	height: number;
	/** What it was grown and built from, for tests. */
	nodes: number;
	sprays: number;
	exponent: number;
};

/** Of the sprays, those that the light model keeps, each made larger to cover as much. */
export const KEPT = 0.36;
export const GROWN = 1.48;

type Spray = {
	at: V;
	dir: V;
	face: V;
	size: number;
	light: number;
	due: number;
	rank: number;
	seed: number;
	out: V;
};

/** Halves, quarters, eighths…: any first part of the row is spread evenly over the whole. */
function spread(i: number) {
	let r = 0;
	let f = 0.5;
	for (let n = i + 1; n; n >>= 1, f /= 2) if (n & 1) r += f;
	return r;
}

/** The shade under the sprays: each darkens the space below it, less further down (Pałubicki's shadow propagation). */
function shadeOf(places: readonly V[], cell: number) {
	const dark = new Map<number, number>();
	const key = (i: number, j: number, k: number) =>
		(i + 64) * 65536 + (j + 64) * 256 + (k + 64);
	const DEEP = 6;
	for (const p of places) {
		const i = Math.floor(p[0] / cell);
		const j = Math.floor(p[1] / cell);
		const k = Math.floor(p[2] / cell);
		for (let q = 0; q <= DEEP; q++) {
			const amount = 0.62 ** q;
			for (let a = -q; a <= q; a++)
				for (let b = -q; b <= q; b++) {
					const at = key(i + a, j - q, k + b);
					dark.set(at, (dark.get(at) ?? 0) + amount);
				}
		}
	}
	return (p: V, own = 0) =>
		Math.exp(
			-0.085 *
				Math.max(
					0,
					(dark.get(
						key(
							Math.floor(p[0] / cell),
							Math.floor(p[1] / cell),
							Math.floor(p[2] / cell),
						),
					) ?? 0) - own,
				),
		);
}

/** Where the sprays grow on the skeleton, and in what light. */
function leafed(
	tree: Skeleton,
	habit: Habit,
	foliage: Foliage,
	falling: Falling,
	random: () => number,
) {
	const { at, parent, next, order, radius, count } = tree;
	const sprays: Spray[] = [];
	const thin = habit.tip * foliage.within;
	const foot = habit.crown.base * habit.height;
	const put = (node: number, dir: V, bend: V) => {
		let way = add(dir, [0, -1, 0], foliage.hang * (0.6 + 0.8 * random()));
		way = unit(add(way, anyway(random), 0.18));
		// The face: level where the kind lays its sprays flat, any way round the twig otherwise.
		const flat = cross(way, cross([0, 1, 0], way));
		const any = cross(way, unit(add(anyway(random), bend, 0.3)));
		const face = unit(
			add(scale(any, 1 - foliage.level), flat, foliage.level + 0.001),
		);
		sprays.push({
			at: at[node]!,
			dir: way,
			face: face[1] < 0 ? scale(face, -1) : face,
			size: 0.78 + 0.44 * random(),
			light: 1,
			due: 0,
			rank: 0,
			seed: random(),
			out: [0, 1, 0],
		});
	};
	for (let n = 0; n < at.length; n++) {
		if (parent[n]! < 0 || at[n]![1] < foot * 0.98) continue;
		if (radius[n]! > thin && order[n]! < habit.limbs.length) continue;
		if (radius[n]! > thin * 2.2) continue;
		const dir = unit(sub(at[n]!, at[parent[n]!]!));
		const [a, b] = across(dir);
		if (next[n]! < 0) put(n, dir, a);
		const whole = Math.floor(foliage.per);
		const many = whole + (random() < foliage.per - whole ? 1 : 0);
		const flat = foliage.level > 0.6;
		for (let k = 0; k < many; k++) {
			const angle = ((foliage.angle * Math.PI) / 180) * (0.75 + 0.5 * random());
			const right = unit(cross(dir, [0, 1, 0]));
			const way =
				flat && length(cross(dir, [0, 1, 0])) > 0.2
					? leaning(
							dir,
							right,
							[0, 1, 0],
							angle,
							((count[n]! + k) % 2) * Math.PI + (random() - 0.5) * 0.7,
						)
					: leaning(dir, a, b, angle, count[n]! * 2.4 + k * 2.1 + random());
			put(n, way, dir);
		}
	}
	const middles = sprays.map((s) => add(s.at, s.dir, foliage.long * 0.5));
	const cell = Math.max(0.45, foliage.long * 0.6);
	const shade = shadeOf(middles, cell);
	let heart: V = [0, 0, 0];
	for (const p of middles) heart = add(heart, p, 1 / (middles.length || 1));
	let reach = 0.1;
	for (const p of middles) reach = Math.max(reach, length(sub(p, heart)));
	const tall = habit.height - foot;
	sprays.forEach((s, i) => {
		const p = middles[i]!;
		s.light = shade(p, 1);
		s.rank = spread(i);
		const from = sub(p, heart);
		s.out = unit(add(from, [0, reach * 0.25, 0]));
		const outside = clamp(0.6 * s.light + 0.4 * (length(from) / reach));
		const high = clamp((p[1] - foot) / tall);
		// The later, the higher: 0 goes first.
		s.due =
			falling.chance * random() -
			falling.outer * (outside - 0.5) -
			falling.top * (high - 0.5);
	});
	const ranked = (of: (s: Spray) => number) =>
		[...sprays].sort((x, y) => of(x) - of(y));
	// Ranked, so that a share of the leaves fallen is that share of the sprays, whatever the rule.
	ranked((s) => s.due).forEach((s, k) => {
		s.due = (k + 0.5) / sprays.length;
	});
	// A dense spire is as well modelled by its light as an airy crown.
	ranked((s) => s.light).forEach((s, k) => {
		s.light = mix(s.light, (k + 0.5) / sprays.length, 0.55);
	});
	return { sprays, shade };
}

function writer() {
	const position: number[] = [];
	const normal: number[] = [];
	const uv: number[] = [];
	const part: number[] = [];
	const stem: number[] = [];
	const index: number[] = [];
	return {
		get count() {
			return position.length / 3;
		},
		vertex(
			p: V,
			n: V,
			u: number,
			v: number,
			four: readonly [number, number, number, number],
			from: V,
			last: number,
		) {
			position.push(p[0], p[1], p[2]);
			normal.push(n[0], n[1], n[2]);
			uv.push(u, v);
			part.push(...four);
			stem.push(from[0], from[1], from[2], last);
		},
		index,
		build: (): Build => ({
			position: Float32Array.from(position),
			normal: Float32Array.from(normal),
			uv: Float32Array.from(uv),
			part: Float32Array.from(part),
			stem: Float32Array.from(stem),
			index: Uint32Array.from(index),
		}),
	};
}
type Writer = ReturnType<typeof writer>;

type Ring = {
	at: V;
	radius: number;
	along: number;
	light: number;
	flare: number;
};

/** A bent tube through `rings`, without twisting. */
function tube(
	out: Writer,
	rings: readonly Ring[],
	sides: number,
	seed: number,
) {
	if (rings.length < 2) return;
	let a: V | undefined;
	const first = out.count;
	rings.forEach((ring, i) => {
		const before = rings[Math.max(0, i - 1)]!.at;
		const after = rings[Math.min(rings.length - 1, i + 1)]!.at;
		const dir = unit(sub(after, before));
		a = a ? unit(add(a, dir, -dot(a, dir))) : across(dir)[0];
		const b = cross(dir, a);
		for (let k = 0; k < sides; k++) {
			const turn = (k / sides) * Math.PI * 2;
			const way = add(scale(a, Math.cos(turn)), b, Math.sin(turn));
			// Buttresses where the roots leave the trunk.
			const lobe =
				1 + ring.flare * (0.6 + 0.55 * Math.cos(turn * 3 + seed * 9));
			const off = scale(way, ring.radius * lobe);
			out.vertex(
				add(ring.at, off),
				way,
				k / sides,
				ring.along,
				[0, seed, ring.light, ring.along],
				off,
				0,
			);
		}
	});
	for (let i = 0; i + 1 < rings.length; i++)
		for (let k = 0; k < sides; k++) {
			const p = first + i * sides + k;
			const q = first + i * sides + ((k + 1) % sides);
			out.index.push(p, p + sides, q, q, p + sides, q + sides);
		}
}

/** The point a share `t` of the way from `a` to `b`. */
const between = (a: V, b: V, t: number) => add(a, sub(b, a), t);

/** The rings with `parts` steps between each two of them, on a smooth curve through them all. */
function smoothed(rings: readonly Ring[], parts: number) {
	const out: Ring[] = [];
	const ways = rings.map((_, i) =>
		unit(
			sub(
				rings[Math.min(rings.length - 1, i + 1)]!.at,
				rings[Math.max(0, i - 1)]!.at,
			),
		),
	);
	for (let i = 0; i + 1 < rings.length; i++) {
		const a = rings[i]!;
		const b = rings[i + 1]!;
		const long = length(sub(b.at, a.at));
		for (let k = 0; k < parts; k++) {
			const t = k / parts;
			const u = t * t * (3 - 2 * t);
			const bend = add(
				scale(ways[i]!, long * t * (1 - t) ** 2),
				ways[i + 1]!,
				-long * t * t * (1 - t),
			);
			out.push({
				at: add(between(a.at, b.at, u), bend),
				radius: mix(a.radius, b.radius, t),
				along: mix(a.along, b.along, t),
				light: mix(a.light, b.light, t),
				flare: mix(a.flare, b.flare, t),
			});
		}
	}
	out.push(rings.at(-1)!);
	return out;
}

/** How finely the branches are drawn. */
type Fineness = {
	/** Sides to a tube of this radius, and steps to a node on the curve through them. */
	sides: (radius: number) => number;
	steps: (radius: number) => number;
	/** Those thinner than this are left to the sprays' pictures. */
	least: number;
	/** Only every so manieth node. */
	skip: number;
};
const fineness = {
	close: {
		sides: (r) => (r > 0.08 ? 14 : r > 0.03 ? 9 : r > 0.014 ? 6 : 4),
		steps: (r) => (r > 0.03 ? 4 : r > 0.012 ? 3 : 2),
		least: 0,
		skip: 1,
	},
	full: {
		sides: (r) => (r > 0.08 ? 9 : r > 0.03 ? 6 : r > 0.014 ? 4 : 3),
		steps: (r) => (r > 0.045 ? 2 : 1),
		least: 0,
		skip: 1,
	},
} as const satisfies Record<string, Fineness>;

/** The branches: every axis one tube. */
function branches(
	out: Writer,
	tree: Skeleton,
	habit: Habit,
	shade: (p: V) => number,
	{ sides, steps, least, skip }: Fineness,
) {
	const { at, parent, next, radius, along, count, order } = tree;
	const culm = habit.internode.middle !== undefined;
	const foot = Math.max(1, habit.crown.base * habit.height);
	for (let start = 0; start < at.length; start++) {
		const from = parent[start]!;
		if (from >= 0 && next[from] === start) continue;
		if (radius[start]! < least) continue;
		const rings: Ring[] = [];
		const ring = (n: number, wide = 1): Ring => ({
			at: at[n]!,
			radius: radius[n]! * wide,
			along: culm ? count[n]! : along[n]!,
			// Wood is never as deep in the shade as leaves are: light reaches it from every side.
			light: mix(0.4, 1, shade(at[n]!)),
			flare: 0,
		});
		if (from >= 0) {
			// Out of the parent's middle, a little thicker where it joins; where a trunk forks every
			// limb sets out nearly as thick as the trunk.
			const forks = next[from]! >= 0 && order[next[from]!] !== order[from];
			if (forks) {
				// Set in below the fork, so that the limbs part from the trunk without a shoulder.
				const under = parent[from]! >= 0 ? at[parent[from]!]! : at[from]!;
				const wide = radius[from]!;
				const out = (t: number, thick: number): Ring => ({
					...ring(start),
					at:
						t < 0
							? between(at[from]!, under, -t)
							: between(at[from]!, at[start]!, t),
					radius: wide * thick,
					along: along[from]! + t * (along[start]! - along[from]!),
				});
				rings.push(out(-0.75, 0.7), out(0, 0.82), out(0.5, 0.78));
			} else
				rings.push({
					...ring(start),
					at: at[from]!,
					radius: Math.min(radius[start]! * 1.25, radius[from]! * 0.95),
					along: 0,
				});
		} else {
			const root = ring(start);
			const flare = culm ? 0 : 1;
			for (const [y, wide, lobes] of [
				[-0.3, 1.5, 0.3],
				[0.05, 1.28, 0.2],
				[0.28, 1.1, 0.07],
			] as const)
				rings.push({
					...root,
					at: add(root.at, [0, y, 0]),
					radius: root.radius * mix(1, wide, flare),
					along: culm ? 0 : y,
					flare: lobes * flare,
				});
		}
		let last = -1;
		for (
			let n = from >= 0 ? start : next[start]!, i = 1;
			n >= 0 && radius[n]! >= least * 0.6;
			n = next[n]!, i++
		) {
			last = n;
			if (i % skip && next[n]! >= 0 && radius[next[n]!]! >= least * 0.6)
				continue;
			// The bare trunk tapers, though it bears nothing there.
			const taper = order[n] ? 1 : 1 + 0.12 * (1 - clamp(at[n]![1] / foot));
			const onward = ring(n, taper);
			// Where it forks the wood narrows over a stretch, not at once.
			onward.radius = Math.max(
				onward.radius,
				rings.at(-1)!.radius * 0.76 ** skip,
			);
			rings.push(onward);
		}
		if (last >= 0) rings.at(-1)!.radius *= 0.55;
		const widest = Math.max(
			radius[start]!,
			...rings.slice(-2).map((r) => r.radius),
		);
		const parts = steps(widest);
		tube(
			out,
			parts > 1 ? smoothed(rings, parts) : rings,
			sides(widest),
			((start * 0.618) % 1) + 0.001,
		);
	}
}

/** Short spurs standing off the branches, `many` to a node. */
function spurs(
	out: Writer,
	{ at, parent, radius, order }: Skeleton,
	many: number,
	shade: (p: V) => number,
	random: () => number,
) {
	for (let n = 0; n < at.length; n++) {
		const from = parent[n]!;
		// Not on the limbs, nor on the last twigs, whose pictures have their own.
		if (from < 0 || !order[n] || radius[n]! > 0.045 || radius[n]! < 0.009)
			continue;
		const dir = unit(sub(at[n]!, at[from]!));
		const [a, b] = across(dir);
		for (let k = 0; k < many; k++) {
			const foot = between(at[from]!, at[n]!, random());
			const way = leaning(
				dir,
				a,
				b,
				0.7 + 0.6 * random(),
				random() * Math.PI * 2,
			);
			const light = mix(0.4, 1, shade(foot));
			const long = 0.05 + 0.09 * random();
			const ring = (t: number, wide: number): Ring => ({
				at: add(foot, way, long * t + radius[n]! * 0.6),
				radius: wide,
				along: t,
				light,
				flare: 0,
			});
			tube(
				out,
				[ring(0, 0.0065), ring(0.75, 0.0045), ring(1, 0.0058)],
				3,
				random(),
			);
		}
	}
}

/** One spray: a strip of two bent pieces, or a single flat one, growing from its foot. */
function card(
	out: Writer,
	s: Spray,
	foliage: Foliage,
	bent: boolean,
	grown: number,
) {
	const long = foliage.long * s.size * grown;
	const wide = foliage.wide * s.size * grown * 0.5;
	const across = unit(cross(s.dir, s.face));
	const rows = bent ? 2 : 1;
	// Lit as part of the crown first, and by the way it faces second.
	const n = unit(add(add(scale(s.out, 0.62), s.face, 0.42), [0, 0.2, 0]));
	for (const side of foliage.crossed ? [across, s.face] : [across]) {
		const first = out.count;
		let p = s.at;
		let dir = s.dir;
		for (let i = 0; i <= rows; i++) {
			if (i > 0) {
				p = add(p, dir, long / rows);
				dir = unit(add(dir, [0, -1, 0], foliage.droop));
			}
			for (const hand of [-1, 1])
				out.vertex(
					add(p, side, hand * wide),
					unit(add(n, side, hand * 0.22)),
					(hand + 1) / 2,
					i / rows,
					[1, s.due, s.light, s.seed],
					s.at,
					s.rank,
				);
		}
		for (let i = 0; i < rows; i++) {
			const q = first + i * 2;
			out.index.push(q, q + 1, q + 2, q + 2, q + 1, q + 3);
		}
	}
}

/** The tree's surfaces, near by and further off, from its skeleton. */
export function buildTree(
	tree: Skeleton,
	habit: Habit,
	foliage: Foliage,
	falling: Falling,
	seed: number,
): TreeModel {
	const { sprays, shade } = leafed(
		tree,
		habit,
		foliage,
		falling,
		createRandom(seed + 77),
	);
	const beside = writer();
	branches(beside, tree, habit, shade, fineness.close);
	if (foliage.spurs)
		spurs(beside, tree, foliage.spurs, shade, createRandom(seed + 91));
	// Pictures across each other hide that they are flat: no need to bend those.
	for (const s of sprays) card(beside, s, foliage, !foliage.crossed, 1);
	const near = writer();
	branches(near, tree, habit, shade, fineness.full);
	for (const s of sprays) card(near, s, foliage, !foliage.crossed, 1);
	const far = writer();
	branches(far, tree, habit, shade, {
		sides: (r) => (r > 0.07 ? 5 : 3),
		steps: () => 1,
		least: habit.tip * 2.1,
		skip: 2,
	});
	for (const s of sprays)
		if (s.rank < KEPT) card(far, s, foliage, false, GROWN);
	let half = 0;
	let height = 0;
	const full = near.build();
	for (let i = 0; i < full.position.length; i += 3) {
		half = Math.max(
			half,
			Math.abs(full.position[i]!),
			Math.abs(full.position[i + 2]!),
		);
		height = Math.max(height, full.position[i + 1]!);
	}
	return {
		close: beside.build(),
		full,
		light: far.build(),
		half,
		height,
		nodes: tree.at.length,
		sprays: sprays.length,
		exponent: tree.exponent,
	};
}
