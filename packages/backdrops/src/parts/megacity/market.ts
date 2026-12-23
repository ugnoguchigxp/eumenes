/**
 * What crowds a market street: stalls along the fronts, posts with lamps before them, machines and
 * bins in clumps, and steam. None of it comes within reach of the walking line.
 */
import type { Span } from "./kerb";
import {
	BLOCK,
	LAMPS,
	inks,
	sections,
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
const POSTS = sections.market.right - 2.8;
/** Steam vents a block has at most. */
const VENTS = 4;

type Stall = {
	s: number;
	side: Side;
	/** Half of its width, in metres of `s`: more than it is wide on the inside of a bend. */
	half: number;
	/** Metres along the wall that one metre of `s` is. */
	stretch: number;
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
			if (s < 0) continue;
			const back = side * (wallAt("market", side, side) - BACK);
			const stretch = 1 - road.at(s).bend * back;
			const half = (1.6 * size[0]) / stretch;
			const list = road.stretches(Math.max(0, s - 8), s + 8);
			const i = list.findIndex((g) => s >= g.from && s < g.to);
			const seg = list[i];
			if (seg?.district !== "market") continue;
			// The open side has the street lamps: a stall stands beside a post, not on it.
			const post = Math.round(s / LAMPS) * LAMPS;
			const off = half + 0.5 / stretch;
			if (side === seg.open && Math.abs(s - post) < off)
				s = post + (s < post ? -1 : 1) * off;
			const low = seg.from + (seg.begins ? 3 : 0.2);
			const high = seg.to - (list[i + 1]?.begins ? 3 : 0.2);
			if (s >= from && s < to && s - half >= low && s + half <= high)
				stalls.push({ s, side, half, stretch, size });
		}
	return stalls;
}

const crates: Tint[] = [
	[0.42, 0.44, 0.47],
	[0.28, 0.31, 0.37],
	[0.27, 0.38, 0.42],
	[0.45, 0.34, 0.22],
];
/** Metres that a crate is high. */
export const CRATE = 0.34;
const seats: Tint[] = [
	[0.56, 0.57, 0.58],
	[0.24, 0.33, 0.37],
	[0.36, 0.3, 0.42],
];
const awnings: Tint[] = [
	[0.24, 0.33, 0.38],
	[0.32, 0.28, 0.41],
	[0.38, 0.25, 0.3],
	[0.27, 0.35, 0.33],
];
/** Most drinks machines are white. */
const machinery: Tint[] = [
	[0.78, 0.78, 0.77],
	[0.72, 0.75, 0.77],
	[0.78, 0.77, 0.74],
	[0.25, 0.27, 0.32],
	[0.28, 0.4, 0.5],
];
export const casings: Tint[] = [
	[0.52, 0.53, 0.54],
	[0.26, 0.36, 0.4],
	[0.33, 0.33, 0.38],
	[0.42, 0.4, 0.38],
];
export function pick(list: readonly Tint[], roll: number) {
	return list[Math.floor(roll * list.length)]!;
}

/** The stalls with their crates, bins and steam. */
export function stalls(draft: Draft, { s0, s1, from, to }: Span) {
	const { road } = draft;
	const all = stallsBetween(road, from, to).map((stall) => {
		const { side, size } = stall;
		const back = side * (wallAt("market", side, side) - BACK);
		return { ...stall, back, front: back - side * 1.7 * size[2] };
	});
	// Every stall has its place before any crate or bin.
	for (const { s, back, front, size } of all)
		draft.hold(s, (back + front) / 2, 3.2 * size[0], 1.7 * size[2]);
	for (const stall of all) {
		const { s, side, half, stretch, size, back, front } = stall;
		const random = randomOf(road.seed, Math.round(s * 4), side, 52);
		const own = s >= s0 && s < s1;
		stacks(draft, own, s - half, front, side, stretch, random);
		const beside = s + half + 0.5 / stretch;
		const bin =
			random() < 0.6 &&
			draft.claim(beside, front + side * 0.9, BIN_WIDE, BIN_DEEP);
		if (!own) continue;
		draft.prop("stall", s, back, 0, { size, tint: pick(awnings, random()) });
		stools(draft, stall, back);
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
		if (bin)
			draft.prop("bin", beside, front + side * 1.2, 0, {
				tint: random() < 0.25 ? inks.rail : inks.dark,
				loose: true,
			});
	}
}

/** Three before its counter, not quite in a row. */
function stools(draft: Draft, { s, side, stretch, size }: Stall, back: number) {
	const random = randomOf(draft.road.seed, Math.round(s * 4), side, 56);
	const tint = pick(seats, random());
	for (const x of [-0.94, -0.02, 0.9])
		draft.prop(
			"stool",
			s - (side * (x * size[0] + (random() - 0.5) * 0.14)) / stretch,
			back - side * (1.49 * size[2] + (random() - 0.5) * 0.1),
			0,
			{ tint, turn: random() * 3 },
		);
}

