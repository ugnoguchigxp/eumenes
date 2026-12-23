/** Homes in terraces: each storey is set back behind the one below, whose roof is its garden. */
import { Sign, inks, type Side, type Tint } from "../megacity/kinds";
import { hash, scale } from "../megacity/writer";
import {
	bare,
	bed,
	bench,
	ceiling,
	each,
	flowers,
	heap,
	ivy,
	pick,
	picking,
	sides,
	sprinklers,
	tones,
	tree,
	type Builder,
	type Draft,
} from "./frame";
import { CLAD, Kind, ceilings, skylights } from "./kinds";
import { avenues } from "./planting";

const fronts: readonly Tint[] = [
	[0.7, 0.68, 0.62],
	[0.6, 0.64, 0.64],
	[0.66, 0.56, 0.46],
	[0.56, 0.61, 0.55],
	[0.68, 0.68, 0.68],
	[0.58, 0.46, 0.38],
];
const doors: readonly Tint[] = [
	[0.3, 0.42, 0.44],
	[0.55, 0.36, 0.26],
	[0.36, 0.4, 0.3],
	[0.5, 0.42, 0.32],
	[0.32, 0.34, 0.42],
];
/** What hangs on the lines. */
const linen: readonly Tint[] = [
	[0.8, 0.8, 0.78],
	[0.56, 0.65, 0.7],
	[0.74, 0.68, 0.58],
	[0.64, 0.48, 0.42],
	[0.48, 0.55, 0.48],
	[0.72, 0.72, 0.74],
];
const wood: Tint = [0.47, 0.37, 0.27];

/** Metres from floor to floor of the homes, how far each steps back, and of one home along the way. */
const STOREY = 3.3;
const BACK = 2.9;
const HOME = 8;
/** The gardens' stairs: their steps, the metres of each along and up, and from the middle of the way to theirs. */
const STEPS = 12;
const [RUN, RISE] = [0.29, 0.27];
const STAIRS = 6.7;

/** One front: `s` its middle, `y` its floor, and `out(m)` the place m metres before it. */
type Front = {
	d: Draft;
	side: Side;
	s: number;
	y: number;
	/** 1: the door is further on than the window; -1: before it. */
	turned: Side;
	out: (metres: number) => number;
	r: () => number;
};

/** Up to the first gardens: treads one sees through between two strings, a rail on the way's side, and a landing. */
function stairs(d: Draft, at: number, side: Side) {
	const u = side * STAIRS;
	const middle = at + 0.35 + ((STEPS - 1) / 2) * RUN;
	const long = STEPS * RUN;
	const slope = RISE / RUN;
	const rise = (h: number) => ((STEPS - 1) / 2) * RISE + h;
	for (let k = 0; k < STEPS; k++)
		d.box(
			at + 0.35 + k * RUN,
			u,
			0.22 + k * RISE,
			[0.3, 0.05, 1],
			Kind.metal,
			wood,
		);
	for (const off of [-0.52, 0.52])
		d.box(
			middle,
			u + off,
			rise(0.02),
			[long, 0.24, 0.05],
			Kind.metal,
			tones.hull,
			{ shear: slope },
		);
	const rail = u - side * 0.52;
	for (const h of [0.72, 1.16])
		d.box(
			middle,
			rail,
			rise(h),
			[long, 0.045, h > 1 ? 0.07 : 0.035],
			Kind.metal,
			h > 1 ? wood : tones.pale,
			{ shear: slope },
		);
	for (let k = 0; k < STEPS; k += 3)
		d.box(
			at + 0.35 + k * RUN,
			rail,
			0.22 + k * RISE,
			[0.04, 1, 0.04],
			Kind.metal,
			tones.pale,
		);
	const end = at + 0.35 + STEPS * RUN + 0.4;
	d.box(end, u + side * 0.32, STOREY - 0.1, [1.1, 0.08, 1.7], Kind.metal, wood);
	for (const h of [0.45, 0.95])
		d.box(end, rail, STOREY + h, [1.1, 0.045, 0.05], Kind.metal, tones.pale);
	for (const x of [-0.53, 0.53]) {
		d.box(end + x, rail, STOREY, [0.045, 1, 0.045], Kind.metal, tones.pale);
		d.box(end + x, rail, 0, [0.09, STOREY, 0.09], Kind.metal, tones.hull);
	}
	d.hold(at + 2.3, u, 4.4, 1.1);
	d.foot(at + 2.3, u, [4.2, 1, 0.3], tones.grey);
	return [end - 0.55, end + 0.55] as const;
}

