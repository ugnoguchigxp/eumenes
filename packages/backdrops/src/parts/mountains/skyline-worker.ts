import { serve } from "../making";
import { erode } from "./erosion";
import { AROUND, UP, bands, skylineBand, skylineStock } from "./skyline";

/** Every distance's picture, one after the other: they share the mountains, which take the longest. */
serve<undefined, Uint8Array>(() => {
	const heights = skylineStock.map(
		({ kind, seed, cells }) => erode(kind, seed, cells).height,
	);
	const made = new Uint8Array(AROUND * UP * 4 * bands.length);
	bands.forEach((_, band) =>
		made.set(skylineBand(heights, band), band * AROUND * UP * 4),
	);
	return { made, memory: [made.buffer] };
});
