import {
	fitting,
	mountainKinds,
	rangeHeight,
	type Layout,
	type Stock,
} from "../../parts/mountains";
import type { Landscape } from "./land";
import { smooth } from "../../parts/vector";

/**
 * The hills, mountains and islands seen from the train (../../parts/mountains), small ones: the window sees
 * a few kilometres. They stand past the plain's edge, close behind it in the mountains, further
 * off and lower elsewhere, and now and then out at sea, sunk to their waists.
 */
export const trainStock: readonly Stock[] = [
	{ kind: mountainKinds.old, seed: 41, cells: 512 },
	{ kind: mountainKinds.old, seed: 53, cells: 512 },
	{ kind: mountainKinds.range, seed: 41, cells: 512 },
	{ kind: mountainKinds.wall, seed: 54, cells: 512 },
];
/** How often each stands where the land is high, and on low ground. */
const high = [0.4, 0.25, 0.23, 0.12];
const low = [0.5, 0.5, 0, 0];

/** Metres over which one's slope runs into the next one's. */
export const MEET = 14;
/** The plain's edge is known this often along the line. */
const EVERY = 200;

const heights: (Float32Array | undefined)[] = [];
/** Takes one stock mountain's heights, once made. */
export function setTrainMassif(index: number, height: Float32Array) {
	heights[index] = height;
}

/** Whether all of them are made: until then the land is level. */
export const trainRangesRaised = () =>
	trainStock.every((_, i) => heights[i] !== undefined);

/**
 * Where the mountains stand along a line: `along` tells the country at x, `clear` how far from the
 * line the ground there is kept free of them.
 */
export function trainRanges(
	seed: number,
	along: (x: number) => Landscape,
	clear: (x: number) => number,
): Layout {
	const kept = new Map<number, number>();
	const clearAt = (n: number) => {
		let own = kept.get(n);
		if (own === undefined) {
			if (kept.size > 4096) kept.clear();
			own = clear(n * EVERY);
			kept.set(n, own);
		}
		return own;
	};
	return fitting({
		seed,
		cell: 2000,
		meet: MEET,
		least: 0.12,
		wish(x, z, roll) {
			// Nothing behind the passenger's back.
			if (z > 0) return;
			const { sea, relief } = along(x);
			// Islands lie scattered.
			if (sea > 0.4 && roll(8) > 0.4) return;
			const far = smooth(2500, 6000, -z);
			const close = relief > 0.5;
			const deep = sea > 0.4 ? 0.5 : Math.max(close ? 1 : relief, far);
			const size = close
				? 0.38 + 0.1 * roll(3)
				: (0.32 + 0.1 * roll(3)) * (1 + 0.16 * far);
			return {
				size: size * (0.5 + 0.5 * deep),
				often: deep > 0.6 ? high : low,
				tall: [0.85, 1.15],
				// In the mountains the slopes come closer to the line.
				clear: close ? 0.6 : 0.7,
			};
		},
		/** To the plain's edge, a curve along the line. */
		room(x, z) {
			const n0 = Math.round(x / EVERY);
			if (-z <= clearAt(n0)) return -1;
			let free = Number.POSITIVE_INFINITY;
			for (let n = n0 - 9; n <= n0 + 9; n++) {
				const beyond = -z - clearAt(n);
				const off = Math.abs(n * EVERY - x);
				free = Math.min(
					free,
					beyond > 0 ? Math.hypot(off, beyond) : off - Math.min(EVERY, -beyond),
				);
			}
			return free;
		},
	});
}

/** The mountains' height at (x, z). */
export const trainRangeAt = (layout: Layout, x: number, z: number) =>
	rangeHeight(layout, heights, x, z);
