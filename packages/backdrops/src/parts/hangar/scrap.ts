/** The scrapyard: what is left of machines lies in heaps to either side, is pressed into bales, and waits to be melted down. */
import { BLOCK, type Side } from "../megacity/kinds";
import { randomOf, scale } from "../megacity/writer";
import { sides } from "./built";
import {
	DOOR,
	Kind,
	Out,
	SCRAP,
	inks,
	long,
	mastSide,
	type Hangar,
} from "./kinds";

const { half: WIDE, high: HIGH, lamps, mast } = SCRAP;
/** Metres from column to column, and from girder to girder overhead. */
const COLUMNS = 8;
/** A bale: how long, wide and high; as many stand on one another at the wall. */
const BALE = { long: 1.62, wide: 1.2, high: 1.08, most: 4 } as const;
/** The crane: how far into the yard, how high its girders and its rails lie, how far off the way its claw hangs, and from where. */
const CRANE = { at: 60, high: 9.9, rail: 9.2, aside: 8.6, claw: 7.4 } as const;
/** Colours that drums and cases once had. */
const faded = [inks.ochre, inks.green, inks.blue, inks.rust, inks.pale];

/**
 * What may lie along one side of a block. `at`: from metres along the block. It answers where by the way it leaves
 * room for litter: how far along, and how large.
 */
type Lot = (lot: {
	d: Hangar;
	at: (along: number) => number;
	side: Side;
	random: () => number;
}) => readonly (readonly [along: number, size: number])[];

const heap = (
	{ d, at, side, random }: Parameters<Lot>[0],
	name: "heapa" | "heapb",
	along: number,
	off: number,
	size = 1,
) => {
	const by = size * (0.92 + random() * 0.16);
	d.prop(name, at(along), side * off, 0, {
		turn: random() < 0.5 ? Math.PI : 0,
		size: [by, by * (0.9 + random() * 0.25), by],
		tint: inks.own,
	});
};
const lying = (
	{ d, at, side, random }: Parameters<Lot>[0],
	name: "wrecktorso" | "wreckhead" | "wreckarm" | "wreckleg",
	along: number,
	off: number,
	turn = 0,
	more = 0.5,
) =>
	d.prop(name, at(along), side * off, 0, {
		turn: turn + (random() - 0.5) * more,
		tint: inks.own,
	});
/** Oil drums that nobody has fetched, side by side. */
function drums(
	{ d, at, side, random }: Parameters<Lot>[0],
	along: number,
	off: number,
	count: number,
) {
	for (let i = 0; i < count; i++) {
		const tint = faded[Math.floor(random() * faded.length)]!;
		const s = at(along + (i % 3) * 0.64 + (i > 2 ? 0.32 : 0));
		const u = side * (off + (i > 2 ? 0.56 : 0));
		d.round(s, u, 0, [0.58, 0.88, 0.58], Kind.pipe, tint);
		for (const h of [0.28, 0.58])
			d.round(s, u, h, [0.61, 0.03, 0.61], Kind.pipe, tint);
	}
}
/** Bales upon bales, fewer the nearer to the way: each stands on another one or on the floor. */
function bales(
	{ d, at, side, random }: Parameters<Lot>[0],
	along: number,
	columns: number,
) {
	for (let row = 0; row < 3; row++)
		for (let i = 0; i < columns; i++) {
			const most = BALE.most - row - (i === 0 || i === columns - 1 ? 1 : 0);
			const high = Math.max(row ? 0 : 1, most - (random() < 0.4 ? 1 : 0));
			for (let k = 0; k < high; k++)
				d.prop(
					"bale",
					at(along + i * BALE.long),
					side * (WIDE - 1.1 - row * BALE.wide),
					k * BALE.high,
					{
						turn: (random() < 0.5 ? Math.PI : 0) + (random() - 0.5) * 0.08,
						tint: inks.own,
					},
				);
		}
}

