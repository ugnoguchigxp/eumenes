/** What melts the scrap down, along one side of the scrapyard (./scrap.ts): the furnace, and the moulds that the melt goes into. */
import { BLOCK, type Side } from "../megacity/kinds";
import { randomOf, scale } from "../megacity/writer";
import { Kind, inks, type Hangar } from "./kinds";
import { bales, drums, heap, type Lot } from "./lots";

/** The files are made by scripts/hangar/smelter.py. */
export const smelterNames = [
	/** An arc furnace: its vessel in a cradle, a door to either side and a spout to the way; its lid with what hangs from the masts behind it. */
	"furnace",
	"furnacetop",
	/** What the melt runs into, on its car. */
	"ladle",
	/** A mould, and what comes out of it: in a stack. */
	"mould",
	"ingots",
	/** What floated on the melt is thrown away in it. */
	"slagpot",
] as const;
export type SmelterName = (typeof smelterNames)[number];

/** The furnace: how far along its block and off the way; how far out of its middle its spout ends, and how high (as in smelter.py). */
const FURNACE = {
	along: 18.2,
	aside: 10.4,
	lip: 3.62,
	high: 2.08,
	door: 2.98,
} as const;
/** The belt that takes the bales in at its door. */
export const BELT = { aside: FURNACE.aside, high: 3 } as const;
/** The rails from below its spout to the moulds: how far off the way, and how far apart. */
const TRACK = {
	aside: FURNACE.aside - FURNACE.lip - 0.06,
	half: 0.72,
	high: 0.06,
} as const;
/** The moulds: where the first one stands in its block, how many there are, and how far from one to the next. */
const MOULDS = { along: 7.6, count: 12, every: 0.76, high: 0.12 } as const;
/** The blocks of the yard that the furnace and the moulds take. */
const [MELTS, CASTS] = [2, 3];

/** The side on which the yard that begins at `from` melts its scrap. */
export const meltSide = (seed: number, from: number): Side =>
	randomOf(seed, from, 439)() < 0.5 ? -1 : 1;
/** What lights the yard round it: how far along it, off the way and up, and how bright. */
export const meltsOf = (seed: number, from: number) => [
	{
		along: MELTS * BLOCK + FURNACE.along,
		u: meltSide(seed, from) * (TRACK.aside - 0.3),
		h: 1.75,
		bright: 2.3,
	},
	{
		along: CASTS * BLOCK + MOULDS.along + 2 * MOULDS.every,
		u: meltSide(seed, from) * TRACK.aside,
		h: 1.3,
		bright: 1.15,
	},
];

/** The rails, from `a` to `b` along the way. */
function rails(d: Hangar, side: Side, a: number, b: number) {
	for (const k of [-TRACK.half, TRACK.half])
		d.box(
			(a + b) / 2,
			side * (TRACK.aside + k),
			0,
			[b - a, TRACK.high, 0.09],
			Kind.beam,
			inks.steel,
		);
}

export const furnace: Lot = (lot) => {
	const { d, at, side, random } = lot;
	const [s, u] = [at(FURNACE.along), side * FURNACE.aside];
	d.prop("furnace", s, u, 0, { tint: inks.own });
	d.prop("furnacetop", s, u, 0, { tint: inks.own });
	// Its doors are open; round the electrodes the lid glows.
	for (const k of [-1, 1])
		d.box(s + k * 2.5, u, 3, [0.1, 1.2, 1.44], Kind.hot, inks.amber, {
			flag: k < 0 ? 8 : 7,
		});
	for (const [a, b] of [
		[0, -0.58],
		[-0.56, 0.36],
		[0.56, 0.36],
	] as const)
		d.round(
			s + a,
			u + side * b,
			5.5,
			[0.47, 0.05, 0.47],
			Kind.hot,
			inks.amber,
			{
				flag: 7,
			},
		);
	// The melt runs down the spout, and falls into the ladle on its car.
	const [out, long] = [2.62, FURNACE.lip - 2.62];
	d.box(
		s,
		u - side * (out + long / 2),
		FURNACE.high - 0.05 + (long / 2) * 0.17,
		[long, 0.08, 0.46],
		Kind.hot,
		inks.amber,
		{ flag: 10, yaw: Math.PI / 2, shear: side * 0.17 },
	);
	const ladle = side * TRACK.aside;
	d.round(
		s,
		ladle,
		1.2,
		[0.15, FURNACE.high - 1.17, 0.15],
		Kind.hot,
		inks.amber,
		{
			flag: 10,
		},
	);
	d.prop("ladle", s, ladle, TRACK.high, { tint: inks.own });
	d.round(s, ladle, TRACK.high + 1.1, [1.72, 0.1, 1.72], Kind.hot, inks.amber, {
		flag: 9,
	});
	rails(d, side, at(14.4), at(BLOCK));
	d.box(at(14.3), ladle, 0, [0.3, 0.6, 1.8], Kind.stripe, inks.hazard);

	// The belt, as high as the door, on legs with braces between them; the crane lets a bale down on it.
	const [from, to] = [at(2.4), s - FURNACE.door + 0.16];
	const middle = (from + to) / 2;
	d.box(
		middle,
		u,
		BELT.high - 0.14,
		[to - from, 0.14, 1.26],
		Kind.plate,
		inks.dark,
	);
	for (const k of [-0.7, 0.7]) {
		d.box(
			middle,
			u + k,
			BELT.high - 0.36,
			[to - from, 0.5, 0.12],
			Kind.beam,
			inks.ochre,
		);
		for (let i = 0; i < 5; i++) {
			const a = from + 0.3 + i * 2.7;
			d.box(a, u + k, 0, [0.2, BELT.high - 0.36, 0.2], Kind.beam, inks.steel);
			if (i < 4)
				d.box(a + 1.35, u + k, 1.2, [2.6, 0.12, 0.08], Kind.beam, inks.steel, {
					shear: (i % 2 ? -1 : 1) * 0.75,
				});
		}
	}
	for (const a of [4.6, 8.3])
		d.prop("bale", at(a), u, BELT.high, { tint: inks.own });
	// What fell off lies below it, and what is still to go in stands at the wall.
	heap(lot, "heapa", 6.8, 9.9, 0.56);
	bales(lot, 2.4, 6);
	drums(lot, 9.9, 6, 5);
	d.box(at(22.6), side * 10.2, 0, [1.7, 2.1, 0.7], Kind.crate, inks.green, {
		seed: 3,
	});
	d.prop("slagpot", at(22.5), side * 12.7, 0, {
		turn: random() * 6,
		tint: inks.own,
	});
	return [[3, 1]];
};

