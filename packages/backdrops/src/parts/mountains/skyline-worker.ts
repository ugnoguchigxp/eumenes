import { keeping } from "../keeping";
import { serve } from "../making";
import { erode } from "./erosion";
import { AROUND, UP, bands, skylineBand, skylineStock } from "./skyline";

const kept = keeping("skyline");
const BAND = AROUND * UP * 4;

/** Every distance's picture, one after the other: they share the mountains, which take the longest. */
serve<undefined, Uint8Array>(async () => {
	const pictures = await kept("all", BAND * bands.length, () => {
		const heights = skylineStock.map(
			({ kind, seed, cells }) => erode(kind, seed, cells).height,
		);
		const made = new Uint8Array(BAND * bands.length);
		bands.forEach((_, band) =>
			made.set(skylineBand(heights, band), band * BAND),
		);
		return made;
	});
	return { made: new Uint8Array(pictures), memory: [pictures] };
});
