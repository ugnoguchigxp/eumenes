/**
 * What makes a neon street: light-boxes one over another up every house, standing out into the
 * street, boards set out on the walk, and lamps with four globes over a name.
 */
import type { Front, Ground } from "./ground";
import { CRATE, casings, pick } from "./market";
import { Kind, Shop, Sign, inks, type Side, type Tint } from "./kinds";
import type { Grid } from "./pipes";
import { shopTints } from "./shops";
import { randomOf, scale, type Draft, type Tone } from "./writer";

/** The colours of its light-boxes: every hue, with some grey in each. */
const colours: readonly (readonly [Tint, number])[] = [
	[[0.86, 0.84, 0.82], 0.25],
	[[0.72, 0.2, 0.19], 0.26],
	[[0.81, 0.65, 0.28], 0.2],
	[[0.26, 0.45, 0.67], 0.12],
	[[0.76, 0.42, 0.24], 0.06],
	[[0.74, 0.32, 0.54], 0.07],
	[[0.24, 0.54, 0.4], 0.04],
];
/** What the houses there are faced with: tiles and plaster. */
export const facades: readonly Tint[] = [
	[0.36, 0.32, 0.29],
	[0.31, 0.3, 0.31],
	[0.29, 0.23, 0.2],
	[0.24, 0.22, 0.24],
];
/** A board's colour there: nearly all of them shine as a whole (flag 2). */
export function neonTone(roll: number, solid: number): Tone {
	let left = roll;
	const [colour] =
		colours.find(([, share]) => (left -= share) < 0) ?? colours[0]!;
	const lit = solid < 0.86;
	return { colour, flag: lit ? 2 : 0, mean: scale(colour, lit ? 0.8 : 0.35) };
}

/** Floors of glass over the shops, their rooms lit. */
export function upstairs(front: Front, grid: Grid) {
	const { draft, side, bend, half, random } = front;
	const { cols, cell, free, take, sAt, hAt, out } = grid;
	for (const row of [3, 5, 7]) {
		const across = Math.min(cols, 3 + Math.floor(random() * 3));
		const col = Math.floor(random() * (cols - across + 1));
		if (random() < 0.25 || across < 3 || !free(col, row, across, 2)) continue;
		take(col, row, across, 2);
		const at = sAt(col, across);
		const wide = Math.min(9, across * cell - 0.3);
		const kind = random() < 0.65 ? Shop.eatery : Shop.lodging;
		const lit = shopTints[kind];
		draft.shop(at, out(-0.15), hAt(row) + 0.2, [wide, 2.6, 0.4], kind, lit, {
			bend,
		});
		for (const [h, tall] of [
			[0, 0.2],
			[2.8, 0.3],
		] as const)
			draft.box(
				at,
				out(0.1),
				hAt(row) + h,
				[wide + 0.2, tall, 0.3],
				Kind.metal,
				inks.cream,
				{ bend },
			);
		const reach = half(across);
		draft.glow(
			side,
			at - reach,
			at + reach,
			hAt(row) + 0.3,
			hAt(row) + 2.7,
			lit,
			0.5,
		);
	}
}

/** Light-boxes up the front, as every floor's tenant hangs out one: stacks of them, or one long one. */
export function lightBoxes(front: Front, grid: Grid) {
	const { draft, side, near, random } = front;
	const { cols, rows, free, take, sAt, hAt, out } = grid;
	for (
		let col = random() < 0.6 ? 0 : 1;
		col < cols;
		col += random() < 0.7 ? 2 : 3
	) {
		const up = 4 + Math.floor(random() * 7);
		const high = Math.min(rows - 3, up);
		if (random() < 0.08 || !free(col, 3, 1, high)) continue;
		take(col, 3, 1, high);
		const at = sAt(col, 1, (random() - 0.5) * 0.5);
		const wide = 1.05 + random() * 0.75;
		const foot = hAt(3) - 0.35 + random() * 0.5;
		const top = hAt(3 + high) - 0.2;
		const middle = out(0.28 + wide / 2);
		const long = random() < 0.35;
		for (let h = foot; top - h > 0.8;) {
			const tall = long
				? top - h
				: Math.min(top - h, wide * (0.65 + random() * random() * 2.6));
			const board = front.tone(random(), random());
			draft.box(
				at,
				middle,
				h,
				[0.3, tall - 0.07, wide],
				Kind.sign,
				board.colour,
				{
					sign:
						tall > wide * 1.7
							? Sign.tall
							: tall > wide * 0.8
								? Sign.wide
								: Sign.head,
					flag: board.flag,
				},
			);
			draft.glow(side, at - 0.9, at + 0.9, h, h + tall, board.mean, 1);
			h += tall;
		}
		if (!near) continue;
		draft.box(
			at,
			out(0.24),
			foot - 0.15,
			[0.1, top - foot + 0.3, 0.1],
			Kind.metal,
			inks.dark,
		);
		for (let h = foot + 0.4; h < top; h += 2.6)
			draft.box(at, out(0.15), h, [0.08, 0.08, 0.4], Kind.metal, inks.dark);
	}
}

