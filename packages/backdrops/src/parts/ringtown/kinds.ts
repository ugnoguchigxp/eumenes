/**
 * A town within a turning ring in space: what every file of this part agrees on. The ring lies
 * upright round an axis along z, and one walks along its inner side, towards +x. All is put up as if
 * the way were straight and level (../megacity/kinds.ts), and only drawn bent (./bend.ts).
 */
import {
	BLOCK,
	Kind as CityKind,
	type Road,
	type Section,
	type Side,
	type Stretch,
	type Tint,
} from "../megacity/kinds";
import { randomOf } from "../megacity/writer";

/** Metres of one area: then a bulkhead and another. */
export const AREA = 96;
/** So many lie between two lifts, and so many lifts there are. */
export const ROUND = 13;
export const LIFTS = 4;
export const AREAS = ROUND * LIFTS;
/** Metres once round, and the blocks of the town in it. */
export const RING = AREA * AREAS;
export const BLOCKS = RING / BLOCK;
/** Metres from the floor to the axis. */
export const RADIUS = RING / (2 * Math.PI);
/** How far it turns in a second, in radians, for one to weigh on its floor what one does on Earth. */
export const SPIN = Math.sqrt(9.81 / RADIUS);
/** Metres up to the top of a bulkhead's opening, and from its middle to its sides. */
export const GATE = 8;
export const GATE_HALF = 3.9;
/** The lift's shaft: metres from its middle to its wall. */
export const SHAFT = 7.5;

export const districts = [
	"lift",
	"view",
	"homes",
	"shops",
	"clinic",
	"works",
	"engine",
	"farm",
	"water",
	"aquaria",
	"waterwall",
	"woods",
] as const;
export type District = (typeof districts)[number];

/** The shaders tell the districts apart by what comes after the point: all are halls to the city's light. */
const SORT = 8;
export const SORT_STEP = 0.04;
const hall = (
	district: District,
	half: number,
	ceiling: number,
	right = half,
): Section => ({
	closed: half,
	right,
	far: 0,
	beyond: "wall",
	// (What stands right below the ceiling is indoors too.)
	roof: ceiling + 1,
	sort: SORT + SORT_STEP * districts.indexOf(district),
	eaves: ceiling,
});
/** Metres up to the ceilings. */
export const ceilings: Readonly<Record<District, number>> = {
	lift: 13,
	view: 10,
	homes: 26,
	shops: 9.6,
	clinic: 5.3,
	works: 19,
	engine: 23,
	farm: 12,
	water: 19.5,
	aquaria: 8.4,
	waterwall: 6.4,
	woods: 18,
};
/** The glass in them: metres from its middle to its sides, and how far its middle lies towards the open side. */
export const skylights: Readonly<
	Record<District, { half: number; aside: number }>
> = {
	lift: { half: 8.4, aside: 0 },
	view: { half: 6.4, aside: 0 },
	homes: { half: 16, aside: 0 },
	shops: { half: 4.7, aside: 0 },
	clinic: { half: 1.6, aside: 0 },
	works: { half: 8, aside: 0 },
	engine: { half: 8, aside: 0 },
	farm: { half: 7, aside: 0 },
	water: { half: 9, aside: 8 },
	aquaria: { half: 2.4, aside: 0 },
	waterwall: { half: 2, aside: 0 },
	woods: { half: 7, aside: 0 },
};
/** The share of the ring's lamplight there is in a district: where the light comes out of the water it is dim. */
export const dims: Readonly<Partial<Record<District, number>>> = {
	aquaria: 0.4,
	waterwall: 0.5,
};
/** Metres from the middle to the glass of the fishes' tanks, from there to their backs, up to their ground and to where they end. */
export const TANK = { glass: 5.1, deep: 4.9, low: 0.8, high: 7.3 } as const;
/** Metres along the way from one tank to the next. */
export const TANKS = 12;
export const sections: Readonly<Record<District, Section>> = {
	lift: hall("lift", 13, ceilings.lift),
	view: hall("view", 6.2, ceilings.view),
	homes: hall("homes", 7.5, ceilings.homes),
	shops: hall("shops", 6.4, ceilings.shops),
	clinic: hall("clinic", 4.4, ceilings.clinic),
	works: hall("works", 13, ceilings.works),
	engine: hall("engine", 13, ceilings.engine),
	farm: hall("farm", 12, ceilings.farm),
	water: hall("water", 5.2, ceilings.water, 27),
	aquaria: hall("aquaria", 5, ceilings.aquaria),
	waterwall: hall("waterwall", 3.6, ceilings.waterwall),
	woods: hall("woods", 13, ceilings.woods),
};
/** Where the gardens are watered when it rains on Earth (./sprinkle.ts): metres from the middle of the way to where that begins, and to where it ends. */
export const watered: Readonly<
	Partial<Record<District, readonly [from: number, to: number]>>