/** Crates piled against the side of a stall one comes up to, to hide its blank board. */
function stacks(
	draft: Draft,
	/** They stand in the block that is being written. */
	own: boolean,
	/** Where the stall ends. */
	end: number,
	front: number,
	side: Side,
	stretch: number,
	random: () => number,
) {
	for (const [off, high] of [
		[0.4, 1 + Math.floor(random() * 2)],
		[1.24, 2 + Math.floor(random() * 2)],
	] as const) {
		const at = end - (0.46 + random() * 0.1) / stretch;
		const u = front + side * off;
		const yaw = (random() - 0.5) * 0.24;
		const tint = pick(crates, random());
		if (!draft.claim(at, u, 0.7, 0.78) || !own) continue;
		let h = 0;
		for (let i = 0; i < high; i++) {
			const wide = 0.94 + random() * 0.08;
			// Fruit only where one can see it.
			const name = i === high - 1 && random() < 0.55 ? "produce" : "crate";
			draft.prop(name, at, u, h, {
				size: [wide, 1, wide],
				tint: scale(i ? pick(crates, random()) : tint, 1.1 + random() * 0.3),
				turn: yaw + (random() - 0.5) * 0.1,
			});
			h += CRATE;
		}
		draft.foot(at, u, [0.64, 0.72, h], tint, yaw);
	}
}

/** Metres from one vending machine to the next: they are 1 m wide, and not set down quite true. */
const APART = 1.2;
/** What a bin takes of the ground, set down a little to either side of its place. */
const [BIN_WIDE, BIN_DEEP] = [0.92, 0.66];
/** Up to two vending machines in the block from `s0`, two of them side by side, with a bin. */
export function machines(draft: Draft, s0: number) {
	const { road } = draft;
	if (s0 < 0) return;
	const random = randomOf(road.seed, s0 / BLOCK, 53);
	const own = s0 === draft.block.index * BLOCK;
	const roll = random();
	const count = roll < 0.25 ? 0 : roll < 0.6 ? 1 : 2;
	if (!count) return;
	for (let attempt = 0; attempt < 6; attempt++) {
		const s = s0 + 1 + random() * (BLOCK - 5);
		const side: Side = random() < 0.5 ? 1 : -1;
		const list = road.stretches(Math.max(0, s - 8), s + 8);
		const i = list.findIndex((g) => s >= g.from && s < g.to);
		const seg = list[i];
		if (seg?.district !== "market") continue;
		const u = side * (wallAt("market", side, side) - BACK);
		const apart = APART / (1 - seg.bend * u);
		const end = s + (count + 0.5) * apart;
		if (
			s - 1 < seg.from + (seg.begins ? 3 : 0) ||
			end > seg.to - (list[i + 1]?.begins ? 3 : 0)
		)
			continue;
		// The bin comes after them.
		const wide = (count + 1) * APART;
		const middle = s + (count / 2) * apart;
		// (And the wall behind them: what hangs there would look grown together with them.)
		if (!draft.claim(middle, u - side * 0.1, wide, 1.56)) continue;
		if (!own) return;
		for (let n = 0; n < count; n++)
			draft.prop("vending", s + n * apart, u, 0, {
				tint: pick(machinery, random()),
				turn: (random() - 0.5) * 0.14,
			});
		draft.glow(
			side,
			s - 0.5,
			s + count * apart - 0.6,
			0.6,
			1.8,
			inks.cold,
			0.5,
		);
		if (random() < 0.6)
			draft.prop("bin", s + (count - 0.08) * apart, u, 0, {
				tint: inks.dark,
				loose: true,
			});
		return;
	}
}

/** Posts with amber lamps along the walking way, two or three together. */
export function posts(draft: Draft, { s0, s1, from, to }: Span) {
	const every = 16;
	for (const side of [-1, 1] as Side[])
		for (let k = Math.floor((from - 12) / every); k * every < to; k++) {
			const random = randomOf(draft.road.seed, k, side, 54);
			const first = (k + 0.5) * every + (random() - 0.5) * 4;
			const count = random() < 0.5 ? 2 : 3;
			for (let i = 0; i < count; i++) {
				const s = first + i * 1.3;
				if (s < from || s >= to || draft.road.at(s).district !== "market")
					continue;
				const u = side * POSTS;
				if (!draft.claim(s, u, 0.18, 0.18) || s < s0 || s >= s1) continue;
				draft.prop("bollard", s, u, 0, { tint: scale(inks.dark, 1.15) });
				draft.foot(s, u, [0.18, 0.18, 0.95], inks.dark);
			}
		}
}

/** Up to two vents more in a block of the narrow streets: off a low air conditioner, or out of a gutter. */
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
		const { district, open } = road.at(s);
		if (sections[district].far || sections[district].roof) continue;
		const height = 1.5 + random() * 1.5;
		const cooler = n === 0 ? low[Math.floor(random() * low.length)] : undefined;
		if (cooler) {
			const [x, y, z] = cooler.at;
			block.vents.push({ at: [x, y + 0.85, z], height, seed: cooler.seed });
			continue;
		}
		const side: Side = random() < 0.5 ? 1 : -1;
		// (In a neon street machines stand against the walls: it comes up before them.)
		const off = district === "neon" ? 1.4 : 0.3;
		draft.vent(s, side * (wallAt(district, open, side) - off), 0.02, height);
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
