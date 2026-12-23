/**
 * What crowds a market street: stalls along the fronts, posts with lamps before them, machines and
 * bins in clumps, and steam. None of it comes within reach of the walking line.
 */
import {
	Kind,
	LAMPS,
	inks,
	wallAt,
	type Road,
	type Side,
	type Tint,
} from "./kinds";
import { randomOf, scale, type Draft } from "./writer";

/** Metres of road to each stall on a side. */
const STALLS = 15;
/** Metres from the wall to the back of a stall or a machine: clear of the posts and the boards. */
const BACK = 0.55;
/** The mouth of a stall's pot, on the stall (its foot at the back, +z to the front). */
const STEAM = [0.78, 1.36, 0.42] as const;
/** Metres from the road's middle to the posts before the stalls. */
const POSTS = 2.6;
/** Steam vents a block has at most. */
const VENTS = 4;

export type Stall = {
	s: number;
	side: Side;
	/** Half of its width, in metres. */
	half: number;
	size: readonly [number, number, number];
};
/** The stalls whose middles lie from `from` to `to`, by their place alone. */
export function stallsBetween(road: Road, from: number, to: number) {
	const stalls: Stall[] = [];
	for (const side of [-1, 1] as Side[])
		for (let k = Math.floor((from - 8) / STALLS); k * STALLS < to + 8; k++) {
			const random = randomOf(road.seed, k, side, 51);
			let s = (k + 0.5) * STALLS + (random() - 0.5) * 2;
			const size = [
				0.9 + random() * 0.25,
				0.92 + random() * 0.12,
				0.9 + random() * 0.2,
			] as const;
			const half = 1.6 * size[0];
			if (s < 0) continue;
			const list = road.stretches(Math.max(0, s - 8), s + 8);
			const i = list.findIndex((g) => s >= g.from && s < g.to);
			const seg = list[i];
			if (seg?.district !== "market") continue;
			// The open side has the street lamps: a stall stands beside a post, not on it.
			const post = Math.round(s / LAMPS) * LAMPS;
			if (side === seg.open && Math.abs(s - post) < half + 0.5)
				s = post + (s < post ? -1 : 1) * (half + 0.5);
			const low = seg.from + (seg.begins ? 3 : 0.2);
			const high = seg.to - (list[i + 1]?.begins ? 3 : 0.2);
			if (s >= from && s < to && s - half >= low && s + half <= high)
				stalls.push({ s, side, half, size });
		}
	return stalls;
}

const crates: Tint[] = [
	inks.dark,
	inks.concrete,
	[0.3, 0.33, 0.3],
	[0.36, 0.27, 0.2],
];
const awnings: Tint[] = [
	[0.42, 0.2, 0.18],
	[0.22, 0.3, 0.32],
	[0.46, 0.36, 0.2],
	[0.3, 0.26, 0.34],
];
export const casings: Tint[] = [
	inks.cream,
	[0.24, 0.38, 0.42],
	[0.45, 0.22, 0.22],
	[0.47, 0.39, 0.26],
];
export function pick(list: readonly Tint[], roll: number) {
	return list[Math.floor(roll * list.length)]!;
}

/** The stalls of a block with their bins and steam, then the block's machines. */
export function stalls(draft: Draft, s0: number, s1: number) {
	const { road } = draft;
	for (const stall of stallsBetween(road, s0, s1)) {
		const { s, side, half, size } = stall;
		const random = randomOf(road.seed, Math.round(s * 4), side, 52);
		const back = side * (wallAt("market", side, side) - BACK);
		draft.prop("stall", s, back, 0, { size, tint: pick(awnings, random()) });
		const front = back - side * 1.7 * size[2];
		draft.glow(
			side,
			s - half,
			s + half,
			0.9,
			2.3,
			inks.warm,
			0.6 + random() * 0.2,
		);
		if (draft.block.vents.length < VENTS)
			draft.vent(
				s - side * STEAM[0] * size[0],
				back - side * STEAM[2] * size[2],
				STEAM[1] * size[1],
				// (No higher than the awning over it.)
				1.05 + 0.25 * random(),
			);
		stacks(draft, s - half - 0.36, front, side, random);
		if (random() < 0.6)
			draft.prop("bin", s + half + 0.55, front + side * 0.6, 0, {
				tint: random() < 0.25 ? inks.rail : inks.dark,
				loose: true,
			});
	}
	machines(draft, s0, s1);
}

/** Crates piled against the side of a stall one comes up to, to hide its blank board. */
function stacks(
	draft: Draft,
	s: number,
	front: number,
	side: Side,
	random: () => number,
) {
	for (const [off, high] of [
		[0.4, 1 + Math.floor(random() * 2)],
		[1.15, 2 + Math.floor(random() * 2)],
	] as const) {
		const at = s + (random() - 0.5) * 0.12;
		const u = front + side * off;
		const yaw = (random() - 0.5) * 0.3;
		const tint = pick(crates, random());
		let h = 0;
		for (let i = 0; i < high; i++) {
			const tall = 0.34 + random() * 0.16;
			const width = 0.62 - i * 0.07 + random() * 0.08;
			draft.box(
				at,
				u,
				h,
				[width, tall, width + 0.08],
				Kind.crate,
				scale(i ? pick(crates, random()) : tint, 0.85 + random() * 0.3),
				{ yaw },
			);
			h += tall;
		}
		draft.foot(at, u, [0.64, 0.72, h], tint, yaw);
	}
}

