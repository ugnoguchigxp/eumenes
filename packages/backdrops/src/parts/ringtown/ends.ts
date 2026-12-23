/** What one walks towards in each area: the bulkhead at its end, dressed as that district would. */
import { Sign, inks, type Tint } from "../megacity/kinds";
import { scale } from "../megacity/writer";
import {
	flowers,
	heap,
	ivy,
	pick,
	picking,
	sides,
	tones,
	type Draft,
} from "./frame";
import { Kind, accents, ceilings, type District } from "./kinds";
import { wheel } from "./machines";

const wood: Tint = [0.45, 0.35, 0.26];
const steel: Tint = [0.47, 0.49, 0.51];

type End = {
	d: Draft;
	/** The place so many metres before the bulkhead's face. */
	out: (metres: number) => number;
	r: () => number;
};
/** An upright pipe on its brackets, with a flange at every joint. */
function riser(
	{ d, out }: End,
	u: number,
	from: number,
	to: number,
	thick: number,
	tint: Tint,
) {
	const s = out(0.16 + thick / 2);
	d.round(s, u, from, [thick, to - from, thick], Kind.pipe, tint);
	for (let h = from + 1.6; h < to - 0.4; h += 3.2) {
		d.round(
			s,
			u,
			h,
			[thick * 1.36, 0.16, thick * 1.36],
			Kind.metal,
			tones.hull,
		);
		d.box(
			out(0.12),
			u,
			h - 0.4,
			[0.3, 0.12, thick * 1.2],
			Kind.metal,
			tones.dark,
		);
	}
}
/** By the gate, on the left as one comes to it: what is kept for a fire. */
function kept({ d, out }: End) {
	d.prop("extinguisher", out(0), -4.72, 1, { turn: -Math.PI / 2 });
}
/** A walk along the bulkhead over the gate, with its rail, a lamp below it and struts. */
function gallery({ d, out }: End, h: number, half: number, lamp: Tint) {
	d.box(out(0.8), 0, h, [1.6, 0.2, half * 2], Kind.metal, tones.grey);
	d.box(out(1.56), 0, h + 0.02, [0.07, 0.08, half * 2], Kind.lamp, lamp);
	for (const y of [0.62, 1.12])
		d.box(out(1.54), 0, h + y, [0.06, 0.05, half * 2], Kind.metal, tones.pale);
	for (let u = -half + 0.1; u <= half; u += (half * 2 - 0.2) / 8)
		d.box(out(1.54), u, h, [0.05, 1.14, 0.05], Kind.metal, tones.grey);
	for (const side of sides)
		for (const u of [5, half - 0.4])
			d.box(
				out(0.7),
				side * u,
				h - 0.75,
				[1.5, 0.16, 0.16],
				Kind.metal,
				tones.grey,
				{ shear: 0.5 },
			);
}
/** A door as wide as a cart that is shut: two leaves with ribs, a wheel, lamps up its sides. */
function hatchway(end: End, u: number, wide: number, high: number, line: Tint) {
	const { d, out } = end;
	d.box(out(0.1), u, 0, [0.24, high + 0.3, wide + 0.7], Kind.metal, tones.dark);
	for (const half of sides) {
		const at = u + (half * wide) / 4;
		d.box(
			out(0.24),
			at,
			0.08,
			[0.14, high - 0.1, wide / 2 - 0.03],
			Kind.metal,
			steel,
		);
		for (const h of [0.2, 0.5, 0.8])
			d.box(
				out(0.34),
				at,
				h * high,
				[0.08, 0.14, wide / 2 - 0.3],
				Kind.metal,
				tones.grey,
			);
		d.box(
			out(0.26),
			u + half * (wide / 2 + 0.2),
			0.4,
			[0.06, high - 0.9, 0.08],
			Kind.lamp,
			line,
		);
	}
	wheel(d, out(0.52), u, high * 0.42, 0.8, tones.orange);
	d.box(out(0.28), u, high + 0.42, [0.16, 0.5, wide * 0.7], Kind.sign, line, {
		sign: Sign.head,
		flag: 4 / 20,
	});
}

