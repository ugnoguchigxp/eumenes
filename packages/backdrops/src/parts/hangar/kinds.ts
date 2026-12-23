/**
 * The hangar of a ship in space, with machines as high as a house in rows: what every file of this
 * part agrees on. One walks through it along a road as through the megacity (../megacity/kinds.ts,
 * whose places and numbers it shares); only what stands there is its own.
 *
 * The road is level. Where it is a gantry the hall's floor lies `DEEP` below it.
 */
import { BLOCK, type Plan, type Road, type Section, type Stretch, type Tint } from "../megacity/kinds";
import type { Draft, Sorts } from "../megacity/writer";

export const districts = [
	/** A walk high up between two rows of machines, on a level with their chests. */
	"gantry",
	/** A narrow passage from one hall to the next, a door at either end. It is all that bends. */
	"passage",
] as const;
export type District = (typeof districts)[number];
export type HangarRoad = Road<District>;
export type HangarStretch = Stretch<District>;
/** A block of it being written. */
export type Hangar = Draft<District, string>;

/** Metres of each, whole blocks of the town's. */
export const long: Readonly<Record<District, number>> = {
	gantry: 8 * BLOCK,
	passage: BLOCK,
};
/** Metres from the gantry down to the hall's floor, up to its ceiling, and from the middle to its walls' columns. */
export const DEEP = 12.8;
export const HIGH = 18.2;
export const WALL = 17;
/** Metres that the walls' storeys go back behind the columns, and how high each is. */
export const BACK = 6;
export const STOREY = 6;
/** Half the width of the gantry's deck, to its railings. */
export const DECK_HALF = 2.5;
/** The passage: metres from its middle to its walls, and up to its ceiling; its doors. */
export const PASSAGE = { half: 1.9, high: 3 } as const;
export const DOOR = { half: 1.2, high: 2.7 } as const;
/** So many metres of a passage bend, and by how much, in radians. */
export const BEND = { over: 14, least: 0.2, more: 0.4 } as const;

/** Metres from machine to machine, from the middle of the way to theirs, and how far each looks round to whoever comes, in radians. */
export const BAY = 16;
export const ASIDE = 7.4;
export const LOOKS = (42 * Math.PI) / 180;
/** The hall's lamps: metres along from one to the next, from the middle to either row, and up. */
export const LAMPS = { every: 12, aside: 5.5, high: HIGH - 2.2 } as const;
/** By night one in so many is left on. */
export const FEW = 3;
/** The passage's lamps: metres from one to the next. */
export const LIGHTS = 6;

/** All are halls to the city's light; the shaders tell them apart by what comes after the point. */
const SORT = 8;
export const SORT_STEP = 0.04;
const hall = (district: District, half: number, high: number): Section => ({
	closed: half,
	right: half,
	far: 0,
	beyond: "wall",
	// (What stands right below the ceiling is indoors too.)
	roof: high + 1,
	sort: SORT + SORT_STEP * districts.indexOf(district),
	eaves: high,
});
export const sections: Readonly<Record<District, Section>> = {
	gantry: hall("gantry", DECK_HALF, HIGH),
	passage: hall("passage", PASSAGE.half, PASSAGE.high),
};

/** How the way goes through it (../../themes/walk/street.ts): hall after hall, a passage between each two. */
export const plan: Plan<District> = {
	sections,
	round: () => ["gantry", "passage"],
	straight: (district) => long[district],
	steep: () => 0,
	single: (district, random) => ({
		long: long[district],
		rise: 0,
		...(district === "passage" && {
			bent: { over: BEND.over, by: BEND.least + random() * BEND.more },
		}),
	}),
};

/** What a box or a round is, the eighth of its numbers. */
export const Kind = {
	/** Painted steel: columns, girders, frames. */
	beam: 0,
	/** Sheets of it, set edge to edge. */
	wall: 1,
	/** The hall's floor below one of its bays: the flag says what stands there (`Stands`). */
	slab: 2,
	/** Plates that one walks on. */
	plate: 3,
	/** Round, along its longest side: rails, pipes that lie. */
	tube: 4,
	/** Round and upright: posts, pipes. */
	pipe: 5,
	lamp: 6,
	/** The great door at the end of a hall. */
	shutter: 7,
	/** Yellow and black, worn. */
	stripe: 8,
	/** Cases and cabinets. */
	crate: 9,
	/** Bars with gaps between them, to be seen through from afar only as darker. */
	grating: 10,
	/** The glass of a room behind the wall, somebody's lamp on in it. */
	pane: 11,
} as const;
export type KindName = keyof typeof Kind;
/** What stands on a slab: nothing on either side, or a machine at its left, its right, or both. */
export const Stands = { none: 0, left: 1, right: 2 } as const;
/** The flag of a crane's girder and of other things in the hall's own yellow: marks stand on them. */
export const MARKED = 1;

/** Far off only what is large is built. */
const far: ReadonlySet<number> = new Set([
	Kind.beam,
	Kind.wall,
	Kind.slab,
	Kind.plate,
	Kind.lamp,
	Kind.shutter,
	Kind.pane,
]);
export const sorts: Sorts = {
	board: () => false,
	far: (kind) => far.has(kind),
	farRound: () => false,
};

/** Calm colours, as they are to be seen; about four tenths of grey in each. */
export const inks = {
	steel: [0.26, 0.262, 0.265],
	dark: [0.155, 0.157, 0.16],
	wall: [0.19, 0.195, 0.2],
	floor: [0.3, 0.298, 0.295],
	plate: [0.31, 0.308, 0.305],
	rail: [0.44, 0.41, 0.36],
	ochre: [0.44, 0.35, 0.21],
	hazard: [0.55, 0.45, 0.2],
	pale: [0.5, 0.49, 0.46],
	green: [0.2, 0.31, 0.25],
	blue: [0.23, 0.28, 0.33],
	rust: [0.32, 0.22, 0.16],
	copper: [0.36, 0.25, 0.17],
	lamp: [0.95, 0.97, 1],
	warm: [0.95, 0.8, 0.58],
} as const satisfies Record<string, Tint>;
