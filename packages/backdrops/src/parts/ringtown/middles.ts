/** What stands half-way through each area, so that one has come to something before its end. */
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
import {
	AREA,
	Kind,
	accents,
	ceilings,
	type Area,
	type District,
} from "./kinds";
import { wheel } from "./machines";

const wood: Tint = [0.45, 0.35, 0.26];

/** A bridge over the way at `s`, its floor at `h`, from one side's `half` to the other's: rails, a lamp below, and what bears it. */
function bridge(
	d: Draft,
	s: number,
	h: number,
	half: number,
	wide: number,
	{ floor, lamp }: { floor: Tint; lamp: Tint },
) {
	d.box(s, 0, h, [wide, 0.24, half * 2], Kind.metal, floor);
	for (const x of sides) {
		const edge = s + (x * wide) / 2;
		d.box(edge, 0, h - 0.34, [0.14, 0.5, half * 2], Kind.metal, tones.pale);
		d.box(
			edge + x * 0.09,
			0,
			h - 0.12,
			[0.05, 0.08, half * 2],
			Kind.lamp,
			lamp,
		);
		for (const y of [0.7, 1.16])
			d.box(edge, 0, h + y, [0.05, 0.05, half * 2], Kind.metal, tones.pale);
		const count = Math.round(half / 0.9);
		for (let k = 0; k <= count; k++)
			d.box(
				edge,
				-half + (k / count) * 2 * half,
				h + 0.2,
				[0.05, 1, 0.05],
				Kind.metal,
				tones.grey,
			);
	}
}

const landmarks: Partial<
	Record<District, (d: Draft, s: number, area: Area, r: () => number) => void>
