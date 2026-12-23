/**
 * The kinds of water: one way of drawing it (./waves.ts, ./foam.ts, ./light.ts), told apart by these
 * numbers alone. The open sea runs high and breaks into foam, a bay does so at a sixth of the
 * height; a pond and a fjord are the same water under a breath of wind, their waves a few
 * centimetres high, never breaking and so without foam.
 */

/**
 * Metres after which every pattern on the water repeats. A theme that counts its places in tiles
 * has tiles of whole turns of this, so that no seam shows between two.
 */
export const REPEAT = 4096;

/** A square of the wind's waves, repeating at its edges (./waves.ts). */
export type Cascade = {
	/** Metres along a side. */
	size: number;
	/** How far it is turned, as the sides of a right triangle (cos, sin) = (a, b) / c. */
	turn: readonly [number, number, number];
	/** The wavelengths it holds, metres: from (longest) to (shortest). */
	from: number;
	to: number;
	/**
	 * Metres from the eye that its waves are drawn to one by one (fading out over the last
	 * third); past it, too small to tell apart, they are drawn as roughness only.
	 */
	reach: number;
	/** How strongly its waves show in the water's light: the short ones less, so it does not look all ripples. */
	lit: number;
	/**
	 * How far the waves must have drawn the surface together to break (its Jacobian below this)
	 * and leave foam, on water that has any.
	 */
	breaks?: number;
};

export type Foam = {
	/**
	 * How fast it gathers where waves break (a second, for each 1 the surface is drawn together
	 * past breaking), and the seconds in which it thins to a third.
	 */
	gathers: number;
	lasts: number;
	/**
	 * How much must have gathered before the water shows any, where it runs quiet and where it runs
	 * rough; and how much more hides it whole.
	 */
	quiet: number;
	rough: number;
	whole: number;
	/** Metres from the eye that it is drawn to, fading out from `fade` on. */
	fade: number;
	far: number;
};

export type Water = {
	/** The wind over it: metres a second, the reach it has blown over (metres) and its heading. */
	wind: { speed: number; fetch: number; angle: number };
	/** How far the waves shift the water sideways toward their crests, as a share of the spectrum's: sharper crests. */
	chop: number;
	/** Its waves, the longest first; each begins at the wavelength the one before it ends at. */
	cascades: readonly Cascade[];
	/**
	 * How far from the eye the waves are drawn, metres: whole near by, lower (to `low` of their
	 * height) by `near`, and none by `far`, where the water is roughness alone. Each step goes over
	 * long enough that no line shows where it is.
	 */
	reach: { near: number; low: number; far: number };
	/**
	 * Below the shortest wave the patches hold, all as roughness: the spectrum's waves down to `to`
	 * metres, then the smallest ripples (their mean square slope), and how much more a gust raises.
	 */
	ripples: { to: number; calm: number; gust: number };
	/** The patches where the wind blows harder: two noises' cells to REPEAT. */
	gusts: readonly [number, number];
	/** How much of red, green and blue a metre of it takes, and the colour of its depths. */
	absorbs: readonly [number, number, number];
	deep: readonly [number, number, number];
	/** Metres deep past which the bottom is not seen. */
	clear: number;
	/**
	 * The bright, moving lines the waves gather on the bottom: two noises' cells to REPEAT, how fast
	 * they move (a share of the sea's), how bright they are, and the metres of depth in which they
	 * fade to a third.
	 */
	caustics: {
		cells: readonly [number, number];
		pace: number;
		bright: number;
		sinks: number;
	};
	/**
	 * The brightest the sun's glitter gets, as a share of the sunlight: water as smooth as a pond
	 * gives the sun back nearly whole, a white patch. Rough water spreads it, and needs none.
	 */
	glitter?: number;
	/** The foam its breaking waves leave, and the surf on its shoals; water without it never breaks. */
	foam?: Foam;
	/**
	 * Metres from the eye that sunlight through the thin tops of high waves is drawn to, fading out
	 * over the last two fifths; water with low waves shows none.
	 */
	crests?: number;
};