const dressings: Partial<Record<District, (end: End) => void>> = {
	/** Green up the wall, and lit rooms with a balcony on either side of the glass. */
	homes(end) {
		const { d, out, r } = end;
		for (const side of sides) {
			for (let u = 4.9; u < 7.4; u += 1.2)
				heap(
					d,
					out(0.16),
					side * (u + 0.5),
					0,
					[0.32, 5 + r() * 3.6, 1.7],
					ivy(r() < 0.5 ? inks.leaf : [0.35, 0.43, 0.22]),
					0.9 + 0.25 * r(),
				);
			for (const [h, u] of [
				[10.6, 12.6],
				[14.6, 13.4],
				[18.6, 14.2],
			] as const) {
				const at = side * (u - 0.4);
				d.box(
					out(0.08),
					at,
					h + 0.3,
					[0.16, 2.3, 3],
					Kind.pane,
					scale(r() < 0.8 ? tones.warm : tones.cool, 0.55 + 0.3 * r()),
					{ seed: Math.floor(r() * 997) },
				);
				d.box(out(0.8), at, h, [1.6, 0.18, 4.4], Kind.metal, tones.white);
				heap(
					d,
					out(1.4),
					at,
					h + 0.18,
					[0.4, 0.6 + 0.3 * r(), 4.2],
					pick(flowers, r()),
				);
				heap(
					d,
					out(1.66),
					at + (r() - 0.5) * 2,
					h - 1.3,
					[0.2, 1.6, 1.6],
					ivy(inks.leaf),
				);
				d.box(
					out(1.62),
					at,
					h + 1.06,
					[0.06, 0.05, 4.4],
					Kind.metal,
					tones.pale,
				);
			}
		}
		// Boxes along the gate's lintel, hanging full.
		d.box(out(0.35), 0, 11, [0.7, 0.4, 16.4], Kind.metal, tones.white);
		for (let u = -7.6; u < 8; u += 1.9) {
			heap(
				d,
				out(0.35),
				u,
				11.3,
				[0.6, 0.4 + 0.4 * r(), 1.9],
				pick(flowers, r()),
			);
			if (Math.abs(u) > 3)
				heap(d, out(0.72), u + r(), 9.3 + r(), [0.2, 1.9, 1.5], ivy(inks.leaf));
		}
	},
	/** A clock over the gate, and what one buys in passing beside it. */
	shops({ d, out, r }) {
		d.box(out(0.2), 0, 8.62, [0.3, 0.9, 11.4], Kind.metal, tones.white);
		for (const side of sides) {
			d.box(
				out(0.3),
				side * 5.2,
				3.1,
				[0.24, 4.4, 1.3],
				Kind.sign,
				side > 0 ? accents.shops : accents.water,
				{ sign: Sign.tall, flag: 1 },
			);
			d.prop("vending", out(0.7), side * 5, 0, {
				turn: (side * Math.PI) / 2,
				tint: side > 0 ? [0.55, 0.4, 0.36] : [0.36, 0.5, 0.52],
			});
			d.prop("potted", out(1.6), side * 5.6, 0, { turn: r() * 6 });
		}
	},
	/** Two doors that are shut, a gallery over them to look after the gate, pipes at the corners. */
	works(end) {
		const { d, out } = end;
		for (const side of sides) {
			hatchway(end, side * 7.6, 3.4, 4.3, accents.works);
			riser(end, side * 10.4, 0, ceilings.works, 0.8, tones.pale);
			riser(end, side * 11.4, 0, ceilings.works, 0.5, tones.orange);
			d.prop("crate", out(0.9), side * 5.2, 0);
		}
		gallery(end, 9.6, 12.4, accents.works);
		kept(end);
	},
	/** All that goes through the bulkhead: pipes in a row with their valves, a board of gauges between. */
	engine(end) {
		const { d, out, r } = end;
		for (const side of sides) {
			for (const [u, thick, tint] of [
				[5.5, 0.6, tones.orange],
				[6.6, 1, tones.hull],
				[8, 1.3, tones.pale],
				[11.2, 0.7, tones.blue],
				[12.2, 0.5, tones.orange],
			] as const) {
				riser(end, side * u, 0, ceilings.engine, thick, tint);
				wheel(
					d,
					out(thick + 0.42),
					side * u,
					1.3 + 1.6 * r(),
					0.5 + thick * 0.4,
					tones.orange,
				);
			}
			d.box(out(0.2), side * 9.6, 0.9, [0.4, 3, 1.7], Kind.metal, tones.dark);
			for (let k = 0; k < 6; k++)
				d.box(
					out(0.44),
					side * (9.15 + 0.9 * (k % 2)),
					1.3 + 0.8 * Math.floor(k / 2),
					[0.06, 0.5, 0.5],
					Kind.lamp,
					scale(k % 3 ? inks.amber : inks.teal, 0.7),
				);
		}
		gallery(end, 9.8, 10.4, accents.engine);
		kept(end);
	},
	/** The lake's levels, each a glass as high as the wall, and the mains that cross over the gate. */
	water(end) {
		const { d, out } = end;
		for (const side of sides) {
			const u = side * 4.9;
			d.box(out(0.1), u, 0.9, [0.2, 11, 0.9], Kind.metal, tones.dark);
			d.round(
				out(0.36),
				u,
				1.2,
				[0.34, 10.4, 0.34],
				Kind.lamp,
				scale(accents.water, 0.4),
			);
			d.round(
				out(0.36),
				u,
				1.2,
				[0.38, side > 0 ? 7.4 : 5.8, 0.38],
				Kind.lamp,
				accents.water,
			);
			for (let k = 0; k <= 10; k++)
				d.box(
					out(0.24),
					u + 0.36,
					1.2 + k * 1.04,
					[0.06, 0.05, k % 5 ? 0.16 : 0.34],
					Kind.metal,
					tones.white,
				);
		}
		for (const [h, thick, tint] of [
			[9.9, 0.7, tones.blue],
			[10.8, 0.5, tones.orange],
		] as const)
			d.box(out(1), 0, h, [thick, thick, 11.6], Kind.pipe, tint);
	},
	/** Drawers for seed from the floor to the ceiling, cold and each with its lamp. */
	farm(end) {
		const { d, out, r } = end;
		kept(end);
		for (const side of sides) {
			d.box(out(0.3), side * 8.3, 0, [0.6, 9.6, 6.6], Kind.metal, tones.grey);
			for (let k = 0; k < 6; k++)
				for (let h = 0; h < 9; h++) {
					const u = side * (5.6 + k * 1.08);
					d.box(
						out(0.62),
						u,
						0.24 + h * 1.02,
						[0.1, 0.92, 1],
						Kind.metal,
						scale([0.62, 0.68, 0.68], 0.85 + 0.25 * r()),
					);
					d.box(
						out(0.7),
						u,
						0.6 + h * 1.02,
						[0.08, 0.05, 0.4],
						Kind.metal,
						tones.dark,
					);
					d.box(
						out(0.68),
						u + 0.34,
						0.92 + h * 1.02,
						[0.04, 0.05, 0.1],
						Kind.lamp,
						r() < 0.8 ? accents.farm : inks.amber,
					);
				}
		}
	},
	/** Green all over, and a deck of wood to look over the trees from. */
	woods(end) {
		const { d, out, r } = end;
		for (const side of sides) {
			for (let u = 4.9; u < 12.6; u += 1.5)
				heap(
					d,
					out(0.18),
					side * (u + 0.4),
					-0.1,
					[0.36, 7 + r() * 8, 2.3],
					ivy(r() < 0.6 ? inks.leaf : [0.35, 0.42, 0.22]),
					0.85 + 0.3 * r(),
				);
			d.box(out(0.5), side * 4.6, 0, [0.4, 9.2, 0.4], Kind.metal, wood);
			d.box(out(2.2), side * 4.6, 0, [0.3, 10.4, 0.3], Kind.metal, wood);
		}
		d.box(out(1.3), 0, 9.2, [2.4, 0.22, 11], Kind.metal, wood);
		for (const h of [9.8, 10.35])
			d.box(out(2.3), 0, h, [0.08, 0.1, 11], Kind.metal, wood);
		for (let u = -5.3; u < 5.6; u += 1.06)
			d.box(out(2.3), u, 9.3, [0.07, 1.1, 0.07], Kind.metal, wood);
		for (let u = -4.8; u < 5; u += 2.4)
			heap(
				d,
				out(2.5),
				u + r(),
				8.1,
				[0.24, 1.6, 1.5],
				ivy([0.33, 0.42, 0.22]),
			);
	},
	/** Where it goes, and something green on either side. */
	view({ d, out, r }) {
		for (const side of sides) {
			d.box(out(0.2), side * 5, 3, [0.24, 4.4, 1.2], Kind.sign, accents.view, {
				sign: Sign.tall,
				flag: side > 0 ? 0 : 1,
			});
			d.prop("planter", out(1.2), side * 5.1, 0, { turn: Math.PI / 2 });
			d.prop("potted", out(2.4), side * 5.5, 0, { turn: r() * 6 });
		}
	},
	/** What leaves when, from the hall. */
	lift({ d, out }) {
		for (const side of sides) {
			for (const u of [6.4, 9.4])
				d.box(
					out(0.2),
					side * u,
					2.2,
					[0.24, 4.6, 1.9],
					Kind.sign,
					u < 7 ? accents.lift : accents.view,
					{ sign: Sign.tall, flag: u < 7 ? 1 : 0 },
				);
			d.box(out(0.5), side * 8, 0, [1, 0.46, 6], Kind.metal, tones.pale);
			for (let k = 0; k < 4; k++)
				heap(
					d,
					out(0.5),
					side * (5.9 + k * 1.4),
					0.4,
					[0.84, 0.5 + 0.2 * (k % 2), 1.5],
					flowers[k % flowers.length]!,
				);
		}
	},
};
/** The end of the area `own` at `s`, on the side one comes from. */
export function dressed(d: Draft, s: number, own: District) {
	dressings[own]?.({
		d,
		out: (metres) => s - 0.7 - metres,
		r: picking(d, s, 171),
	});
}
