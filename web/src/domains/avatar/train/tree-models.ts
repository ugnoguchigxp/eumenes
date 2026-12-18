import { createRandom } from "../backdrop-gl";
import { Tree } from "./parts";

/**
 * The trees themselves: a few models of each kind, grown once from their own rules: a trunk
 * that branches into thinner and thinner tubes, and at the ends tufts of leaves, each tuft a
 * handful of small crossed cards on which the shader draws a spray of leaves. The near trees are
 * copies of these models (see forest.ts); the far ones are pictures of them on cards.
 *
 * Each model stands on y = 0 and is about 10 m tall; a copy is scaled to the tree's own height.
 */
export type Model = {
	species: number;
	position: Float32Array;
	normal: Float32Array;
	uv: Float32Array;
	/** Bark (0) or leaves (1); the tuft's own number; how deep in the crown (0 inside, 1 outside); kind. */
	part: Float32Array;
	index: Uint32Array;
	/** Half the width the model spreads to, and its height: the frame of its picture. */
	half: number;
	height: number;
};

type V = [number, number, number];
const add = (a: V, b: V): V => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a: V, b: V): V => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const scale = (a: V, k: number): V => [a[0] * k, a[1] * k, a[2] * k];
const length = (a: V) => Math.hypot(a[0], a[1], a[2]);
const unit = (a: V): V => scale(a, 1 / (length(a) || 1));
const cross = (a: V, b: V): V => [
	a[1] * b[2] - a[2] * b[1],
	a[2] * b[0] - a[0] * b[2],
	a[0] * b[1] - a[1] * b[0],
];
/** A direction from its turn about the trunk and its rise above level, in radians. */
const heading = (turn: number, rise: number): V => [
	Math.cos(turn) * Math.cos(rise),
	Math.sin(rise),
	Math.sin(turn) * Math.cos(rise),
];
/** Two directions square to `d` and to each other. */
function across(d: V): [V, V] {
	const other: V = Math.abs(d[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
	const a = unit(cross(d, other));
	return [a, cross(d, a)];
}

function builder(species: number) {
	const position: number[] = [];
	const normal: number[] = [];
	const uv: number[] = [];
	const part: number[] = [];
	const index: number[] = [];
	const tufts: { at: V; size: number }[] = [];
	return {
		tufts,
		/** A tapering round of bark from `a` to `b`. */
		tube(a: V, b: V, r0: number, r1: number, sides: number) {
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
					part.push(0, 0, 0, species);
				}
			}
			for (let i = 0; i < sides; i++) {
				const j = (i + 1) % sides;
				index.push(first + i, first + sides + i, first + j);
				index.push(first + j, first + sides + i, first + sides + j);
			}
		},
		/** Leaves round `at`: `count` cards about `size` across, turned every way, or laid flat. */
		tuft(at: V, size: number, count: number, random: () => number, flat = 0) {
			tufts.push({ at, size });
			for (let i = 0; i < count; i++) {
				const offset: V = [
					(random() - 0.5) * size * 0.9,
					(random() - 0.5) * size * 0.9 * (1 - flat * 0.75),
					(random() - 0.5) * size * 0.9,
				];
				const middle = add(at, offset);
				let facing = unit([random() - 0.5, random() - 0.5, random() - 0.5]);
				if (flat) facing = unit(add(scale(facing, 1 - flat), [0, flat * 2, 0]));
				const [a, b] = across(facing);
				const half = size * (0.45 + random() * 0.25);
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
					// Filled in by `finish`: the crown's outward direction.
					normal.push(0, 0, 0);
					uv.push((s + 1) / 2, (t + 1) / 2);
					part.push(1, seed, 0, species);
				}
				index.push(first, first + 1, first + 2, first, first + 2, first + 3);
			}
		},
		/** Leaves lit as one rounded crown: each card's light comes from where it lies in it. */
		finish(): Model {
			let centre: V = [0, 0, 0];
			for (const tuft of tufts) centre = add(centre, tuft.at);
			centre = scale(centre, 1 / Math.max(1, tufts.length));
			let reach = 0.1;
			for (let v = 0; v < position.length / 3; v++)
				if (part[v * 4] === 1) {
					const p: V = [
						position[v * 3]!,
						position[v * 3 + 1]!,
						position[v * 3 + 2]!,
					];
					reach = Math.max(reach, length(sub(p, centre)));
				}
			let half = 0;
			let height = 0;
			for (let v = 0; v < position.length / 3; v++) {
				const p: V = [
					position[v * 3]!,
					position[v * 3 + 1]!,
					position[v * 3 + 2]!,
				];
				half = Math.max(half, Math.abs(p[0]), Math.abs(p[2]));
				height = Math.max(height, p[1]);
				if (part[v * 4] !== 1) continue;
				const out = sub(p, centre);
				const n = unit(add(out, [0, reach * 0.35, 0]));
				normal[v * 3] = n[0];
				normal[v * 3 + 1] = n[1];
				normal[v * 3 + 2] = n[2];
				part[v * 4 + 2] = Math.min(1, length(out) / reach);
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
		},
	};
}

