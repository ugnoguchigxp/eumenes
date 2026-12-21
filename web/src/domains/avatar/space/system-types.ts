export type Rgb = readonly [number, number, number];

/** A system shows at most this many worlds at once. */
export const WORLD_COUNT = 3;

/**
 * The kinds of world, each after worlds that are known. Five have solid ground: seas and land
 * under cloud (Earth), rust-coloured dust (Mars), sulphur plains with glowing vents (Io), pale
 * fractured ice (Europa, Pluto), and bare cratered rock (the Moon). Two are all cloud: a banded
 * giant with storms (Jupiter, Saturn), and a smooth world under haze (Uranus, Neptune, Titan, Venus).
 */
export const worldKinds = [
	"terran",
	"desert",
	"volcanic",
	"ice",
	"barren",
	"gas",
	"haze",
] as const;
export type WorldKind = (typeof worldKinds)[number];

/**
 * What one world's surface is made from. Every number is drawn afresh for each world, so no two
 * come out alike; what each means depends on the kind (see the painting of the surface).
 */
export type WorldShape = {
	/** How large the features are: the higher, the smaller and the more of them. */
	scale: number;
	/** How far the features are pulled out of their round shapes. */
	warp: number;
	/** The sea level, the share of dark plains, or how thin the glowing cracks are. */
	level: number;
	/** How much the fine detail counts against the large shapes. */
	rough: number;
	/** Bands around a cloud world, or how densely an ice world is cracked. */
	bands: number;
	/** How much the weather bends the bands, or how wide the cracks are. */
	twist: number;
	/** The share of storms on a cloud world, of extra vents on a world of volcanoes, or of smooth plains on an ice world. */
	storms: number;
	/** The share of the ground that craters have struck, or how small the storms are. */
	craters: number;
	/** How far the ice reaches down from the poles. */
	caps: number;
};

/**
 * Air seen from space. It scatters the star's light in its own colour, most where the eye looks
 * through the most of it (towards the edge of the globe); it dims and reddens the light that
 * reaches the ground through it; and above the edge it shows as a thin band against space.
 */
export type Air = {
	/** The colour the air scatters; the light passing through it loses most of this colour. */
	colour: Rgb;
	/** How thick it is straight up from the ground (optical depth): 0.1 thin, 1 the ground half hidden. */
	depth: number;
	/** How fast it thins with height, in the world's radii (scale height). */
	height: number;
	/** How the top of the cloud or ground darkens towards the edge: 1 not at all, more for more (Minnaert's k). */
	darkening: number;
};

export type World = {
	kind: WorldKind;
	/** The centre: 1 is the edge of the area, across and up. Beyond 1 it is off the screen. */
	x: number;
	y: number;
	/** In half heights of the area. */
	radius: number;
	/** The four colours the surface is painted from; what each is for depends on the kind. */
	paint: readonly [Rgb, Rgb, Rgb, Rgb];
	shape: WorldShape;
	/** The world's air; null where it has none worth seeing, as the Moon, Io and Europa. */
	air: Air | null;
	/** The light of molten rock on the night side; null where nothing glows. */
	ember: Rgb | null;
	/** How much of the sky is cloud (0: none), and how strongly the ground's height catches the light. */
	clouds: number;
	relief: number;
	/** How the surface shines: 1, its open water mirrors the star; less, all of it has a dull sheen; 0, not at all. */
	gloss: number;
	/** Radians a second around its own axis, and how far that axis leans. */
	spin: number;
	lean: number;
	/** Inner and outer edge in the world's radii, how far the ring opens towards the viewer, how solid it is, and its colour. */
	ring: {
		inner: number;
		outer: number;
		open: number;
		opacity: number;
		colour: Rgb;
	} | null;
	seed: number;
	/**
	 * Settlements on the ground, too small to show a single building: grey where they are built up
	 * by day, and lights of this colour on the night side. `amount` is how much of the suitable
	 * ground is taken (about 0.1, scattered domes; 1, cities everywhere). Null where nobody lives.
	 */
	towns: { amount: number; light: Rgb } | null;
};

/**
 * How far life in a system has come: none at all; a people still bound to its world (towns on the
 * ground, nothing in space); a people in space (a facility, ships, towns on the worlds that suit
 * them); and one that has spread through the whole system (several facilities, busy shipping,
 * domes even on bare moons).
 */
export const lifeStages = [
	"none",
	"grounded",
	"spacefaring",
	"thriving",
] as const;
export type Life = (typeof lifeStages)[number];

/**
 * What stands at a system's heart: an ordinary star, or now and then a wonder — a red dwarf
 * that slowly flares, a white dwarf, a neutron star with turning beams, or a black hole. The
 * black hole is a showpiece of its own (see `StarSystem["showpiece"]`): its sun only stands for
 * the light of its disc. Any other is always in sight and lights every world.
 */
export const sunKinds = [
	"star",
	"red-dwarf",
	"white-dwarf",
	"neutron-star",
	"black-hole",
] as const;
export type SunKind = (typeof sunKinds)[number];

export const showpieceKinds = ["black-hole", "galaxy", "nebula"] as const;
export type ShowpieceKind = (typeof showpieceKinds)[number];

export type StarSystem = {
	index: number;
	life: Life;
	/**
	 * The system's star, always in sight: where it shows (the same measure as a world's centre),
	 * how far it stands towards the viewer, the colour of its light, and its radius in half heights.
	 * Every world is lit from it. `tilt` turns a neutron star's beams and `spin` how fast they
	 * turn; `halo` is how strongly its light swells round it beside a star's. In a showpiece
	 * system it is not drawn: it stands where the showpiece is, in its colour, for the light
	 * that falls on the figure.
	 */
	sun: {
		x: number;
		y: number;
		depth: number;
		colour: Rgb;
		size: number;
		kind: SunKind;
		tilt: number;
		spin: number;
		halo: number;
	};
	/** The two colours of the clouds of gas between the stars, and where in them this system lies. */
	haze: { near: Rgb; far: Rgb; seed: Rgb; amount: number };
	/**
	 * Now and then a system is a showpiece: a black hole, a spiral galaxy or a bipolar nebula as
	 * the Butterfly, worked out in three dimensions and large in the view. Nothing else of the
	 * system is drawn then: no worlds, no star, no clouds of gas, nobody in space, no debris; only
	 * the stars behind. Its centre is measured as a world's; `size` is half the side of the square
	 * it is drawn in, in half heights; `turn` and `incline` are where it is seen from (radians).
	 * Null in most systems.
	 */
	showpiece: {
		kind: ShowpieceKind;
		x: number;
		y: number;
		size: number;
		turn: number;
		incline: number;
	} | null;
	/** How the worlds slide while the viewer coasts, in half heights a second. */
	drift: readonly [number, number];
	/** The farthest first: a later world is drawn over an earlier one. */
	worlds: World[];
};
