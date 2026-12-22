import { createRandom } from "../backdrop-gl";

import { unit, type Vec3 } from "./camera";
import {
	WORLD_COUNT,
	landmarkKinds,
	lifeStages,
	worldKinds,
	type CompositionKind,
	type Life,
	type Lighting,
	type Rgb,
	type ShowpieceKind,
	type Sky,
	type StarSystem,
	type SunKind,
	type World,
	type WorldKind,
	type WorldShape,
} from "./system-types";
export * from "./system-types";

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
>;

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
	};
}

const cloudy = (kind: WorldKind) => kind === "gas" || kind === "haze";

/**
 * The kind of a system's own world. Every kind comes once in each run of systems, in an order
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
		// The voyage opens on a world with ground to see.
		if (run === 0 && cloudy(kinds[0]!)) {
			const first = kinds.findIndex((kind) => !cloudy(kind));
			[kinds[0], kinds[first]] = [kinds[first]!, kinds[0]!];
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

/** The system's own numbers for who lives in it, and how far they have come where a world suits them. */
function people(seed: number, index: number) {
	const random = createRandom(
		(Math.imul(seed + 11, 2246822519) ^ Math.imul(index + 5, 3266489917)) >>> 0,
	);
	for (let i = 0; i < 4; i++) random();
	let roll = random();
	let stage = lifeStages.findIndex((_, i) => (roll -= lifeShares[i]!) < 0);
	if (stage < 0) stage = lifeStages.length - 1;
	// The voyage opens among people in space.
	if (index === 0) stage = Math.max(stage, 2);
	return { life: lifeStages[stage]!, random };
}

/**
 * Who lives in a system, and where. Its own sequence of numbers, so that the worlds, the star and
 * the clouds of a system are the same whether anybody lives there or not. The voyage opens among
 * people in space; later systems may be empty. Gives each world its towns, and returns the stage.
 */
