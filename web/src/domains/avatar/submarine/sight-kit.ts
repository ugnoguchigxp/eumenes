import type { Sight } from "./dive";
import { growthProportions } from "./growth/forms";
import { Skin, type GrowthShape, type Tuft } from "./growth/kinds";
import { mixSeed, random } from "./noise";
import { vary, type Options, type Part, type Parts } from "./parts";
import type { Rgb } from "./optics/kinds";
import type { ShoalFish } from "../shoal/kinds";

/** What every sight is built with: the kinds of thing a build holds, its colours, and growth. */

export type Point = [number, number, number];

/** Something that moves along a path through the sight: a car in a tube, a work boat. */
export type Mover = {
	path: Point[];
	speed: number;
	size: Point;
	colour: Rgb;
	emit: Rgb;
	/** Where along its path it starts, 0 to 1. */
	offset: number;
};
/** Where smoke or bubbles rise from. */
export type Source = { at: Point; kind: "smoke" | "bubbles"; spread: number };
/** Fish that live somewhere: what kind, how they keep there, and how long they are if not as their kind is. */
export type Haunt = {
	at: Point;
	radius: number;
	count: number;
	fish: ShoalFish;
	mood: "reef" | "hover" | "ball";
	size?: number;
};
/** A light the sight throws on its surroundings, seen as a glow from far off. */
export type Lamp = { at: Point; colour: Rgb; reach: number };

export type Build = {
	parts: Part[];
	movers: Mover[];
	sources: Source[];
	haunts: Haunt[];
	lamps: Lamp[];
	/** Soft growth on the sight and about it: weed, turf and kelp. */
	tufts: Tuft[];
};

export const stone: Rgb = [0.6, 0.57, 0.5];
export const bone: Rgb = [0.78, 0.76, 0.68];
export const wood: Rgb = [0.4, 0.31, 0.22];
export const iron: Rgb = [0.24, 0.23, 0.22];
export const steel: Rgb = [0.42, 0.37, 0.33];
export const rust: Rgb = [0.46, 0.3, 0.22];
export const metal: Rgb = [0.36, 0.4, 0.44];
export const warm: Rgb = [1, 0.82, 0.58];
export const cool: Rgb = [0.62, 0.86, 0.9];
export const teal: Rgb = [0.5, 0.86, 0.78];
export const lava: Rgb = [1, 0.5, 0.24];
/** Sand and silt that fills or lies against a thing: nothing takes hold on it. */
export const sand: Rgb = [0.36, 0.33, 0.28];

/** The sight's own frame: its centre on the floor, local +x along its axis, +z to its side. */
export function frameOf(sight: Sight) {
	const [ax, az] = sight.axis;
	const yaw = Math.atan2(-az, ax);
	return {
		at: [sight.centre[0], sight.ground.base, sight.centre[1]] as Point,
		yaw,
	};
}

export type Context = {
	out: Parts;
	build: Build;
	next: () => number;
	floor: (x: number, z: number) => number;
	world: (x: number, y: number, z: number) => Point;
	sight: Sight;
};

export const between = (next: () => number, a: number, b: number) =>
	a + (b - a) * next();

/** Puts fish to live at a point of the sight's frame. */
export function dwell(
	c: Context,
	at: Point,
	radius: number,
	count: number,
	fish: ShoalFish,
	mood: Haunt["mood"],
	size?: number,
) {
	c.build.haunts.push({
		at: c.world(...at),
		radius,
		count,
		fish,
		mood,
		...(size && { size }),
	});
}

/**
 * The place nearest (x, z) of the sight's frame with nothing standing within `room` metres: fish
 * know nothing of the parts, so those that rest low must be put where there are none.
 */
export function clearing(
	c: Context,
	x: number,
	z: number,
	room: number,
): [number, number] {
	/** How many parts stand within `room` of a place. */
	const crowd = (px: number, pz: number) => {
		const [wx, , wz] = c.world(px, 0, pz);
		const floor = c.world(px, c.floor(px, pz), pz)[1];
		return c.build.parts.reduce((n, { matrix: m }) => {
			const reach =
				0.5 *
				Math.max(
					Math.hypot(m[0]!, m[2]!),
					Math.hypot(m[4]!, m[6]!),
					Math.hypot(m[8]!, m[10]!),
				);
			const near = Math.hypot(m[12]! - wx, m[14]! - wz) < room + reach;
			return near && m[13]! + Math.abs(m[5]!) > floor + 0.7 ? n + 1 : n;
		}, 0);
	};
	let best: [number, number] = [x, z];
	let least = crowd(x, z);
	for (const dx of [0, 4, -4, 8, -8, 12])
		for (const dz of [0, -2, 2]) {
			if (!least) return best;
			const found = crowd(x + dx, z + dz);
			if (found < least) [best, least] = [[x + dx, z + dz], found];
		}
	return best;
}

