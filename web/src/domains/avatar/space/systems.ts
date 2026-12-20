import { createRandom } from "../backdrop-gl";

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

const greyShare = 0.4;
const calmed = (channel: number) => channel * (1 - greyShare) + 0.5 * greyShare;

/** The colours are calm: pure colour mixed with grey, as the ribbons' are. */
function calm(hex: string): Rgb {
	const value = Number.parseInt(hex.slice(1), 16);
	const channel = (shift: number) => calmed(((value >> shift) & 255) / 255);
	return [channel(16), channel(8), channel(0)];
}

/** A calm colour from its hue in degrees (any number), how strong it is and how light. */
export function tone(hue: number, strength: number, light: number): Rgb {
	const turn = (((hue % 360) + 360) % 360) / 60;
	const chroma = (1 - Math.abs(2 * light - 1)) * strength;
	const second = chroma * (1 - Math.abs((turn % 2) - 1));
	const [r, g, b] = [
		[chroma, second, 0],
		[second, chroma, 0],
		[0, chroma, second],
		[0, second, chroma],
		[second, 0, chroma],
		[chroma, 0, second],
	][Math.min(5, Math.floor(turn))]!;
	const base = light - chroma / 2;
	return [calmed(r! + base), calmed(g! + base), calmed(b! + base)];
}

/** The kinds of star, from small and red to large and blue: the colour of the light and the radius. */
const suns = [
	{ colour: "#ffb48a", size: [0.03, 0.045] },
	{ colour: "#ffd2a0", size: [0.035, 0.055] },
	{ colour: "#fff0d0", size: [0.04, 0.06] },
	{ colour: "#ffffff", size: [0.04, 0.065] },
	{ colour: "#c4d8ff", size: [0.05, 0.075] },
	{ colour: "#a8c8ff", size: [0.055, 0.08] },
] as const;
/** The star keeps this far from every world's edge, whatever the shape of the area. */
const sunMargin = 0.14;
const areaShapes = [0.6, 1, 1.8];

/** Whether a star here stands clear of every world, in a narrow area and a wide one alike. */
export function standsClear(
	sun: { x: number; y: number; size: number },
	worlds: readonly World[],
) {
	return areaShapes.every((aspect) => {
		const size = Math.min(1, Math.max(0.6, aspect));
		return worlds.every((world) => {
			const y = world.y < -1 ? world.y + world.radius * (1 - size) : world.y;
			return (
				Math.hypot((sun.x - world.x) * aspect, sun.y - y) >
				world.radius * size + sun.size + sunMargin
			);
		});
	});
}
const hazes: [string, string][] = [
	["#3f5fb0", "#8a3f9a"],
	["#2a8a8a", "#3f5fb0"],
	["#9a4f3f", "#b08a3f"],
	["#5a3f9a", "#2a6a9a"],
	["#3f8a5a", "#2a5f8a"],
	["#9a3f6a", "#4f3f9a"],
];

/**
 * The colours, the air and the surface of one kind of world, each drawn afresh. The colours stay
 * within what worlds of that kind are seen to have: each kind follows worlds that are known.
 */
function look(
	kind: WorldKind,
	random: () => number,
	between: (from: number, to: number) => number,
): Pick<
	World,
	"paint" | "shape" | "air" | "ember" | "clouds" | "relief" | "gloss"
