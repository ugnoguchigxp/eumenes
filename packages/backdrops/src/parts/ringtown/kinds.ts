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
};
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
};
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
} as const;
/** A lamp's flag: it belongs to the ceiling's, and goes with the time of day. */
export const HOUSE = 2;

export type Area = Stretch<District>;
export type RingRoad = Road<District> & { forget(before: number): void };

/** The areas between two lifts: one may look out of every fourth or so, and none comes twice running. */
function roundOf(random: () => number): District[] {
	const rest: District[] = [
		"homes",
		"homes",
		"shops",
		"shops",
		"clinic",
		"works",
		"engine",
		"farm",
		"water",
	];
	for (;;) {
		for (let i = rest.length - 1; i > 0; i--) {
			const j = Math.floor(random() * (i + 1));
			[rest[i], rest[j]] = [rest[j]!, rest[i]!];
		}
		const round: District[] = ["lift", ...rest];
		for (const at of [3, 7, 10]) round.splice(at, 0, "view");
		if (round.every((district, i) => district !== round[i + 1])) return round;
	}
}

/**
 * The way round the ring: straight and level, and after `RING` metres it comes by the same places
 * again. With `only`, all of it is one district.
 */
export function createRingRoad(seed: number, only?: District): RingRoad {
	const random = randomOf(seed, 131);
	const areas = Array.from({ length: LIFTS }, () => roundOf(random))
		.flat()
		.map((district) => {
			const side: Side = random() < 0.5 ? 1 : -1;
			const here = only ?? district;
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
