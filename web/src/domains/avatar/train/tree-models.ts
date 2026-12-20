import { createRandom } from "../backdrop-gl";
import { Tree } from "./parts";
import { bamboo, cedar, pine } from "./tree-conifers";

/**
 * Shared procedural tree models (8 species, 16 variants). Each model stands on y = 0 with a flared
 * root collar, curved segmented trunk/limbs, fine tertiary twigs for winter silhouettes, and leaf
 * card tufts carrying hierarchical crown + sub-crown normals and AO.
 */
export type Model = {
	species: number;
	position: Float32Array;
	normal: Float32Array;
	uv: Float32Array;
	/** Bark (0) or leaves (1); tuft seed; hierarchical AO (leaves) or height (bark); species. */
	part: Float32Array;
	index: Uint32Array;
	half: number;
	height: number;
};

export type V = [number, number, number];
export const add = (a: V, b: V): V => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub = (a: V, b: V): V => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const scale = (a: V, k: number): V => [a[0] * k, a[1] * k, a[2] * k];
export const length = (a: V) => Math.hypot(a[0], a[1], a[2]);
export const unit = (a: V): V => scale(a, 1 / (length(a) || 1));
export const cross = (a: V, b: V): V => [
	a[1] * b[2] - a[2] * b[1],
	a[2] * b[0] - a[0] * b[2],
	a[0] * b[1] - a[1] * b[0],
];
export const heading = (turn: number, rise: number): V => [
	Math.cos(turn) * Math.cos(rise),
	Math.sin(rise),
	Math.sin(turn) * Math.cos(rise),
];

