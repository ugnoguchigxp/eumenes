/**
 * A megacity's street: what every file of this part agrees on. The road comes first and the houses
 * are put up along both its sides, so nothing ever stands in the way.
 *
 * A place along the road is `s`, metres along it, `u`, metres to the right of its middle, and `h`,
 * metres above its surface there. In the world x and z lie flat, y is up, and a heading turns from
 * +x to +z: the way on is (cos heading, sin heading), the right of it (-sin heading, cos heading).
 */
export const districts = ["avenue", "backstreet", "market", "quay"] as const;
export type District = (typeof districts)[number];
/** Left and right of the way on. */
export type Side = -1 | 1;

/**
 * Across the road: metres to the houses on its closed side, to where one can walk on its open side,
 * and to the houses over there (0: they stand right at `right`).
 */
export type Section = {
	closed: number;
	right: number;
	far: number;
	beyond: "wall" | "road" | "canal";
};
export const sections: Record<District, Section> = {
	avenue: { closed: 4.6, right: 3.6, far: 27, beyond: "road" },
	backstreet: { closed: 3.1, right: 3.1, far: 0, beyond: "wall" },
	market: { closed: 5.4, right: 5.4, far: 0, beyond: "wall" },
	quay: { closed: 4.2, right: 2.9, far: 32, beyond: "canal" },
};
/** Metres from the road's middle to the houses on `side`, where `open` is the open side. */
export function wallAt(district: District, open: Side, side: Side) {
	const { closed, right, far } = sections[district];
	return side === open ? far || right : closed;
}

/** The road at `s`. `bend`: how much its heading turns to the right each metre. */
export type RoadPoint = {
	s: number;
	x: number;
	y: number;
	z: number;
	heading: number;
	bend: number;
	grade: number;
	district: District;
	open: Side;
};
/** A length of road that bends evenly, or not at all. `begins`: a new district starts with it. */
export type Stretch = {
	from: number;
	to: number;
	bend: number;
	district: District;
	open: Side;
	begins: boolean;
};
/** What the city needs of the road it is built along. It goes on for as far as it is asked for. */
export type Road = {
	seed: number;
	at(s: number): RoadPoint;
	/** Those that touch `from` to `to`, in order. */
	stretches(from: number, to: number): readonly Stretch[];
	/** Metres from (x, z) to the road; more than `within` counts as Infinity. */
	near(x: number, z: number, within: number): number;
};

/** The city is made in blocks of this many metres along the road. */
export const BLOCK = 24;
/** The light the walls give is kept for this many metres, and then written over. */
export const LOOP = 512;
/** Metres after which the shaders count `s` from nought again: a whole number of blocks, loops and lamps. */
export const LAP = 9216;
/** Metres between street lamps: they stand where `s` is a multiple of it. */
export const LAMPS = 18;
/** Metres from the lamp's post to the middle of its light, towards the road's middle. */
export const LAMP_ARM = 1.1;
/** Metres from the road's middle to the lamps' posts, on the open side. */
export function lampAt(district: District) {
	return sections[district].right - 0.45;
}

/**
 * One box or cylinder is 19 numbers, read by the shaders (./box-glsl.ts) as four vec4s and a vec3.
 * It stands on its place, its width along the road and its depth across it:
 * - x and z from the block's origin with y in the world between them, and the road's heading there;
 * - width, height, depth, and what it is (`Kind`; for a shop `Shop`);
 * - r, g, b and a whole number under 1000 that its details are picked by;
 * - its `s` (less whole laps) and `u`, how much it rises per metre of its width, and which `Sign`;
 * - the road's bend that it is bent along (0: straight), a flag of its kind's own, and a turn of its
 *   own on top of the heading (never with a bend).
 */