/** One that sits against the wall, as it was left. */
const sitting: Lot = (lot) => {
	const { d, at, side } = lot;
	for (const name of [
		"hulkbody",
		"hulkseat",
		"hulkarm",
		"hulkleft",
		"hulkright",
	] as const)
		d.prop(name, at(12), side * (WIDE - 0.04), 0, { tint: inks.own });
	heap(lot, "heapb", 5, 10.6, 0.88);
	heap(lot, "heapa", 19.3, 11, 0.7);
	lying(lot, "wreckarm", 19.6, 6.4, 0.3);
	drums(lot, 5.4, 5.9, 4);
	return [[2.85, 1]];
};
const chest: Lot = (lot) => {
	heap(lot, "heapa", 16.6, 10.5);
	heap(lot, "heapb", 5.7, 11.1);
	lying(lot, "wrecktorso", 8.4, 8.2, 0.4);
	lying(lot, "wreckhead", 17.4, 5.9, 0.6);
	return [
		[3, 1],
		[8.6, 1],
		[20.9, 1],
	];
};
const limbs: Lot = (lot) => {
	heap(lot, "heapa", 6.3, 10.6);
	heap(lot, "heapb", 17.5, 11);
	lying(lot, "wreckleg", 15.6, 6.8, 0.1, 0.24);
	lying(lot, "wreckhead", 5.2, 6.1, 2.4);
	drums(lot, 1.6, 5.8, 3);
	return [[7.6, 0.6]];
};
const pressed: Lot = (lot) => {
	bales(lot, 2.2, 7);
	heap(lot, "heapa", 18, 10.5, 0.95);
	lying(lot, "wreckarm", 17.6, 6, 2.9);
	return [
		[3, 1],
		[8.6, 1],
	];
};
/** A frame of four posts, rams that push a plate down on what lies on its bed, and the belt that carries the bales off. */
const press: Lot = (lot) => {
	const { d, at, side } = lot;
	const [s, u] = [at(17), side * 10.6];
	d.box(s, u, 0, [5.4, 1, 3], Kind.crate, scale(inks.dark, 1.3), { seed: 1 });
	d.box(s, u - side * 1.52, 0.78, [5.4, 0.22, 0.06], Kind.stripe, inks.hazard);
	for (const a of [-2.4, 2.4])
		for (const b of [-1.25, 1.25])
			d.box(s + a, u + b, 1, [0.46, 4.9, 0.46], Kind.beam, inks.ochre);
	d.box(s, u, 5.9, [5.6, 1.2, 3.3], Kind.beam, inks.ochre);
	d.box(s, u, 7.1, [3.2, 0.5, 1.8], Kind.crate, inks.steel);
	d.box(s, u, 3.1, [4.2, 0.5, 2.3], Kind.beam, inks.steel);
	d.box(s, u - side * 1.17, 3.14, [4.2, 0.3, 0.05], Kind.stripe, inks.hazard);
	for (const a of [-1.2, 1.2]) {
		d.round(s + a, u, 4.5, [0.95, 1.4, 0.95], Kind.pipe, inks.dark);
		d.round(s + a, u, 3.6, [0.52, 0.9, 0.52], Kind.pipe, inks.pale);
		// Its oil comes out of the floor behind it, and goes over the beam to the rams.
		d.round(s + a, u + side * 1.8, 0, [0.16, 7.42, 0.16], Kind.pipe, inks.rust);
		d.box(
			s + a,
			u + side * 1.36,
			7.26,
			[0.16, 0.16, 1.04],
			Kind.beam,
			inks.rust,
		);
	}
	// What it is about to press, on its bed.
	d.prop("heapb", s, u, 1, { size: [0.5, 0.42, 0.42], tint: inks.own });
	// The belt, on legs, with what came out last.
	const [from, to] = [at(5.4), at(14.3)];
	const middle = (from + to) / 2;
	d.box(middle, u, 0.72, [to - from, 0.14, 1.3], Kind.plate, inks.dark);
	for (const b of [-0.72, 0.72])
		d.box(middle, u + b, 0.62, [to - from, 0.32, 0.1], Kind.beam, inks.ochre);
	for (let a = from + 0.5; a < to; a += 1.8)
		for (const b of [-0.6, 0.6])
			d.box(a, u + b, 0, [0.12, 0.64, 0.12], Kind.beam, inks.steel);
	for (const a of [6.8, 11.9])
		d.prop("bale", at(a), u, 0.86, { tint: inks.own });
	d.box(at(21.4), side * 8.3, 0, [0.9, 1.7, 0.6], Kind.crate, inks.green, {
		seed: 3,
	});
	bales(lot, 1.6, 2);
	lying(lot, "wreckhead", 9.4, 6.4, 1.2);
	return [
		[3, 1],
		[14.8, 1],
		[20.2, 1],
	];
};
const mounds: Lot = (lot) => {
	heap(lot, "heapb", 6.1, 10.9, 1.08);
	heap(lot, "heapa", 13, 10.8, 1.06);
	heap(lot, "heapb", 19.1, 11.2, 0.86);
	lying(lot, "wreckarm", 6.8, 6.6, 0.2);
	drums(lot, 13.2, 5.5, 5);
	return [
		[17, 1],
		[21.1, 1],
	];
};
/** What lies on either side of each of the yard's blocks: one machine sits there, one press stands there. */
export function lotsOf(seed: number, from: number) {
	const random = randomOf(seed, from, 431);
	const some = [chest, limbs, pressed, mounds, chest, limbs];
	for (let i = some.length - 1; i > 0; i--) {
		const k = Math.floor(random() * (i + 1));
		[some[i], some[k]] = [some[k]!, some[i]!];
	}
	// Either on the side its block's mast lights, and one across the way from the other; the third block is the crane's.
	const [odd, even] = [random() < 0.5 ? 1 : 3, 0];
	const [sits, stands] = random() < 0.5 ? [odd, even] : [even, odd];
	const lit = (block: number, side: Side) =>
		side === mastSide(from + block * BLOCK);
	return Array.from({ length: long.scrap / BLOCK }, (_, block) =>
		sides.map((side) => ({
			side,
			lot:
				block === sits && lit(block, side)
					? sitting
					: block === stands && lit(block, side)
						? press
						: some.pop()!,
		})),
	);
}

