/** Where people go: the shopping street, the promenade before the stars and the hospital. (Their homes: ./homes.ts.) */
import {
	Shop,
	Sign,
	inks,
	type ShopKind,
	type Side,
	type Tint,
} from "../megacity/kinds";
import { shopTints } from "../megacity/shops";
import { hash, scale } from "../megacity/writer";
import {
	bare,
	bed,
	bench,
	ceiling,
	each,
	flowers,
	house,
	pick,
	picking,
	railing,
	sides,
	tones,
	tree,
	type Builder,
	type Draft,
} from "./frame";
import { Kind, accents, ceilings, skylights } from "./kinds";
import { avenues } from "./planting";

/** What a shop may be, the common ones more often. */
const trades: readonly ShopKind[] = [
	Shop.eatery,
	Shop.cafe,
	Shop.convenience,
	Shop.boutique,
	Shop.drugstore,
	Shop.eatery,
	Shop.workshop,
	Shop.cafe,
	Shop.boutique,
];
const boards: readonly Tint[] = [
	[0.3, 0.55, 0.58],
	[0.68, 0.48, 0.24],
	[0.62, 0.34, 0.3],
	[0.4, 0.5, 0.34],
	[0.42, 0.4, 0.58],
];
/** The pictogram over a trade's door (../megacity/shop-front.ts). */
const marks: Partial<Record<ShopKind, number>> = {
	[Shop.eatery]: 1,
	[Shop.workshop]: 2,
	[Shop.clinic]: 0,
};
/** One shop's front, `wide` along the wall at `u` and `high` up to its board. */
function shopFront(
	d: Draft,
	s: number,
	u: number,
	wide: number,
	high: number,
	kind: ShopKind,
	roll: number,
) {
	const side: Side = u < 0 ? -1 : 1;
	const lit = shopTints[kind];
	const band = 0.95;
	const out = (metres: number) => u - side * metres;
	if (kind === Shop.boutique)
		d.shop(s, out(0.1), 0, [wide, high + band, 0.5], kind, lit);
	else {
		d.shop(s, out(0), 0.02, [wide, high - 0.05, 0.4], kind, lit);
		if (kind >= Shop.convenience)
			d.shop(s, out(0.25), high, [wide + 0.1, band, 0.45], kind, lit, {
				flag: 2,
			});
		else
			d.box(
				s,
				out(0.25),
				high,
				[wide + 0.1, band, 0.45],
				Kind.sign,
				pick(boards, roll),
				{
					sign: Sign.head,
					flag: ((marks[kind] ?? 0) + 1) / 20,
				},
			);
	}
	d.glow(side, s - wide / 2, s + wide / 2, 0.2, high - 0.1, lit, 0.6);
	d.glow(
		side,
		s - wide / 2,
		s + wide / 2,
		high,
		high + band,
		pick(boards, roll),
		0.6,
	);
}

