import { Wall, type Shape } from "../../parts/buildings/writer";
import type { Rock } from "../../parts/rocks/surface";

/** The window looks along -z from the viaduct; the deck the train runs on is this high. */
export const DECK = 8;
/** The eye of a seated passenger. */
export const EYE = DECK + 2.4;
/** The wall flag of what belongs to a station: lit under its canopy, paved, its signs painted. */
export const STATION = Wall.theme;

/** What stands along a stretch of the line, x measured from its start: the scene moves it past the window. */
export type Chunk = {
	index: number;
	trees: Float32Array;
	/** Trees that cards show (see ground.ts), near enough for their shadows to be seen. */
	shades: Float32Array;
	/** The rocks of the shore, and the blocks before a breakwater (./coast.ts). */
	rocks: Rock[];
	blocks: Float32Array;
} & Record<Shape, Float32Array>;
