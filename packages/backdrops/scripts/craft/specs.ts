import type { SpaceRock } from "../../src/parts/craft/load";
import type { Spec } from "../props";

/** No file may be larger, in bytes; the broken moon, seen from nearer by and with its pieces, may be. */
export const MOST = 22_000;
/** All that the voyage through space fetches. The figure before it brings its own 50 kB at most. */
export const ALL = 450_000;
/** What each has to be like: ./make.ts makes them so, and the tests hold the files to it. */
export const specs: Readonly<Record<SpaceRock, Spec>> = {
	"asteroid-a": { size: [2, 1.5, 1.7], share: 0.28, loose: 0.3 },
	"asteroid-b": { size: [2, 1, 1.1], share: 0.28, loose: 0.3 },
	"asteroid-c": { size: [2, 1.2, 1.2], share: 0.28, loose: 0.3 },
	"asteroid-d": { size: [2, 1.9, 1.7], share: 0.28, loose: 0.3 },
	shattermoon: { size: [2.7, 2, 2], share: 0.28, loose: 0.6, most: 40_000 },
};