> {
	const shape: WorldShape = {
		scale: between(1.2, 2.6),
		warp: between(0.25, 0.8),
		level: between(0.44, 0.6),
		rough: between(0.46, 0.58),
		bands: between(3, 10),
		twist: between(0.3, 1.6),
		storms: 0,
		craters: 0,
		caps: between(0.03, 0.3),
	};
	const plain = { ember: null, clouds: 0, relief: 0, gloss: 0 };
	if (kind === "terran") {
		// Earth: dark blue seas, forest and dry land by latitude, white poles and cloud.
		const sea = between(200, 226);
		return {
			...plain,
			paint: [
				tone(sea, between(0.55, 0.75), between(0.2, 0.3)),
				tone(between(75, 125), between(0.3, 0.5), between(0.26, 0.36)),
				tone(between(28, 45), between(0.3, 0.5), between(0.5, 0.62)),
				tone(sea, 0.1, between(0.9, 0.96)),
			],
			shape,
			// The sky scatters blue, as Earth's does, whatever colour its seas are.
			air: {
				colour: tone(sea - 5, 0.6, 0.66),
				depth: between(0.09, 0.16),
				height: 0.022,
				darkening: 1,
			},
			clouds: between(0.2, 0.6),
			relief: 0.05,
			gloss: 1,
		};
	}
	if (kind === "desert") {
		// Mars: rust-coloured dust, wide darker regions of bare rock, white caps, a canyon.
		const sand = between(12, 30);
		return {
			...plain,
			paint: [
				tone(sand, between(0.5, 0.7), between(0.42, 0.52)),
				tone(sand + between(-8, 12), between(0.15, 0.3), between(0.2, 0.28)),
				tone(sand + 10, between(0.35, 0.5), between(0.6, 0.7)),
				tone(sand, 0.3, between(0.15, 0.2)),
			],
			shape: {
				...shape,
				level: between(0.36, 0.5),
				craters: between(0.08, 0.3),
				caps: random() < 0.7 ? between(0.04, 0.14) : 0,
			},
			// Thin air full of fine dust, as on Mars: a pale tan haze along the edge.
			air: {
				colour: tone(sand + 8, 0.3, 0.7),
				depth: between(0.05, 0.13),
				height: 0.014,
				darkening: 1,
			},
			clouds: random() < 0.4 ? between(0.04, 0.1) : 0,
			relief: 0.05,
		};
	}
	if (kind === "volcanic") {
		// Io: sulphur plains in yellow and orange, pale frost, dark vents that glow at night.
		const sulphur = between(42, 62);
		return {
			...plain,
			paint: [
				tone(sulphur, between(0.55, 0.75), between(0.55, 0.66)),
				tone(between(18, 34), between(0.55, 0.7), between(0.42, 0.52)),
				tone(20, 0.2, between(0.08, 0.14)),
				tone(sulphur + 5, 0.15, between(0.82, 0.9)),
			],
			shape: {
				...shape,
				scale: between(1.2, 2.4),
				level: between(0, 1),
				storms: between(0, 0.3),
			},
			// Io's air is far too thin to see.
			air: null,
			ember: tone(between(8, 24), 0.95, 0.58),
		};
	}
	if (kind === "ice") {
		// Europa, Enceladus, Pluto: pale ice, regions stained red-brown, faint wandering
		// fractures, smooth plains of fresh frost.
		const frost = between(190, 225);
		// One world in four keeps a little air.
		const hazy = Math.max(0, between(-3, 1));
		return {
			...plain,
			paint: [
				tone(frost, between(0.12, 0.3), between(0.82, 0.9)),
				tone(frost + between(-15, 15), between(0.15, 0.3), between(0.66, 0.76)),
				tone(between(12, 38), between(0.35, 0.55), between(0.34, 0.48)),
				tone(frost, 0.08, 0.95),
			],
			shape: {
				...shape,
				warp: between(0.2, 0.6),
				level: between(0.45, 0.62),
				bands: between(2.5, 6),
				twist: between(0.25, 0.7),
				storms: random() < 0.5 ? between(0.1, 0.25) : 0,
				craters: random() < 0.5 ? between(0.08, 0.25) : 0,
				caps: between(0.03, 0.2),
			},
			// Most icy moons have no air; a world like Pluto keeps thin layers of blue haze, high up.
			air: hazy
				? {
						colour: tone(frost - 5, 0.45, 0.68),
						depth: 0.03 + 0.08 * hazy,
						height: 0.05,
						darkening: 1,
					}
				: null,
			relief: 0.04,
			gloss: between(0.2, 0.4),
		};
	}
	if (kind === "barren") {
		// The Moon, Mercury, Callisto: grey to brown rock, dark plains, craters of every size.
		const rock = between(15, 45);
		const dull = between(0.03, 0.22);
		return {
			...plain,
			paint: [
				tone(rock, dull, between(0.46, 0.58)),
				tone(rock + between(-10, 10), dull, between(0.32, 0.42)),
				tone(rock + between(-10, 10), dull * 1.3, between(0.16, 0.26)),
				tone(rock, dull * 0.5, between(0.7, 0.82)),
			],
			shape: {
				...shape,
				warp: between(0.1, 0.5),
				level: between(0.32, 0.52),
				rough: between(0.5, 0.6),
				craters: between(0.35, 0.9),
			},
			air: null,
			relief: 0.12,
		};
	}
	if (kind === "gas") {
		// Jupiter, Saturn, or a colder giant in blue-grey: pale zones, darker belts, storms.
		const family = random();
		const [hue, strong, zone, belt] =
			family < 0.45
				? [between(24, 40), between(0.3, 0.45), between(0.62, 0.7), 0.25]
				: family < 0.8
					? [between(38, 50), between(0.3, 0.4), between(0.66, 0.72), 0.16]
					: [between(205, 225), between(0.25, 0.4), between(0.55, 0.65), 0.16];
		return {
			...plain,
			paint: [
				tone(hue, strong, zone),
				tone(hue - 7, strong + 0.1, zone - belt),
				tone(hue + 6, strong * 0.55, zone + 0.13),
				// A great storm is brick red, or white.
				random() < 0.65
					? tone(between(10, 22), 0.5, between(0.42, 0.5))
					: tone(hue, 0.1, 0.85),
			],
			shape: {
				...shape,
				scale: between(0.8, 1.6),
				storms: between(0.03, 0.14),
				craters: between(2, 4),
			},
			// High haze over the cloud tops: the edge of the disc is soft and darker.
			air: {
				colour: tone(hue, 0.3, 0.75),
				depth: between(0.15, 0.3),
				height: 0.012,
				darkening: 1.15,
			},
		};
	}
	// Uranus, Neptune, Titan, Venus: all haze, with little to see in it.
	const family = random();
	const [hue, strong, light] =
		family < 0.25
			? [between(175, 190), between(0.3, 0.45), between(0.66, 0.74)]
			: family < 0.5
				? [between(215, 230), between(0.5, 0.65), between(0.42, 0.52)]
				: family < 0.75
					? [between(30, 40), between(0.5, 0.65), between(0.5, 0.58)]
					: [between(44, 54), between(0.25, 0.4), between(0.7, 0.78)];
	return {
		...plain,
		paint: [
			tone(hue, strong, light),
			tone(hue + 6, strong, light - 0.07),
			tone(hue - 6, strong * 0.7, light + 0.08),
			// A dark spot, or a streak of bright cloud.
			random() < 0.5 ? tone(hue, strong, light - 0.2) : tone(hue, 0.1, 0.86),
		],
		shape: {
			...shape,
			scale: between(0.7, 1.4),
			warp: between(0.3, 1.2),
			bands: between(2, 6),
			storms: between(0, 0.1),
			craters: between(1.5, 3),
		},
		// Deep haze, as Titan's and Venus's: it hides most of what is below and stands well above
		// the disc as a wide soft band.
		air: {
			colour: tone(hue, 0.45, 0.72),
			depth: between(0.4, 0.75),
			height: 0.018,
			darkening: 1.05,
		},
	};
}

