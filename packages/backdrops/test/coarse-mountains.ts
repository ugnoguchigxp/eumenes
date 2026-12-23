import type { Stock } from "../src/parts/mountains";
import { erode } from "../src/parts/mountains/erosion";

/** Has a theme's stock made at once and coarse, for tests: the same mountains, less waiting. */
export function raiseCoarse(
	stock: readonly Stock[],
	set: (index: number, height: Float32Array) => void,
) {
	stock.forEach(({ kind, seed }, i) => set(i, erode(kind, seed, 128).height));
}
