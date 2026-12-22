import {
	fitting,
	mountainKinds,
	rangeHeight,
	type Layout,
	type Stock,
} from "../mountains";
import type { Place } from "./world";

/**
 * The big mountains standing off to either side of the walk (../mountains), far enough to be seen
 * across a valley or a plain: never near the road nor on the sea's side.
 */
export const walkStock: readonly Stock[] = [
	{ kind: mountainKinds.range, seed: 41, cells: 512 },
	{ kind: mountainKinds.range, seed: 53, cells: 512 },
	{ kind: mountainKinds.wall, seed: 54, cells: 512 },
	{ kind: mountainKinds.old, seed: 41, cells: 512 },
];
/** How often each stands, and how tall for its size: among mountains, and out in gentler country. */
const steep = { often: [0.35, 0.3, 0.2, 0.15], tall: [0.65, 0.85] } as const;
const gentle = { often: [0.25, 0.25, 0, 0.5], tall: [0.5, 0.7] } as const;

/** The mountains keep this far from the line the road wanders about (it strays 1012 m at most), and rise in full further out. */
const CLEAR = 1050;
const RISEN = 1550;

/** Metres over which one's slope runs into the next one's. */
export const MEET = 40;

const heights: (Float32Array | undefined)[] = [];
/** Takes one stock mountain's heights, once made. */
export function setWalkMassif(index: number, height: Float32Array) {
	heights[index] = height;
}

const smooth = (a: number, b: number, x: number) => {
	const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
	return t * t * (3 - 2 * t);
};

/** How much of the mountains' height stands at (x, z), 0 to 1: none by the road, none on the sea's side. */
export function rangeShare(x: number, z: number, place: Place) {
	const off = smooth(CLEAR, RISEN, Math.abs(z));
	if (off === 0 || place.sea <= 0) return off;
	const inland = place.side * z + place.shore;
	return off * (1 - place.sea * (1 - smooth(0, 300, inland)));
}

/** Where the mountains of a land stand; `placeAt` tells its country along the way. */
export function walkRanges(
	seed: number,
	placeAt: (x: number) => Place,
): Layout {
	return fitting({
		seed,
		cell: 3600,
		meet: MEET,
		least: 0.2,
		wish: (x, _, roll) => ({
			size: 0.52 + 0.3 * roll(3),
			...(placeAt(x).relief > 0.8 ? steep : gentle),
			clear: 0.7,
		}),
		/** To the road's line, and along it to where the sea lies on this side. */
		room(x, z) {
			const side = z >= 0 ? 1 : -1;
			let free = Math.abs(z) - 1000;
			for (let off = 0; off <= 2400; off += 200)
				for (const at of off ? [x - off, x + off] : [x]) {
					const place = placeAt(at);
					if (place.sea > 0.05 && place.side !== side)
						free = Math.min(free, off - 200);
				}
			return free;
		},
	});
}

/** The mountains' height at (x, z), before `rangeShare`. */
export const walkRangeAt = (layout: Layout, x: number, z: number) =>
	rangeHeight(layout, heights, x, z);
