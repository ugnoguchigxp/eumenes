import type { Scene, WebGLRenderer } from "three";
import { createTreeKit } from "../../parts/trees/kit";
import { modelOf } from "../../parts/trees/species";
import type { TreeStock } from "../../parts/trees/stock";
import { TREE_STRIDE } from "../../parts/buildings/writer";
import type { Chunk } from "./parts";

/** Instance x is kept relative to a point this often moved, so it stays exact far down the line. */
const ORIGIN = 4000;
/** Trees are listed again after the train has gone this far: those out of the window's view are left out. */
const REFILL = 10;

/**
 * The train window's near trees (../../parts/trees): those of the town's chunks in view, listed again as
 * the train goes.
 */
export function createForest(
	scene: Scene,
	renderer: WebGLRenderer,
	uniforms: Record<string, { value: unknown }>,
	trees: TreeStock,
) {
	const kit = createTreeKit(scene, renderer, uniforms, trees);
	let origin = 0;
	let filledFor: unknown[] = [];
	let filledAt = Number.NaN;
	function fill(
		lists: Pick<Chunk, "index" | "trees" | "shades">[],
		from: number,
		distance: number,
		spread: number,
	) {
		origin = from;
		filledAt = distance;
		// Only the trees the window may see before the next listing: within its view either side
		// at their own distance back, and the way the train goes in the meantime.
		const seen = (index: number, trees: Float32Array, i: number) =>
			Math.abs(index * 80 + trees[i]! - distance) <
			spread * -trees[i + 2]! + REFILL + 20;
		const planted: number[] = [];
		const list = (index: number, trees: Float32Array) => {
			for (let i = 0; i < trees.length; i += TREE_STRIDE) {
				if (!seen(index, trees, i)) continue;
				const m = modelOf(trees[i + 6]!, trees[i + 5]!);
				planted.push(
					m,
					index * 80 + trees[i]! - origin,
					trees[i + 1]!,
					trees[i + 2]!,
					trees[i + 3]! / kit.heightOf(m),
					trees[i + 4]!,
					trees[i + 5]!,
					trees[i + 7]!,
				);
			}
		};
		for (const { index, trees } of lists) list(index, trees);
		const drawn = planted.length;
		for (const { index, shades } of lists) list(index, shades);
		kit.plant(planted, distance - origin, 0, { ahead: REFILL }, drawn);
	}

	return {
		count: kit.count,
		heightOf: kit.heightOf,
		/** The near trees' draws, each with what casts its shadow. */
		draws: kit.draws,
		/**
		 * Keeps the near trees those of `lists` (the chunks in view), in the season's leaf, and the far
		 * ones' pictures in today's light.
		 */
		update(
			lists: Pick<Chunk, "index" | "trees" | "shades">[],
			at: {
				distance: number;
				spread: number;
				season: number;
				signature: string;
				clock: number;
				still: boolean;
			},
		) {
			const { distance } = at;
			const from = Math.floor(distance / ORIGIN) * ORIGIN;
			if (
				from !== origin ||
				!(Math.abs(distance - filledAt) < REFILL) ||
				lists.length !== filledFor.length ||
				lists.some((list, i) => list !== filledFor[i])
			) {
				fill(lists, from, distance, at.spread);
				filledFor = lists;
			}
			for (const { mesh } of kit.draws) mesh.position.x = origin - distance;
			kit.season(at.season);
			kit.paint(at.signature, at.clock, at.still);
		},
		dispose: kit.dispose,
	};
}
export type Forest = ReturnType<typeof createForest>;
