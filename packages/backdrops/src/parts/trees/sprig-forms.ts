import {
	cross,
	length,
	scale,
	sub,
	add,
	unit,
	across,
	type V,
} from "../vector";
import type { close } from "./nearness";
import type { Flower, Leaf, Sprig } from "./sprigs";

/** How fine a form is (./nearness.ts). */
export type FormName = keyof typeof close.forms;

/** A sprig as it is drawn close by (./sprigs.ts), from the middle of its card, in shares of the card's side. */
export type SprigForm = {
	position: Float32Array;
	/** Where the flower, the half of a leaf or the twig's side looks. */
	normal: Int8Array;
	/**
	 * How light it is; when it falls (0 first); at which of the distances between two finenesses it is
	 * changed for the other; and whether it is wood.
	 */
	bit: Uint8Array;
	index: Uint32Array;
};

function former(long: number) {
	const position: number[] = [];
	const normal: number[] = [];
	const bit: number[] = [];
	const index: number[] = [];
	const byte = (x: number) => Math.round(Math.min(1, Math.max(0, x)) * 255);
	return {
		get count() {
			return position.length / 3;
		},
		corner(
			at: V,
			facing: V,
			light: number,
			due: number,
			own: number,
			wood = 0,
		) {
			position.push(at[0] / long, at[1] / long - 0.5, at[2] / long);
			for (const c of facing) normal.push(Math.round(c * 127));
			normal.push(0);
			bit.push(byte(light), byte(due), byte(own), byte(wood));
		},
		/** Triangles from the first of the last `many` corners to each two that follow one another. */
		fan(many: number) {
			const first = position.length / 3 - many;
			for (let k = 1; k + 1 < many; k++)
				index.push(first, first + k, first + k + 1);
		},
		index,
		form: (): SprigForm => ({
			position: Float32Array.from(position),
			normal: Int8Array.from(normal),
			bit: Uint8Array.from(bit),
			index: Uint32Array.from(index),
		}),
	};
}
type Former = ReturnType<typeof former>;

/** Half a petal's outline, along it and aside, a flower being a metre across; the notch is its last. */
const PETAL = [
	[0.36, 0.205],
	[0.5, 0.085],
	[0.445, 0],
] as const;

/** A flower's own two directions, as its picture has them (./sprays.ts): the first the way it leans. */
function flowerPlane({ facing, turn }: Flower) {
	const lean = Math.atan2(facing[1], facing[0]);
	const b: V = [-Math.sin(lean), Math.cos(lean), 0];
	const a = scale(cross(b, facing), facing[2] < 0 ? -1 : 1);
	return (k: number, off = 0): V => {
		const angle = turn - lean + (k / 5) * Math.PI * 2 + off;
		return add(scale(a, Math.cos(angle)), b, Math.sin(angle));
	};
}

/** Five petals, each a hollow blade with a notch, round a heart of stamens, on a stalk. */
function fineFlower(out: Former, flower: Flower, own: number) {
	const { at, facing, size, light } = flower;
	const to = flowerPlane(flower);
	const point = (way: V, side: V, x: number, y: number, up: number) =>
		add(
			add(add(at, way, x * size), side, y * size),
			facing,
			(up + 0.1 * x + 0.22 * x * x) * size,
		);
	for (let k = 0; k < 5; k++) {
		const way = to(k);
		const side = cross(facing, way);
		// Each petal looks a little inwards, over the heart.
		const looks = unit(add(facing, way, -0.42));
		out.corner(point(way, side, 0.03, 0, 0), looks, light * 0.5, 0.5, own);
		for (const [x, y] of PETAL)
			out.corner(point(way, side, x, y, 0.02), looks, light, 0.5, own);
		for (const [x, y] of PETAL.slice(0, 2).reverse())
			out.corner(point(way, side, x, -y, 0.02), looks, light * 0.95, 0.5, own);
		out.fan(6);
		const stamen = to(k, Math.PI / 5);
		const thin = cross(facing, stamen);
		for (const [x, y] of [
			[0, 0.035],
			[0, -0.035],
			[0.2, 0],
		] as const)
			out.corner(
				point(stamen, thin, x, y, 0.05 + x * 0.4),
				facing,
				light * 0.2,
				0.5,
				own,
			);
		out.fan(3);
	}
	const thick = scale(to(0), size * 0.022);
	const foot = add(at, facing, -size * 0.75);
	for (const p of [add(at, thick), add(at, thick, -1), foot])
		out.corner(p, facing, light * 0.5, 0.5, own, 1);
	out.fan(3);
}