type SunLook = Pick<
	StarSystem["sun"],
	"colour" | "size" | "kind" | "tilt" | "spin" | "halo"
> & {
	/** How far its light or its disc reaches, for keeping it clear of the worlds. */
	clear: number;
};

/** The wonders, in the order they are drawn from: their shares of every special system. */
const specialKinds = [
	"red-dwarf",
	"white-dwarf",
	"neutron-star",
	"black-hole",
] as const;
const specialShares = [0.34, 0.26, 0.2, 0.2] as const;
/** About this share of systems have a wonder at their heart instead of a star. */
const specialShare = 0.13;

/** The wonder a system would have from its own numbers, before the one before is looked at. */
function rawSpecial(seed: number, index: number) {
	const random = createRandom(
		(Math.imul(seed + 23, 2246822519) ^ Math.imul(index + 9, 3266489917)) >>> 0,
	);
	for (let i = 0; i < 4; i++) random();
	if (random() >= specialShare) return null;
	let roll = random();
	const at = specialKinds.findIndex((_, i) => (roll -= specialShares[i]!) < 0);
	return { kind: specialKinds[at < 0 ? specialKinds.length - 1 : at]!, random };
}

/**
 * Now and then a system has a wonder at its heart instead of a star. Its own sequence of
 * numbers, so that the worlds of a system are the same whether it has one or not; and the
 * same wonder never stands in two systems in a row.
 */