/** A branch that bends once on its way, with `grow` called at its end and part way along. */
function limb(
	b: ReturnType<typeof builder>,
	from: V,
	direction: V,
	long: number,
	r0: number,
	r1: number,
	sides: number,
	random: () => number,
	droop = 0,
) {
	const bend: V = unit(
		add(direction, [
			(random() - 0.5) * 0.5,
			(random() - 0.5) * 0.3 - droop,
			(random() - 0.5) * 0.5,
		]),
	);
	const middle = add(from, scale(direction, long * 0.5));
	const end = add(middle, scale(bend, long * 0.5));
	b.tube(from, middle, r0, (r0 + r1) / 2, sides);
	b.tube(middle, end, (r0 + r1) / 2, r1, sides);
	return { middle, end, bend };
}

/** A broadleaf tree (or, spreading lower and wider, a cherry): a short trunk forking into limbs. */
function broadleaf(seed: number, cherry: boolean): Model {
	const random = createRandom(seed);
	const b = builder(cherry ? Tree.cherry : Tree.broad);
	const trunkTop: V = [
		(random() - 0.5) * 0.5,
		cherry ? 2.2 : 3 + random(),
		(random() - 0.5) * 0.5,
	];
	b.tube([0, 0, 0], trunkTop, 0.24, 0.17, 6);
	const limbs = 3 + Math.floor(random() * 3);
	for (let i = 0; i < limbs; i++) {
		const turn = (i / limbs) * Math.PI * 2 + random() * 0.8;
		const rise = (cherry ? 0.35 : 0.6) + random() * 0.45;
		const start = add(trunkTop, [0, -random() * 0.8, 0]);
		const primary = limb(
			b,
			start,
			heading(turn, rise),
			3 + random() * 1.4,
			0.15,
			0.07,
			5,
			random,
		);
		const twigs = 2 + Math.floor(random() * 2);
		for (let j = 0; j < twigs; j++) {
			const from = j === 0 ? primary.end : primary.middle;
			const side = heading(
				turn + (random() - 0.5) * 1.6,
				rise + 0.2 + (random() - 0.3) * 0.5,
			);
			const secondary = limb(
				b,
				from,
				side,
				1.6 + random() * 1.2,
				0.07,
				0.03,
				4,
				random,
			);
			for (let k = 0; k < 2; k++) {
				const twig = heading(
					turn + (random() - 0.5) * 2.4,
					rise + (random() - 0.2) * 0.9,
				);
				const end = add(secondary.end, scale(twig, 0.8 + random() * 0.6));
				b.tube(secondary.end, end, 0.03, 0.012, 3);
			}
			b.tuft(add(secondary.end, [0, 0.3, 0]), 2 + random() * 0.6, 12, random);
			if (random() < 0.6)
				b.tuft(secondary.middle, 1.5 + random() * 0.5, 8, random);
		}
		b.tuft(add(primary.middle, [0, 0.6, 0]), 1.6, 8, random);
	}
	b.tuft(add(trunkTop, [0, 2.6, 0]), 2.4, 14, random);
	return b.finish();
}