/** The same from further off: a triangle to a petal. */
function plainFlower(out: Former, flower: Flower, own: number) {
	const { at, facing, size, light } = flower;
	const to = flowerPlane(flower);
	const heart = out.count;
	out.corner(at, facing, light * 0.5, 0.5, own);
	for (let k = 0; k < 5; k++) {
		for (const off of [-0.5, 0.5])
			out.corner(
				add(add(at, to(k, off), size * 0.49), facing, size * 0.07),
				facing,
				light,
				0.5,
				own,
			);
		out.index.push(heart, out.count - 2, out.count - 1);
	}
}

/** From where it is but a few pixels wide: one flat blade with five corners, as large and as light. */
function coarseFlower(out: Former, flower: Flower, own: number) {
	const { at, facing, size, light } = flower;
	const to = flowerPlane(flower);
	for (let k = 0; k < 5; k++)
		out.corner(
			add(add(at, to(k), size * 0.47), facing, size * 0.05),
			facing,
			light * 0.86,
			0.5,
			own,
		);
	out.fan(5);
}

/** Half a leaf's outline: how far along the blade, and how wide there for its widest. */
const BLADE = [
	[0.12, 0.6],
	[0.36, 1],
	[0.62, 0.84],
	[0.85, 0.36],
] as const;

/** A blade folded along its middle, its tip bent down; with fewer corners if not `fine`, flat if `coarse`. */
function leafBlade(
	out: Former,
	{ at, way, facing, long, light, due }: Leaf,
	wide: number,
	own: number,
	form: FormName,
) {
	const side = cross(facing, way);
	const point = (x: number, y: number) =>
		add(
			add(add(at, way, x * long), side, y * long),
			facing,
			(Math.abs(y) * 0.45 - 0.2 * x * x) * long,
		);
	if (form === "coarse") {
		for (const [x, y] of [
			[0, 0],
			[0.45, wide * 0.57],
			[1, 0],
			[0.45, -wide * 0.57],
		] as const)
			out.corner(point(x, y), facing, light * 0.95, due, own);
		out.fan(4);
		return;
	}
	const plain = form === "plain";
	for (const hand of [1, -1]) {
		const looks = unit(add(facing, side, -0.42 * hand));
		const tone = light * (hand > 0 ? 1 : 0.86);
		const edge = plain ? [BLADE[1], BLADE[2]] : BLADE;
		out.corner(point(0.4, 0), looks, tone * 1.08, due, own);
		const rim = [
			[0, 0],
			...edge.map(([x, y]) => [x, (y * wide * hand) / 2]),
			[1, 0],
		] as [number, number][];
		for (const [x, y] of rim) out.corner(point(x, y), looks, tone, due, own);
		out.fan(rim.length + 1);
	}
	if (plain) return;
	const foot = add(add(at, way, -0.18 * long), facing, -0.05 * long);
	for (const p of [add(at, side, 0.0012), add(at, side, -0.0012), foot])
		out.corner(p, facing, light * 0.6, due, own, 1);
	out.fan(3);
}

/** A twig's three sides. */
function twig(out: Former, from: V, to: V, radius: number, light: number) {
	const way = unit(sub(to, from));
	const [a, b] = across(way);
	const first = out.count;
	for (const end of [from, to])
		for (let k = 0; k < 3; k++) {
			const turn = (k / 3) * Math.PI * 2;
			const off = add(scale(a, Math.cos(turn)), b, Math.sin(turn));
			out.corner(add(end, off, radius), off, light, 1, 0.5, 1);
		}
	for (let k = 0; k < 3; k++) {
		const next = (k + 1) % 3;
		out.index.push(
			first + k,
			first + next,
			first + 3 + k,
			first + next,
			first + 3 + next,
			first + 3 + k,
		);
	}
}

const flowerOf = {
	fine: fineFlower,
	plain: plainFlower,
	coarse: coarseFlower,
} as const satisfies Record<FormName, unknown>;

/**
 * A form of a sprig `long` metres from foot to tip. The same flower or leaf has the same `own` number in
 * all of them.
 */
export function sprigForm(
	{ twigs, flowers, leaves }: Sprig,
	long: number,
	blade: number,
	form: FormName,
) {
	const out = former(long);
	const heart: V = [0, long / 2, 0];
	for (const { from, to, radius, rank } of twigs)
		if (form === "fine" || rank < 2) {
			const outside = length(sub(to, heart)) / (long / 2);
			twig(out, from, to, radius, 0.45 + 0.4 * Math.min(1, outside));
		}
	const own = (i: number) => (i * 0.6180339887) % 1;
	flowers.forEach((flower, i) => flowerOf[form](out, flower, own(i)));
	leaves.forEach((leaf, i) => leafBlade(out, leaf, blade, own(i), form));
	return out.form();
}