/** A point of the sight's frame over the clear floor nearest (x, z), `up` metres above it. */
export function lowOver(
	c: Context,
	x: number,
	z: number,
	room: number,
	up = 1.5,
): Point {
	const [px, pz] = clearing(c, x, z, room);
	return [px, c.floor(px, pz) + up, pz];
}

/** The z of the sight's frame `off` metres from the boat's way, on the sight's side of it. */
export const fromWay = ({ sight }: Context, off: number) =>
	-sight.side * (sight.distance - off);

/** Where the fish of a ruin or a wreck keep, in the sight's frame. */
export type Spots = {
	/** Over it and among its columns or along its side, above the floor. */
	open: Point;
	among: Point;
	/** Close over the floor by its foot. */
	foot: Point;
	/** About whatever still shines, or over it in the dark. */
	lights: Point;
};

/**
 * The fish that live about a ruin or a wreck: which and how many goes by how deep it lies.
 * `sardines` is the shoal it has in the bright water, `rattails` those at its foot in the deep.
 */
export function dwellers(
	c: Context,
	sardines: number,
	rattails: number,
	{ open, among, foot, lights }: Spots,
) {
	const down = c.sight.floorDepth;
	if (down <= 45) {
		dwell(c, open, 9, sardines, "sardine", "reef");
		dwell(c, among, 6, 60, "reef", "reef");
		dwell(c, foot, 7, 40, "bream", "hover");
	} else if (down <= 200) {
		dwell(c, open, 9, 120, "sardine", "reef");
		dwell(c, foot, 8, 50, "bream", "hover");
	} else if (down <= 700) {
		dwell(c, foot, 8, 20, "bream", "hover");
		dwell(c, lights, 8, 60, "lantern", "reef");
	} else {
		dwell(c, foot, 8, rattails, "rattail", "hover");
		dwell(c, lights, 8, 60, "lantern", "reef");
	}
}

/** Of the corals that branch or spread, each greyed: ochre, olive, dusty rose, grey violet, grey green, rust. */
export const reefColours: Rgb[] = [
	[0.6, 0.49, 0.33],
	[0.46, 0.43, 0.28],
	[0.6, 0.42, 0.38],
	[0.47, 0.42, 0.5],
	[0.44, 0.48, 0.36],
	[0.6, 0.41, 0.28],
];
/** The corals that grow as one rounded body. */
export type HeadShape = "brain" | "starCoral" | "knobs" | "massive";
/** The browns, ochres and olives these are found in: of any brighter colour they are taken for painted stones. */
const headColours: Record<HeadShape, readonly Rgb[]> = {
	brain: [
		[0.54, 0.45, 0.3],
		[0.44, 0.42, 0.28],
		[0.47, 0.38, 0.27],
	],
	starCoral: [
		[0.5, 0.39, 0.28],
		[0.45, 0.41, 0.29],
		[0.55, 0.45, 0.33],
	],
	knobs: [
		[0.55, 0.47, 0.29],
		[0.48, 0.42, 0.31],
	],
	massive: [
		[0.5, 0.41, 0.28],
		[0.45, 0.4, 0.28],
		[0.52, 0.43, 0.33],
	],
};
/** Metres across from which one may be the old boulder: its many swellings are not seen on a smaller. */
const OLD = 1.1;
/** One of the rounded corals, `width` across: its shape and its colour. */
export function headOf(
	next: () => number,
	width: number,
): { shape: HeadShape; colour: Rgb } {
	const roll = next();
	const shape =
		width >= OLD
			? roll < 0.35
				? "brain"
				: "massive"
			: roll < 0.42
				? "brain"
				: roll < 0.84
					? "starCoral"
					: "knobs";
	return { shape, colour: pick(headColours[shape], next) };
}
/** Of the plates, brown and olive: in rose they look like flowers. */
export const plateColours: Rgb[] = [
	[0.5, 0.42, 0.28],
	[0.44, 0.44, 0.31],
	[0.54, 0.44, 0.34],
];
/** Barrel sponges, brown and red-brown. */
export const barrelColours: Rgb[] = [
	[0.47, 0.35, 0.29],
	[0.5, 0.41, 0.34],
	[0.43, 0.35, 0.33],
];
export const spongeColours: Rgb[] = [
	[0.62, 0.5, 0.33],
	[0.5, 0.42, 0.52],
	[0.58, 0.41, 0.32],
];
export const anemoneColours: Rgb[] = [
	[0.74, 0.6, 0.48],
	[0.62, 0.52, 0.66],
	[0.58, 0.68, 0.54],
];
const barnacleColour: Rgb = [0.64, 0.61, 0.53];
const musselColour: Rgb = [0.2, 0.2, 0.24];
/** The pale glass of the deep's sponges, and the sea lilies' cream, straw, rust and rose. */
export const glassColour: Rgb = [0.78, 0.76, 0.68];
export const lilyColours: Rgb[] = [
	[0.8, 0.76, 0.66],
	[0.8, 0.7, 0.5],
	[0.76, 0.56, 0.44],
	[0.72, 0.5, 0.52],
];

