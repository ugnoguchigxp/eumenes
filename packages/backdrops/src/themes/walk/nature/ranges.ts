import {
	fitting,
	mountainKinds,
	rangeHeight,
	type Layout,
	type Stock,
} from "../../../parts/mountains";
import { smooth } from "../../../parts/vector";
import type { Land } from "./land";

/**
 * The big mountains standing off to either side of the walk (../../../parts/mountains), far enough to be
 * seen across a valley or the highland: never near the way nor on the sea's side.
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

/** The mountains keep this far from the line the way wanders about, and rise in full further out. */
const CLEAR = 1050;
const RISEN = 1550;

/** No mountain reaches further than this along the way: so far on it is looked for the sea. */
const ALONG = 2800;

/** Metres over which one's slope runs into the next one's. */
export const MEET = 40;

const heights: (Float32Array | undefined)[] = [];
/** Takes one stock mountain's heights, once made. */
export function setWalkMassif(index: number, height: Float32Array) {
	heights[index] = height;
}

type There = ReturnType<Land["viewsAt"]>;
/** How much of the mountains' height stands at (x, z), 0 to 1: none by the way, none on the sea's side. */
export function rangeShare(z: number, { sea, side, shore, seaAway }: There) {
	const off = smooth(CLEAR, RISEN, Math.abs(z)) * smooth(150, 1500, seaAway(z));
	if (off === 0 || sea <= 0) return off;
	return off * (1 - sea * (1 - smooth(0, 300, shore - z * side)));
}

/** Where the mountains of a land stand. */
export const walkRanges = ({ seed, viewsAt }: Land): Layout =>
	fitting({
		seed: seed % 9973,
		cell: 3600,
		meet: MEET,
		least: 0.2,
		wish: (x, _, roll) => {
			const { share } = viewsAt(x);
			return {
				size: 0.52 + 0.3 * roll(3),
				...(share("mountain") + share("valley") > 0.5 ? steep : gentle),
				clear: 0.7,
			};
		},
		/** To the way's line, and along it to where the sea lies on this side. */
		room(x, z) {
			let free = Math.min(Math.abs(z) - 1000, ALONG);
			for (let off = 0; off <= ALONG + 200; off += 200)
				for (const at of off ? [x - off, x + off] : [x]) {
					const { sea, side } = viewsAt(at);
					if (sea > 0.05 && side === (z >= 0 ? 1 : -1))
						free = Math.min(free, off - 200);
				}
			return free;
		},
	});

/** The mountains' height at (x, z), before `rangeShare`. */
export const walkRangeAt = (layout: Layout, x: number, z: number) =>
	rangeHeight(layout, heights, x, z);
