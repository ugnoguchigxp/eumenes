/**
 * An old European town that might be of 1900 or of no year at all: what every file of this part
 * agrees on. It is built along a road as the megacity is (../megacity/kinds.ts, whose places and
 * numbers it shares); only what stands there is its own.
 */
import type { Plan, Road, Section, Stretch, Tint } from "../megacity/kinds";
import type { Draft } from "../megacity/writer";
import type { PropName } from "./props";
import { setsOf } from "./sights";

/** Those that can be walked. One still being built is not named here, and so never comes. */
export const districts = [
	"galerie",
	"portes",
	"ruelle",
	"place",
	"quai",
] as const;
export type District = (typeof districts)[number];
export type TownRoad = Road<District>;
export type TownStretch = Stretch<District>;
/** A block of it being written. */
export type Town = Draft<District, PropName>;

/** The heights of the houses follow from how wide the street is (./heights.ts). */
export const sections: Record<District, Section> = {
	/** Shops in stone houses on both sides. */
	galerie: {
		closed: 5.8,
		right: 5.8,
		far: 0,
		beyond: "wall",
		sort: 4,
		eaves: 17.54,
	},
	/** As wide, and one gate after another over it. */
	portes: {
		closed: 5.8,
		right: 5.8,
		far: 0,
		beyond: "wall",
		sort: 4,
		eaves: 17.54,
	},
	/** A lane up or down a hill, between lower houses, many of them of timber. */
	ruelle: {
		closed: 4.8,
		right: 4.8,
		far: 0,
		beyond: "wall",
		sort: 3,
		eaves: 14.62,
	},
	/** A square with a viaduct over its far side. */
	place: {
		closed: 4.6,
		right: 3.6,
		far: 28,
		beyond: "square",
		sort: 6,
		eaves: 20,
	},
	/** Along a canal; over it warehouses and dwellings on a wharf of their own. */
	quai: {
		closed: 4.2,
		right: 2.9,
		far: 32,
		beyond: "canal",
		sort: 2,
		eaves: 20,
	},
};
/** Metres from the road's middle to the street lamps' lanterns, on the open side: where ../megacity/light-glsl.ts has their light. */
export const lampAt: Record<District, number> = {
	galerie: 3.5,
	portes: 3.5,
	ruelle: 3.25,
	place: 3.05,
	quai: 1.35,
};
const either = <T>(random: () => number, a: T, b: T) =>
	random() < 0.5 ? ([a, b] as const) : ([b, a] as const);

/** How the road goes through it (../../themes/walk/street.ts). */
export const plan: Plan<District> = {
	sections,
	/** Shops every third time; never more than two closed streets before one that lies open. */
	round(random) {
		const [wide, later] = either<District>(random, "place", "quai");
		const [narrow, last] = either<District>(random, "ruelle", "portes");
		return ["galerie", wide, narrow, "galerie", later, last];
	},
	straight(district, random) {
		// (All of it straight, for two gates or three.)
		if (district === "portes") return 84;
		return sections[district].far ? 60 + random() * 50 : 34 + random() * 34;
	},
	steep: (district, random) =>
		district === "ruelle" ? 0.03 + random() * 0.03 : 0,
	sets: setsOf,
	// (The rail over the canal ends in those houses.)
	closes: true,
	/** The great wheel has no room before a bend. */
	least: { quai: 80 },
	/** The great wheel (./wheel.ts): on the first canal, and then after every quarter of an hour or so of going. */
	rare: {
		every: [450, 1000],
		in: (district) => district === "quai",
	},
};