export const pick = <T>(list: readonly T[], next: () => number) =>
	list[Math.floor(next() * list.length)]!;

/** What the surface of a colony is made of: a brain's valleys, cups, polyps, pores. */
export const skins: Partial<Record<GrowthShape | "tube", number>> = {
	brain: Skin.maze,
	starCoral: Skin.cups,
	knobs: Skin.polyps,
	massive: Skin.cups,
	sprigs: Skin.polyps,
	thicketA: Skin.polyps,
	thicketB: Skin.polyps,
	thicketC: Skin.polyps,
	thicketFar: Skin.polyps,
	table: Skin.polyps,
	plates: Skin.polyps,
	pillar: Skin.polyps,
	barrel: Skin.pores,
	tube: Skin.pores,
};

/** A colony's or a sponge's own surface, for the parts that have one. */
export const skinned = (shape: GrowthShape | "tube"): Options => {
	const skin = skins[shape];
	return skin ? { skin, crust: 1 } : {};
};

/** Puts down one whole colony or creature `width` across, as high and deep as its shape is. */
export function colony(
	out: Parts,
	shape: GrowthShape,
	at: Point,
	width: number,
	options: Options,
) {
	const [high, deep] = growthProportions[shape];
	out.put(shape, at, [width, width * high, width * deep], {
		...skinned(shape),
		...options,
	});
}

/** The kinds that settle on stone and wrecks, one by one. */
export type Settler =
	| "barnacles"
	| "mussels"
	| "polyp"
	| "massive"
	| "thicketC"
	| "barrel"
	| "bamboo"
	| "tube"
	| "fan"
	| "glass"
	| "lily";

/** Who settles how often in the bright water, in the dusk and in the deep. */
const settlers: readonly (readonly [Settler, number])[][] = [
	[
		["barnacles", 0.3],
		["mussels", 0.2],
		["polyp", 0.12],
		["massive", 0.14],
		["thicketC", 0.06],
		["tube", 0.12],
		["fan", 0.06],
	],
	[
		["tube", 0.22],
		["polyp", 0.28],
		["barrel", 0.12],
		["fan", 0.14],
		["barnacles", 0.16],
		["mussels", 0.08],
	],
	[
		["polyp", 0.28],
		["barnacles", 0.26],
		["mussels", 0.16],
		["glass", 0.12],
		["lily", 0.1],
		["bamboo", 0.08],
	],
];

/** 0 in the bright water (to 45 m), 1 in the dusk (to 200 m), 2 in the deep. */
export const depthBand = (down: number) =>
	down <= 45 ? 0 : down <= 200 ? 1 : 2;

export function settlerFor(band: number, next: () => number): Settler {
	let roll = next();
	for (const [kind, share] of settlers[band]!) {
		roll -= share;
		if (roll < 0) return kind;
	}
	return "polyp";
}

/**
 * One creature standing upright with its foot at `at`; `scale` makes it smaller where there is
 * little to hold it.
 */