/** A Japanese cedar: a straight trunk to the tip and whorls of short branches, a narrow spire. */
function cedar(seed: number): Model {
	const random = createRandom(seed);
	const b = builder(Tree.cedar);
	const tall = 12 + random() * 2;
	b.tube([0, 0, 0], [0, tall * 0.5, 0], 0.26, 0.16, 6);
	b.tube([0, tall * 0.5, 0], [0, tall, 0], 0.16, 0.03, 5);
	const low = tall * 0.28;
	for (let y = low; y < tall - 0.6; y += 0.62 + random() * 0.2) {
		const share = (y - low) / (tall - low);
		const long = 0.5 + 2.1 * (1 - share) ** 1.1;
		const count = 3 + Math.floor(random() * 2);
		for (let i = 0; i < count; i++) {
			const turn = (i / count) * Math.PI * 2 + random() * 1.4 + y;
			const d = heading(turn, -0.12 + random() * 0.15);
			const end = add([0, y, 0], scale(d, long));
			b.tube([0, y, 0], end, 0.05, 0.015, 3);
			b.tuft(
				add([0, y, 0], scale(d, long * 0.7)),
				0.55 + long * 0.45,
				3,
				random,
				0.2,
			);
		}
	}
	b.tuft([0, tall - 0.3, 0], 0.9, 4, random, 0.1);
	return b.finish();
}

/** A black pine: a leaning, crooked trunk, and long level limbs under flat pads of needles. */
function pine(seed: number): Model {
	const random = createRandom(seed);
	const b = builder(Tree.pine);
	let at: V = [0, 0, 0];
	let r = 0.26;
	const lean = random() * Math.PI * 2;
	for (let i = 0; i < 3; i++) {
		const d = unit(
			add(
				[0, 1, 0],
				scale(heading(lean + (random() - 0.5), 0), 0.25 + random() * 0.35),
			),
		);
		const next = add(at, scale(d, 2.6 + random()));
		b.tube(at, next, r, r * 0.75, 6);
		at = next;
		r *= 0.75;
		if (i === 0) continue;
		const limbs = 2 + Math.floor(random() * 2);
		for (let j = 0; j < limbs; j++) {
			const turn = random() * Math.PI * 2;
			const reach = limb(
				b,
				at,
				heading(turn, (random() - 0.4) * 0.4),
				2 + random() * 1.5,
				r * 0.7,
				0.04,
				4,
				random,
				0.1,
			);
			b.tuft(
				add(reach.end, [0, 0.25, 0]),
				1.8 + random() * 0.6,
				7,
				random,
				0.8,
			);
			b.tuft(add(reach.middle, [0, 0.3, 0]), 1.3, 4, random, 0.8);
		}
	}
	b.tuft(add(at, [0, 0.4, 0]), 2.2, 8, random, 0.8);
	return b.finish();
}

/** A stand of bamboo: thin culms leaning out and curving, with drooping sprays up their tops. */
function bamboo(seed: number): Model {
	const random = createRandom(seed);
	const b = builder(Tree.bamboo);
	const culms = 6 + Math.floor(random() * 4);
	for (let i = 0; i < culms; i++) {
		const base: V = [(random() - 0.5) * 1.4, 0, (random() - 0.5) * 1.4];
		const out = heading(random() * Math.PI * 2, 0);
		let at = base;
		let d = unit(add([0, 1, 0], scale(out, 0.08 + random() * 0.1)));
		for (let k = 0; k < 4; k++) {
			const next = add(at, scale(d, 2.6 + random() * 0.6));
			b.tube(at, next, 0.06, 0.05, 4);
			if (k >= 2)
				b.tuft(add(next, scale(out, 0.4)), 1.3 + random() * 0.4, 4, random);
			at = next;
			d = unit(add(d, scale(out, 0.12)));
		}
		b.tuft(at, 1.2, 4, random);
	}
	return b.finish();
}

/** Every model, in a fixed order: which ones each kind of tree may use is `modelsOf`. */
export function growModels(): Model[] {
	return [
		broadleaf(11, false),
		broadleaf(23, false),
		broadleaf(37, false),
		broadleaf(41, true),
		cedar(53),
		cedar(67),
		pine(71),
		pine(83),
		bamboo(97),
	];
}
/** The models a kind of tree may take, by place in `growModels`. */
export const modelsOf: Record<number, readonly number[]> = {
	[Tree.broad]: [0, 1, 2],
	[Tree.cherry]: [3],
	[Tree.cedar]: [4, 5],
	[Tree.pine]: [6, 7],
	[Tree.bamboo]: [8],
};
/** The model a tree with this seed takes. */
export function modelOf(species: number, seed: number) {
	const list = modelsOf[species] ?? modelsOf[Tree.broad]!;
	return list[seed % list.length]!;
}