/** Two floors of shops along a street with daylight lamps overhead: cloths hang across, tables stand before the cafés. */
export const shops: Builder = (d, area, from, to) => {
	const high = ceilings.shops;
	const [mid, long] = [(from + to) / 2, to - from];
	ceiling(d, from, to, high, 9, skylights.shops, tones.warm);
	for (const side of sides) {
		d.box(mid, side * 7.7, 0, [long, high, 2.2], Kind.wall, tones.pale, bare);
		// The gallery before the upper floor.
		d.box(mid, side * 5.95, 4.35, [long, 0.28, 1.5], Kind.metal, tones.pale);
		d.box(
			mid,
			side * 5.17,
			4.44,
			[long, 0.08, 0.07],
			Kind.lamp,
			scale(accents.shops, 1.1),
		);
		railing(d, area, from, to, side * 5.28, 4.62);
	}
	each(area, from, to, 6, (at, i) => {
		d.box(at, 0, high - 0.6, [0.3, 0.6, 14], Kind.metal, tones.pale);
		for (const side of sides) {
			const r = picking(d, at, side, 41);
			const s = at + 3;
			d.box(at, side * 6.25, 0, [0.44, 4.4, 0.55], Kind.metal, tones.white);
			const kind = trades[hash(d.road.seed, at, side) % trades.length]!;
			shopFront(d, s, side * 6.5, 5.45, 3.05, kind, r());
			// Upstairs: rooms, a workshop, a class.
			const seed = hash(d.road.seed, at, side, 2) % 997;
			d.box(
				s,
				side * 6.55,
				4.75,
				[5.2, 3.1, 0.16],
				Kind.pane,
				scale(r() < 0.6 ? tones.warm : tones.cool, 0.5 + 0.3 * r()),
				{ seed },
			);
			d.box(at, side * 6.4, 4.65, [0.4, 5, 0.4], Kind.metal, tones.white);
			if (r() < 0.45) {
				const green = pick(flowers, r());
				d.box(s, side * 5.34, 4.4, [3 + r() * 2, 0.7, 0.24], Kind.crop, green);
			}
			// Boards that stand out over the way.
			if (r() < 0.55)
				d.box(
					at + 0.3,
					side * 5.5,
					2.6,
					[0.22, 1.5, 0.62],
					Kind.sign,
					pick(boards, r()),
					{ sign: Sign.tall, flag: r() < 0.4 ? 1 : 0 },
				);
			const u = side * 4.75;
			if (kind === Shop.cafe || kind === Shop.eatery) {
				for (const x of [-1.5, 1.1]) {
					if (!d.claim(s + x, u, 1.7, 0.9)) continue;
					d.prop("table", s + x, u, 0);
					for (const y of [-0.62, 0.62])
						d.prop("stool", s + x + y, u, 0, { loose: true });
				}
			} else if (kind === Shop.convenience) {
				if (d.claim(at + 1, side * 5.6, 1.1, 0.8)) {
					d.prop("vending", at + 1, side * 5.78, 0, {
						tint: pick(boards, r()),
					});
					d.prop("bin", at + 2, side * 5.75, 0, {
						tint: tones.grey,
						loose: true,
					});
				}
			} else if (r() < 0.7 && d.claim(s, u, 1.7, 0.7)) {
				d.prop("planter", s, u, 0);
				d.foot(s, u, [1.6, 0.55, 0.8], inks.leaf);
			}
		}
		// Printed cloth across the way.
		if (i % 2 && i < 15) {
			const r = picking(d, at, 43);
			for (const u of [-1.7, 1.7])
				d.box(
					at + 0.2,
					u,
					high - 2.5,
					[0.05, 1.9, 1.35],
					Kind.sign,
					pick(boards, r()),
					{ sign: Sign.cloth },
				);
		}
	});
	const sort = pick(avenues.shops, picking(d, area.from, 47)());
	each(area, from, to, 24, (at) => {
		tree(d, at + 12, 3.5, sort);
	});
};