/** The open sea under a fresh gale. */
const sea = {
	wind: { speed: 15, fetch: 120000, angle: Math.atan2(0.33, 0.944) },
	chop: 1.3,
	// At the spectrum's own height the Jacobian hardly ever goes below 0.6, or 0.7 for the short
	// waves: they break where about one point in ten does.
	cascades: [
		{
			size: REPEAT / 16,
			turn: [1, 0, 1],
			from: 1e9,
			to: 4.5,
			reach: 1800,
			lit: 1,
			breaks: 0.8,
		},
		{
			size: REPEAT / 60,
			turn: [3, 4, 5],
			from: 4.5,
			to: 1.1,
			reach: 500,
			lit: 0.5,
			breaks: 0.85,
		},
	],
	reach: { near: 450, low: 0.45, far: 1800 },
	// All told, about what Cox and Munk measured off the sun's glitter for this wind
	// (0.003 + 0.00512 U, about 0.08 for 15 m/s), so the sea far off is no pond.
	ripples: { to: 0.28, calm: 0.014, gust: 0.022 },
	gusts: [23, 61],
	absorbs: [0.33, 0.058, 0.028],
	deep: [0.0016, 0.011, 0.034],
	clear: 60,
	caustics: { cells: [1531, 1201], pace: 1, bright: 2.4, sinks: 12 },
	// About one point in a hundred of the sea holds 1.3 of it, one in ten 0.7, half of it under 0.25.
	foam: {
		gathers: 7,
		lasts: 6.5,
		quiet: 0.46,
		rough: 0.1,
		whole: 0.8,
		fade: 260,
		far: 620,
	},
	crests: 300,
} satisfies Water;

/**
 * The sea along a coast, in the lee of the land: waves of half a metre, close together, a white
 * crest here and there and surf along the shore, over greener water than the open sea's.
 */
const bay = {
	wind: { speed: 7, fetch: 15000, angle: 1.2 },
	chop: 1.4,
	cascades: [
		{
			size: REPEAT / 40,
			turn: [1, 0, 1],
			from: 1e9,
			to: 1.9,
			reach: 1200,
			lit: 1,
			breaks: 0.81,
		},
		{
			size: REPEAT / 250,
			turn: [3, 4, 5],
			from: 1.9,
			to: 0.3,
			reach: 260,
			lit: 0.7,
			breaks: 0.81,
		},
	],
	reach: { near: 400, low: 0.6, far: 1500 },
	ripples: { to: 0.05, calm: 0.006, gust: 0.01 },
	gusts: [31, 97],
	absorbs: [0.55, 0.26, 0.27],
	deep: [0.007, 0.017, 0.023],
	clear: 14,
	caustics: { cells: [3203, 2503], pace: 0.6, bright: 0.8, sinks: 4 },
	foam: {
		gathers: 7,
		lasts: 4,
		quiet: 0.46,
		rough: 0.1,
		whole: 0.8,
		fade: 200,
		far: 500,
	},
} satisfies Water;

/**
 * A pond, a small lake or a slow river under a light breeze: waves up to two metres long and some seven
 * centimetres high, the wind ruffling it here and leaving it smooth there, over greenish water in
 * which the bottom shows by the shore alone.
 */
const pond = {
	wind: { speed: 3, fetch: 1500, angle: 0.6 },
	chop: 1,
	cascades: [
		{
			size: REPEAT / 125,
			turn: [3, 4, 5],
			from: 1e9,
			to: 0.56,
			reach: 700,
			lit: 1,
		},
	],
	reach: { near: 300, low: 0.6, far: 900 },
	ripples: { to: 0.05, calm: 0.003, gust: 0.004 },
	gusts: [61, 173],
	absorbs: [1.1, 0.5, 0.7],
	deep: [0.022, 0.042, 0.042],
	clear: 8,
	caustics: { cells: [4561, 3571], pace: 0.35, bright: 0.9, sinks: 2 },
	glitter: 0.4,
} satisfies Water;

/**
 * A fjord shut in by mountains: water as still as a mirror, wrinkled only where a gust comes down
 * on it, and clouded grey-green with the rock the glaciers have ground to flour.
 */
const fjord = {
	wind: { speed: 2.5, fetch: 2500, angle: 0.3 },
	chop: 1,
	cascades: [
		{
			size: REPEAT / 125,
			turn: [3, 4, 5],
			from: 1e9,
			to: 0.56,
			reach: 700,
			lit: 1,
		},
	],
	reach: { near: 300, low: 0.6, far: 900 },
	ripples: { to: 0.05, calm: 0.0004, gust: 0.003 },
	gusts: [31, 97],
	absorbs: [0.5, 0.36, 0.34],
	deep: [0.03, 0.057, 0.069],
	clear: 12,
	caustics: { cells: [4561, 3571], pace: 0.35, bright: 0, sinks: 1 },
	glitter: 0.4,
} satisfies Water;

export const waterKinds = { sea, bay, pond, fjord } satisfies Record<
	string,
	Water
>;