/** A lit board on the walk before a shop, to be read from along the street. */
export function standing(front: Front, s: number) {
	const { draft, side, out, random } = front;
	const tall = 1 + random() * 0.6;
	const wide = 0.5 + random() * 0.15;
	if (!draft.claim(s, out(0.72), 0.24, wide)) return;
	const board = front.tone(random(), random() * 0.8);
	draft.box(s, out(0.72), 0.06, [0.16, tall, wide], Kind.sign, board.colour, {
		sign: tall > wide * 2.2 ? Sign.tall : Sign.wide,
		flag: board.flag,
	});
	draft.box(s, out(0.72), 0, [0.24, 0.07, wide], Kind.metal, inks.dark);
	draft.foot(s, out(0.72), [0.2, wide, tall], board.colour);
	draft.glow(side, s - 0.5, s + 0.5, 0.2, tall, board.mean, 0.5);
}

/** Crates and boxes that the shops leave out are painted so. */
const boxes: readonly Tint[] = [
	[0.36, 0.38, 0.42],
	[0.2, 0.29, 0.34],
	[0.4, 0.31, 0.19],
];
/** What stands between one shop and the next: machines, crates, bins, plants, none of it further out than 1.2 m. */
export function between(front: Front, { bays, cell, wide }: Ground) {
	const { draft, side, lot, near, out } = front;
	if (!near) return;
	const random = randomOf(draft.road.seed, Math.round(lot.from * 16), side, 88);
	for (const bay of bays) {
		const edge = bay.col * cell - wide / 2;
		let at = edge + (random() - 0.5) * 0.8;
		for (let n = 0; n < 2; n++) {
			const roll = random();
			const turn = (random() - 0.5) * 0.16;
			const s = (lot.from + lot.to) / 2 + at / lot.stretch;
			const here = at;
			at += (random() < 0.5 ? -1 : 1) * (1.1 + random() * 0.4);
			// (By the next house stands what is its own.)
			if (Math.abs(here) > wide / 2 - 1.1) continue;
			if (roll < 0.3) {
				// (With the wall behind it, as in a market.)
				if (!draft.claim(s, out(0.6), 1.1, 1.1)) continue;
				draft.prop("vending", s, out(0.22), 0, {
					tint: pick(casings, random()),
					turn: turn / 2,
				});
				draft.glow(side, s - 0.5, s + 0.5, 0.6, 1.8, inks.cold, 0.5);
			} else if (roll < 0.55) {
				if (!draft.claim(s, out(0.5), 0.7, 0.8)) continue;
				const high = 1 + Math.floor(random() * 3);
				for (let i = 0; i < high; i++)
					draft.prop("crate", s, out(0.5), i * CRATE, {
						tint: pick(boxes, random()),
						turn: turn + (random() - 0.5) * 0.1,
					});
				draft.foot(s, out(0.5), [0.64, 0.72, high * CRATE], inks.dark);
			} else if (roll < 0.75) {
				if (!draft.claim(s, out(0.5), 0.92, 0.66)) continue;
				draft.prop("bin", s, out(0.22), 0, { tint: inks.dark, loose: true });
			} else if (draft.claim(s, out(0.45), 0.85, 0.6)) {
				draft.prop("potted", s, out(0.45), 0, { turn: random() * 6 });
				draft.foot(s, out(0.45), [0.5, 0.5, 0.9], inks.leaf);
			}
		}
	}
}

/** A street lamp there: four globes on two arms, and under them the street's name on a pale band. */
export function globes(draft: Draft, s: number, u: number) {
	draft.round(s, u, 0, [0.3, 0.5, 0.3], Kind.metal, inks.dark);
	draft.round(s, u, 0, [0.15, 4.5, 0.15], Kind.metal, inks.dark);
	for (const [end, h] of [
		[-1, 4.2],
		[1, 4.2],
		[-1, 4.72],
		[1, 4.72],
	] as [Side, number][]) {
		// The upper two stand closer.
		const at = u + end * (h > 4.5 ? 0.3 : 0.62);
		for (const [low, wide, tall] of [
			[0, 0.24, 0.05],
			[0.05, 0.38, 0.07],
			[0.12, 0.44, 0.12],
		] as const)
			draft.round(s, at, h + low, [wide, tall, wide], Kind.lamp, globe);
		for (const [low, wide, tall] of [
			[0.24, 0.46, 0.04],
			[0.28, 0.4, 0.09],
			[0.37, 0.24, 0.05],
		] as const)
			draft.round(s, at, h + low, [wide, tall, wide], Kind.metal, inks.cream);
	}
	draft.box(s, u, 4.42, [0.07, 0.07, 1.3], Kind.metal, inks.dark);
	draft.box(s, u, 3.55, [0.2, 0.46, 1.7], Kind.sign, colours[0]![0], {
		sign: Sign.head,
		flag: 2,
	});
}
const globe: Tint = [0.9, 0.88, 0.82];
