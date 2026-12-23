import { createRandom } from "../backdrop-gl";
import { type CardStyle, type SprayData, writeCard } from "./cards";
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

/** How a kind bears its foliage: volumetric clusters, branch-tip pine pads, or twig sprays. */
export type Foliage = {
	long: number;
	wide: number;
	within: number;
	per: number;
	angle: number;
	hang: number;
	level: number;
	droop: number;
	spurs?: number;
	crossed?: boolean;
	placement?: "crown" | "tips" | "branch";
};

/** What decides when a spray turns and drops its leaves among the others of its tree. */
export type Falling = {
	outer: number;
	top: number;
	chance: number;
};

/** One homogeneous mesh surface (either strictly opaque bark or alpha-tested foliage). */
export type Surface = {
	position: Float32Array;
	normal: Float32Array;
	uv: Float32Array;
	/**
	 * Bark: 0 (or TWIG or SPUR), branch seed, light, way along (metres, or nodes for a culm).
	 * Sprays: 1 (on the card's crossed second plane 2), when its leaves go (0 first, 1 last), light,
	 * spray seed.
	 */
	part: Float32Array;
	/**
	 * Bark: local axis direction (xyz) and radius from axis (w).
	 * Sprays: anchor point on branch (xyz); w is not used.
	 */
	stem: Float32Array;
	index: Uint32Array;
};

export type Build = {
	bark: Surface;
	foliage: Surface;
};

/**
 * One tree at three finenesses, `close` to `light` going away. Every spray is on all three, at one
 * place and of one size: only its second plane is missing from the light one.
 */
export type TreeModel = {
	close: Build;
	full: Build;
	light: Build;
	/** What casts the tree's shadow, at any distance. */
	cast: Build;
	/** Where each spray's card stands, and what is the same all over it. */
	cards: readonly SprayData[];
	half: number;
	height: number;
	nodes: number;
	sprays: number;
	exponent: number;
};

/** What is thinned from afar among the bark (./nearness.ts), in the first number of `part`. */
export const TWIG = -1;
export const SPUR = -2;
/** A branch is a twig where it is thinner than this many times the kind's thinnest. */
const TWIG_WIDTH = 1.2;
/** A shadow needs no more than some of the sprays, so much larger; more so for want of the second planes. */
const CAST = { share: 0.36, size: 1.64, crossed: 1.87 };

/** Van der Corput's sequence: any first few of the sprays are spread over all of them. */
function spread(i: number) {
	let r = 0;
	let f = 0.5;
	for (let n = i + 1; n; n >>= 1, f /= 2) if (n & 1) r += f;
	return r;
}

/** The shade under the sprays: each darkens the space below it (Pałubicki's shadow propagation). */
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