/** One side is glass from the floor up, and glass is let into the floor: the stars go by below. Shops on the other. */
export const view: Builder = (d, area, from, to) => {
	const { open } = area;
	const closed = -open as Side;
	const high = ceilings.view;
	const [mid, long] = [(from + to) / 2, to - from];
	ceiling(d, from, to, high, 8, skylights.view, tones.cool);
	d.box(
		mid,
		closed * 7.6,
		0,
		[long, high + 0.2, 2.2],
		Kind.wall,
		tones.pale,
		bare,
	);
	// The sill, wide enough to sit on, and the ribs between the panes.
	d.box(mid, open * 6.15, 0, [long, 0.46, 0.9], Kind.metal, tones.pale);
	d.box(mid, open * 5.72, 0.36, [long, 0.05, 0.06], Kind.lamp, tones.cool);
	d.box(mid, open * 6.5, high - 0.5, [long, 0.7, 0.6], Kind.metal, tones.grey);
	each(area, from, to, 6, (at, i) => {
		const r = picking(d, at, 61);
		d.box(
			at + 3,
			open * 6.5,
			0.46,
			[6, high - 0.9, 0.08],
			Kind.glass,
			tones.dark,
		);
		d.box(at, open * 6.35, 0, [0.34, high, 0.7], Kind.metal, tones.grey);
		d.box(
			at,
			open * 5.96,
			high - 1.5,
			[1.7, 0.32, 0.26],
			Kind.metal,
			tones.grey,
			{ yaw: Math.PI / 2, shear: open * 0.75 },
		);
		// The windows in the floor, but where the gates stand.
		if (i > 0 && i < 15) {
			d.box(at + 3, open * 3, 0, [5, 0.03, 2.5], Kind.glass, tones.dark);
			for (const u of [1.68, 4.32]) {
				d.box(at + 3, open * u, 0, [5.3, 0.06, 0.16], Kind.metal, tones.pale);
				d.box(at + 3, open * u, 0.05, [5, 0.03, 0.05], Kind.lamp, tones.cool);
			}
			for (const x of [0.42, 5.58])
				d.box(at + x, open * 3, 0, [0.16, 0.06, 2.8], Kind.metal, tones.pale);
		}
		const kind =
			i % 4 === 3
				? undefined
				: ([Shop.cafe, Shop.eatery, Shop.boutique][
						hash(d.road.seed, at, 5) % 3
					] as ShopKind);
		if (kind !== undefined)
			shopFront(d, at + 3, closed * 6.4, 5.2, 3.1, kind, r());
		else {
			d.box(
				at + 3,
				closed * 6.42,
				0.9,
				[4.6, 2.3, 0.2],
				Kind.sign,
				accents.view,
				{ sign: Sign.wide },
			);
			d.glow(closed, at + 0.7, at + 5.3, 0.9, 3.2, accents.view, 0.4);
			bench(d, at + 3, closed * 5.6, 2.4);
		}
		d.box(
			at,
			closed * 6.2,
			0,
			[0.44, high - 0.4, 0.6],
			Kind.metal,
			tones.white,
		);
		d.box(at + 3, closed * 5.95, 4.5, [6, 0.24, 1.2], Kind.metal, tones.pale);
		d.box(
			at + 3,
			closed * 6.45,
			5,
			[5.1, 2.9, 0.16],
			Kind.pane,
			scale(tones.warm, 0.45 + 0.3 * r()),
			{ seed: hash(at, 3) % 997 },
		);
		if (i % 2) bed(d, at + 3, closed * 4.4, 2.6, 0.8, 0.42, pick(flowers, r()));
		else if (kind === Shop.cafe || kind === Shop.eatery)
			for (const x of [1.4, 4.4]) {
				d.prop("table", at + x, closed * 4.4, 0);
				for (const y of [-0.62, 0.62])
					d.prop("stool", at + x + y, closed * 4.4, 0, { loose: true });
			}
	});
	d.box(mid, closed * 5.32, 4.58, [long, 0.08, 0.07], Kind.lamp, tones.warm);
	railing(d, area, from, to, closed * 5.4, 4.74);
};