/** Metres from one vending machine to the next: they are 1.05 m wide, and not set down quite true. */
const APART = 1.2;
/** Up to two vending machines a block, two of them side by side, with a bin. */
function machines(draft: Draft, s0: number, s1: number) {
	const { road } = draft;
	const random = randomOf(road.seed, draft.block.index, 53);
	const roll = random();
	const count = roll < 0.25 ? 0 : roll < 0.6 ? 1 : 2;
	if (!count) return;
	for (let attempt = 0; attempt < 6; attempt++) {
		const s = s0 + 1 + random() * (s1 - s0 - 5);
		const side: Side = random() < 0.5 ? 1 : -1;
		const list = road.stretches(Math.max(0, s - 8), s + 8);
		const i = list.findIndex((g) => s >= g.from && s < g.to);
		const seg = list[i];
		const end = s + count * APART + 0.6;
		if (seg?.district !== "market") continue;
		if (
			s - 1 < seg.from + (seg.begins ? 3 : 0) ||
			end > seg.to - (list[i + 1]?.begins ? 3 : 0)
		)
			continue;
		const post = Math.round(s / LAMPS) * LAMPS;
		if (side === seg.open && post > s - 1 && post < end + 0.5) continue;
		const taken = stallsBetween(road, s - 6, end + 6).some(
			(o) =>
				o.side === side &&
				o.s + o.half + 1 > s - 0.6 &&
				o.s - o.half < end + 0.4,
		);
		if (taken) continue;
		const u = side * (wallAt("market", side, side) - BACK);
		for (let n = 0; n < count; n++)
			draft.prop("vending", s + n * APART, u, 0, {
				tint: pick(casings, random()),
				turn: (random() - 0.5) * 0.14,
			});
		draft.glow(
			side,
			s - 0.5,
			s + count * APART - 0.6,
			0.6,
			1.8,
			inks.cold,
			0.5,
		);
		if (random() < 0.6)
			draft.prop("bin", s + count * APART - 0.1, u, 0, {
				tint: inks.dark,
				loose: true,
			});
		return;
	}
}

/** Posts with amber lamps along the walking way, two or three together. */
export function posts(draft: Draft, from: number, to: number) {
	if (draft.coarse) return;
	const every = 16;
	for (const side of [-1, 1] as Side[])
		for (let k = Math.floor((from - 12) / every); k * every < to; k++) {
			const random = randomOf(draft.road.seed, k, side, 54);
			const first = (k + 0.5) * every + (random() - 0.5) * 4;
			const count = random() < 0.5 ? 2 : 3;
			for (let i = 0; i < count; i++) {
				const s = first + i * 1.3;
				if (s < from || s >= to) continue;
				const u = side * POSTS;
				draft.box(s, u, 0, [0.18, 0.95, 0.18], Kind.metal, inks.dark);
				draft.box(s, u, 0.7, [0.2, 0.13, 0.2], Kind.lamp, inks.amber);
				draft.foot(s, u, [0.18, 0.18, 0.95], inks.dark);
			}
		}
}

/** Up to two vents more in a block: off a low air conditioner, or out of a gutter. */
export function steam(draft: Draft, s0: number, s1: number) {
	if (draft.coarse) return;
	const { road, block } = draft;
	const random = randomOf(road.seed, block.index, 55);
	const roll = random();
	const count = Math.min(
		roll < 0.35 ? 0 : roll < 0.75 ? 1 : 2,
		VENTS - block.vents.length,
	);
	const low = block.props.filter(
		(p) => p.name === "cooler" && p.at[1] - road.at(s0).y < 3,
	);
	for (let n = 0; n < count; n++) {
		const s = s0 + random() * (s1 - s0);
		if (road.at(s).district !== "market") continue;
		const height = 1.5 + random() * 1.5;
		const cooler = n === 0 ? low[Math.floor(random() * low.length)] : undefined;
		if (cooler) {
			const [x, y, z] = cooler.at;
			block.vents.push({ at: [x, y + 0.85, z], height, seed: cooler.seed });
			continue;
		}
		const side: Side = random() < 0.5 ? 1 : -1;
		draft.vent(s, side * (wallAt("market", side, side) - 0.3), 0.02, height);
	}
}

/** A colour for a run of pipes or cables. */
export function lineTint(roll: number): Tint {
	return roll < 0.45
		? inks.rust
		: roll < 0.75
			? scale(inks.dark, 1.2)
			: inks.concrete;
}
