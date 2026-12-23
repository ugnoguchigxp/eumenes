/** Where the light comes out of the water: the street of the fishes' tanks, and the passage between walls of water. */
import { Sign, type Side } from "../megacity/kinds";
import { hash, scale } from "../megacity/writer";
import {
	bare,
	bench,
	ceiling,
	each,
	picking,
	railing,
	sides,
	tones,
	type Builder,
} from "./frame";
import {
	Kind,
	Plant,
	TANK,
	TANKS,
	accents,
	ceilings,
	skylights,
} from "./kinds";

const glow = [0.44, 0.6, 0.62] as const;
/** Tanks from the floor to the ceiling on both sides, a shoal in each (./fishes.ts). */
export const aquaria: Builder = (d, area, from, to) => {
	const high = ceilings.aquaria;
	const [mid, long] = [(from + to) / 2, to - from];
	const { glass, deep, low, high: brim } = TANK;
	const inside = glass + deep / 2;
	ceiling(d, from, to, high, 5.6, skylights.aquaria, tones.cool);
	for (const side of sides) {
		// Its foot, with a step for children to look in from.
		d.box(
			mid,
			side * (glass + 2.8),
			0,
			[long, low, 5.6],
			Kind.vessel,
			tones.hull,
		);
		d.box(
			mid,
			side * (glass - 0.22),
			0,
			[long, 0.3, 0.5],
			Kind.metal,
			tones.grey,
		);
		d.box(
			mid,
			side * (glass - 0.02),
			low - 0.12,
			[long, 0.05, 0.06],
			Kind.lamp,
			scale(accents.aquaria, 1.1),
		);
		d.box(
			mid,
			side * inside,
			low - 0.02,
			[long, 0.06, deep],
			Kind.tank,
			tones.pale,
		);
		d.box(
			mid,
			side * (glass + deep + 0.3),
			low,
			[long, brim - low + 0.3, 0.6],
			Kind.tank,
			tones.pale,
		);
		// The band over them, and the pipes that bring air, water and food.
		d.box(
			mid,
			side * (glass + 2.9),
			brim,
			[long, high - brim + 0.1, 5.9],
			Kind.wall,
			tones.pale,
			bare,
		);
		for (const [u, h, thick, tint] of [
			[0.45, brim + 0.55, 0.3, tones.pale],
			[0.35, brim + 0.12, 0.2, tones.blue],
			[0.95, brim + 0.6, 0.2, tones.orange],
		] as const)
			d.box(mid, side * (glass - u), h, [long, thick, thick], Kind.pipe, tint);
	}
	each(area, from, to, TANKS, (at, i) => {
		for (const side of sides) {
			const r = picking(d, at, side, 101);
			const s = at + TANKS / 2;
			// The post between two tanks, and what closes them behind it.
			d.box(
				at,
				side * inside,
				low,
				[0.5, brim - low, deep],
				Kind.tank,
				tones.pale,
			);
			d.box(
				at,
				side * (glass + 0.05),
				0,
				[0.9, brim + 0.1, 0.5],
				Kind.vessel,
				tones.hull,
			);
			d.box(
				at,
				side * (glass - 0.23),
				1.2,
				[0.07, 3.4, 0.05],
				Kind.lamp,
				scale(accents.aquaria, 1.1),
			);
			d.box(
				s,
				side * glass,
				low,
				[TANKS - 0.9, brim - low, 0.08],
				Kind.glass,
				tones.dark,
				{ flag: 1 },
			);
			d.glow(side, at + 0.5, at + TANKS - 0.5, low, brim, glow, 0.62);
			// What swims there, on a board at its foot; its gauges on the post.
			d.box(
				at + 2,
				side * (glass - 0.03),
				0.36,
				[1.5, 0.34, 0.06],
				Kind.sign,
				accents.aquaria,
				{ sign: Sign.head },
			);
			d.box(
				at,
				side * (glass - 0.24),
				4.9,
				[0.6, 0.9, 0.06],
				Kind.sign,
				accents.aquaria,
				{ sign: Sign.poster },
			);
			// In it: weed in a clump or two, stones of stacked slabs, and air.
			for (let k = 0; k < 3; k++) {
				const x = at + 1.6 + r() * (TANKS - 3.2);
				const u = side * (glass + 1.2 + r() * (deep - 2));
				const tall = 1.6 + r() * 3.2;
				for (const turn of [0, 0.5])
					d.box(
						x + turn,
						u + turn * side * 0.5,
						low,
						[1.1 + r() * 0.7, tall * (1 - turn * 0.4), 0.03],
						Kind.plant,
						k % 2 ? [0.32, 0.38, 0.18] : [0.24, 0.4, 0.24],
						{ flag: Plant.weed },
					);
			}
			const rock = at + 2 + r() * (TANKS - 5);
			for (let k = 0; k < 4; k++)
				d.box(
					rock + k * 0.35 * r(),
					side * (glass + 2.6 + r()),
					low + k * 0.42,
					[2.6 - k * 0.55, 0.46, 1.5 - k * 0.28],
					Kind.tank,
					tones.grey,
					{ yaw: (r() - 0.5) * 0.7 },
				);
			const air = at + (i % 2 ? 1.1 : TANKS - 1.1);
			d.round(
				air,
				side * (glass + 1.6),
				low,
				[0.5, brim - low, 0.5],
				Kind.bubbles,
				tones.white,
			);
			d.round(
				air,
				side * (glass + 1.6),
				low,
				[0.7, 0.16, 0.7],
				Kind.metal,
				tones.dark,
			);
			// Before them: a bench, or what the keepers left.
			const place = (i + (side > 0 ? 1 : 0)) % 4;
			if (place === 1) bench(d, s, side * 3.9, 2.4);
			else if (place === 3 && d.claim(s + 3, side * 3.9, 2, 0.9)) {
				d.box(s + 3, side * 3.9, 0.2, [1.7, 0.1, 0.8], Kind.metal, tones.pale);
				for (const [x, h, wide] of [
					[-0.4, 0.3, 0.7],
					[0.4, 0.3, 0.7],
					[-0.35, 0.8, 0.6],
				] as const)
					d.box(
						s + 3 + x,
						side * 3.9,
						h,
						[wide, 0.48, 0.66],
						Kind.crate,
						[0.36, 0.47, 0.5],
					);
				d.foot(s + 3, side * 3.9, [1.7, 0.8, 0.9], tones.grey);
			}
		}
		d.box(at, 0, high - 0.4, [0.36, 0.4, 10.4], Kind.metal, tones.pale);
	});
};