function settle(seed: number, index: number, worlds: World[]): Life {
	const { life, random } = people(seed, index);
	const between = (from: number, to: number) => from + (to - from) * random();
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
const degrees = Math.PI / 180;

function showpieceDice(seed: number, index: number) {
	const random = createRandom(
		(Math.imul(seed + 31, 2246822519) ^ Math.imul(index + 17, 3266489917)) >>>
			0,
	);
	for (let i = 0; i < 4; i++) random();
	return random;
}

/**
 * Whether a system is a showpiece: a black hole where the system has one at its heart; otherwise,
 * from the system's own sequence of numbers, about one system in fourteen is a spiral galaxy and
 * one in twenty a bipolar nebula. Never the first system.
 */
function showpieceOf(
	seed: number,
	index: number,
	blackHole: boolean,
): StarSystem["showpiece"] {
	if (index === 0) return null;
	const random = showpieceDice(seed, index);
	const roll = random();
	// Two never follow each other: what is rare stays rare.
	if (!blackHole && index > 1 && showpieceDice(seed, index - 1)() < 0.12)
		return null;
	const kind: ShowpieceKind | null = blackHole
		? "black-hole"
		: roll < 0.07
			? "galaxy"
			: roll < 0.12
				? "nebula"
				: null;
	if (!kind) return null;
	const between = (from: number, to: number) => from + (to - from) * random();
	return {
		kind,
		turn: between(-Math.PI, Math.PI),
		// The black hole's disc is seen nearly from its edge, as it bends round the hole; a galaxy
		// from well above its plane, where its arms show.
		incline: (kind === "galaxy" ? between(25, 70) : between(12, 22)) * degrees,
	};
}

/** The facility whose turn it is; a swarm only where one can gather (see `swarmAt`). */
export function landmarkTurn(seed: number, index: number) {
	return landmarkKinds[((seed >>> 0) + index) % landmarkKinds.length]!;
}

/**
 * Whether collectors gather round this system's star. Not in the first system, whose star is out
 * of sight; nor round a neutron star, whose beams and radiation would tear them apart.
 */
function swarmAt(seed: number, index: number, sun: SunKind | undefined) {
	if (index === 0 || sun === "neutron-star" || sun === "black-hole")
		return false;
	if (landmarkTurn(seed, index) !== "Swarm") return false;
	const { life } = people(seed, index);
	return life === "spacefaring" || life === "thriving";
}

type Plan = { composition: CompositionKind; lighting: Lighting };
type Share = Plan & { share: number };
const shares = (
	list: readonly [CompositionKind, Lighting, number][],
): readonly Share[] =>
	list.map(([composition, lighting, share]) => ({
		composition,
		lighting,
		share: share / 100,
	}));
/** How often each picture comes up, of a hundred systems that are no showpiece. */
const wideShares = shares([
	["crescent", "back", 15],
	["side-lit", "side", 35],
	["horizon", "back", 6],
	["horizon", "side", 12],
	["ringed", "back", 6],
	["ringed", "side", 6],
	["pair", "back", 3],
	["pair", "side", 7],
	["far", "back", 10],
]);
/** In a tall area a star in sight leaves the world almost black: most stand out of sight. */
const tallShares = shares([
	["crescent", "back", 5],
	["side-lit", "side", 45],
	["horizon", "back", 4],
	["horizon", "side", 16],
	["ringed", "back", 4],
	["ringed", "side", 6],
	["pair", "side", 8],
	["far", "back", 12],
]);
/** Of a hundred systems, at most this many show a world of cloud as a horizon. */
const cloudHorizons = 0.055;
/** Areas at least this wide for their height count as wide. */
export const WIDE = 1.2;

type Plans = {
	made: (Plan | null)[];
	counts: number[];
	ordinary: number;
	clouds: number;
	last: CompositionKind | null;
};
/** The plans of the voyages looked at last: each system's follows from those before it. */
const planned = new Map<string, Plans>();
const voyagesKept = 6;

/**
 * What the picture of a system is made of; null for a showpiece. The shares above are kept closely
 * and no picture comes twice in a row, so each is chosen by what the voyage has shown so far.
 */
export function planOf(seed: number, index: number, wide: boolean) {
	const key = `${seed} ${wide}`;
	const list = wide ? wideShares : tallShares;
	let plans = planned.get(key);
	if (!plans) {
		plans = {
			made: [],
			counts: list.map(() => 0),
			ordinary: 0,
			clouds: 0,
			last: null,
		};
		if (planned.size >= voyagesKept)
			planned.delete(planned.keys().next().value!);
		planned.set(key, plans);
	}
	for (let at = plans.made.length; at <= index; at++) {
		const sun = at === 0 ? undefined : specialSun(seed, at)?.kind;
		if (showpieceOf(seed, at, sun === "black-hole")) {
			plans.made.push(null);
			continue;
		}
		const random = createRandom(
			(Math.imul(seed + 41, 3266489917) ^ Math.imul(at + 21, 668265263)) >>> 0,
		);
		for (let i = 0; i < 4; i++) random();
		const kind = mainKind(seed, at);
		const clouds = cloudy(kind);
		const airy = clouds || kind === "terran" || kind === "desert";
		// A wonder and a swarm's star are there to be seen: they stand in sight.
		const inSight = !!sun || swarmAt(seed, at, sun);
		plans.ordinary++;
		let best = -1;
		let most = -Infinity;
		list.forEach(({ composition, lighting, share }, i) => {
			const urge = share * plans.ordinary - plans.counts[i]! + 0.9 * random();
			if (composition === plans.last || (inSight && lighting === "side"))
				return;
			if (composition === "ringed" && !clouds) return;
			// With the star behind it a near world without air would only be black.
			if (composition === "horizon" && lighting === "back" && !airy) return;
			if (
				composition === "horizon" &&
				clouds &&
				plans.clouds + 1 > cloudHorizons * plans.ordinary
			)
				return;
			// The voyage opens on a world lit from the side, its ground in plain view.
			if (at === 0 && composition !== "side-lit") return;
			if (urge > most) {
				most = urge;
				best = i;
			}
		});
		const { composition, lighting } = list[best]!;
		plans.counts[best]!++;
		plans.last = composition;
		if (composition === "horizon" && clouds) plans.clouds++;
		plans.made.push({ composition, lighting });
	}
	return plans.made[index]!;
}

/** The colours of the gas: its own light, and the star's thrown back by its dust. */
const gases: [string, string][] = [
	["#8a3f9a", "#3f5fb0"],
	["#2a8a8a", "#3f5fb0"],
	["#b0563f", "#b08a3f"],
	["#5a3f9a", "#2a6a9a"],
	["#3f8a6a", "#2a5f8a"],
	["#9a3f5a", "#4f5f9a"],
];

/** The sky of a system: the band of the galaxy across it and up to three clouds of gas. */
function skyOf(
	seed: number,
	index: number,
	composition: CompositionKind | null,
): Sky {
	const random = createRandom(
		(Math.imul(seed + 53, 2246822519) ^ Math.imul(index + 33, 668265263)) >>> 0,
	);
	for (let i = 0; i < 4; i++) random();
	const between = (from: number, to: number) => from + (to - from) * random();
	// The band crosses the view aslant in most systems: its axis lies nearly across the way ahead.
	const slant = (random() < 0.5 ? -1 : 1) * between(20, 70) * degrees;
	const band = {
		pole: unit([Math.sin(slant), Math.cos(slant), between(-0.3, 0.3)]) as Vec3,
		glow: between(0.6, 1),
		width: between(0.12, 0.24),
		dust: between(0.5, 1),
	};
	const roll = random();
	const drawn = roll < 0.25 ? 0 : roll < 0.6 ? 1 : roll < 0.85 ? 2 : 3;
	// Where nothing stands near, the gas is what there is to see; a showpiece stands alone.
	const count =
		composition === null ? 0 : Math.max(composition === "far" ? 1 : 0, drawn);
	const gas = gases[Math.floor(random() * gases.length)]!;
	const clouds = Array.from({ length: count }, (_, i) => {
		const other = i ? gases[Math.floor(random() * gases.length)]! : gas;
		return {
			towards: unit([between(-0.5, 0.5), between(-0.16, 0.3), 1]) as Vec3,
			reach: between(0.16, 0.42) * (composition === "far" && !i ? 1.25 : 1),
			emission: calm(other[0]),
			reflection: calm(other[1]),
			density: between(0.55, 1),
			filaments: between(0.3, 1),
		};
	});
	// However many clouds there are, they never fill the whole sky with light.
	const filled = clouds.reduce(
		(sum, { reach, density }) => sum + reach * density,
		0,
	);
	for (const cloud of clouds) cloud.density *= Math.min(1, 0.3 / filled);
	// Where there is little gas, the band itself is what lights the sky.
	if (composition) band.glow += 0.55 * (1 - Math.min(1, filled / 0.3));
	return {
		seed: between(0, 64),
		band,
		clouds,
		dustGlow: between(0.4, 1),
	};
}

/**
 * One star system, the same for the same voyage, number and shape of the area: a star, a sky, and
 * one to three worlds in one of six pictures, or a showpiece alone.
 */
export function createSystem(
	seed: number,
	index: number,
	wide = true,
): StarSystem {
	const random = createRandom(
		(Math.imul(seed, 2654435761) ^ Math.imul(index + 1, 40503)) >>> 0,
	);
	// The first numbers of this generator follow the seed closely: let it run before it is used.
	for (let i = 0; i < 4; i++) random();
	const between = (from: number, to: number) => from + (to - from) * random();
	const pick = <T>(list: readonly T[]) =>
		list[Math.floor(random() * list.length)]!;
	// The voyage opens on an ordinary star, out of sight: a wonder there would not be seen.
	const wonder = index === 0 ? null : specialSun(seed, index);
	const showpiece = showpieceOf(seed, index, wonder?.kind === "black-hole");
	const plan = planOf(seed, index, wide);
	const sky = skyOf(seed, index, plan?.composition ?? null);
	const ordinary = pick(suns);
	const size = between(ordinary.size[0], ordinary.size[1]);
	const sun: SunLook = wonder ?? {
		kind: "star",
		colour: calm(ordinary.colour),
		size,
		tilt: 0,
		spin: 0,
		halo: 1,
	};
	if (showpiece || !plan)
		return {
			index,
			life: "none",
			composition: "far",
			lighting: "back",
			swarm: false,
			sun: {
				...sun,
				// Where a galaxy or a nebula is shown, no wonder stands at the system's heart.
				kind: showpiece!.kind === "black-hole" ? "black-hole" : "star",
				colour:
					showpiece!.kind === "black-hole"
						? sun.colour
						: showpieceLight[showpiece!.kind],
			},
			sky,
			worlds: [],
			showpiece,
		};
	const { composition, lighting } = plan;
	function world(
		kind: WorldKind,
		role: World["role"],
		/** Turned on its side: what shows of a horizon is then its middle, not the ice at its pole. */
		sideways = false,
		ringed = !sideways && cloudy(kind) && random() < 0.6,
	): World {
		const made = look(kind, random, between);
		const inner = between(1.25, 1.5);
		return {
			kind,
			role,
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
	const moons = ["barren", "barren", "ice", "volcanic", "desert"] as const;
	const main = mainKind(seed, index);
	const worlds: World[] = [];
	// A small world far beyond, on the other side of the figure, where there is room for one.
	if (
		composition === "far" ||
		((composition === "crescent" ||
			composition === "side-lit" ||
			composition === "horizon") &&
			random() < 0.7)
	)
		worlds.push(world(pick(worldKinds), "far"));
	worlds.push(
		world(
			main,
			"main",
			composition === "horizon" && !cloudy(main),
			composition === "ringed" ||
				(composition !== "horizon" && cloudy(main) && random() < 0.5),
		),
	);
	const near =
		composition === "ringed"
			? 2
			: composition === "pair"
				? 1
				: composition === "far"
					? Number(random() < 0.6)
					: Number(random() < 0.65);
	for (let i = 0; i < near && worlds.length < WORLD_COUNT; i++)
		worlds.push(world(pick(moons), "moon"));
	return {
		index,
		life: settle(seed, index, worlds),
		composition,
		lighting,
		swarm: swarmAt(seed, index, wonder?.kind),
		sun,
		sky,
		worlds,
		showpiece: null,
	};
}