/** What a box or a round is, the eighth of its numbers. */
export const Kind = {
	facade: 0,
	/** Plain things: iron and stone by their colour. */
	iron: 1,
	stone: 2,
	brass: 3,
	/** Moulded: their outline is in ./moulds.ts. */
	cornice: 4,
	roof: 5,
	awning: 6,
	/** Turned: so is theirs. */
	turret: 7,
	/** What carries a turret that grows out of a wall. */
	corbel: 8,
	dome: 9,
	spire: 10,
	chimney: 11,
	post: 12,
	lantern: 13,
	glasshouse: 14,
	/** Lying along the road: a tube that something goes through. */
	tube: 15,
	/** Seen through in places. */
	railing: 16,
	truss: 17,
	gear: 18,
	clock: 19,
	gate: 20,
	viaduct: 21,
	board: 22,
	dormer: 23,
	/** A bulb on a line. */
	bulb: 24,
	/** Far off, with windows. */
	far: 25,
	farRound: 26,
	/** Set back behind the wheels on a house's front: more of them, turning before a light. */
	engine: 27,
	/** A fan of four blades on a tower's arm. */
	vane: 28,
	/** Let into the road between two rails: a groove with light in it. */
	groove: 29,
	/** Boxes of flowers on the balconies. */
	flowers: 30,
	/** Lying along the road, as a tube does: a shaft of brass. */
	rod: 31,
	/** The wall of a hall or a covered way over the street: posts, panels and a row of windows. */
	gallery: 32,
	/** The lid of a gas holder: it stands high by day and sinks by its flag's metres as the lamps come on. */
	holder: 33,
	/** A great ring with cabins on it, which nothing holds in the middle. */
	wheel: 34,
} as const;
export type KindName = keyof typeof Kind;
/**
 * Those that have holes, or an outline that is not a box's. They are written into a list of their own
 * and drawn apart from the rest (`CUT`, ./wall-glsl.ts): a shader that leaves out some of a face makes
 * the card work out all that lies behind it too.
 */
export const cut: ReadonlySet<number> = new Set([
	Kind.railing,
	Kind.truss,
	Kind.gear,
	Kind.vane,
	Kind.flowers,
	Kind.clock,
	Kind.gate,
	Kind.viaduct,
	Kind.dormer,
	Kind.wheel,
]);

/** Calm colours, as they are to be seen; about four tenths of grey in each. */
export const inks = {
	stones: [
		[0.41, 0.385, 0.33],
		[0.37, 0.355, 0.32],
		[0.43, 0.37, 0.29],
		[0.33, 0.335, 0.32],
		[0.4, 0.32, 0.265],
	],
	iron: [0.075, 0.075, 0.07],
	/** Cast iron under green-black paint: the posts in the street. */
	cast: [0.085, 0.105, 0.09],
	brass: [0.44, 0.33, 0.2],
	copper: [0.3, 0.18, 0.12],
	/** The bricks of tall chimneys, sooty. */
	brick: [0.27, 0.2, 0.17],
	/** Copper gone green. */
	verdigris: [0.25, 0.335, 0.305],
	slate: [0.17, 0.2, 0.2],
	wood: [0.24, 0.165, 0.12],
	leaf: [0.2, 0.24, 0.165],
	amber: [0.95, 0.7, 0.4],
} as const satisfies Record<string, Tint | readonly Tint[]>;

/**
 * What a house has on the ground, bay by bay. A facade carries them as one number (./house.ts),
 * `BAY_KINDS` to a place, from the left as one faces it.
 */
export const Bay = {
	window: 0,
	shop: 1,
	/** Two glazed leaves under an arch, drawn on the wall. */
	door: 2,
	shutter: 3,
	low: 4,
	/** A modelled door stands there (./props.ts), with a light over it. */
	entry: 5,
	/** A way through the house to the yards behind it. */
	passage: 6,
} as const;
export type BayKind = (typeof Bay)[keyof typeof Bay];
export const BAY_KINDS = 7;
/** So many bays at the most: more would not fit into the number. */
export const BAYS = 7;
/** A facade's flag: its storeys, this many times its bays, and `TIMBER` more if it is of timber. */
export const PER_BAY = 8;
export const TIMBER = 64;
/** And this many times where a lantern hangs higher up: the joint of two bays from its left foot, and 8 times the storey. */
export const UPPER_LANTERN = 128;
/** Where the flame of a lantern on the ground floor is, over the house's level and before its wall. */
export const LANTERN_HIGH = 2.95;
export const LANTERN_OUT = 0.5;
/** Metres that a facade goes down into the ground, which may fall away along it. */
export const FOOTING = 0.6;

/** Where the light of a street lamp is, in metres over the ground. */
export const LAMP_HIGH = 4.3;
