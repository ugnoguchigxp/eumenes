/** What is built of boxes and rounds in more than one place. */
import type { Side, Tint } from "../megacity/kinds";
import { scale } from "../megacity/writer";
import { DOOR, Kind, inks, type Hangar } from "./kinds";

export const sides = [-1, 1] as const;
/** From end to end, the lesser first, whichever side it is on. */
export const between = (side: Side, a: number, b: number): [number, number] =>
	side > 0 ? [a, b] : [-b, -a];

/** A railing along the way from `a` to `b`, or with `across` from the `u` of one to the other. */
export function railing(
	d: Hangar,
	a: number,
	b: number,
	at: number,
	h: number,
	{
		high = 1.1,
		every = 2,
		thick = 0.1,
		tint = inks.rail,
		across = false,
		collars = false,
		goesOn = false,
	}: {
		high?: number;
		every?: number;
		thick?: number;
		tint?: Tint;
		across?: boolean;
		collars?: boolean;
		/** The next begins where this one ends, with a post of its own. */
		goesOn?: boolean;
	} = {},
) {
	const [length, middle] = [b - a, (a + b) / 2];
	for (const [up, share] of [
		[high, 1],
		[high * 0.52, 0.62],
		[0.12, 0.8],
	] as const) {
		const r = thick * share;
		d.box(
			across ? at : middle,
			across ? middle : at,
			h + up - r / 2,
			across ? [r, r, length] : [length, r, r],
			Kind.tube,
			tint,
		);
	}
	const posts = Math.max(1, Math.round(length / every));
	for (let i = 0; i < posts + (goesOn ? 0 : 1); i++) {
		const p = a + (length * i) / posts;
		const [s, u] = across ? [at, p] : [p, at];
		d.round(s, u, h, [thick * 0.86, high, thick * 0.86], Kind.pipe, tint);
		if (!collars) continue;
		// Where a post meets the rails there is a joint round both.
		d.box(
			s,
			u,
			h + high - thick * 0.6,
			across
				? [thick * 1.2, thick * 1.2, 0.17]
				: [0.17, thick * 1.2, thick * 1.2],
			Kind.tube,
			scale(tint, 0.92),
		);
		d.round(
			s,
			u,
			h + high * 0.52 - 0.08,
			[thick * 1.3, 0.16, thick * 1.3],
			Kind.pipe,
			scale(tint, 0.92),
		);
		d.round(
			s,
			u,
			h,
			[thick * 1.9, 0.05, thick * 1.9],
			Kind.pipe,
			scale(tint, 0.8),
		);
	}
}

/** A doorway at `s`, between walls `half` off the middle and under a ceiling `high` up; `inward`: 1 if the room lies beyond it. */
export function doorway(
	d: Hangar,
	s: number,
	inward: Side,
	half: number,
	high: number,
) {
	const at = s + inward * 0.35;
	const steel = scale(inks.steel, 1.15);
	for (const side of sides)
		d.box(
			at,
			side * (DOOR.half + (half - DOOR.half) / 2),
			0,
			[0.7, high, half - DOOR.half],
			Kind.beam,
			steel,
		);
	d.box(
		at,
		0,
		DOOR.high,
		[0.7, high - DOOR.high, 2 * DOOR.half],
		Kind.beam,
		steel,
	);
	d.box(at, 0, 0.002, [0.5, 0.02, 2 * DOOR.half], Kind.stripe, inks.hazard);
	for (const side of sides)
		d.box(
			at + inward * 0.37,
			side * (DOOR.half + 0.1),
			0,
			[0.06, DOOR.high, 0.2],
			Kind.stripe,
			inks.hazard,
		);
}