> = {
	homes: [2.6, 7.2],
	farm: [2.9, 11.6],
	woods: [1.9, 12.6],
};
/** Metres below the ceiling to the pipes it comes from. */
export const PIPES = 0.7;
/** Each district's own colour: its lines, the edge of its gates, and its light in the ring overhead. */
export const accents: Readonly<Record<District, Tint>> = {
	lift: [0.8, 0.78, 0.7],
	view: [0.56, 0.6, 0.78],
	homes: [0.82, 0.62, 0.38],
	shops: [0.8, 0.52, 0.4],
	clinic: [0.38, 0.68, 0.68],
	works: [0.78, 0.6, 0.26],
	engine: [0.78, 0.46, 0.24],
	farm: [0.5, 0.68, 0.38],
	water: [0.36, 0.62, 0.76],
	aquaria: [0.42, 0.56, 0.62],
	waterwall: [0.5, 0.64, 0.64],
	woods: [0.52, 0.62, 0.36],
};

/** What this town's boxes are besides the city's `Kind`: numbers from 20 on. */
export const Kind = {
	...CityKind,
	/** The face of still water; what lies below it is not seen. */
	water: 20,
	/** Water falling. */
	fall: 21,
	/** A pipe of glass with green water in it, lit from within. */
	algae: 22,
	/** The mouth of the lift's shaft, seen from below. */
	shaft: 23,
	/** Glass with a room behind it that nobody looks into: only its light. */
	pane: 24,
	/** Beds of what grows, seen from the side and from above. */
	crop: 25,
	/** A screen as large as a wall: the whole ring and its port, as a buoy beside them sees them now. */
	screen: 26,
	/** Plants in a row, seen from the side, on a card as thin as paper: its flag says which (`Plant`). */
	plant: 27,
	/** The skin of a tank: sheets of steel, welded and riveted. */
	vessel: 28,
	/** What a tank of fish is closed by behind and below, seen through its water. */
	tank: 29,
	/** Air rising through water in a column. */
	bubbles: 30,
	/** A thick sheet of water in a wall, lit from behind. */
	cell: 31,
	/** The face of the water works' lake (./pond-glsl.ts). */
	pond: 32,
} as const;
/** What grows on a card. */
export const Plant = {
	lettuce: 1,
	grain: 2,
	beet: 3,
	tomato: 4,
	bean: 5,
	fern: 6,
	weed: 7,
} as const;
/** What the round end of a pipe that lies looks like, by its flag. */
export const Tube = { plain: 0, wheel: 1, dial: 2 } as const;
/** What a screen shows, by its flag. */
export const Shows = { station: 0, shaft: 1 } as const;
/** What a sheet of falling water is, by its flag: spray where it lands, or a piece of a fall from high up, which the turn takes aside. */
export const SPRAY = 1;
export const SHEER = 2;
/** The water works' lake: how high it lies and how deep it is, and from the middle of the way to its rim and to its back. */
export const LAKE = { up: 0.46, deep: 1.6, rim: 3.8, back: 27 } as const;
/** The tanks that stand in it: metres along each area to the first and on to the next, from the middle of the way, across and up. */
export const VAT = {
	from: 13,
	every: 24,
	aside: 21,
	radius: 4.75,
	high: 11.2,
} as const;
/** The falls into it, likewise, and how high up their spouts are. */
export const FALL = { from: 4, every: 48, aside: 11, top: 15 } as const;
/** What a heap of leaves (`crop`) is, by its flag. */
export const Leaf = {
	/** Small leaves, clipped or not. */
	hedge: 0,
	/** Large ones that climb up a wall. */
	ivy: 1,
	/** Small ones with blossoms between them: its colour is that of the blossoms. */
	blossom: 2,
} as const;
/** A wall's flag: the front of a home, in battens, tiles or plaster. */
export const CLAD = 3;
/** The width of the widest of those screens to its height. */
export const ASPECT = 2.8;
/** Clear glass's flag: a lift's, that stands free among lamps and shows them; it has a frame of its own. */
export const LIFT = 2;
/** A lamp's flag: it belongs to the ceiling's, and goes with the time of day. */
export const HOUSE = 2;

