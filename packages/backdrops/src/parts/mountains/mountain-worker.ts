import { serve } from "../making";
import { erode } from "./erosion";
import { mapsOf, type MassifMaps } from "./maps";
import type { Stock } from "./layout";

/** One mountain asked for, one sent back: wearing it down takes up to a second. */
serve<Stock, MassifMaps>(({ kind, seed, cells }) => {
	const made = mapsOf(erode(kind, seed, cells));
	return {
		made,
		memory: [...made.levels, made.height].map((part) => part.buffer),
	};
});