function across(d: V): [V, V] {
	const other: V = Math.abs(d[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
	const a = unit(cross(d, other));
	return [a, cross(d, a)];
}

export type TreeBuilder = ReturnType<typeof createTreeBuilder>;

export function createTreeBuilder(species: number) {
	const position: number[] = [];
	const normal: number[] = [];
	const uv: number[] = [];
	const part: number[] = [];
	const index: number[] = [];
	const tufts: { at: V; size: number }[] = [];
	const vertSubCenter: (V | null)[] = [];
	const vertSubReach: number[] = [];

	function tube(a: V, b: V, r0: number, r1: number, sides: number) {
		const d = unit(sub(b, a));
		const [u, w] = across(d);
		const first = position.length / 3;
		for (const [at, r, v] of [
			[a, r0, 0],
			[b, r1, 1],
		] as const) {
			for (let i = 0; i < sides; i++) {
				const angle = (i / sides) * Math.PI * 2;
				const out = add(scale(u, Math.cos(angle)), scale(w, Math.sin(angle)));
				position.push(...add(at, scale(out, r)));
				normal.push(...out);
				uv.push(i / sides, v);
				part.push(0, 0, at[1], species);
				vertSubCenter.push(null);
				vertSubReach.push(0);
			}
		}
		for (let i = 0; i < sides; i++) {
			const j = (i + 1) % sides;
			index.push(first + i, first + sides + i, first + j);
			index.push(first + j, first + sides + i, first + sides + j);
		}
	}

	/** Curved flared root base from slightly below ground up to `top`. */
	function rootFlare(base: V, top: V, baseR: number, topR: number, sides = 7) {
		const mid: V = [
			(base[0] + top[0]) * 0.5,
			base[1] + (top[1] - base[1]) * 0.48,
			(base[2] + top[2]) * 0.5,
		];
		tube(
			[base[0], base[1] - 0.14, base[2]],
			mid,
			baseR * 1.28,
			baseR * 1.04,
			sides,
		);
		tube(mid, top, baseR * 1.04, topR, sides);
	}

	/** Multi-segment curved branch with gentle bend and optional droop. */
	function limb(
		from: V,
		direction: V,
		long: number,
		r0: number,
		r1: number,
		sides: number,
		random: () => number,
		droop = 0,
		segments = 3,
	) {
		const pts: V[] = [from];
		let at = from;
		let dir = unit(direction);
		const step = long / segments;
		for (let s = 0; s < segments; s++) {
			const t = (s + 1) / segments;
			const next = add(at, scale(dir, step));
			const nr0 = r0 + (r1 - r0) * (s / segments);
			const nr1 = r0 + (r1 - r0) * t;
			tube(at, next, nr0, nr1, sides);
			at = next;
			pts.push(at);
			dir = unit(
				add(dir, [
					(random() - 0.5) * 0.34,
					(random() - 0.45) * 0.2 - droop,
					(random() - 0.5) * 0.34,
				]),
			);
		}
		return {
			middle: pts[Math.floor(pts.length / 2)]!,
			end: at,
			bend: dir,
			points: pts,
		};
	}

	/** Adds a sub-crown spray of crossed leaf cards, recording its local center for hierarchical AO. */
	function tuft(
		at: V,
		size: number,
		count: number,
		random: () => number,
		flat = 0,
		/** Cards standing upright, the top of the leaf picture up: for leaves that hang. */
		upright = false,
	) {
		tufts.push({ at, size });
		const subReach = Math.max(0.25, size * 0.85);
		for (let i = 0; i < count; i++) {
			const offset: V = [
				(random() - 0.5) * size * 0.82,
				(random() - 0.5) * size * 0.78 * (1 - flat * 0.72),
				(random() - 0.5) * size * 0.82,
			];
			const middle = add(at, offset);
			let facing = unit([random() - 0.5, random() - 0.45, random() - 0.5]);
			if (upright)
				facing = unit([random() - 0.5, (random() - 0.5) * 0.3, random() - 0.5]);
			else if (flat) {
				// Mix oblique cards into flat pads so pines and maples keep full volume from level views.
				const bias = i % 3 === 0 ? flat * 0.4 : flat;
				facing = unit(add(scale(facing, 1 - bias), [0, bias * 1.65, 0]));
			} else if (i % 3 === 0) {
				// Mix in horizontal caps so crowns never read thin from above or below.
				facing = unit(add(facing, [0, 0.9, 0]));
			}
			const [a, down] = across(facing);
			// Across a level facing the second axis points down; upright cards turn it up.
			const b = upright ? scale(down, -1) : down;
			const half = size * (0.42 + random() * 0.22);
			const first = position.length / 3;
			const seed = Math.floor(random() * 997);
			for (const [s, t] of [
				[-1, -1],
				[1, -1],
				[1, 1],
				[-1, 1],
			] as const) {
				position.push(
					...add(middle, add(scale(a, s * half), scale(b, t * half))),
				);
				normal.push(0, 0, 0);
				uv.push((s + 1) / 2, (t + 1) / 2);
				part.push(1, seed, 0, species);
				vertSubCenter.push(at);
				vertSubReach.push(subReach);
			}
			index.push(first, first + 1, first + 2, first, first + 2, first + 3);
		}
	}

	function finish(): Model {
		let centre: V = [0, 0, 0];
		for (const t of tufts) centre = add(centre, t.at);
		centre = scale(centre, 1 / Math.max(1, tufts.length));
		let reach = 0.1;
		const vCount = position.length / 3;
		for (let v = 0; v < vCount; v++) {
			if (part[v * 4] === 1) {
				const p: V = [
					position[v * 3]!,
					position[v * 3 + 1]!,
					position[v * 3 + 2]!,
				];
				reach = Math.max(reach, length(sub(p, centre)));
			}
		}
		let half = 0;
		let height = 0;
		for (let v = 0; v < vCount; v++) {
			const p: V = [
				position[v * 3]!,
				position[v * 3 + 1]!,
				position[v * 3 + 2]!,
			];
			half = Math.max(half, Math.abs(p[0]), Math.abs(p[2]));
			height = Math.max(height, p[1]);
			if (part[v * 4] !== 1) continue;
			const crownOut = sub(p, centre);
			const crownLen = length(crownOut);
			const crownNorm = unit(crownOut);
			const sc = vertSubCenter[v];
			const subOut = sc ? sub(p, sc) : crownOut;
			const subLen = length(subOut);
			const subNorm = unit(subOut);
			const n = unit(
				add(add(scale(crownNorm, 0.62), scale(subNorm, 0.38)), [0, 0.28, 0]),
			);
			normal[v * 3] = n[0];
			normal[v * 3 + 1] = n[1];
			normal[v * 3 + 2] = n[2];
			const crownDepth = Math.min(1, crownLen / reach);
			const subDepth = Math.min(1, subLen / Math.max(0.25, vertSubReach[v]!));
			part[v * 4 + 2] = crownDepth * (0.55 + 0.45 * subDepth);
		}
		return {
			species,
			position: Float32Array.from(position),
			normal: Float32Array.from(normal),
			uv: Float32Array.from(uv),
			part: Float32Array.from(part),
			index: Uint32Array.from(index),
			half,
			height,
		};
	}

	return { tube, rootFlare, limb, tuft, finish };
}

/** 0: Broadleaf — Keyaki vase crown (0), Konara rounded (1), slender forest broad (2). */
function broadleaf(seed: number, variant: 0 | 1 | 2): Model {
	const random = createRandom(seed);
	const b = createTreeBuilder(Tree.broad);
	const vase = variant === 0;
	const slender = variant === 2;
	const trunkTop: V = [
		(random() - 0.5) * 0.45,
		vase ? 3.5 : slender ? 3.9 : 2.9,
		(random() - 0.5) * 0.45,
	];
	const baseR = vase ? 0.3 : slender ? 0.2 : 0.26;
	b.rootFlare([0, 0, 0], scale(trunkTop, 0.28), baseR, baseR * 0.85, 7);
	b.tube(scale(trunkTop, 0.28), trunkTop, baseR * 0.85, baseR * 0.65, 6);

	const limbs = vase ? 5 : slender ? 3 : 4;
	for (let i = 0; i < limbs; i++) {
		const turn = (i / limbs) * Math.PI * 2 + (random() - 0.5) * 0.55;
		const rise = (vase ? 0.82 : slender ? 0.92 : 0.58) + random() * 0.32;
		const start = add(trunkTop, [0, -random() * 0.55, 0]);
		const len = (vase ? 3.9 : slender ? 3.2 : 3.4) + random() * 1.1;
		const p = b.limb(
			start,
			heading(turn, rise),
			len,
			baseR * 0.52,
			0.06,
			5,
			random,
			vase ? -0.05 : 0.04,
			3,
		);
		const subs = vase ? 3 : 2;
		for (let j = 0; j < subs; j++) {
			const from = j === 0 ? p.end : p.points[1 + (j % (p.points.length - 1))]!;
			const side = heading(
				turn + (random() - 0.5) * 1.5,
				rise * 0.8 + (random() - 0.25) * 0.45,
			);
			const s = b.limb(
				from,
				side,
				1.55 + random() * 1.0,
				0.065,
				0.025,
				4,
				random,
				0.02,
				2,
			);
			for (let k = 0; k < 2; k++) {
				const td = heading(
					turn + (random() - 0.5) * 2.2,
					0.25 + random() * 0.65,
				);
				b.tube(
					s.end,
					add(s.end, scale(td, 0.75 + random() * 0.55)),
					0.025,
					0.01,
					3,
				);
			}
			b.tuft(
				add(s.end, [0, 0.22, 0]),
				(vase ? 2.1 : 1.9) + random() * 0.5,
				6,
				random,
			);
			if (random() < 0.65) b.tuft(s.middle, 1.45 + random() * 0.45, 4, random);
		}
		b.tuft(add(p.middle, [0, 0.45, 0]), 1.65, 4, random);
	}
	b.tuft(add(trunkTop, [0, vase ? 3.9 : 2.9, 0]), vase ? 2.5 : 2.1, 6, random);
	return b.finish();
}

/** 2: Cherry — Somei-Yoshino wide umbrella (0) and taller Yama-Zakura (1). */
function cherry(seed: number, variant: 0 | 1): Model {
	const random = createRandom(seed);
	const b = createTreeBuilder(Tree.cherry);
	const umbrella = variant === 0;
	const trunkTop: V = [
		(random() - 0.5) * 0.5,
		umbrella ? 2.3 : 3.0,
		(random() - 0.5) * 0.5,
	];
	b.rootFlare(
		[0, 0, 0],
		[trunkTop[0] * 0.3, 0.75, trunkTop[2] * 0.3],
		0.26,
		0.2,
		7,
	);
	b.tube([trunkTop[0] * 0.3, 0.75, trunkTop[2] * 0.3], trunkTop, 0.2, 0.16, 6);

	const limbs = umbrella ? 5 : 4;
	for (let i = 0; i < limbs; i++) {
		const turn = (i / limbs) * Math.PI * 2 + (random() - 0.5) * 0.6;
		const rise = (umbrella ? 0.36 : 0.6) + random() * 0.26;
		const start = add(trunkTop, [0, -random() * 0.45, 0]);
		const p = b.limb(
			start,
			heading(turn, rise),
			(umbrella ? 3.4 : 3.0) + random() * 1.1,
			0.13,
			0.055,
			4,
			random,
			0.08,
			3,
		);
		for (let j = 0; j < 2; j++) {
			const from = j === 0 ? p.end : p.middle;
			const s = b.limb(
				from,
				heading(turn + (random() - 0.5) * 1.4, rise + (random() - 0.2) * 0.35),
				1.5 + random() * 0.85,
				0.055,
				0.022,
				3,
				random,
				0.06,
				2,
			);
			const end = add(
				s.end,
				scale(heading(turn + (random() - 0.5) * 1.8, 0.15), 0.7),
			);
			b.tube(s.end, end, 0.022, 0.01, 3);
			b.tuft(add(s.end, [0, 0.22, 0]), 2.0 + random() * 0.5, 6, random, 0.28);
			b.tuft(s.middle, 1.5, 4, random, 0.25);
		}
	}
	b.tuft(add(trunkTop, [0, umbrella ? 2.1 : 2.7, 0]), 2.3, 6, random, 0.35);
	return b.finish();
}

/** 5: Maple — graceful tiered Yama-momiji (0) and taller multi-tier Kaede (1). */
function maple(seed: number, variant: 0 | 1): Model {
	const random = createRandom(seed);
	const b = createTreeBuilder(Tree.maple);
	const tall = variant === 1;
	const trunk = b.limb(
		[0, 0.5, 0],
		heading(random() * Math.PI * 2, 1.32),
		tall ? 5.2 : 4.6,
		0.17,
		0.08,
		5,
		random,
		-0.02,
		3,
	);
	b.rootFlare([0, 0, 0], [0, 0.55, 0], 0.2, 0.17, 6);
	const tiers = tall ? 4 : 3;
	for (let t = 0; t < tiers; t++) {
		const frac = 0.36 + (t / Math.max(1, tiers - 1)) * 0.54;
		const segs = trunk.points.length - 1;
		const idx = Math.min(segs - 1, Math.floor(frac * segs));
		const local = frac * segs - idx;
		const anchor = add(
			scale(trunk.points[idx]!, 1 - local),
			scale(trunk.points[idx + 1]!, local),
		);
		const arms = t === 0 ? 2 : 3;
		for (let i = 0; i < arms; i++) {
			const turn = (i / arms) * Math.PI * 2 + t * 0.9 + random() * 0.5;
			const reach = (tall ? 2.5 : 2.6) - t * 0.32 + random() * 0.65;
			const p = b.limb(
				anchor,
				heading(turn, 0.16 + random() * 0.28),
				reach,
				0.08 * (1 - t * 0.12),
				0.026,
				4,
				random,
				0.04,
				2,
			);
			const twig = add(
				p.end,
				scale(heading(turn + (random() - 0.5) * 1.1, 0.12), 0.72),
			);
			b.tube(p.end, twig, 0.026, 0.01, 3);
			// Layered foliage with modest tilt so momiji stays rich from side views.
			b.tuft(add(p.end, [0, 0.2, 0]), 1.9 + random() * 0.4, 5, random, 0.34);
			if (random() < 0.75)
				b.tuft(add(p.middle, [0, 0.15, 0]), 1.5, 3, random, 0.34);
		}
	}
	b.tuft(add(trunk.end, [0, 0.55, 0]), 2.0, 5, random, 0.3);
	return b.finish();
}

/** 6: Birch — slender single white trunk (0) or multi-stem clump (1). */
function birch(seed: number, variant: 0 | 1): Model {
	const random = createRandom(seed);
	const b = createTreeBuilder(Tree.birch);
	const stems = variant === 1 ? 3 : 1;
	for (let s = 0; s < stems; s++) {
		const leanAng = (s / stems) * Math.PI * 2 + random() * 0.8;
		const lean = stems === 1 ? 0.05 : 0.14 + random() * 0.08;
		const base: V =
			stems === 1
				? [0, 0, 0]
				: [Math.cos(leanAng) * 0.22, 0, Math.sin(leanAng) * 0.22];
		const height = stems === 1 ? 10.6 : 8.8 + random() * 2.1;
		b.rootFlare(base, [base[0], 0.55, base[2]], 0.18, 0.15, 6);
		const trunk = b.limb(
			[base[0], 0.5, base[2]],
			unit([Math.cos(leanAng) * lean, 1, Math.sin(leanAng) * lean]),
			height - 0.5,
			0.15,
			0.032,
			5,
			random,
			-0.01,
			4,
		);
		const nodes = stems === 1 ? 5 : 4;
		for (let i = 0; i < nodes; i++) {
			const frac = 0.34 + (i / nodes) * 0.58;
			const ptIdx = Math.min(
				trunk.points.length - 2,
				Math.floor(frac * (trunk.points.length - 1)),
			);
			const p0 = trunk.points[ptIdx]!;
			const p1 = trunk.points[ptIdx + 1]!;
			const local = frac * (trunk.points.length - 1) - ptIdx;
			const anchor = add(scale(p0, 1 - local), scale(p1, local));
			const arms = 2 + (i < 3 ? 1 : 0);
			for (let j = 0; j < arms; j++) {
				const turn = (j / arms) * Math.PI * 2 + i * 1.1 + random() * 0.7;
				const reach = (1 - frac * 0.55) * (stems === 1 ? 2.1 : 1.7) + 0.5;
				const br = b.limb(
					anchor,
					heading(turn, 0.35 + random() * 0.3),
					reach,
					0.048,
					0.015,
					3,
					random,
					0.16,
					2,
				);
				b.tuft(
					add(br.end, [0, -0.05, 0]),
					1.45 + random() * 0.35,
					4,
					random,
					0.12,
				);
			}
		}
		b.tuft(add(trunk.end, [0, 0.15, 0]), 1.45, 4, random, 0.08);
	}
	return b.finish();
}

/** 7: Ginkgo — tall stately pyramid/spindle (0) or narrower avenue form (1). */
function ginkgo(seed: number, variant: 0 | 1): Model {
	const random = createRandom(seed);
	const b = createTreeBuilder(Tree.ginkgo);
	const avenue = variant === 1;
	const tall = avenue ? 10.6 : 12.2;
	b.rootFlare(
		[0, 0, 0],
		[0, 0.65, 0],
		avenue ? 0.25 : 0.31,
		avenue ? 0.21 : 0.26,
		7,
	);
	const trunk = b.limb(
		[0, 0.6, 0],
		[0, 1, 0],
		tall - 0.6,
		avenue ? 0.21 : 0.26,
		0.05,
		6,
		random,
		-0.01,
		4,
	);
	const levels = avenue ? 5 : 6;
	for (let l = 0; l < levels; l++) {
		const share = l / (levels - 1);
		const y = 2.6 + share * (tall - 3.6);
		const width = (avenue ? 2.0 : 2.9) * (1 - share * 0.68) + 0.55;
		const arms = l < 3 ? 4 : 3;
		for (let i = 0; i < arms; i++) {
			const turn = (i / arms) * Math.PI * 2 + l * 0.8 + random() * 0.5;
			const br = b.limb(
				[0, y, 0],
				heading(turn, 0.42 + share * 0.25 + random() * 0.15),
				width + random() * 0.55,
				0.08 * (1 - share * 0.4),
				0.02,
				4,
				random,
				-0.02,
				2,
			);
			b.tuft(
				add(br.end, [0, 0.25, 0]),
				1.65 + (1 - share) * 0.45,
				5,
				random,
				0.2,
			);
			if (l < 3) b.tuft(add(br.middle, [0, 0.25, 0]), 1.35, 3, random, 0.2);
		}
	}
	b.tuft(add(trunk.end, [0, 0.25, 0]), 1.55, 5, random, 0.1);
	return b.finish();
}

/** Every model in a fixed order matching `modelsOf`. */
export function growModels(): Model[] {
	return [
		broadleaf(11, 0),
		broadleaf(23, 1),
		broadleaf(37, 2),
		cedar(53, 0),
		cedar(67, 1),
		cherry(41, 0),
		cherry(47, 1),
		pine(71, 0),
		pine(83, 1),
		bamboo(97),
		maple(109, 0),
		maple(127, 1),
		birch(137, 0),
		birch(149, 1),
		ginkgo(163, 0),
		ginkgo(179, 1),
	];
}

export const modelsOf: Record<number, readonly number[]> = {
	[Tree.broad]: [0, 1, 2],
	[Tree.cedar]: [3, 4],
	[Tree.cherry]: [5, 6],
	[Tree.pine]: [7, 8],
	[Tree.bamboo]: [9],
	[Tree.maple]: [10, 11],
	[Tree.birch]: [12, 13],
	[Tree.ginkgo]: [14, 15],
};

export function modelOf(species: number, seed: number) {
	const list = modelsOf[species] ?? modelsOf[Tree.broad]!;
	return list[seed % list.length]!;
}
