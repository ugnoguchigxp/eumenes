import { FISH_STRIDE } from "./rules";

/** Where the fish are seen from, and half the picture's width a metre away from there. */
export type View = { x: number; y: number; z: number; wide: number };

/**
 * Longer than this share of the picture's width, a fish is drawn in its finer shape: at a tenth, as
 * for the large animals, the plainer one's eye and belly are seen to be other than they were.
 */
const NEAR = 0.04;

/** Room for the fish of one file that are near, and for those far off. */
type Room = { near: Float32Array; far: Float32Array };

/**
 * Tells `many` fish of one kind apart, FISH_STRIDE numbers each (./rules.ts), by which of its files
 * each is drawn from and whether it is near. Those of a file there is no room for are left out.
 * Without a `view` all are near.
 */
export function sortFish(
	data: Float32Array,
	many: number,
	files: readonly (Room | undefined)[],
	view: View | undefined,
) {
	const counts = files.map(() => ({ near: 0, far: 0 }));
	for (let from = 0; from < many * FISH_STRIDE; from += FISH_STRIDE) {
		const which = Math.min(
			files.length - 1,
			Math.floor(data[from + 11]! * files.length),
		);
		const room = files[which];
		if (!room) continue;
		const share = view
			? data[from + 3]! /
				(2 *
					view.wide *
					Math.hypot(
						data[from]! - view.x,
						data[from + 1]! - view.y,
						data[from + 2]! - view.z,
					))
			: 1;
		const where = share < NEAR ? "far" : "near";
		const to = counts[which]![where]++ * FISH_STRIDE;
		const into = room[where];
		for (let k = 0; k < FISH_STRIDE; k++) into[to + k] = data[from + k]!;
	}
	return counts;
}