export const casting: Lot = (lot) => {
	const { d, at, side, random } = lot;
	const { along, count, every, high } = MOULDS;
	rails(d, side, at(0), at(5.6));
	d.box(
		at(5.7),
		side * TRACK.aside,
		0,
		[0.3, 0.6, 1.8],
		Kind.stripe,
		inks.hazard,
	);
	// A row of moulds on two bearers: the first are still full of light, the last have all but gone out.
	const u = side * TRACK.aside;
	const [first, last] = [at(along), at(along + (count - 1) * every)];
	for (const k of [-0.5, 0.5])
		d.box(
			(first + last) / 2,
			u + k,
			0,
			[last - first + 1, high, 0.18],
			Kind.beam,
			inks.ochre,
		);
	for (let i = 0; i < count; i++) {
		const s = first + i * every;
		d.prop("mould", s, u, high, { tint: inks.own });
		// (Filled to the brim, or from where one walks nothing of it would show.)
		d.box(s, u, high + 0.31, [0.49, 0.1, 1.51], Kind.hot, inks.amber, {
			flag: Math.max(1, Math.round(10 - i * 0.8)),
			seed: i * 31,
		});
	}
	// Bars that were cast before lie across three skids, the nearest still red.
	for (const a of [8.4, 11.4, 14.4])
		d.box(at(a), side * 11.9, 0, [0.26, 0.34, 3.7], Kind.beam, inks.steel);
	for (let i = 0; i < 8; i++)
		d.box(
			at(11.4) + (random() - 0.5) * 0.24,
			side * (10.3 + i * 0.44),
			0.34,
			[7.2, 0.26, 0.26],
			Kind.hot,
			inks.steel,
			{ flag: [5, 4, 4, 3, 2, 2, 1, 1][i]!, seed: i * 17 },
		);
	// What is cold is stacked, to go back to where machines are made.
	for (const [a, off, most] of [
		[18.7, 9.2, 1],
		[20.4, 9.1, 1],
		[18.6, 11, 2],
		[20.3, 11.1, 2],
		[22, 11, 1],
		[18.7, 12.9, 3],
		[20.4, 12.9, 3],
		[22.1, 12.8, 2],
	] as const) {
		const turn = (random() - 0.5) * 0.12;
		for (let k = 0; k < most; k++)
			d.prop("ingots", at(a), side * off, k * 0.76, {
				turn: turn + (random() < 0.5 ? Math.PI : 0),
				tint: inks.own,
			});
	}
	for (const [a, off, hot] of [
		[2.2, 10.2, true],
		[4.7, 11.4, false],
		[2.3, 13.1, false],
	] as const) {
		d.prop("slagpot", at(a), side * off, 0, {
			turn: random() * 6,
			tint: inks.own,
		});
		if (hot)
			d.round(
				at(a),
				side * off,
				1.18,
				[1.72, 0.12, 1.72],
				Kind.hot,
				scale(inks.dark, 1),
				{
					flag: 4,
				},
			);
	}
	return [[19, 1]];
};