/** What parts two homes before their fronts: laths one sees through by the way, a plain sheet between the gardens. */
function screen(
	d: Draft,
	at: number,
	out: Front["out"],
	y: number,
	high: number,
	tint: Tint,
	laths: boolean,
) {
	if (laths)
		for (let m = 0.06; m < 1.1; m += 0.17)
			d.box(at, out(m), y + 0.08, [0.05, high - 0.1, 0.09], Kind.metal, wood);
	else d.box(at, out(0.5), y, [0.14, high, 1.1], Kind.metal, tint);
	for (const h of laths ? [0.05, high] : [high])
		d.box(at, out(0.53), y + h, [0.13, 0.06, 1.16], Kind.metal, tones.hull);
}

/** A door in its frame under a small roof, with what one finds beside it: the name, the bell, the letters. */
function doorway({ d, s, y, turned, out, r }: Front, ground: boolean) {
	const at = s + turned * 2;
	const tint = pick(doors, r());
	d.box(at, out(0.05), y + 0.02, [1.05, 2.25, 0.16], Kind.metal, tint);
	// Two sunk panels, a slit of glass between them, a long handle.
	for (const h of [0.2, 1.24])
		d.box(
			at - turned * 0.16,
			out(0.12),
			y + h,
			[0.5, 0.86, 0.05],
			Kind.metal,
			scale(tint, 0.84),
		);
	d.box(
		at + turned * 0.26,
		out(0.1),
		y + 0.3,
		[0.13, 1.8, 0.09],
		Kind.pane,
		scale(tones.warm, 0.6),
		{ seed: 1 },
	);
	d.box(
		at + turned * 0.43,
		out(0.17),
		y + 0.75,
		[0.04, 0.8, 0.05],
		Kind.metal,
		tones.white,
	);
	for (const x of [-0.59, 0.59])
		d.box(at + x, out(0.09), y, [0.11, 2.36, 0.26], Kind.metal, wood);
	d.box(at, out(0.09), y + 2.28, [1.29, 0.12, 0.26], Kind.metal, wood);
	d.box(at, out(0.42), y + 2.62, [1.8, 0.07, 0.9], Kind.metal, tones.hull);
	d.box(at, out(0.4), y + 2.58, [0.7, 0.04, 0.12], Kind.lamp, tones.warm);
	const beside = at - turned * 0.98;
	d.box(
		beside,
		out(0.06),
		y + 1.62,
		[0.42, 0.17, 0.05],
		Kind.sign,
		tones.dark,
		{
			sign: Sign.mark,
		},
	);
	d.box(
		beside + turned * 0.12,
		out(0.06),
		y + 1.28,
		[0.12, 0.2, 0.05],
		Kind.metal,
		tones.dark,
	);
	d.box(
		beside + turned * 0.12,
		out(0.09),
		y + 1.4,
		[0.05, 0.03, 0.02],
		Kind.lamp,
		tones.cool,
	);
	if (!ground) return;
	d.box(beside, out(0.12), y + 0.82, [0.36, 0.3, 0.17], Kind.metal, tint);
	d.box(
		beside,
		out(0.21),
		y + 1.02,
		[0.28, 0.03, 0.02],
		Kind.metal,
		tones.dark,
	);
	d.box(at, out(0.42), 0, [1.5, 0.09, 0.84], Kind.metal, tones.hull);
	d.box(at, out(0.46), 0.08, [0.86, 0.025, 0.5], Kind.metal, scale(tint, 0.6));
	// Umbrellas in their stand.
	if (r() < 0.4) {
		const stand = at + turned * 0.83;
		d.round(stand, out(0.3), 0, [0.24, 0.46, 0.24], Kind.metal, tones.dark);
		for (const [x, tone] of [
			[-0.05, linen[1]!],
			[0.05, linen[3]!],
		] as const)
			d.round(
				stand + x,
				out(0.3 + x),
				0.1,
				[0.07, 0.72, 0.07],
				Kind.metal,
				scale(tone, 0.7),
			);
	}
}
/** A wide window in its frame, with a sill, and now and then a box of flowers on it. */
function windowed({ d, side, s, y, turned, out, r }: Front, lamp: Tint) {
	const at = s - turned * 1.3;
	const frame = r() < 0.5 ? wood : tones.hull;
	d.box(at, out(0.03), y + 0.55, [3.5, 2.05, 0.1], Kind.pane, lamp, {
		seed: hash(d.road.seed, Math.round(at * 10), side, Math.round(y)) % 997,
	});
	for (const x of [-1.79, -0.6, 0.6, 1.79])
		d.box(
			at + x,
			out(Math.abs(x) > 1 ? 0.1 : 0.08),
			y + 0.52,
			[Math.abs(x) > 1 ? 0.09 : 0.05, 2.12, 0.2],
			Kind.metal,
			frame,
		);
	d.box(at, out(0.1), y + 2.58, [3.68, 0.1, 0.22], Kind.metal, frame);
	d.box(at, out(0.16), y + 0.44, [3.8, 0.1, 0.36], Kind.metal, tones.pale);
	d.glow(side, at - 1.7, at + 1.7, y + 0.6, y + 2.6, lamp, 0.45);
	if (r() < 0.42) {
		const long = 1.3 + r();
		const x = at + (r() - 0.5) * 1.4;
		d.box(x, out(0.27), y + 0.54, [long, 0.2, 0.24], Kind.metal, wood);
		heap(
			d,
			x,
			out(0.27),
			y + 0.7,
			[long - 0.08, 0.34, 0.28],
			pick(flowers, r()),
		);
	}
}