function specialSun(seed: number, index: number): SunLook | null {
	const drawn = rawSpecial(seed, index);
	if (!drawn) return null;
	let { kind } = drawn;
	const { random } = drawn;
	const before = index > 0 ? rawSpecial(seed, index - 1) : null;
	if (before && before.kind === kind)
		kind =
			specialKinds[(specialKinds.indexOf(kind) + 1) % specialKinds.length]!;
	const between = (from: number, to: number) => from + (to - from) * random();
	if (kind === "red-dwarf") {
		const size = between(0.022, 0.038);
		return {
			kind,
			colour: tone(between(8, 22), between(0.55, 0.75), between(0.48, 0.58)),
			size,
			tilt: between(0, Math.PI * 2),
			spin: 0,
			halo: 0.7,
			clear: size,
		};
	}
	if (kind === "white-dwarf") {
		const size = between(0.011, 0.019);
		return {
			kind,
			colour: tone(between(210, 225), 0.25, between(0.72, 0.8)),
			size,
			tilt: 0,
			spin: 0,
			halo: 1.7,
			clear: size,
		};
	}
	if (kind === "neutron-star") {
		const size = between(0.006, 0.011);
		return {
			kind,
			colour: tone(between(215, 230), 0.35, between(0.7, 0.78)),
			size,
			tilt: between(-0.7, 0.7),
			spin: between(0.12, 0.3) * (random() < 0.5 ? -1 : 1),
			halo: 2,
			clear: size,
		};
	}
	// A black hole is a showpiece: its sun is only the warm light of the disc round it.
	return {
		kind,
		colour: tone(between(26, 36), 0.55, 0.6),
		size: 0,
		tilt: 0,
		spin: 0,
		halo: 0,
		clear: 0,
	};
}

/**
 * Every system has its star, in sight in the upper part of the area, across from the largest
 * world and clear of them all: the light on the worlds is seen to come from it.
 */
function star(
	side: number,
	worlds: readonly World[],
	between: (from: number, to: number) => number,
	look: SunLook,
): StarSystem["sun"] {
	const sun = {
		x: -side * 0.75,
		y: 0.82,
		depth: between(0.35, 0.8),
		colour: look.colour,
		size: look.size,
		kind: look.kind,
		tilt: look.tilt,
		spin: look.spin,
		halo: look.halo,
	};
	for (let tries = 0; tries < 48; tries++) {
		// Where the far side is taken up, the star may stand on the largest world's side.
		const x = (tries < 16 || tries % 2 ? -side : side) * between(0.2, 0.8);
		const y = between(0.3, 0.8);
		if (!standsClear({ x, y, size: look.clear }, worlds)) continue;
		sun.x = x;
		sun.y = y;
		break;
	}
	return sun;
}

/**
 * The kind of a system's largest world. Every kind comes once in each run of systems, in an order
 * the voyage has for that run, and never twice in a row: a viewer soon sees them all.
 */
function mainKind(seed: number, index: number): WorldKind {
	const count = worldKinds.length;
	const order = (run: number) => {
		const random = createRandom(
			(Math.imul(seed + 7, 2246822519) ^ Math.imul(run + 3, 3266489917)) >>> 0,
		);
		for (let i = 0; i < 4; i++) random();
		const kinds = [...worldKinds];
		for (let i = count - 1; i > 0; i--) {
			const other = Math.floor(random() * (i + 1));
			[kinds[i], kinds[other]] = [kinds[other]!, kinds[i]!];
		}
		return kinds;
	};
	const run = Math.floor(index / count);
	const kinds = order(run);
	// Where one run ends on the kind the next begins with, the next begins with its second.
	if (run > 0 && order(run - 1)[count - 1] === kinds[0])
		[kinds[0], kinds[1]] = [kinds[1]!, kinds[0]!];
	return kinds[index % count]!;
}

/** The chances of each stage of life, in the order of `lifeStages`. */
const lifeShares = [0.22, 0.16, 0.32, 0.3] as const;
const solid = new Set<WorldKind>(["terran", "desert", "ice", "barren"]);

/**
 * Who lives in a system, and where. Its own sequence of numbers, so that the worlds, the star and
 * the clouds of a system are the same whether anybody lives there or not. The voyage opens among
 * people in space; later systems may be empty. Gives each world its towns, and returns the stage.
 */