/** Where the sprays grow on the skeleton, with hierarchical crown + sub-crown normals. */
function leafed(
	tree: Skeleton,
	habit: Habit,
	foliage: Foliage,
	falling: Falling,
	random: () => number,
) {
	const { at, parent, next, order, limb, radius, count } = tree;
	const sprays: SprayData[] = [];
	const thin = habit.tip * foliage.within;
	const foot = habit.crown.base * habit.height;
	const put = (node: number, dir: V, bend: V) => {
		let way = add(dir, [0, -1, 0], foliage.hang * (0.6 + 0.8 * random()));
		way = unit(add(way, anyway(random), 0.18));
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
			limb: limb[node] ?? -1,
		});
	};
	const placement = foliage.placement ?? "branch";
	for (let n = 0; n < at.length; n++) {
		if (parent[n]! < 0 || at[n]![1] < foot * 0.98) continue;
		const dir = unit(sub(at[n]!, at[parent[n]!]!));
		const [a, b] = across(dir);
		if (placement === "tips") {
			// Japanese pines: cloud pads ONLY at branch tips and 1 node back; bare crooked limbs inside!
			const isTip = next[n]! < 0;
			const isNearTip = !isTip && next[next[n]!]! < 0;
			if (!isTip && !isNearTip) continue;
			if (order[n]! === 0 && !isTip) continue;
			put(n, dir, a);
			if (isTip && foliage.per > 1.2) {
				const sideDir = unit(add(dir, a, (random() - 0.5) * 0.8));
				put(n, sideDir, b);
			}
			continue;
		}
		if (radius[n]! > thin && order[n]! < habit.limbs.length) continue;
		if (radius[n]! > thin * 2.2) continue;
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
	const subSum = new Map<number, [number, number, number, number]>();
	for (let i = 0; i < middles.length; i++) {
		const p = middles[i]!;
		heart = add(heart, p, 1 / (middles.length || 1));
		const lid = sprays[i]!.limb;
		if (lid >= 0) {
			const entry = subSum.get(lid) ?? [0, 0, 0, 0];
			entry[0] += p[0];
			entry[1] += p[1];
			entry[2] += p[2];
			entry[3] += 1;
			subSum.set(lid, entry);
		}
	}
	let reach = 0.1;
	for (const p of middles) reach = Math.max(reach, length(sub(p, heart)));
	const tall = habit.height - foot;
	sprays.forEach((s, i) => {
		const p = middles[i]!;
		s.light = shade(p, 1);
		s.rank = spread(i);
		const fromCrown = sub(p, heart);
		const crownOut = unit(add(fromCrown, [0, reach * 0.25, 0]));
		const subEntry = s.limb >= 0 ? subSum.get(s.limb) : undefined;
		if (subEntry && subEntry[3] >= 3) {
			const subCenter: V = [
				subEntry[0] / subEntry[3],
				subEntry[1] / subEntry[3],
				subEntry[2] / subEntry[3],
			];
			const subOut = unit(add(sub(p, subCenter), [0, 0.25, 0]));
			s.out = unit(add(scale(crownOut, 0.56), subOut, 0.44));
		} else {
			s.out = crownOut;
		}
		const outside = clamp(0.6 * s.light + 0.4 * (length(fromCrown) / reach));
		const high = clamp((p[1] - foot) / tall);
		s.due =
			falling.chance * random() -
			falling.outer * (outside - 0.5) -
			falling.top * (high - 0.5);
	});
	const ranked = (of: (s: SprayData) => number) =>
		[...sprays].sort((x, y) => of(x) - of(y));
	ranked((s) => s.due).forEach((s, k) => {
		s.due = (k + 0.5) / sprays.length;
	});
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
			last = 0,
		) {
			position.push(p[0], p[1], p[2]);
			normal.push(n[0], n[1], n[2]);
			uv.push(u, v);
			part.push(...four);
			stem.push(from[0], from[1], from[2], last);
		},
		index,
		build: (): Surface => ({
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

/**
 * A bent tube through `rings` without twisting, split UV seam (sides + 1 vertices per ring),
 * and strictly outward CCW winding for FrontSide backface culling.
 */
function tube(
	out: Writer,
	rings: readonly Ring[],
	sides: number,
	seed: number,
	culm: boolean,
	collarBlend = 0,
	collarDir?: V,
	mark: (radius: number) => number = () => 0,
) {
	if (rings.length < 2) return;
	let a: V | undefined;
	const first = out.count;
	const stride = sides + 1;
	let avgR = 0;
	for (const r of rings) avgR += r.radius;
	avgR /= rings.length;
	const wraps = Math.max(1, Math.round(avgR * 2 * Math.PI * 2.2));
	rings.forEach((ring, i) => {
		const before = rings[Math.max(0, i - 1)]!.at;
		const after = rings[Math.min(rings.length - 1, i + 1)]!.at;
		const dir = unit(sub(after, before));
		a = a ? unit(add(a, dir, -dot(a, dir))) : across(dir)[0];
		const b = cross(dir, a);
		const v = culm ? ring.along : ring.along * 0.85;
		for (let k = 0; k <= sides; k++) {
			const turn = ((k % sides) / sides) * Math.PI * 2;
			const way = add(scale(a, Math.cos(turn)), b, Math.sin(turn));
			const lobe =
				1 + ring.flare * (0.6 + 0.55 * Math.cos(turn * 3 + seed * 9));
			const rad = ring.radius * lobe;
			const off = scale(way, rad);
			const n =
				i === 0 && collarBlend > 0 && collarDir
					? unit(add(scale(way, 1 - collarBlend), collarDir, collarBlend))
					: way;
			out.vertex(
				add(ring.at, off),
				n,
				(k / sides) * wraps,
				v,
				[mark(ring.radius), seed, ring.light, ring.along],
				dir,
				rad,
			);
		}
	});
	// Outward CCW: cross(q - p, (p + stride) - p) = cross(b, dir) = +a = +way.
	for (let i = 0; i + 1 < rings.length; i++)
		for (let k = 0; k < sides; k++) {
			const p = first + i * stride + k;
			const q = p + 1;
			out.index.push(p, q, p + stride, q, q + stride, p + stride);
		}
}

const between = (a: V, b: V, t: number) => add(a, sub(b, a), t);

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

type Fineness = {
	sides: (radius: number) => number;
	steps: (radius: number) => number;
	least: number;
	skip: number;
	taperTip?: boolean;
};
const fineness = {
	close: {
		sides: (r) => (r > 0.08 ? 10 : r > 0.03 ? 7 : r > 0.014 ? 5 : 4),
		steps: (r) => (r > 0.03 ? 3 : r > 0.012 ? 2 : 1),
		least: 0,
		skip: 1,
		taperTip: true,
	},
	full: {
		sides: (r) => (r > 0.08 ? 8 : r > 0.03 ? 5 : r > 0.014 ? 4 : 3),
		steps: (r) => (r > 0.045 ? 2 : 1),
		least: 0,
		skip: 1,
	},
	light: {
		sides: (r) => (r > 0.07 ? 5 : 3),
		steps: () => 1,
		least: 2.0,
		skip: 2,
	},
} as const satisfies Record<string, Fineness>;

/** Every branch axis built as one outward tube, with branch collars at forks. */
function branches(
	out: Writer,
	tree: Skeleton,
	habit: Habit,
	shade: (p: V) => number,
	{ sides, steps, least, skip, taperTip }: Fineness,
) {
	const { at, parent, next, radius, along, count, order } = tree;
	const hasChild = new Uint8Array(at.length);
	const maxChildR = new Float32Array(at.length);
	for (let n = 0; n < at.length; n++) {
		const p = parent[n]!;
		if (p >= 0) {
			hasChild[p] = 1;
			maxChildR[p] = Math.max(maxChildR[p]!, radius[n]!);
		}
	}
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
			light: mix(0.4, 1, shade(at[n]!)),
			flare: 0,
		});
		let collarBlend = 0;
		let collarDir: V | undefined;
		if (from >= 0) {
			const childDir = unit(sub(at[start]!, at[from]!));
			const pr = radius[from]!;
			const forks =
				order[from] === 0 &&
				order[start] === 1 &&
				(next[from]! < 0 || order[next[from]!] !== 0);
			if (forks) {
				const under = parent[from]! >= 0 ? at[parent[from]!]! : at[from]!;
				const outRing = (t: number, thick: number): Ring => ({
					...ring(start),
					// (As light as the trunk where it leaves it.)
					light: mix(ring(from).light, ring(start).light, Math.max(0, t)),
					at:
						t < 0
							? between(at[from]!, under, -t)
							: between(at[from]!, at[start]!, t),
					radius: pr * thick,
					along: along[from]! + t * (along[start]! - along[from]!),
				});
				// The thickest of them goes on from the trunk without a ledge.
				const [below, there, on] =
					radius[start]! >= maxChildR[from]!
						? [0.8, 0.98, 0.88]
						: [0.72, 0.86, 0.8];
				rings.push(outRing(-0.55, below), outRing(0, there), outRing(0.35, on));
				collarBlend = 0.45;
				collarDir = childDir;
			} else {
				// Start just inside the parent surface with a subtle flared collar and blended normal.
				const collarR = Math.min(radius[start]! * 1.32, pr * 0.96);
				const stepLen = length(sub(at[start]!, at[from]!));
				const startOff = Math.min(pr * 0.18, stepLen * 0.12);
				const midOff = Math.max(
					startOff + 0.01,
					Math.min(stepLen * 0.35, stepLen * 0.28 + pr * 0.2),
				);
				rings.push({
					...ring(start),
					at: add(at[from]!, childDir, startOff),
					radius: collarR,
					along: 0,
				});
				rings.push({
					...ring(start),
					at: add(at[from]!, childDir, midOff),
					radius: mix(collarR, radius[start]!, 0.65),
					along: along[start]! * (midOff / Math.max(stepLen, 0.001)),
				});
				collarBlend = 0.3;
				collarDir = childDir;
			}
		} else {
			const root = ring(start);
			const flare = culm ? 0 : 1;
			const flareRings = culm
				? ([
						[-0.3, 1, 0],
						[0.02, 1, 0],
					] as const)
				: ([
						// (Deep enough for a tree on a slope.)
						[-0.8, 1.3, 0.14],
						[0.0, 1.15, 0.1],
					] as const);
			for (const [y, wide, lobes] of flareRings)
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
			const baseFlare =
				!culm && order[n] === 0 && at[n]![1] < 1.1
					? 1 + 0.16 * Math.exp(-Math.max(0, at[n]![1]) * 2.6)
					: 1;
			const taper =
				(order[n] ? 1 : 1 + 0.08 * (1 - clamp(at[n]![1] / foot))) * baseFlare;
			const onward = ring(n, taper);
			onward.radius = Math.max(
				onward.radius,
				rings.at(-1)!.radius * 0.76 ** skip,
			);
			rings.push(onward);
		}
		if (last >= 0 && next[last]! < 0) {
			const tail = rings.at(-1)!;
			if (!hasChild[last]) {
				const prev = rings.length >= 2 ? rings.at(-2)! : undefined;
				if (taperTip && prev) {
					tail.radius *= 0.65;
					const stepVec = sub(tail.at, prev.at);
					const stepLen = length(stepVec);
					if (stepLen > 0.005) {
						const tipExt = Math.min(0.12, stepLen * 0.35);
						rings.push({
							...tail,
							at: add(tail.at, unit(stepVec), tipExt),
							radius: Math.max(0.0018, Math.min(prev.radius * 0.22, 0.004)),
							along: tail.along + tipExt,
						});
					}
				} else {
					tail.radius *= 0.35;
				}
			} else {
				tail.radius = Math.min(
					tail.radius,
					Math.max(maxChildR[last]! * 1.05, 0.003),
				);
			}
		}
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
			culm,
			collarBlend,
			collarDir,
			(r) => (r < habit.tip * TWIG_WIDTH ? TWIG : 0),
		);
	}
}