/** The edge of a garden, from `from` to `to` along the way: a trough of green behind a rail, some of it hanging over. */
function edge(
	d: Draft,
	side: Side,
	u: number,
	y: number,
	from: number,
	to: number,
	r: () => number,
) {
	const long = to - from;
	if (long < 0.6) return;
	const s = (from + to) / 2;
	const line = side * (u + 0.42);
	d.box(s, line, y - 0.02, [long, 0.62, 0.8], Kind.metal, tones.white);
	d.box(
		s,
		side * (u + 0.01),
		y + 0.16,
		[long, 0.03, 0.03],
		Kind.metal,
		tones.hull,
	);
	const green = pick(flowers, r());
	heap(d, s, line, y + 0.55, [long - 0.2, 0.24 + r() * 0.2, 0.66], green);
	for (let x = 0.5 + r() * 0.6; x < long - 0.4; x += 1.1 + r() * 1.3)
		heap(
			d,
			from + x,
			line,
			y + 0.55,
			[0.6 + r() * 0.8, 0.35 + r() * 0.55, 0.44 + r() * 0.2],
			green,
			0.9 + r() * 0.3,
		);
	if (long > 3 && r() < 0.55)
		heap(
			d,
			from + 1.2 + r() * (long - 2.4),
			side * (u - 0.03),
			y - 0.7 - r() * 0.4,
			[1 + r() * 1.4, 1.2 + r() * 0.3, 0.2],
			ivy(inks.leaf),
		);
	const rail = side * (u + 0.08);
	d.box(s, rail, y + 1.06, [long, 0.045, 0.07], Kind.metal, tones.pale);
	for (let x = 0.05; x < long; x += (long - 0.1) / Math.ceil(long / 2))
		d.box(from + x, rail, y + 0.5, [0.04, 0.58, 0.04], Kind.metal, tones.pale);
	d.box(
		s,
		side * (u + 0.02),
		y - 0.06,
		[long, 0.05, 0.07],
		Kind.lamp,
		scale(tones.warm, 0.7),
	);
}
/** What a garden is used for: washing on its line, a table under a sunshade that is there for its looks, a frame grown over, or a small tree in a tub. */
function garden({ d, s, y, out, r }: Front) {
	const roll = r();
	if (roll < 0.34) {
		const line = out(2.15);
		for (const x of [-1.8, 1.8])
			d.box(s + x, line, y, [0.05, 2.32, 0.05], Kind.metal, tones.pale);
		d.box(s, line, y + 2.3, [3.7, 0.035, 0.035], Kind.metal, tones.pale);
		for (let x = -1.65; x < 1.2;) {
			const wide = 0.42 + r() * 0.62;
			const high = 0.5 + r() * 0.75;
			if (x + wide > 1.7) break;
			d.box(
				s + x + wide / 2,
				line,
				y + 2.29 - high,
				[wide, high, 0.03],
				Kind.cloth,
				pick(linen, r()),
			);
			x += wide + 0.06 + (r() < 0.25 ? 0.4 : 0);
		}
	} else if (roll < 0.56) {
		const [at, u] = [s + (r() - 0.5) * 2, out(1.45)];
		d.round(at, u, y, [0.05, 2.3, 0.05], Kind.metal, tones.pale);
		const shade = scale(pick(linen, r()), 0.92);
		for (const [wide, h] of [
			[2.2, 2.05],
			[1.5, 2.14],
			[0.8, 2.23],
		] as const)
			d.round(at, u, y + h, [wide, 0.1, wide], Kind.metal, shade);
		d.round(at, u, y + 0.7, [0.9, 0.05, 0.9], Kind.metal, wood);
	} else if (roll < 0.78) {
		for (const x of [-1.6, 1.6])
			for (const m of [0.3, 2])
				d.box(s + x, out(m), y, [0.09, 2.3, 0.09], Kind.metal, wood);
		for (let x = -1.7; x < 1.8; x += 0.42)
			d.box(s + x, out(1.15), y + 2.34, [0.07, 0.1, 2.1], Kind.metal, wood);
		const vine = ivy(r() < 0.5 ? inks.leaf : [0.34, 0.42, 0.22]);
		heap(d, s, out(1.1), y + 2.4, [3.5, 0.3, 1.8], vine);
		heap(d, s - 1.6, out(2), y + 0.3, [0.5, 2.2, 0.4], vine);
		heap(
			d,
			s + 1.2 * (r() - 0.5),
			out(2.05),
			y + 1.75,
			[0.9 + r(), 0.75, 0.3],
			vine,
		);
	} else {
		for (const x of [-1.4, 1.1]) {
			const [at, u] = [s + x + r() * 0.5, out(1.6)];
			const high = 1.5 + r() * 0.6;
			d.round(at, u, y, [0.56, 0.5, 0.56], Kind.metal, [0.5, 0.36, 0.28]);
			d.round(at, u, y + 0.4, [0.06, high - 0.6, 0.06], Kind.metal, wood);
			d.round(at, u, y + high - 0.5, [0.95, 0.85, 0.95], Kind.crop, inks.leaf);
			d.round(at, u, y + high + 0.2, [0.6, 0.4, 0.6], Kind.crop, inks.leaf);
		}
	}
}