export type Area = Stretch<District>;
/** Metres from the middle to where the rooms of an area end on a side; there the decks begin. */
export function roomsTo(
	{ district, open }: Pick<Area, "district" | "open">,
	side: Side,
) {
	switch (district) {
		case "lift":
			return 14.4;
		case "view":
			return 9;
		case "homes":
			return 24.4;
		case "shops":
			return 9.2;
		case "clinic":
			return 7.4;
		case "water":
			return side === open ? 29 : 9.4;
		case "engine":
			return 16.4;
		case "aquaria":
			return 11.4;
		case "waterwall":
			return 6;
		default:
			return 15.2;
	}
}
export type RingRoad = Road<District> & { forget(before: number): void };

/** What lies between two lifts besides the views, whichever round it is, and what only every other round has. */
const always: readonly District[] = [
	"homes",
	"shops",
	"works",
	"farm",
	"water",
	"aquaria",
	"woods",
];
const turns: readonly (readonly District[])[] = [
	["clinic", "engine"],
	["waterwall", "homes"],
];
/** Which areas after a lift are views. */
const VIEWS = [3, 7, 10];
/** How many views there are round the ring before the one that begins at `s`. (Where all are, each counts.) */
export function viewsBefore(s: number) {
	const area = ((Math.floor(s / AREA) % AREAS) + AREAS) % AREAS;
	const n = VIEWS.indexOf(area % ROUND);
	return n < 0 ? area : Math.floor(area / ROUND) * VIEWS.length + n;
}
/** The areas from the `index`th lift to the next: one may look out of every fourth or so, and none comes twice running. */
function roundOf(random: () => number, index: number): District[] {
	const rest = [...always, ...turns[index % turns.length]!];
	for (;;) {
		for (let i = rest.length - 1; i > 0; i--) {
			const j = Math.floor(random() * (i + 1));
			[rest[i], rest[j]] = [rest[j]!, rest[i]!];
		}
		const round: District[] = ["lift", ...rest];
		for (const at of VIEWS) round.splice(at, 0, "view");
		if (round.every((district, i) => district !== round[i + 1])) return round;
	}
}

/**
 * The way round the ring: straight and level, and after `RING` metres it comes by the same places
 * again. With `only`, all of it is one district; with `past`, all but the area from which one first comes to
 * that district more than so many metres along.
 */
export function createRingRoad(
	seed: number,
	only?: District,
	past?: number,
): RingRoad {
	const random = randomOf(seed, 131);
	const usual = Array.from({ length: LIFTS }, (_, i) =>
		roundOf(random, i),
	).flat();
	let before = -1;
	if (only && past !== undefined) {
		before = Math.floor(past / AREA);
		while (usual[(before + 1) % AREAS] !== only) before++;
		before %= AREAS;
	}
	const areas = usual.map((district, i) => {
		const side: Side = random() < 0.5 ? 1 : -1;
		const here = i === before ? district : (only ?? district);
		// (The planet, the port and the sun are all seen from the ring's one side.)
		return { district: here, open: here === "view" ? (1 as const) : side };
	});
	const areaAt = (s: number) =>
		areas[((Math.floor(s / AREA) % AREAS) + AREAS) % AREAS]!;
	return {
		seed,
		sections,
		at: (s) => ({
			s,
			x: s,
			y: 0,
			z: 0,
			heading: 0,
			bend: 0,
			grade: 0,
			...areaAt(s),
		}),
		stretches(from, to) {
			const found: Area[] = [];
			for (let i = Math.max(0, Math.floor(from / AREA)); i * AREA < to; i++)
				found.push({
					from: i * AREA,
					to: (i + 1) * AREA,
					bend: 0,
					begins: true,
					...areaAt(i * AREA),
				});
			return found;
		},
		near: (_, z, within) => (Math.abs(z) > within ? Infinity : Math.abs(z)),
		forget: () => {},
	};
}