export function scrapyard(
	d: Hangar,
	from: number,
	to: number,
	s0: number,
	s1: number,
) {
	const middle = (s0 + s1) / 2;
	d.box(middle, 0, -0.2, [BLOCK, 0.2, 2 * WIDE + 0.2], Kind.yard, inks.floor);
	room(d, s0, s1, from === s0);
	if (from === s0) end(d, from, 1);
	if (to === s1) end(d, to, -1);
	crane(d, from, s0, s1);
	const lit = mastSide(s0);
	const [s, u] = [middle, lit * mast.aside];
	d.box(s, u, 0, [0.9, 0.12, 0.9], Kind.beam, inks.dark);
	d.round(s, u, 0.1, [0.1, mast.high, 0.1], Kind.pipe, inks.ochre);
	d.box(s, u, mast.high, [1.3, 0.5, 0.2], Kind.beam, inks.dark);
	for (const k of [-0.34, 0.34])
		d.box(
			s + k,
			u + lit * 0.12,
			mast.high + 0.06,
			[0.54, 0.38, 0.05],
			Kind.lamp,
			inks.warm,
		);
	for (const { side, lot } of lotsOf(d.road.seed, from)[(s0 - from) / BLOCK]!) {
		const random = randomOf(d.road.seed, s0, side, 433);
		// Small things that fell off were pushed aside to where there is room.
		for (const [along, size] of lot({
			d,
			side,
			random,
			at: (along) => s0 + along,
		}))
			d.prop(
				"litter",
				s0 + along + (random() - 0.5) * 0.6,
				side * (4.4 + random() * 0.5),
				0,
				{
					turn: random() < 0.5 ? Math.PI : 0,
					size: [size, size, size],
					tint: inks.own,
				},
			);
	}
}

/** Walls of plates between columns, pipes along them, and the ceiling with its lamps. From outside only the walls and the roof show: they reach over the edges of the rest. */
function room(d: Hangar, s0: number, s1: number, first: boolean) {
	const middle = (s0 + s1) / 2;
	for (const side of sides) {
		d.box(
			middle,
			side * (WIDE + 0.2),
			-0.3,
			[BLOCK, HIGH + 0.7, 0.4],
			Kind.wall,
			scale(inks.wall, 1.25),
			{ flag: Out.side },
		);
		for (let s = s0; s < s1; s += COLUMNS) {
			const at = first && s === s0 ? s + 0.8 : s;
			d.box(
				at,
				side * (WIDE - 0.14),
				0,
				[0.5, HIGH, 0.28],
				Kind.beam,
				inks.steel,
			);
			d.box(
				at,
				side * (WIDE - 0.5),
				CRANE.rail - 0.3,
				[0.36, 0.3, 1],
				Kind.beam,
				inks.steel,
			);
		}
		for (const [h, r, off, tint] of [
			[7, 0.36, 0.22, inks.rust],
			[7.6, 0.16, 0.12, inks.copper],
			[8.1, 0.22, 0.16, inks.steel],
		] as const)
			d.box(middle, side * (WIDE - off), h, [BLOCK, r, r], Kind.tube, tint);
		d.box(
			middle,
			side * (WIDE - 0.8),
			CRANE.rail,
			[BLOCK, 0.6, 0.36],
			Kind.beam,
			scale(inks.ochre, 0.8),
		);
	}
	d.box(middle, 0, HIGH, [BLOCK, 0.3, 2 * WIDE + 0.2], Kind.wall, inks.dark, {
		flag: Out.up,
	});
	for (let s = s0 + COLUMNS / 2; s < s1; s += COLUMNS)
		d.box(s, 0, HIGH - 0.7, [0.34, 0.7, 2 * WIDE], Kind.beam, inks.steel);
	for (const u of [-9, -4.6, 4.6, 9])
		d.box(middle, u, HIGH - 0.95, [BLOCK, 0.3, 0.2], Kind.beam, inks.steel);
	d.box(middle, 6.8, HIGH - 1.5, [BLOCK, 0.7, 0.7], Kind.tube, inks.rust);
	for (let s = s0 + lamps.every / 2; s < s1; s += lamps.every) {
		d.box(s, 0, lamps.high, [2.2, 0.1, 0.7], Kind.lamp, inks.lamp);
		d.box(s, 0, lamps.high + 0.1, [2.4, 0.2, 0.86], Kind.beam, inks.dark);
		for (const k of [-0.9, 0.9])
			d.box(
				s + k,
				0,
				lamps.high + 0.3,
				[0.05, HIGH - 0.3 - lamps.high, 0.05],
				Kind.beam,
				inks.steel,
			);
	}
}