function settle(seed: number, index: number, worlds: World[]): Life {
	const random = createRandom(
		(Math.imul(seed + 11, 2246822519) ^ Math.imul(index + 5, 3266489917)) >>> 0,
	);
	for (let i = 0; i < 4; i++) random();
	const between = (from: number, to: number) => from + (to - from) * random();
	let roll = random();
	let stage = lifeStages.findIndex((_, i) => (roll -= lifeShares[i]!) < 0);
	if (stage < 0) stage = lifeStages.length - 1;
	if (index === 0) stage = Math.max(stage, 2);
	const life = lifeStages[stage]!;
	// Most lights are warm, as sodium and filament lamps are; some peoples light their cities white.
	const light =
		random() < 0.75 ? tone(between(28, 44), 0.75, 0.6) : tone(48, 0.18, 0.74);
	const towns = (amount: number) => ({ amount, light });
	if (life === "grounded") {
		// A people that has not yet left its world lives on the one that suits life best.
		const home =
			worlds.findLast((world) => world.kind === "terran") ??
			worlds.findLast((world) => world.kind === "desert");
		if (!home) return "none";
		home.towns = towns(between(0.35, 0.75));
		return life;
	}
	if (life === "none") return life;
	const thriving = life === "thriving";
	for (const world of worlds) {
		if (world.kind === "terran") world.towns = towns(between(0.6, 1));
		else if (solid.has(world.kind) && random() < (thriving ? 0.8 : 0.4))
			// Domes and mines: few and scattered, more where people have spread further.
			world.towns = towns(thriving ? between(0.14, 0.3) : between(0.06, 0.16));
		else if (thriving && world.kind === "volcanic" && random() < 0.4)
			world.towns = towns(between(0.05, 0.12));
	}
	return life;
}

/** The light each showpiece throws on the figure in front of it. */
const showpieceLight = {
	galaxy: tone(40, 0.3, 0.7),
	nebula: tone(205, 0.35, 0.66),
} as const;

/**
 * Whether a system is a showpiece, and where it stands: a black hole where the system has one
 * at its heart; otherwise, from the system's own sequence of numbers, about one system in
 * fourteen is a spiral galaxy and one in twenty a bipolar nebula. Never the first system. It stands large to one side
 * of the figure, in the upper part of the area, and is seen a little from above.
 */
function showpieceOf(
	seed: number,
	index: number,
	side: number,
	blackHole: boolean,
): StarSystem["showpiece"] {
	const random = createRandom(
		(Math.imul(seed + 31, 2246822519) ^ Math.imul(index + 17, 3266489917)) >>>
			0,
	);
	for (let i = 0; i < 4; i++) random();
	const roll = random();
	const kind: ShowpieceKind | null = blackHole
		? "black-hole"
		: roll < 0.07
			? "galaxy"
			: roll < 0.12
				? "nebula"
				: null;
	if (!kind) return null;
	const between = (from: number, to: number) => from + (to - from) * random();
	const degrees = Math.PI / 180;
	return {
		kind,
		x: side * between(0.42, 0.6),
		y: kind === "nebula" ? between(0.05, 0.25) : between(0.15, 0.35),
		size:
			kind === "galaxy"
				? between(0.7, 0.85)
				: kind === "nebula"
					? between(0.62, 0.75)
					: between(0.65, 0.8),
		turn: between(-Math.PI, Math.PI),
		incline: between(12, 22) * degrees,
	};
}

/**
 * One star system, the same for the same voyage and number: a sun, clouds of gas and one to three
 * worlds. The largest stands to one side of the figure or rises from below as a horizon.
 */