/** Five storeys of homes on both sides, trees down the middle. */
export const homes: Builder = (d, area, from, to) => {
	ceiling(d, from, to, ceilings.homes, 30, skylights.homes, tones.day);
	sprinklers(d, area, from, to);
	for (const side of sides)
		d.box(
			(from + to) / 2,
			side * 23.5,
			0,
			[to - from, 27, 1],
			Kind.wall,
			tones.pale,
			bare,
		);
	each(area, from, to, HOME, (at, n) => {
		const s = at + HOME / 2;
		// The gardens' stairs, at every third home: its door is beyond them, and nothing else stands there.
		const climbs: Side | 0 =
			n % 3 !== 1 ? 0 : hash(d.road.seed, at, 3) & 1 ? 1 : -1;
		const gap = climbs ? stairs(d, at, climbs) : undefined;
		for (const side of sides) {
			const r = picking(d, at, side, 5);
			for (let k = 0; k < 5; k++) {
				const u = 7.5 + k * BACK;
				const y = k * STOREY;
				const deep = 23 - u;
				const tone = pick(fronts, r());
				const front: Front = {
					d,
					side,
					s,
					y,
					turned: r() < 0.5 || (!k && side === climbs) ? 1 : -1,
					out: (metres) => side * (u - metres),
					r,
				};
				const { out, turned } = front;
				d.box(
					s,
					side * (u + deep / 2),
					y,
					[HOME - 0.05, STOREY, deep],
					Kind.wall,
					scale(tone, 0.95 + r() * 0.1),
					{ flag: CLAD },
				);
				const lamp = scale(
					r() < 0.8 ? tones.warm : tones.cool,
					0.55 + r() * 0.3,
				);
				windowed(front, lamp);
				doorway(front, !k);
				// The wall between two homes, and what runs down beside it.
				screen(d, at, out, y, k ? 1.7 : 2.1, scale(tone, 0.8), !k);
				d.box(
					at + 0.3,
					out(0.09),
					y,
					[0.1, STOREY, 0.1],
					Kind.metal,
					tones.hull,
				);
				for (const h of [0.6, 2.4])
					d.box(
						at + 0.3,
						out(0.07),
						y + h,
						[0.18, 0.05, 0.14],
						Kind.metal,
						tones.grey,
					);
				if (k) garden(front);
				if (k < 4) {
					// The next one's garden, on this one's roof.
					const top = y + STOREY;
					const [a, b] = [at + 0.05, at + HOME - 0.05];
					if (!k && side === climbs && gap) {
						edge(d, side, u, top, a, gap[0], r);
						edge(d, side, u, top, gap[1], b, r);
					} else edge(d, side, u, top, a, b, r);
				}
				if (k) continue;
				// Before the lowest: pots, a bench, a bed.
				const roll = r();
				const pot = s + turned * 3.2;
				if (d.claim(pot, out(0.55), 0.6, 0.6)) {
					d.prop("potted", pot, out(0.55), 0, { turn: r() * 6 });
					d.foot(pot, out(0.55), [0.5, 0.5, 0.9], inks.leaf);
				}
				if (side === climbs) continue;
				if (roll < 0.4) bench(d, s - turned * 1.5, out(0.75), 1.8);
				else if (roll < 0.75)
					bed(d, s - turned * 1.5, out(0.6), 2.4, 0.6, 0.4, pick(flowers, r()));
			}
		}
	});
	const sort = pick(avenues.homes, picking(d, area.from, 23)());
	each(area, from, to, 12, (at, i) => {
		const s = at + 6;
		if (s > area.to - 5) return;
		const side = i % 2 ? 1 : -1;
		const r = picking(d, at, 21);
		tree(d, s, side * 4.5, sort);
		const other = -side * 4.5;
		if (i % 3 === 0) bench(d, s, other);
		else if (i % 3 === 1) bed(d, s, other, 3.2, 1.1, 0.4, pick(flowers, r()));
	});
};
