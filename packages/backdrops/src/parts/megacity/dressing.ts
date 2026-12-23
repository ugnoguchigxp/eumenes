/**
 * What hangs on the houses one walks by: stacks of pipes and runs of cables, and about each large board
 * ledges, visors, pipes and strip lamps.
 */
import { Kind, inks, type Tint } from "./kinds";
import type { Front, Ground } from "./ground";
import { lineTint } from "./market";
import { randomOf } from "./writer";

/**
 * Stacks of pipes up a house's end and runs of cables over its ground floor, in the busy stretches
 * only. A stack takes its column of cells.
 */
export function services(
	front: Front,
	{ cols, wide, cell, bays }: Ground,
	take: (col: number, row: number, across: number, up: number) => void,
	random: () => number,
) {
	const { draft, side, lot, floor, sAt, out } = front;
	const busy =
		randomOf(draft.road.seed, Math.floor(lot.from / 19), side, 10)() < 0.6;
	if (!busy) return;
	const middle = (lot.from + lot.to) / 2;
	/** The second floor's foot. */
	const second = floor + 2.1;
	if (random() < 0.5 && cols > 2) {
		const col = random() < 0.5 ? 0 : cols - 1;
		const levels = 2 + Math.floor(random() * 3);
		const tint = lineTint(random());
		take(col, 3, 1, levels * 2);
		for (let i = 0; i < levels; i++)
			draft.prop("pipes", sAt(col, 1), out(0), second + i * 3.4, {
				tint,
				spare: () => {},
			});
	}
	const runs = Math.min(2 + Math.floor(random() * 3), Math.floor(wide / 3.2));
	if (random() < 0.55 && runs >= 2) {
		const from = random() * (wide - runs * 3.2);
		const tint = lineTint(random());
		const lane = bays.find((bay) => bay.as === "lane");
		for (let i = 0; i < runs; i++) {
			const start = from + i * 3.2;
			// None hangs in the mouth of a lane.
			if (
				lane &&
				start < (lane.col + lane.cols) * cell &&
				start + 3.2 > lane.col * cell
			)
				continue;
			draft.prop(
				"cables",
				middle + (start + 1.6 - wide / 2) / lot.stretch,
				out(0.02),
				floor + 1.45,
				{ tint, spare: () => {} },
			);
		}
	}
}

/** Ledges, visors, pipes and strip lamps about a board `width` wide from `low` to `high`. */
export function frame(
	{ draft, bend, out }: Front,
	at: number,
	width: number,
	low: number,
	high: number,
	random: () => number,
) {
	const ledge = (
		from: number,
		h: number,
		size: readonly [number, number, number],
		kind: number,
		tint: Tint,
	) => draft.box(at, out(from), h, size, kind, tint, { bend });
	ledge(0.36, low - 0.02, [width + 0.3, 0.07, 0.6], Kind.metal, inks.dark);
	if (random() < 0.55)
		ledge(0.45, high - 0.08, [width + 0.2, 0.09, 0.95], Kind.metal, inks.rust);
	if (random() < 0.55)
		for (const [from, under] of [
			[0.3, 0.17],
			[0.48, 0.28],
		] as const)
			ledge(
				from,
				low - under,
				[width, 0.09, 0.09],
				Kind.pipe,
				lineTint(random()),
			);
	else ledge(0.66, low - 0.09, [width * 0.7, 0.06, 0.1], Kind.lamp, inks.warm);
}
