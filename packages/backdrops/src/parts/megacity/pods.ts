/** Rooms built out from a house's wall over its shops, in clusters, with rails and lamps near by. */
import type { Front } from "./ground";
import { Kind, inks, type Tint } from "./kinds";
import type { Grid } from "./pipes";
import { randomOf, scale } from "./writer";

/** `dense`: the share of the clusters that are there. */
export function pods(front: Front, grid: Grid, dense: number) {
	const { draft, side, lot, near, random } = front;
	const { cols, rows, free, take, sAt, hAt, out } = grid;
	for (let row = 3; row < rows - 1; row += 2)
		for (let col = 0; col < cols - 1; col += 2) {
			const cluster = randomOf(
				draft.road.seed,
				Math.round(lot.from * 4) + (col >> 1),
				row >> 2,
				side,
			)();
			const go = random();
			const deep = Math.max(0.78, Math.min(1.82, 0.7 + random() * 1.3));
			const shade = 0.72 + random() * 0.4;
			const roll = random();
			const on = random();
			if (!(cluster < dense && go < 0.8 && free(col, row, 2, 2))) continue;
			take(col, row, 2, 2);
			const at = sAt(col, 2);
			const h = hAt(row);
			const paint: Tint =
				roll < 0.6
					? inks.cream
					: roll < 0.75
						? [0.4, 0.3, 0.28]
						: roll < 0.9
							? [0.32, 0.38, 0.36]
							: [0.38, 0.33, 0.42];
			const tint = scale(paint, shade);
			const width = 2.3 + roll * 0.6;
			const box = () =>
				draft.box(at, out(deep / 2), h, [width, 2.5, deep], Kind.pod, tint);
			if (near && !draft.coarse)
				draft.prop("pod", at, out(0), h, {
					size: [width / 2.6, 1, deep / 1.3],
					tint,
					spare: box,
				});
			else box();
			if (near) {
				if (on < 0.5)
					draft.box(
						at,
						out(deep * 0.6),
						h - 0.12,
						[1.1, 0.03, 0.04],
						Kind.lamp,
						inks.warm,
					);
				if (go < 0.4) {
					for (const rail of [0.45, 0.85])
						draft.box(
							at,
							out(deep + 0.35),
							h + rail - 0.4,
							[2.4, 0.035, 0.035],
							Kind.metal,
							scale(inks.dark, 1.3),
						);
					draft.box(
						at,
						out(deep + 0.18),
						h - 0.05,
						[2.4, 0.08, 0.4],
						Kind.metal,
						inks.dark,
					);
				}
			}
			if (on < 0.6)
				draft.glow(side, at - 0.8, at + 0.8, h + 0.7, h + 1.9, inks.warm, 0.5);
		}
}