export const STRIDE = 19;
export const Kind = {
	/** Slabs, posts, small windows. */
	wall: 0,
	/** Painted or bare metal: rails, frames, brackets. */
	metal: 1,
	/** A room built out from a wall, seen from afar; near by it is a prop. */
	pod: 2,
	/** Shines by itself while the lamps are on. */
	lamp: 3,
	/** One of the far towers. */
	tower: 4,
	/** Shutters, crates and doors. */
	crate: 5,
	pipe: 6,
	/** The edge of a road overhead: hazard stripes, and the lights of cars going by over it. */
	parapet: 7,
	/** A striped awning. */
	awning: 8,
	cable: 9,
	/** Clipped plants. */
	leaf: 10,
	/** A lit or painted board (`Sign`). Flag 1: the whole board shines in its colour, not only its marks. */
	sign: 11,
	/** Paper or paint on a wall (`Sign.poster`), or on the ground (`Sign.mark`, less than 5 cm high). */
	paint: 12,
} as const;
/** How the marks on a board are laid out. None of them can be read. */
export const Sign = {
	/** A large advertisement: a picture, a few marks and lines. */
	wide: 0,
	/** The band over a shop. */
	head: 1,
	/** Upright, standing out from the wall, seen from both sides. */
	tall: 2,
	/** Painted numbers on a wall or on the ground, worn. */
	mark: 3,
	/** Paper at eye level, or a scrawl. */
	poster: 4,
} as const;
/** What a shop is within. Its colour is that of its lamps. Flag 1: no glass, a counter open to the street. */
export const Shop = { eatery: 0, workshop: 1, clinic: 2, lodging: 3 } as const;
export type ShopKind = (typeof Shop)[keyof typeof Shop];

/** Things modelled by hand (./assets, made by scripts/megacity) and put out by the dozen. */
export const propNames = [
	"cooler",
	"pod",
	"lamp",
	"vending",
	"stall",
	"bin",
	"pipes",
	"cables",
] as const;
export type PropName = (typeof propNames)[number];
/** One of them: its back to the wall and its front to the street, or its foot on the ground. */
export type PropPlace = {
	name: PropName;
	/** From the block's origin, y in the world. */
	at: readonly [x: number, y: number, z: number];
	/** Its front looks to x = sin(turn), z = cos(turn). */
	turn: number;
	/** Times its own width, height and depth. */
	size: readonly [number, number, number];
	/** What its painted faces are painted with. */
	tint: Tint;
	seed: number;
	/** Its `s`, less whole laps, and its `u`. */
	s: number;
	u: number;
};
/** Something built of boxes that stands on the ground: the middle of its foot, from the block's origin, y in the world. */
export type Foot = {
	at: readonly [x: number, y: number, z: number];
	/** As a prop's. */
	turn: number;
	/** How wide, deep and high it is, in metres. */
	size: readonly [number, number, number];
	/** Its `s`, less whole laps. */
	s: number;
	/** Its colour from afar. */
	tint: Tint;
};
/** Where steam comes out: from the block's origin, y in the world; how high it gets, in metres. */
export type Vent = {
	at: readonly [x: number, y: number, z: number];
	height: number;
	seed: number;
};
/** Part of a wall that gives light: `s` as it is, `h` from the road there. */
export type Glow = {
	side: Side;
	from: number;
	to: number;
	low: number;
	high: number;
	colour: Tint;
};
/** Something overhead that keeps rain and snow off the road, between two `s`: 1 all of it. */
export type Cover = { from: number; to: number; share: number };
/** One house's front, for the tests: between which `s`, how far off, and how wide it was built. */
export type Front = {
	side: Side;
	from: number;
	to: number;
	u: number;
	bend: number;
	width: number;
};
export type Tint = readonly [r: number, g: number, b: number];

/** All that stands along one block of the road, as numbers. */
export type Block = {
	index: number;
	/** Far off, only walls, shops, boards and rooms: what shows. */
	coarse: boolean;
	/** The world's x and z that its things are counted from: the road where the block begins. */
	origin: readonly [x: number, z: number];
	/** Boxes and cylinders, `STRIDE` numbers each. */
	boxes: number[];
	rounds: number[];
	signs: number[];
	shops: number[];
	glows: Glow[];
	props: PropPlace[];
	/** What stands free on the ground besides the props: bollards, crates, planters. */
	feet: Foot[];
	vents: Vent[];
	covers: Cover[];
	fronts: Front[];
};

/** Calm colours, as they are to be seen: like every backdrop's, they are not counted in linear light. */
export const inks = {
	amber: [0.74, 0.51, 0.2],
	teal: [0.24, 0.62, 0.7],
	magenta: [0.76, 0.31, 0.66],
	violet: [0.49, 0.29, 0.74],
	red: [0.63, 0.2, 0.22],
	warm: [0.93, 0.72, 0.42],
	cold: [0.66, 0.78, 0.82],
	concrete: [0.37, 0.345, 0.37],
	dark: [0.25, 0.23, 0.255],
	rail: [0.66, 0.47, 0.14],
	rust: [0.42, 0.25, 0.15],
	cream: [0.5, 0.48, 0.45],
	leaf: [0.3, 0.38, 0.27],
} as const satisfies Record<string, Tint>;