/** A low passage: thick water stands in both its walls against what comes in from space, and its light goes over floor and ceiling. */
export const waterwall: Builder = (d, area, from, to) => {
	const high = ceilings.waterwall;
	const [mid, long] = [(from + to) / 2, to - from];
	const wall = 3.9;
	ceiling(d, from, to, high, 4.6, skylights.waterwall, tones.cool);
	for (const side of sides) {
		d.box(
			mid,
			side * (wall + 1.1),
			0,
			[long, high + 0.1, 1.6],
			Kind.wall,
			tones.pale,
			bare,
		);
		d.box(
			mid,
			side * (wall + 0.1),
			0,
			[long, 0.42, 0.7],
			Kind.metal,
			tones.hull,
		);
		d.box(
			mid,
			side * (wall - 0.27),
			0.3,
			[long, 0.05, 0.05],
			Kind.lamp,
			scale(accents.waterwall, 1.1),
		);
		d.box(
			mid,
			side * (wall + 0.1),
			5.5,
			[long, 0.5, 0.7],
			Kind.metal,
			tones.hull,
		);
		for (const [u, h, tint] of [
			[0.3, 5.75, tones.pale],
			[0.62, 5.95, tones.blue],
		] as const)
			d.box(mid, side * (wall - u), h, [long, 0.22, 0.22], Kind.pipe, tint);
		railing(d, area, from, to, side * 3.3, -0.1);
	}
	each(area, from, to, 3, (at, i) => {
		const s = at + 1.5;
		d.box(at, 0, high - 0.5, [0.3, 0.5, 8.4], Kind.metal, tones.white);
		for (const side of sides) {
			const seed = hash(d.road.seed, at, side) % 997;
			d.box(
				at,
				side * (wall - 0.08),
				0,
				[0.26, high, 0.5],
				Kind.metal,
				tones.white,
			);
			d.box(
				at,
				side * 3.4,
				high - 0.95,
				[0.9, 0.3, 0.26],
				Kind.metal,
				tones.white,
				{ yaw: Math.PI / 2, shear: -(side as Side) * 0.8 },
			);
			// Now and then a rack of valves in place of the water.
			if ((i + (side > 0 ? 6 : 0)) % 12 === 11) {
				d.box(s, side * wall, 0.4, [2.7, 5.1, 0.3], Kind.metal, tones.pale);
				d.box(
					s,
					side * (wall - 0.18),
					1.5,
					[1.9, 1.1, 0.06],
					Kind.sign,
					accents.waterwall,
					{ sign: Sign.wide },
				);
				for (const x of [-0.8, 0, 0.8]) {
					d.box(
						s + x,
						side * (wall - 0.26),
						3,
						[0.2, 2.5, 0.2],
						Kind.pipe,
						tones.blue,
					);
					d.round(
						s + x,
						side * (wall - 0.42),
						3.3,
						[0.34, 0.05, 0.34],
						Kind.metal,
						tones.orange,
					);
				}
				continue;
			}
			// Two sheets, one over the other, divided now lower and now higher.
			const cut = 1.9 + 1.5 * ((seed % 100) / 100);
			for (const [low, top] of [
				[0.42, cut],
				[cut + 0.12, 5.5],
			] as const)
				d.box(
					s,
					side * wall,
					low,
					[2.72, top - low, 0.3],
					Kind.cell,
					tones.blue,
					{ seed: seed + low },
				);
			d.box(
				s,
				side * (wall - 0.12),
				cut,
				[2.74, 0.12, 0.34],
				Kind.metal,
				tones.white,
			);
			d.glow(side, at + 0.1, at + 2.9, 0.5, 5.4, glow, 0.7);
		}
	});
};