function spurs(
	out: Writer,
	{ at, parent, radius, order }: Skeleton,
	many: number,
	shade: (p: V) => number,
	random: () => number,
) {
	for (let n = 0; n < at.length; n++) {
		const from = parent[n]!;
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
				false,
				0,
				undefined,
				() => SPUR,
			);
		}
	}
}

/** Builds split bark/foliage surfaces at close, full, and light LODs from a skeleton. */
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

	const bark = (fine: Fineness, spurred = 0) => {
		const out = writer();
		branches(out, tree, habit, shade, fine);
		if (spurred) spurs(out, tree, spurred, shade, createRandom(seed + 91));
		return out.build();
	};
	const leaves = (some: readonly SprayData[], style: CardStyle) => {
		const out = writer();
		for (const s of some) writeCard(out, s, foliage, style);
		return out.build();
	};
	const whole = leaves(sprays, { planes: 2, size: 1, flat: false });
	const lightBark = bark({
		...fineness.light,
		least: habit.tip * fineness.light.least,
	});
	const crossed = foliage.crossed && foliage.placement === "crown";
	const full: Build = { bark: bark(fineness.full), foliage: whole };
	let half = 0;
	let height = 0;
	for (const surf of [full.bark, full.foliage]) {
		for (let i = 0; i < surf.position.length; i += 3) {
			half = Math.max(
				half,
				Math.abs(surf.position[i]!),
				Math.abs(surf.position[i + 2]!),
			);
			height = Math.max(height, surf.position[i + 1]!);
		}
	}
	return {
		close: { bark: bark(fineness.close, foliage.spurs), foliage: whole },
		full,
		light: {
			bark: lightBark,
			foliage: leaves(sprays, { planes: 1, size: 1, flat: false }),
		},
		cast: {
			bark: lightBark,
			foliage: leaves(
				sprays.filter((s) => s.rank < CAST.share),
				{ planes: 1, size: crossed ? CAST.crossed : CAST.size, flat: true },
			),
		},
		cards: sprays,
		half,
		height,
		nodes: tree.at.length,
		sprays: sprays.length,
		exponent: tree.exponent,
	};
}