> = {
	/** A bridge from the gardens of one side to those of the other, full of green. */
	homes(d, s, _, r) {
		const h = 3.3;
		bridge(d, s, h + 1.5, 7.4, 2.6, { floor: wood, lamp: tones.warm });
		for (const x of sides) {
			const edge = s + x * 1.46;
			d.box(edge, 0, h + 1.5, [0.36, 0.5, 14.6], Kind.metal, tones.white);
			for (let u = -6.6; u < 7; u += 1.65) {
				heap(
					d,
					edge,
					u,
					h + 1.95,
					[0.4, 0.4 + 0.4 * r(), 1.7],
					pick(flowers, r()),
				);
				if (r() < 0.6)
					heap(
						d,
						edge + x * 0.24,
						u + r() * 0.5,
						h + 0.5 + 0.4 * r(),
						[0.18, 1.5, 1.4],
						ivy(inks.leaf),
					);
			}
		}
		for (const side of sides)
			for (const x of [-1, 1])
				d.box(
					s + x,
					side * 6.9,
					0,
					[0.24, h + 1.4, 0.24],
					Kind.metal,
					tones.pale,
				);
	},
	/** The two galleries meet over the way, and a clock hangs there. */
	shops(d, s) {
		bridge(d, s, 4.38, 5.2, 3, { floor: tones.pale, lamp: accents.shops });
		d.box(s - 1.62, 0, 4.7, [0.16, 0.9, 5.4], Kind.sign, accents.shops, {
			sign: Sign.head,
			flag: 7 / 20,
		});
		for (const x of [-1, 1])
			d.box(s - 1.62, x * 3.6, 3.1, [0.1, 1.2, 0.8], Kind.sign, accents.view, {
				sign: Sign.cloth,
			});
	},
	/** What was made on one side goes over to the other: a belt in a frame of steel, with cases on it. */
	works(d, s, _, r) {
		const h = 7.2;
		d.box(s, 0, h, [1.5, 0.16, 22], Kind.metal, tones.dark);
		for (const x of sides) {
			d.box(
				s + x * 0.85,
				0,
				h - 0.5,
				[0.12, 0.9, 22.4],
				Kind.metal,
				[0.68, 0.52, 0.24],
			);
			d.box(
				s + x * 0.85,
				0,
				h + 2,
				[0.12, 0.16, 22.4],
				Kind.metal,
				[0.68, 0.52, 0.24],
			);
			for (let k = 0; k < 10; k++)
				d.box(
					s + x * 0.85,
					-10 + k * 2.24,
					h + 1.2,
					[2.3, 0.1, 0.09],
					Kind.metal,
					[0.68, 0.52, 0.24],
					{ yaw: Math.PI / 2, shear: k % 2 ? 0.85 : -0.85 },
				);
			d.box(
				s + x * 0.95,
				0,
				h - 0.6,
				[0.06, 0.08, 21],
				Kind.lamp,
				accents.works,
			);
		}
		for (let u = -9; u < 10; u += 2.7)
			d.box(
				s,
				u + r(),
				h + 0.16,
				[1, 0.8, 1.2],
				Kind.crate,
				r() < 0.5 ? [0.36, 0.47, 0.5] : [0.6, 0.44, 0.25],
			);
		for (const side of sides)
			d.box(s, side * 9.4, 0, [0.5, h, 0.5], Kind.metal, tones.grey);
	},
	/** The mains cross the way in an arch. */
	engine(d, s) {
		for (const [x, h, thick, tint] of [
			[-1.4, 6.3, 0.8, tones.orange],
			[-0.2, 6.9, 1, tones.pale],
			[1.1, 6.4, 0.6, tones.blue],
		] as const) {
			d.box(s + x, 0, h, [thick, thick, 10.6], Kind.pipe, tint);
			for (const side of sides) {
				d.round(
					s + x,
					side * 5.3,
					0,
					[thick, h + thick, thick],
					Kind.pipe,
					tint,
				);
				d.round(
					s + x,
					side * 5.3,
					h - 0.5,
					[thick * 1.35, 0.2, thick * 1.35],
					Kind.metal,
					tones.dark,
				);
				wheel(
					d,
					s + x - thick / 2 - 0.4,
					side * 5.3,
					1.5,
					thick * 0.9,
					tones.orange,
				);
			}
		}
	},
	/** Its main goes over the way from the lake, and a drop falls from it now and then. */
	water(d, s) {
		for (const [x, thick, tint] of [
			[0, 1.1, tones.pale],
			[1.3, 0.5, tones.blue],
		] as const)
			d.box(s + x, 0, 9, [thick, thick, 11], Kind.pipe, tint);
		for (const u of [-3.6, 0, 3.6])
			d.box(s, u, 8.88, [1.34, 1.34, 0.18], Kind.vessel, tones.hull);
		d.box(s - 0.68, 0, 9.1, [0.08, 0.9, 3], Kind.sign, accents.water, {
			sign: Sign.head,
			flag: 4 / 20,
		});
	},
	/** Where what is ripe is sorted: a frame over the way with a belt and its lamps. */
	farm(d, s) {
		for (const x of [-1.6, 1.6]) {
			d.box(s + x, 0, 5.2, [0.2, 0.3, 6], Kind.metal, tones.white);
			for (const side of sides)
				d.box(
					s + x,
					side * 2.86,
					0,
					[0.16, 5.4, 0.16],
					Kind.metal,
					tones.white,
				);
		}
		d.box(s, 0, 5.5, [3.4, 0.12, 5.8], Kind.metal, tones.dark);
		for (const u of [-2, -0.7, 0.7, 2])
			for (const x of [-1, 0, 1])
				d.box(
					s + x,
					u,
					5.62,
					[0.8, 0.46, 1],
					Kind.crate,
					scale([0.44, 0.52, 0.38], 1 + 0.1 * x),
				);
		d.box(s, 0, 5.14, [2.6, 0.06, 0.16], Kind.lamp, tones.day);
		d.box(s - 1.76, 0, 5, [0.1, 0.62, 2.6], Kind.sign, accents.farm, {
			sign: Sign.head,
			flag: 6 / 20,
		});
	},
	/** An arbour one goes through, with a seat on either side. */
	woods(d, s, _, r) {
		for (let k = 0; k < 4; k++) {
			const x = s - 3 + k * 2;
			for (const side of sides) {
				d.box(x, side * 1.95, 0, [0.16, 2.9, 0.16], Kind.metal, wood);
				heap(
					d,
					x + 0.6,
					side * 2,
					-0.1,
					[1.6, 2.4 + 0.7 * r(), 0.34],
					ivy([0.31, 0.41, 0.21]),
					0.9 + 0.2 * r(),
				);
			}
			d.box(x, 0, 2.86, [0.14, 0.18, 4.7], Kind.metal, wood);
		}
		for (const u of [-1.3, 0, 1.3])
			d.box(s, u, 3.04, [6.8, 0.1, 0.1], Kind.metal, wood);
		for (const u of [-1.5, 0.1, 1.6])
			heap(
				d,
				s + (r() - 0.5),
				u,
				3,
				[6 + r(), 0.5, 1.5],
				ivy([0.33, 0.43, 0.22]),
			);
	},
	/** The frame is stout there, with two glasses to look at the planet by. */
	view(d, s, { open }) {
		const high = ceilings.view;
		d.box(s, 0, high - 0.9, [1.4, 0.9, 12.4], Kind.metal, tones.pale);
		d.box(s, 0, high - 0.98, [0.3, 0.1, 11.6], Kind.lamp, tones.cool);
		for (const x of [-1.9, 1.9]) {
			const [at, u] = [s + x, open * 5.1];
			d.round(at, u, 0, [0.5, 0.08, 0.5], Kind.metal, tones.dark);
			d.round(at, u, 0, [0.13, 1.2, 0.13], Kind.metal, tones.grey);
			d.box(at, u, 1.2, [0.86, 0.24, 0.22], Kind.metal, [0.66, 0.6, 0.46], {
				yaw: Math.PI / 2,
				shear: open * 0.25,
			});
			d.box(
				at,
				u - open * 0.5,
				1.16,
				[0.12, 0.14, 0.2],
				Kind.metal,
				tones.dark,
			);
		}
	},
	/** A frame of light that one passes through. */
	aquaria(d, s) {
		for (const x of [-0.8, 0.8])
			d.box(
				s + x,
				0,
				ceilings.aquaria - 0.3,
				[0.16, 0.12, 9.6],
				Kind.lamp,
				accents.aquaria,
			);
		d.box(s, 0, ceilings.aquaria - 0.9, [1.3, 0.7, 10], Kind.metal, tones.pale);
		d.box(
			s - 0.72,
			0,
			ceilings.aquaria - 1.6,
			[0.1, 0.8, 3.4],
			Kind.sign,
			accents.aquaria,
			{ sign: Sign.head, flag: 8 / 20 },
		);
	},
};
/** Where an area's landmark stands; those on the way to it are some metres longer than a house is wide. */
export function landmark(d: Draft, area: Area, from: number, to: number) {
	// (Not where trees or stairs stand in most: they are set every so many metres from where it begins.)
	const s = area.from + (area.district === "homes" ? 48 : AREA / 2);
	if (s >= from && s < to)
		landmarks[area.district]?.(d, s, area, picking(d, s, 173));
}