/** The wall that closes it at `s`, the way through it; `inward`: 1 if the yard lies beyond. */
function end(d: Hangar, s: number, inward: Side) {
	const at = s + inward * 0.18;
	const put = (u: number, h: number, wide: number, high: number) =>
		d.box(at, u, h, [0.4, high, wide], Kind.wall, inks.wall, {
			flag: inward > 0 ? Out.back : Out.on,
		});
	const beside = WIDE + 0.6 - DOOR.half;
	for (const side of sides)
		put(side * (DOOR.half + beside / 2), -0.3, beside, HIGH + 0.7);
	put(0, DOOR.high, 2 * DOOR.half, HIGH + 0.4 - DOOR.high);
	const face = s + inward * 0.5;
	for (const side of sides)
		d.box(
			face,
			side * (DOOR.half + 0.17),
			0,
			[0.36, DOOR.high + 0.34, 0.34],
			Kind.stripe,
			inks.hazard,
		);
	d.box(
		face,
		0,
		DOOR.high,
		[0.36, 0.34, 2 * DOOR.half],
		Kind.stripe,
		inks.hazard,
	);
	d.box(face, 0, DOOR.high + 0.55, [0.2, 0.16, 1.1], Kind.lamp, inks.lamp);
	for (const u of [-9.4, -4.7, 4.7, 9.4])
		d.box(face, u, 0, [0.3, HIGH - 0.8, 0.4], Kind.beam, inks.steel);
	for (const h of [4.4, 8.4])
		d.box(face, 0, h, [0.26, 0.4, 2 * WIDE - 0.6], Kind.beam, inks.steel);
}

/** A crane on rails along the walls; its claw holds a bale over one of the heaps, never over the way. */
function crane(d: Hangar, from: number, s0: number, s1: number) {
	const s = from + CRANE.at;
	if (s < s0 || s >= s1) return;
	const reach = 2 * (WIDE - 0.8);
	for (const k of [-0.8, 0.8])
		for (const [h, high, thick] of [
			[CRANE.high, 1, 0.14],
			[CRANE.high - 0.06, 0.12, 0.44],
			[CRANE.high + 0.94, 0.12, 0.44],
		] as const)
			d.box(s + k, 0, h, [thick, high, reach], Kind.beam, inks.ochre);
	for (const side of sides)
		d.box(
			s,
			side * (WIDE - 0.8),
			CRANE.rail + 0.6,
			[2.6, 0.5, 0.5],
			Kind.beam,
			inks.dark,
		);
	const u = (randomOf(d.road.seed, from, 7)() < 0.5 ? -1 : 1) * CRANE.aside;
	d.box(s, u, CRANE.high + 1.06, [2.3, 0.6, 1.9], Kind.crate, inks.ochre);
	for (const k of [-0.14, 0.14])
		d.round(
			s + k,
			u,
			CRANE.claw - 0.05,
			[0.05, CRANE.high + 1.1 - CRANE.claw, 0.05],
			Kind.pipe,
			inks.dark,
		);
	d.prop("claw", s, u, CRANE.claw, { tint: inks.own });
	d.prop("bale", s, u, CRANE.claw - 2.78, { tint: inks.own });
}
