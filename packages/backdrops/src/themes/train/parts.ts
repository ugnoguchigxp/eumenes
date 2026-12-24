import { Wall, type Shape } from "../../parts/buildings/writer";
import type { Rock } from "../../parts/rocks/surface";
import type { Works } from "../../parts/works/shape";

/** The window looks along -z from the viaduct; the deck the train runs on is this high. */
export const DECK = 8;
/** The eye of a seated passenger. */
export const EYE = DECK + 2.4;
/** The view upright, in degrees: the picture is the top of it (./scene.ts). */
export const FOV = 56;
/** The window's upper edge rises this much over the eye for every metre of the way there. */
export const RISE = Math.tan((FOV * Math.PI) / 360);
/** The wall flag of what belongs to a station: lit under its canopy, paved, its signs painted. */
export const STATION = Wall.theme;

/** What stands along a stretch of the line, x measured from its start: the scene moves it past the window. */
export type Chunk = {
	index: number;
	trees: Float32Array;
	/** Trees that cards show (see ground.ts), near enough for their shadows to be seen. */
	shades: Float32Array;
	/** The rocks of the shore, and the blocks before a breakwater (./coast.ts, ./seamarks.ts). */
	rocks: Rock[];
	blocks: Float32Array;
	/** What is not made of boxes, roofs and cylinders: balls, domes, towers drawn in at the waist. */
	works: Works;
	/** The grass on the fields' ridges and the plants under the trees (./verge.ts). */
	verge: Float32Array;
	/** The lamps of what stands in the sea (./seamarks.ts). */
	lamps: Float32Array;
	/** Where steam rises: x, y, z and the mouth's radius, four numbers each. */
	vents: Float32Array;
} & Record<Shape, Float32Array>;
