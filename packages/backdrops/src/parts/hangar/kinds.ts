/**
 * The hangar of a ship in space, with machines as high as a house in rows, and what lies between its
 * halls: what every file of this part agrees on. One walks through it along a road as through the
 * megacity (../megacity/kinds.ts, whose places and numbers it shares); only what stands there is its own.
 *
 * The road is level but for the way down out of the command room. A hall is written as seen from its
 * gantry, whose floor lies `DEEP` below; one that is walked on its floor is the same, lifted by as much.
 */
import {
	BLOCK,
	type Plan,
	type Road,
	type Section,
	type Side,
	type Tint,
} from "../megacity/kinds";
import type { Draft, Sorts } from "../megacity/writer";

export const districts = [
	/** A walk high up between two rows of machines, on a level with their chests. */
	"gantry",
	/** A narrow passage, a door at either end. It is all that bends. */
	"passage",
	/** A corridor with a wall of windows; the hull lies out there, and guns on it. */
	"guns",
	/** Between the machines' feet, on the hall's floor. */
	"floor",
	/** The command room: the way is sunk in its middle, towards the great window. */
	"command",
	/** Down under that window and up again, through a tunnel; its first metres are still the room's. */
	"descent",
	/** Where what is left of machines lies in heaps, to be pressed and melted down. */
	"scrap",
] as const;
export type District = (typeof districts)[number];
export type HangarRoad = Road<District>;
/** A block of it being written. */
export type Hangar = Draft<District, string>;
/** Those with machines in them. */
export type Hall = "gantry" | "floor";
export const isHall = (district: District): district is Hall =>
	district === "gantry" || district === "floor";

/** Metres of each, whole blocks of the town's. */
export const long: Readonly<Record<District, number>> = {
	gantry: 4 * BLOCK,
	passage: BLOCK,
	guns: 4 * BLOCK,
	floor: 4 * BLOCK,
	command: 2 * BLOCK,
	descent: 2 * BLOCK,
	scrap: 4 * BLOCK,
};
/** Metres from the gantry down to the hall's floor, up to its ceiling, and from the middle to its walls' columns. */
export const DEEP = 12.8;
export const HIGH = 18.2;
export const WALL = 17;
/** Metres that the walls' storeys go back behind the columns, and how high each is. */
export const BACK = 6;
export const STOREY = 6;
/** Metres from the middle of the way to the backs of the walls. */
export const OUTER = WALL + BACK;
/** Half the width of the gantry's deck, to its railings. */
export const DECK_HALF = 2.5;
/** On the hall's floor nothing stands nearer to the middle of the way. */
export const CLEAR = 5;
/** The passage: metres from its middle to its walls, and up to its ceiling; its doors. */
export const PASSAGE = { half: 1.9, high: 3 } as const;
export const DOOR = { half: 1.2, high: 2.7 } as const;
/** So many metres of a passage bend, and by how much, in radians. */
export const BEND = { over: 14, least: 0.2, more: 0.4 } as const;

/** Metres from machine to machine, and from the middle of the way to theirs: each looks straight at it. */
export const BAY = 12;
export const ASIDE = 7.4;
/** The gates in a hall's walls, one to either side, a block each: half as wide, how high above the floor, and how far to the outer door. */
export const GATE = { half: 6.5, high: 21, long: 40 } as const;
/** The rails that a machine is moved on: metres from its middle to either, and the turning plate before a gate. */
export const RAILS = { half: 1.2, turn: 5.2 } as const;
/** The hall's lamps: metres along from one to the next, from the middle to either row, and up. */
export const LAMPS = { every: 12, aside: 5.5, high: HIGH - 2.2 } as const;
/** By night one in so many is left on. */
export const FEW = 3;
/** The passage's lamps: metres from one to the next. */
export const LIGHTS = 6;

/** The guns' corridor: metres to its windows' sill and to its other wall, up to its ceiling, from lamp to lamp, and from window post to window post. */
export const CORRIDOR = {
	sill: 2.35,
	wall: 3.35,
	high: 4.05,
	lights: 6,
	post: 12,
} as const;
/** The hull out there: its height from the walk, how far it goes, and where on it a gun stands, how far along each block; which way it looks, radians on from straight out. */
export const HULL = {
	high: -0.45,
	wide: 27,
	gun: 11.4,
	at: 18,
	aim: 0.35,
} as const;
/** What the sun out there comes from: along the way, out from the ship, and up. */
export const SUN = [-0.466, -0.555, 0.688] as const;

/** The command room: half its width and its height, how much higher than the way its floor lies and the stage below its window. */
export const ROOM = { half: 17, high: 10.2, side: 0.45, stage: 1.35 } as const;
/** Its window, so many metres on from where the way down begins; its lamps: along, and the rows' metres off the middle; the posts of its rails. */
export const WINDOW = { at: 5.5, low: 4.75, high: 9.25, half: 15.9 } as const;
export const PANELS = { every: 4, rows: [5.3, 13.6], high: 9.85 } as const;
export const POSTS = { every: 2.4, aside: 2.9, high: 1 } as const;
/** The tunnel: half its width, its height, metres from frame to frame, and how far it goes down. */
export const TUNNEL = {
	half: 3.1,
	high: 3.35,
	every: 2.4,
	deep: 1.44,
} as const;

