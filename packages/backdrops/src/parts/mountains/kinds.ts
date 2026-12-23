/**
 * The mountains that can be made, as what built them and what wears them down. Knows nothing of
 * where they are drawn. Heights and lengths are metres, angles degrees.
 */
export type MountainKind = {
	/** The highest point. */
	peak: number;
	/**
	 * What raises the land: `uplift` lifts it slowly while the rivers cut into it (ranges); the
	 * cone stands ready made, with its crater, and is only cut.
	 */
	built: "uplift" | "cone";
	/** How many times longer than wide the raised land is. */
	long: number;
	/** How far the middle stands above the rest, 0 (a broad range) to 1 (one peak). */
	single: number;
	/** The steepest slope loose rock holds, low down and at the top. */
	rest: readonly [number, number];
	/** How much that slope changes from bed to bed of hard and soft rock, and how thick a bed is. */
	beds: number;
	bed: number;
	/** How strongly soil creeping downhill rounds the crests, 0 to 1. */
	round: number;
	/**
	 * How much steeper the top grows and how much wider the valley floors, as ice hollows a
	 * mountain's sides into knife edges and points: 1 leaves it as the rivers made it.
	 */
	sharp: number;
	/** Metres of ice lying in the high valleys, 0 none. */
	ice: number;
	/** Where level beds of hard rock make it a stair of cliffs and benches: a step's height, 0 none. */
	step: number;
	/** The height hard rock caps it at, level, 0 none. */
	cap: number;
};

export const mountainKinds = {
	/** A young range: many sharp crests, side ridges running down from them. */
	range: {
		peak: 1650,
		built: "uplift",
		long: 1.35,
		single: 0.12,
		rest: [35, 46],
		beds: 8,
		bed: 105,
		round: 0,
		sharp: 1,
		ice: 70,
		step: 0,
		cap: 0,
	},
	/** One long wall of a crest. */
	wall: {
		peak: 1500,
		built: "uplift",
		long: 2.6,
		single: 0.1,
		rest: [37, 48],
		beds: 11,
		bed: 130,
		round: 0,
		sharp: 1,
		ice: 50,
		step: 0,
		cap: 0,
	},
	/** A horn: one steep pyramid over its lower ridges. */
	horn: {
		peak: 1900,
		built: "uplift",
		long: 1.1,
		single: 0.5,
		rest: [36, 49],
		beds: 11,
		bed: 80,
		round: 0,
		sharp: 1,
		ice: 80,
		step: 0,
		cap: 0,
	},
	/** High mountains cut by ice: steep walls up to knife edges and pointed summits, deep valleys. */
	arete: {
		peak: 2100,
		built: "uplift",
		long: 1.5,
		single: 0.3,
		rest: [44, 57],
		beds: 12,
		bed: 170,
		round: 0,
		sharp: 1.55,
		ice: 90,
		step: 0,
		cap: 0,
	},
	/** An old mountain, low and rounded. */
	old: {
		peak: 780,
		built: "uplift",
		long: 1.3,
		single: 0.3,
		rest: [27, 32],
		beds: 3,
		bed: 90,
		round: 0.5,
		sharp: 1,
		ice: 0,
		step: 0,
		cap: 0,
	},
	/** A volcano: a cone with a crater, gullies down its flanks. */
	volcano: {
		peak: 1750,
		built: "cone",
		long: 1.05,
		single: 1,
		rest: [30, 40],
		beds: 3,
		bed: 60,
		round: 0.05,
		sharp: 1,
		ice: 0,
		step: 0,
		cap: 0,
	},
	/** A table of level beds cut by canyons, cliff over scree over cliff, flat on top. */
	table: {
		peak: 1150,
		built: "uplift",
		long: 1.5,
		single: 0,
		rest: [33, 36],
		beds: 2,
		bed: 90,
		round: 0,
		sharp: 1,
		ice: 0,
		step: 165,
		cap: 760,
	},
} as const satisfies Record<string, MountainKind>;
export type MountainName = keyof typeof mountainKinds;
