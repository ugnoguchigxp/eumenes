import type { Encounter, EncounterKind } from "./meetings";
import type { Floor, Ground } from "./ground";
import type { SightKind } from "./order";

/** What one dive is made of, once worked out (./dive.ts). */

/** Seconds between the samples of a dive's path. */
export const STEP = 0.5;

export type Stage =
	| "submerge"
	| "shallow"
	| "middle"
	| "deep"
	| "cruise"
	| "floor"
	| "ascent"
	| "breach"
	| "surface";

/**
 * The eye's height above the mean surface while afloat (from the top of the boat's tower, so the
 * sea is seen going away to the horizon).
 */
export const AFLOAT = 2.4;

export type Sight = {
	kind: SightKind;
	seed: number;
	deep: boolean;
	/** Depth of the floor's mean level. */
	floorDepth: number;
	/** The middle of the sight, and the direction of its long axis (the way the boat came in). */
	centre: [number, number];
	axis: [number, number];
	/** Half the length of the sight's long axis; the boat keeps `distance` from it. */
	half: number;
	distance: number;
	/** Which side of the way in the sight lies (1: to the left). */
	side: number;
	/** How high above the floor the boat looks. */
	focus: number;
	/**
	 * What kind of this sight: for the warship 0 battleship, 1 destroyer, 2 transport; for the
	 * alien ship 0 a disc, 1 a shell; otherwise a free number for the builder.
	 */
	variant: number;
	/** The warship's lie: 0 upright, 1 on its side, 2 broken in two. */
	pose: number;
	/** An ancient city whose carvings still glow. */
	sleeping: boolean;
	ground: Ground;
};

export type Leg = {
	stage: Stage;
	start: number;
	end: number;
};

/** Where a dive starts: enough to make it again. */
export type Start = {
	index: number;
	start: number;
	x: number;
	y: number;
	z: number;
	heading: number;
	/** How fast the boat goes. */
	speed: number;
	/** Where the eye looked at the end of the last dive: away from straight ahead, and up. */
	look: number;
	pitch: number;
	/** Dives since the last whale. */
	whaleless: number;
	/** The kinds of animals met so far, the latest last. */
	lately: readonly EncounterKind[];
	/** The sight it has just passed; none when it starts from the surface. */
	left?: Sight;
};

export type Dive = {
	index: number;
	seed: number;
	start: number;
	end: number;
	legs: Leg[];
	sight: Sight;
	/** The floor from the last sight to this one and past it. */
	floor: Floor;
	encounters: Encounter[];
	/** When it breaks right through a shoal of fish; undefined where there is no room for one. */
	shoal: number | undefined;
	/** Each STEP: x, y, z, heading, look (yaw from the heading), pitch. */
	path: Float32Array;
	/** When the boat has the sight beside it. */
	round: { from: number; to: number };
	/** Whether it comes up at the end, and when it comes out of the water; its end if it does not. */
	surfaces: boolean;
	breach: number;
	next: Start;
};

/** Numbers to a sample of a dive's path. */
export const SAMPLE = 6;

export const smooth = (t: number) => {
	const u = Math.min(1, Math.max(0, t));
	return u * u * (3 - 2 * u);
};
/** An angle within half a turn either way. */
export const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
