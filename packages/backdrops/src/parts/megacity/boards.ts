/** The boards on a house over its shops: large advertisements, upright signs and a painted number. */
import { frame } from "./dressing";
import type { Front } from "./ground";
import { Kind, Sign, inks, type Tint } from "./kinds";
import type { Grid } from "./pipes";

export function advertisements(
	front: Front,
	grid: Grid,
	/** How likely there is one where there is room, twice over. */
	share: number,
	extra: () => number,
) {
	const { draft, side, bend, near, half, random } = front;
	const { cols, cell, free, take, sAt, hAt, out } = grid;
	for (let n = 0; n < 2; n++) {
		// Across a wide road they are larger, to be read from here.
		const least = near ? 4 : 5;
		const across = Math.min(cols - 1, least + Math.floor(random() * 3));
		const up = Math.max(2, Math.round((across * cell) / 2 / 1.7));
		const col = Math.floor(random() * (cols - across));
		const row = 3 + Math.floor(random() * 6);
		if (across >= 3 && random() < share && free(col, row, across, up)) {
			const at = sAt(col, across);
			const board = front.tone(random(), random());
			take(col, row, across, up);
			draft.box(
				at,
				out(0.45),
				hAt(row) + 0.1,
				[across * cell - 0.2, up * 1.7 - 0.2, 0.35],
				Kind.sign,
				board.colour,
				{ sign: Sign.wide, flag: board.flag, bend },
			);
			const reach = half(across);
			draft.glow(
				side,
				at - reach,
				at + reach,
				hAt(row),
				hAt(row + up),
				board.mean,
				0.8,
			);
			if (near) frame(front, at, across * cell, hAt(row), hAt(row + up), extra);
		}
	}
}

/** They stand out from the wall. */
export function uprights(front: Front, grid: Grid) {
	const { draft, side, near, random } = front;
	const { cols, free, take, sAt, hAt, out } = grid;
	for (let n = 0; n < 2; n++) {
		const col = Math.floor(random() * cols);
		const row = 3 + Math.floor(random() * 3);
		if (random() < 0.62 && free(col, row, 1, 3)) {
			const at = sAt(col, 1);
			const board = front.tone(random(), random());
			take(col, row, 1, 3);
			draft.box(
				at,
				out(0.95),
				hAt(row),
				[0.28, 4.8, 1.25],
				Kind.sign,
				board.colour,
				{ sign: Sign.tall, flag: board.flag },
			);
			draft.glow(
				side,
				at - 0.8,
				at + 0.8,
				hAt(row),
				hAt(row) + 4.8,
				board.mean,
				1,
			);
			if (near)
				for (const h of [0.5, 4.2])
					draft.box(
						at,
						out(0.18),
						hAt(row) + h,
						[0.08, 0.08, 0.4],
						Kind.metal,
						inks.dark,
					);
		}
	}
}

export function numeral(front: Front, grid: Grid, wall: Tint) {
	const { draft, random } = front;
	const { cols, free, take, sAt, hAt, out } = grid;
	if (random() < 0.45 && cols > 3) {
		const col = Math.floor(random() * (cols - 2));
		const row = 4 + Math.floor(random() * 5);
		if (free(col, row, 2, 2)) {
			take(col, row, 2, 2);
			draft.box(
				sAt(col, 2),
				out(0.12),
				hAt(row),
				[3, 3.2, 0.24],
				Kind.sign,
				wall,
				{ sign: Sign.mark },
			);
		}
	}
}
