/**
 * Pipes down a house's front: each comes down its column of cells, turns into the next one where
 * something is in the way, and stops where it cannot. A bundle of them runs along over the shops.
 */
import { Kind, inks } from "./kinds";
import { scale, type Draft } from "./writer";

/** A house's front cut into cells, from the second floor up, and what already takes them. */
export type Grid = {
	cols: number;
	rows: number;
	/** A cell's width along the wall. */
	cell: number;
	free(col: number, row: number, cols: number, rows: number): boolean;
	take(col: number, row: number, cols: number, rows: number): void;
	/** The `s` of the middle of `cols` cells from `col`, moved `off` metres along the wall. */
	sAt(col: number, cols: number, off?: number): number;
	/** The height a row of cells begins at. */
	hAt(row: number): number;
	/** `u` at `out` metres from the wall towards the road. */
	out(out: number): number;
};

/** `many`: runs for each column of cells. */
export function pipes(
	draft: Draft,
	grid: Grid,
	random: () => number,
	many: number,
) {
	const { cols, rows, cell, free, sAt, hAt, out } = grid;
	for (let n = 0; n < Math.ceil(cols * many); n++) {
		let col = Math.floor(random() * cols);
		let row = rows - 1 - Math.floor(random() * 4);
		const thick = 0.05 + random() * random() * 0.16;
		const tint = random() < 0.5 ? inks.rust : scale(inks.dark, 1.25);
		const off = 0.12 + random() * 0.2;
		const jog = (random() - 0.5) * cell * 0.8;
		if (!free(col, row, 1, 1)) continue;
		let top = row;
		const down = (from: number, to: number) => {
			if (to <= from) return;
			const size = [thick * 2, (to - from) * 1.7 + thick, thick * 2] as const;
			draft.round(sAt(col, 1, jog), out(off), hAt(from), size, Kind.pipe, tint);
		};
		while (row >= 3) {
			if (row - 1 >= 3 && !free(col, row - 1, 1, 1)) {
				const go =
					free(col + 1, row, 1, 1) && free(col + 1, row - 1, 1, 1)
						? 1
						: free(col - 1, row, 1, 1) && free(col - 1, row - 1, 1, 1)
							? -1
							: 0;
				down(row, top + 1);
				if (!go) {
					row = -1;
					break;
				}
				draft.box(
					sAt(col, 1, jog + (go * cell) / 2),
					out(off),
					hAt(row) - thick,
					[cell + thick * 2, thick * 2, thick * 2],
					Kind.pipe,
					tint,
				);
				col += go;
				top = row - 1;
			}
			row--;
		}
		if (row === 2) down(3, top + 1);
	}
}