export function createSystem(seed: number, index: number): StarSystem {
	const random = createRandom(
		(Math.imul(seed, 2654435761) ^ Math.imul(index + 1, 40503)) >>> 0,
	);
	// The first numbers of this generator follow the seed closely: let it run before it is used.
	for (let i = 0; i < 4; i++) random();
	const between = (from: number, to: number) => from + (to - from) * random();
	const pick = <T>(list: readonly T[]) =>
		list[Math.floor(random() * list.length)]!;
	const side = random() < 0.5 ? -1 : 1;
	const cloudy = (kind: WorldKind) => kind === "gas" || kind === "haze";
	function world(
		kind: WorldKind,
		x: number,
		y: number,
		radius: number,
		/** Turned on its side: what shows of a horizon is then its middle, not the ice at its pole. */
		sideways = false,
	): World {
		const made = look(kind, random, between);
		// Only worlds of cloud have rings, as the giants do.
		const ringed = !sideways && cloudy(kind) && random() < 0.6;
		const inner = between(1.25, 1.5);
		return {
			kind,
			x,
			y,
			radius,
			...made,
			spin: between(0.01, 0.035) * (random() < 0.5 ? -1 : 1),
			lean: between(-0.45, 0.45) + (sideways ? Math.PI / 2 : 0),
			ring: ringed
				? {
						inner,
						outer: inner + between(0.45, 0.9),
						open: between(0.14, 0.42),
						opacity: between(0.55, 0.85),
						// Ice and dust, as Saturn's: pale greys and tans.
						colour: tone(
							between(22, 48),
							between(0.08, 0.25),
							between(0.5, 0.7),
						),
					}
				: null,
			seed: between(1, 90),
			towns: null,
		};
	}
	const main = mainKind(seed, index);
	const worlds: World[] = [];
	// A small far world on the other side of the figure, in most systems.
	if (random() < 0.75)
		worlds.push(
			world(
				pick(worldKinds),
				-side * between(0.35, 0.8),
				between(0.25, 0.75),
				between(0.05, 0.13),
			),
		);
	const horizon = random() < 0.35;
	if (horizon) {
		// So large that only its edge shows, across the bottom of the area.
		const radius = between(1.5, 2.3);
		worlds.push(
			world(
				main,
				side * between(0.1, 0.5),
				-radius - between(0.15, 0.45),
				radius,
				!cloudy(main),
			),
		);
	} else {
		const radius = between(0.42, 0.8);
		worlds.push(
			world(main, side * between(0.5, 0.85), between(-0.45, 0.3), radius),
		);
	}
	const largest = worlds[worlds.length - 1]!;
	// A moon close to the largest world, in front of it.
	if (random() < 0.6)
		worlds.push(
			world(
				pick(["barren", "barren", "ice", "volcanic", "desert"] as const),
				horizon
					? -side * between(0.3, 0.7)
					: largest.x - side * between(0.28, 0.45),
				horizon ? between(-0.3, 0.1) : largest.y + between(0.3, 0.55),
				between(0.035, 0.08),
			),
		);
	const haze = pick(hazes);
	const flip = random() < 0.5;
	// The voyage opens among people in space: its first system is never a showpiece, so a
	// black hole there gives way to an ordinary star.
	const drawn = specialSun(seed, index);
	const wonder = index === 0 && drawn?.kind === "black-hole" ? null : drawn;
	const showpiece =
		index === 0
			? null
			: showpieceOf(seed, index, side, wonder?.kind === "black-hole");
	const ordinary = wonder ? null : pick(suns);
	const ordinarySize = ordinary
		? between(ordinary.size[0], ordinary.size[1])
		: 0;
	const sun = star(
		side,
		worlds,
		between,
		wonder ?? {
			kind: "star",
			colour: calm(ordinary!.colour),
			size: ordinarySize,
			tilt: 0,
			spin: 0,
			halo: 1,
			clear: ordinarySize,
		},
	);
	// The star comes first. Where no place was clear it stands in its corner, which the largest
	// world and its moon never reach, and a small far world that would hide it is left out.
	for (let i = worlds.length - 1; i >= 0; i--)
		if (!standsClear(sun, [worlds[i]!])) worlds.splice(i, 1);
	const hazeSeed: Rgb = [between(0, 40), between(0, 40), between(0, 40)];
	const hazeAmount = between(0.55, 1);
	const drift: [number, number] = [
		side * between(0.0006, 0.0016),
		between(-0.0005, 0.0005),
	];
	const near = calm(haze[flip ? 1 : 0]);
	const far = calm(haze[flip ? 0 : 1]);
	if (showpiece)
		// A showpiece stands alone: its sun stands where it is, in the colour of its light, and
		// there are no worlds, no gas and nobody in space.
		return {
			index,
			life: "none",
			sun: {
				...sun,
				// Where a galaxy or a nebula is shown, no wonder stands at the system's heart.
				kind: showpiece.kind === "black-hole" ? "black-hole" : "star",
				x: showpiece.x,
				y: showpiece.y,
				colour:
					showpiece.kind === "black-hole"
						? sun.colour
						: showpieceLight[showpiece.kind],
			},
			haze: { near, far, seed: hazeSeed, amount: 0 },
			drift,
			worlds: [],
			showpiece,
		};
	return {
		index,
		life: settle(seed, index, worlds),
		sun,
		haze: { near, far, seed: hazeSeed, amount: hazeAmount },
		drift,
		worlds,
		showpiece: null,
	};
}
