/**
 * The birds of the open sky, seen from far off: modelled in Blender at their real size, one file each
 * in ./assets (docs/avatar-parts.md). How each flies, how many go together, and how near they come.
 */
export const birdNames = [
	"kite",
	"crow",
	"sparrow",
	"gull",
	"blacktail",
] as const;
export type BirdName = (typeof birdNames)[number];

type Span = readonly [number, number];
export type BirdKind = {
	/** Metres a second through the air. */
	speed: number;
	/** Seconds one wingbeat takes. */
	beat: number;
	/** Seconds it beats its wings, and glides, in turn. */
	flap: Span;
	rest: Span;
	/** Metres a second it gains while beating them. */
	rise: number;
	/** Seconds from the one to the other. */
	ease: number;
	/** Metres from the eye: never nearer, and where it is looked for at the most. */
	near: number;
	far: number;
	/** Metres it keeps over whatever stands below it. */
	clear: number;
	/** How many go together, and metres from one to the next. */
	flock: Span;
	apart: number;
	/** How often it wheels instead of flying by, and the radius of the circle a single one flies. */
	wheels: number;
	round: Span;
};

export const birdKinds: Record<BirdName, BirdKind> = {
	/** Black kite, 1.58 m across: seldom beats its wings, wheels high up. */
	kite: {
		speed: 8,
		beat: 0.4,
		flap: [1.2, 2.4],
		rest: [7, 14],
		rise: 0.5,
		ease: 0.35,
		near: 55,
		far: 140,
		clear: 12,
		flock: [1, 2],
		apart: 16,
		wheels: 0.75,
		round: [10, 18],
	},
	/** Jungle crow, 1.02 m: rows along steadily, in twos and threes. */
	crow: {
		speed: 10.5,
		beat: 0.26,
		flap: [5, 9],
		rest: [0.7, 1.6],
		rise: 0.15,
		ease: 0.22,
		near: 38,
		far: 105,
		clear: 6,
		flock: [1, 4],
		apart: 7,
		wheels: 0,
		round: [14, 20],
	},
	/**
	 * Tree sparrow, 0.23 m: a little flock that bounds, wings shut between bursts. (It beats them ten
	 * times a second and more; slower here, for the backdrops show 24 pictures a second.)
	 */
	sparrow: {
		speed: 9,
		beat: 0.135,
		flap: [0.45, 0.8],
		rest: [0.22, 0.38],
		rise: 1.3,
		ease: 0.06,
		near: 14,
		far: 28,
		clear: 2.5,
		flock: [5, 12],
		apart: 1.1,
		wheels: 0,
		round: [7, 10],
	},
	/** Common gull in its winter plumage, 1.13 m. */
	gull: {
		speed: 9.5,
		beat: 0.31,
		flap: [2, 4],
		rest: [2, 4.5],
		rise: 0.35,
		ease: 0.3,
		near: 42,
		far: 100,
		clear: 4,
		flock: [2, 6],
		apart: 8,
		wheels: 0.35,
		round: [12, 20],
	},
	/** Black-tailed gull, 1.19 m. */
	blacktail: {
		speed: 9.5,
		beat: 0.33,
		flap: [2, 4],
		rest: [2, 4.5],
		rise: 0.35,
		ease: 0.3,
		near: 42,
		far: 100,
		clear: 4,
		flock: [2, 7],
		apart: 8,
		wheels: 0.35,
		round: [12, 20],
	},
};