export function plant(
	out: Parts,
	kind: Settler,
	at: Point,
	scale: number,
	band: number,
	next: () => number,
) {
	const turn = [next() * 6.3, 0, 0] as const;
	// Larger in the dark, where only the lamps pick them out from the craft.
	const grown = band === 2 ? 1.35 * scale : scale;
	const size = (a: number, b: number) => between(next, a, b) * grown;
	if (kind === "barnacles")
		colony(out, kind, at, size(0.3, 0.75), {
			turn,
			colour: vary(barnacleColour, next),
		});
	else if (kind === "mussels")
		colony(out, kind, at, size(0.35, 0.85), {
			turn,
			colour: vary(musselColour, next),
		});
	else if (kind === "polyp")
		colony(out, kind, at, size(0.3, 0.65), {
			turn,
			colour: vary(
				band === 2 ? [0.72, 0.56, 0.5] : pick(anemoneColours, next),
				next,
			),
			swayTop: 0.12,
		});
	else if (kind === "massive") {
		const width = size(0.35, 0.85);
		const { shape, colour } = headOf(next, width);
		colony(out, shape, at, width, { turn, colour: vary(colour, next) });
	} else if (kind === "thicketC")
		colony(out, kind, at, size(0.35, 0.85), {
			turn,
			colour: vary(pick(reefColours, next), next),
		});
	else if (kind === "barrel")
		colony(out, kind, at, size(0.35, 0.8), {
			turn,
			colour: vary(pick(barrelColours, next), next),
		});
	else if (kind === "bamboo")
		colony(out, kind, at, size(0.5, 1), {
			turn,
			colour: vary([0.76, 0.7, 0.6], next),
			swayTop: 0.08,
		});
	else if (kind === "tube") {
		const h = size(0.4, 1);
		out.put("tube", at, [h * 0.4, h, h * 0.4], {
			...skinned("tube"),
			turn,
			colour: vary(pick(spongeColours, next), next),
		});
	} else if (kind === "fan") {
		const s = size(0.8, 1.7);
		out.put("fan", at, [s, s, s], {
			turn,
			colour: vary(
				pick(
					[
						[0.6, 0.36, 0.34],
						[0.66, 0.52, 0.32],
					] as Rgb[],
					next,
				),
				next,
			),
			sway: 0.01,
			swayTop: 0.12,
		});
	} else if (kind === "glass") {
		const h = size(0.5, 1.4);
		out.put("glass", at, [h * 0.7, h, h * 0.7], {
			turn,
			colour: vary(glassColour, next, 0.04),
		});
	} else {
		const h = size(0.7, 1.6);
		out.put("lily", at, [h, h, h], {
			turn,
			colour: vary(pick(lilyColours, next), next),
			sway: 0.01,
			swayTop: 0.15,
		});
	}
}

/**
 * Draws from the sight's own stream the numbers one piece of growth is allowed: what is built
 * after it is laid out by the same stream, so the planks and columns that follow stay where they
 * are whatever grows.
 */
function passOn({ next, sight }: Context) {
	const skip = (n: number) => {
		for (let k = 0; k < n; k++) next();
	};
	if (!sight.deep && sight.floorDepth < 200) {
		const roll = next();
		skip(roll < 0.45 ? 7 : roll < 0.6 ? 6 : 35);
	} else skip(next() < 0.6 ? 6 : 7);
}

/**
 * Growth at set places of stone and wrecks, what kind by how deep they lie. `y` is the surface
 * it grows on, over `spread` each way of the present frame; each settles a little into it, so
 * none stands clear of it.
 */
export function overgrow(
	c: Context,
	x: number,
	y: number,
	z: number,
	spread: number,
	count: number,
) {
	const { out, next, sight, build } = c;
	const band = depthBand(sight.floorDepth);
	for (let i = 0; i < count; i++) {
		const px = x + (next() * 2 - 1) * spread;
		const pz = z + (next() * 2 - 1) * spread;
		const py = y - next() * 0.12;
		passOn(c);
		const own = random(mixSeed(sight.seed, 7000 + build.parts.length));
		plant(out, settlerFor(band, own), [px, py, pz], 1, band, own);
		if (band === 0)
			build.tufts.push({
				form: "turf",
				at: out.world([px, y - 0.04, pz]),
				size: between(own, 0.12, 0.28),
				yaw: own() * 6.3,
				look: Math.floor(own() * 4),
				tint: Math.floor(own() * 2),
			});
	}
}
