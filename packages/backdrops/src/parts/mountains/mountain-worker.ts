import { keeping } from "../keeping";
import { serve } from "../making";
import { erode } from "./erosion";
import type { Stock } from "./layout";
import { mapsOf, type MassifMaps } from "./maps";

const kept = keeping("mountains");

/** One mountain asked for, one sent back: wearing it down takes up to a second, so its heights are kept. */
serve<Stock, MassifMaps>(async ({ kind, seed, cells }) => {
	const height = await kept(
		JSON.stringify([kind, seed, cells]),
		cells * cells * Float32Array.BYTES_PER_ELEMENT,
		() => erode(kind, seed, cells).height as Float32Array<ArrayBuffer>,
	);
	const made = mapsOf({ size: cells, height: new Float32Array(height) });
	return {
		made,
		memory: [...made.levels, made.height].map((part) => part.buffer),
	};
});
