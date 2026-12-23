/** The lift's hall: the ring's landmark, under the shaft that leads up to its axis. */
import { Sign } from "../megacity/kinds";
import { hash, scale } from "../megacity/writer";
import { thrown } from "./falling";
import {
	bare,
	bed,
	ceiling,
	each,
	flowers,
	pick,
	picking,
	sides,
	tones,
	tree,
	wall,
	type Builder,
	type Draft,
} from "./frame";
import {
	AREA,
	Kind,
	SHAFT,
	Shows,
	accents,
	ceilings,
	skylights,
} from "./kinds";
import { OFF, liftAt } from "./lifts";
import { ringed } from "./machines";
import { avenues } from "./planting";

/** A basin with a jet as high as a house's first floor, which comes down beside its spout. */
function fountain(d: Draft, s: number, u: number) {
	d.box(s, u, 0, [6.4, 0.5, 3.8], Kind.metal, tones.pale);
	d.box(s, u, 0.46, [5.9, 0.08, 3.3], Kind.water, tones.blue);
	d.box(s, u, 0.1, [6.5, 0.06, 3.9], Kind.lamp, scale(accents.water, 0.9));
	for (const [off, high] of [
		[-0.9, 3],
		[0, 5],
		[0.9, 3],
	] as const) {
		const spout = s - 0.7;
		const way = thrown(high, 48);
		d.round(spout, u + off, 0.5, [0.2, 0.14, 0.2], Kind.metal, tones.white);
		way.slice(1).forEach(([x, h], i) => {
			const [before, low] = way[i]!;
			const wide = 0.12 + 0.1 * (i / way.length);
			d.round(
				spout + (x + before) / 2,
				u + off,
				0.5 + Math.min(h, low),
				[wide, Math.abs(h - low) + 0.06, wide],
				Kind.fall,
				tones.cool,
			);
		});
	}
	d.hold(s, u, 6.6, 4);
	d.foot(s, u, [6.4, 3.8, 0.5], tones.grey);
	d.glow(u > 0 ? 1 : -1, s - 3, s + 3, 0.4, 4, accents.water, 0.25);
}
export const lift: Builder = (d, area, from, to) => {
	const high = ceilings.lift;
	const middle = area.from + AREA / 2;
	const [hole, half] = [SHAFT + 0.3, 13];
	// The ceiling, less a square round the shaft.
	for (const [a, b] of [
		[from, Math.min(to, middle - hole)],
		[Math.max(from, middle + hole), to],
	] as const)
		if (b > a) ceiling(d, a, b, high, half + 1, skylights.lift);
	const [a, b] = [Math.max(from, middle - hole), Math.min(to, middle + hole)];
	if (b > a)
		for (const side of sides)
			d.box(
				(a + b) / 2,
				side * ((hole + half + 1) / 2),
				high,
				[b - a, 1.2, half + 1 - hole],
				Kind.wall,
				tones.white,
				bare,
			);
	for (const side of sides) wall(d, area, from, to, side * half, high);
	// Over the way out, and on the walls: where one is, as seen from beyond the port.
	if (area.to <= to) {
		d.box(area.to - 1, 0, 9.85, [0.24, 3, 8.4], Kind.screen, tones.dark);
		for (const side of sides)
			d.glow(side, area.to - 9, area.to - 2, 6, 10, tones.cool, 0.25);
	}
	if (middle >= from && middle < to) {
		d.box(
			middle,
			0,
			high + 0.02,
			[hole * 2, 0.1, hole * 2],
			Kind.shaft,
			tones.hull,
		);
		// Below its mouth, between the four lifts, two rings of lamps hang from it.
		for (const [h, apart] of [
			[high - 1.9, 3.3],
			[high - 3.1, 2.1],
		] as const) {
			ringed(d, [middle, 0, h], apart, 20, [0.24, 0.3], Kind.lamp, tones.warm);
			ringed(
				d,
				[middle, 0, h + 0.24],
				apart,
				20,
				[0.1, 0.42],
				Kind.metal,
				tones.grey,
			);
			for (const x of sides)
				for (const u of sides)
					d.box(
						middle + x * apart * 0.71,
						u * apart * 0.71,
						h + 0.3,
						[0.04, high - h, 0.04],
						Kind.metal,
						tones.dark,
					);
		}
		// Before them, on either side of the way, a board says where one is.
		for (const side of sides) {
			const [s, u] = [middle - 10, side * 3.3];
			d.prop("terminal", s, u, 0, { turn: side * (Math.PI / 2 - 0.5) });
			d.foot(s, u, [0.4, 0.5, 1.2], tones.grey);
		}
		sides.forEach((x, i) => {
			sides.forEach((side, j) => {
				liftAt(d, middle + x * OFF, side * OFF, side, i * 2 + j, high);
			});
		});
	}
	const sort = pick(avenues.lift, picking(d, area.from, 83)());
	each(area, from, to, 12, (at, i) => {
		const s = at + 6;
		for (const side of sides) {
			const r = picking(d, at, side, 81);
			d.box(at, side * 12.8, 0, [0.6, high, 0.8], Kind.metal, tones.white);
			d.box(
				at,
				side * 11.7,
				high - 1.3,
				[2.6, 0.5, 0.5],
				Kind.metal,
				tones.white,
				{ yaw: Math.PI / 2, shear: -side * 0.8 },
			);
			// The way up on a board: a wide one, then the times, then a window to a room.
			if ((i + (side > 0 ? 1 : 0)) % 3 === 0) {
				d.box(
					s,
					side * 12.9,
					1.8,
					[8.4, 4, 0.3],
					i % 2 ? Kind.sign : Kind.screen,
					i % 2 ? accents.view : tones.dark,
					// (Every other screen looks up the shaft one is about to come under.)
					i % 2
						? { sign: Sign.wide }
						: { flag: i % 4 ? Shows.shaft : Shows.station },
				);
				d.glow(side, s - 3.5, s + 3.5, 2, 5.6, accents.view, 0.5);
			} else {
				d.box(
					s,
					side * 12.95,
					1.6,
					[8, 2.6, 0.2],
					Kind.pane,
					scale(tones.warm, 0.6),
					{ seed: hash(at, side) % 997 },
				);
				d.glow(side, s - 4, s + 4, 1.6, 4.2, tones.warm, 0.4);
			}
			// Away from the shaft one waits among green.
			if (Math.abs(s - middle) < 14) continue;
			if (i === 2 && side === area.open) fountain(d, s, side * 8.4);
			else if (i % 2) tree(d, s, side * 7.6, sort);
			else bed(d, s, side * 8.2, 4.4, 1.3, 0.45, pick(flowers, r()));
			if (i % 3 === 0) {
				d.prop("vending", s + 4.6, side * 12.1, 0, { tint: [0.4, 0.52, 0.54] });
				d.prop("bin", s + 5.6, side * 12.1, 0, { tint: tones.grey });
			}
		}
	});
};