/**
 * The scrapyard: half its width and its height; nothing stands nearer to the middle of the way than `clear`.
 * Its lamps hang over the way, one in `dead` of them out for good; in the middle of each block a lamp on a
 * mast lights what lies on its side, on the one and on the other by turns.
 */
export const SCRAP = {
	half: 16,
	high: 13,
	clear: 3.2,
	lamps: { every: 12, high: 11.5, dead: 3 },
	mast: { aside: 4, high: 4.3 },
} as const;
/** Which side the mast of a yard's `block` stands on, the scrap being melted on the side `melts`: there it lights the press and the moulds, across from it the first block and the third. */
export const mastSide = (melts: Side, block: number): Side =>
	block % 2 ? melts : melts > 0 ? -1 : 1;

/** All are halls to the city's light; the shaders tell them apart by what comes after the point. */
const SORT = 8;
export const SORT_STEP = 0.04;
const hall = (
	district: District,
	half: number,
	high: number,
	/** To the walls on the side that lies open, if it is another. */
	right = half,
): Section => ({
	closed: half,
	right,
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
	guns: hall("guns", CORRIDOR.wall, CORRIDOR.high, CORRIDOR.sill),
	floor: hall("floor", CLEAR, HIGH + DEEP),
	command: hall("command", POSTS.aside, ROOM.high),
	descent: hall("descent", POSTS.aside, TUNNEL.high),
	scrap: hall("scrap", SCRAP.clear, SCRAP.high),
};

/** How the way goes through it (../../themes/walk/street.ts): from one hall one never comes right into another. */
export const plan: Plan<District> = {
	sections,
	round(random) {
		const [first, second]: Hall[] =
			random() < 0.5 ? ["gantry", "floor"] : ["floor", "gantry"];
		const [between, after]: District[] =
			random() < 0.5 ? ["guns", "scrap"] : ["scrap", "guns"];
		return [
			first!,
			"passage",
			between!,
			"passage",
			second!,
			"passage",
			after!,
			"passage",
			"command",
			"descent",
		];
	},
	straight: (district) => long[district],
	steep: () => 0,
	single: (district, random) => ({
		long: long[district],
		rise: district === "descent" ? -TUNNEL.deep : 0,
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
	/** Plates of the ship's hull, out in the sun. */
	hull: 12,
	/** What a desk shows: rings, lines and dots. The flag says which (`Shows`). */
	screen: 13,
	/** The floor beyond a gate, with the rails. */
	track: 14,
	/** The scrapyard's floor, all of a block's. */
	yard: 15,
	/** Metal that glows. The flag says how hot it is, in tenths: 10 is molten and runs, 1 has all but gone out. */
	hot: 16,
} as const;
export type KindName = keyof typeof Kind;
/** The flags of a slab, one for either side of the way: a machine stands there, or it lies before a gate. */
export const Stands = { left: 1, right: 2, gateLeft: 4, gateRight: 8 } as const;
/** The flags of a screen: it leans back over a desk, there are keys on it, or it stands upright in a wall. */
export const Shows = { chart: 0, keys: 1, wall: 2 } as const;
/**
 * The flags of all else, which add up. Which way it looks out of the ship: from there one only sees
 * space, never into a room that is not to be seen. That it is beyond a gate; that marks stand on it.
 */
export const Out = { side: 1, back: 2, on: 3, up: 4 } as const;
export const BEYOND = 8;
export const MARKED = 16;

/** Far off only what is large is built. */
const far: ReadonlySet<number> = new Set([
	Kind.beam,
	Kind.wall,
	Kind.slab,
	Kind.plate,
	Kind.lamp,
	Kind.shutter,
	Kind.pane,
	Kind.hull,
	Kind.track,
	Kind.yard,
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
	amber: [0.95, 0.52, 0.16],
	hull: [0.36, 0.355, 0.345],
	/** For what is modelled with a colour of its own: as it is, and a little darker. */
	own: [1, 1, 1],
	dull: [0.84, 0.83, 0.81],
} as const satisfies Record<string, Tint>;

/** The same draft with all that is written into it `by` metres higher. */
export const raised = (d: Hangar, by: number): Hangar =>
	by
		? {
				...d,
				box: (s, u, h, ...rest) => d.box(s, u, h + by, ...rest),
				round: (s, u, h, ...rest) => d.round(s, u, h + by, ...rest),
				prop: (name, s, u, h, look) => d.prop(name, s, u, h + by, look),
			}
		: d;
/** Which way a thing's front looks that is turned so: back along the way, whichever side it stands on (`PropLook.turn`). */
export const backwards = (side: Side) => (side * Math.PI) / 2;