/** Metres from the middle of a ward's door to the outside of its frame. */
const WARD = 0.96;
/** What runs along the clinic's walls from `a` to `b`, between its frames and its doors: a line of colour, a rail to hold on to, a skirting. */
function wainscot(d: Draft, a: number, b: number, side: Side) {
	const [mid, long] = [(a + b) / 2, b - a];
	const strip = (
		u: number,
		h: number,
		high: number,
		deep: number,
		tint: Tint,
	) => d.box(mid, side * u, h, [long, high, deep], Kind.metal, tint);
	strip(4.56, 1.02, 0.12, 0.1, accents.clinic);
	strip(4.5, 0.9, 0.06, 0.07, [0.6, 0.5, 0.38]);
	strip(4.58, 0, 0.16, 0.08, scale(accents.clinic, 0.6));
}
/** A ward's sliding door: its leaf lies behind the frame, under the box its rail is in; a slit of glass, a long handle, a plate where beds push it. */
function wardDoor(d: Draft, s: number, side: Side, tint: Tint) {
	const part = (
		off: number,
		h: number,
		[wide, high]: readonly [number, number],
		/** Metres it stands out from the wall. */
		out: number,
		colour: Tint,
		kind: number = Kind.metal,
	) =>
		d.box(s + off, side * (4.62 - out / 2), h, [wide, high, out], kind, colour);
	part(0, 0, [2 * WARD - 0.1, 2.5], 0.07, tint);
	part(0, 0.02, [2 * WARD - 0.1, 0.3], 0.085, tones.grey);
	for (const x of sides)
		part(x * (WARD - 0.05), 0, [0.1, 2.5], 0.2, tones.white);
	part(0.1, 2.48, [2 * WARD + 0.3, 0.2], 0.26, tones.white);
	part(-0.3, 1.18, [0.34, 0.92], 0.09, tones.dark);
	part(-0.3, 1.24, [0.24, 0.8], 0.1, scale(tones.cool, 0.45), Kind.lamp);
	part(0.62, 0.72, [0.05, 1], 0.15, tones.white);
	part(0, 2.74, [0.9, 0.2], 0.12, accents.clinic, Kind.lamp);
}

/** A pale low passage: a frame every 4 m shows best how the ring bends. Wards and rooms on both sides. */
export const clinic: Builder = (d, area, from, to) => {
	const high = ceilings.clinic;
	const [mid, long] = [(from + to) / 2, to - from];
	ceiling(d, from, to, high, 7, skylights.clinic, tones.day);
	for (const side of sides) {
		d.box(
			mid,
			side * 5.8,
			0,
			[long, high + 0.1, 2.4],
			Kind.wall,
			tones.white,
			bare,
		);
		d.box(
			mid,
			side * 4.35,
			high - 0.1,
			[long, 0.07, 0.1],
			Kind.lamp,
			scale(accents.clinic, 1.1),
			house,
		);
	}
	each(area, from, to, 4, (at, i) => {
		const s = at + 2;
		for (const side of sides) {
			const r = picking(d, at, side, 71);
			d.box(at, side * 4.32, 0, [0.42, high, 0.6], Kind.metal, tones.white);
			d.box(
				at,
				side * 3.7,
				high - 0.72,
				[1, 0.42, 0.4],
				Kind.metal,
				tones.white,
				{ yaw: Math.PI / 2, shear: -side * 0.7 },
			);
			if ((i + (side > 0 ? 1 : 0)) % 2) {
				// A room one looks into.
				wainscot(d, at, at + 4, side);
				d.shop(
					s,
					side * 4.62,
					0.3,
					[3.1, 2.5, 0.3],
					Shop.clinic,
					shopTints[Shop.clinic],
				);
				d.glow(side, s - 1.5, s + 1.5, 0.4, 2.8, tones.cool, 0.5);
			} else {
				const roll = r();
				// A sliding door with its number's light, a plate, or a row of seats.
				wardDoor(
					d,
					s - 0.5,
					side,
					roll < 0.5 ? [0.62, 0.74, 0.74] : [0.72, 0.68, 0.6],
				);
				for (const [a, b] of [
					[at, s - 0.5 - WARD],
					[s - 0.5 + WARD, at + 4],
				] as const)
					wainscot(d, a, b, side);
				d.box(
					s + 1.12,
					side * 4.55,
					1.5,
					[0.7, 0.7, 0.1],
					Kind.sign,
					accents.clinic,
					{ sign: Sign.head, flag: 1 / 20 },
				);
				if (roll < 0.35) bench(d, s + 1.1, side * 4.1, 1.3);
				else if (roll < 0.6) {
					d.prop("potted", s + 1.1, side * 4.05, 0, { turn: r() * 6 });
					d.foot(s + 1.1, side * 4.05, [0.5, 0.5, 0.9], inks.leaf);
				}
			}
		}
		d.box(at, 0, high - 0.34, [0.42, 0.34, 8.6], Kind.metal, tones.white);
	});
};
