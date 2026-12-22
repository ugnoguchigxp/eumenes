import type { Dive } from "../dive";
import type { Part, ShapeName } from "../parts";
import type { Point } from "../sight-kit";

/**
 * What grows on the floor of the sea and on what has sunk to it: the names of its shapes, and what
 * those who choose where it grows (./tile.ts, ./site.ts), who shape it (./forms.ts, ./cards.ts)
 * and who draw it (../scene-floor.ts, ./tufts-layer.ts) hand to one another.
 */

/** Stones, made with as few corners as they can be (./stones.ts); a heap is several boulders in one. */
export const stoneShapeNames = [
	"boulderA",
	"boulderB",
	"boulderC",
	"boulderD",
	"boulderE",
	"boulderF",
	"pebbleA",
	"pebbleB",
	"heapA",
	"heapB",
	"heapC",
	"heapD",
	"heapE",
	"heapF",
] as const;
export type StoneShape = (typeof stoneShapeNames)[number];

/** Shapes of one whole colony or creature each, or of stone, put down as parts. */
export const growthShapeNames = [
	...stoneShapeNames,
	"mound",
	"stack",
	"lump",
	"brain",
	"starCoral",
	"knobs",
	"massive",
	"sprigs",
	"thicketA",
	"thicketB",
	"thicketC",
	"thicketFar",
	"table",
	"plates",
	"pillar",
	"barrel",
	"polyp",
	"bamboo",
	"slug",
	"worms",
	"barnacles",
	"mussels",
	"chimney",
] as const;
export type GrowthShape = (typeof growthShapeNames)[number];

/** Soft growth drawn as crossed cards with pictures on them. */
export const tuftForms = [
	"blades",
	"turf",
	"ribbon",
	"whips",
	"pen",
	"brittle",
	"kelp",
	"kelpFar",
] as const;
export type TuftForm = (typeof tuftForms)[number];

/**
 * What a part's surface is covered with, or made of: growth of the bright water, of the dusk, of
 * the deep and about hot vents; then a brain coral's valleys, a coral's polyps, a sponge's pores and
 * a star coral's cups.
 */
export const Skin = {
	plain: 0,
	shallow: 1,
	sponge: 2,
	deep: 3,
	vent: 4,
	maze: 5,
	polyps: 6,
	pores: 7,
	cups: 8,
} as const;

/** One tuft: `size` its height in metres (for `brittle`, how wide), `look` which picture, 0 to 3, `tint` the row of its colours, 0 or 1. */
export type Tuft = {
	form: TuftForm;
	at: Point;
	size: number;
	yaw: number;
	look: number;
	tint: number;
};
export type Tile = { parts: Part[]; tufts: Tuft[] };

/** Where much grows together, by the way: coral, kelp, sea fans in the dusk, cold-water coral, sponges. */
export type GardenKind = "coral" | "kelp" | "grove" | "cold" | "sponge";
export type Garden = {
	key: string;
	kind: GardenKind;
	centre: [number, number];
	radius: number;
	depth: number;
	seed: number;
};

/** The craft's way over the ground: how far off it a place lies, and how high the craft is there. */
export type Way = { near(x: number, z: number): { off: number; y: number } };
/** The ground that is taken by the sight's own parts, with `margin` metres about them. */
export type Footprint = {
	covers(x: number, z: number, margin: number): boolean;
};
/** All that decides what grows along one dive. */
export type Site = {
	dive: Dive;
	way: Way;
	gardens: readonly Garden[];
	footprint: Footprint;
};

/** What lies and grows along the way over the floor, by tiles of this many metres a side. */
export const TILE = 32;

/** Metres from the eye beyond which a part is drawn as its far shape. */
export const FAR = 48;
/** The shape that stands for another far off; null: it is not drawn there. One not named stays as it is, as the larger stones do. */
export const farShape: Partial<Record<ShapeName, ShapeName | null>> = {
	mound: "lump",
	stack: "lump",
	brain: "lump",
	starCoral: "lump",
	knobs: "lump",
	massive: "lump",
	sprigs: "thicketFar",
	plates: "lump",
	pillar: "lump",
	barrel: "lump",
	thicketA: "thicketFar",
	thicketB: "thicketFar",
	thicketC: "thicketFar",
	pebbleA: null,
	pebbleB: null,
	polyp: null,
	slug: null,
	worms: null,
	barnacles: null,
	mussels: null,
	tube: null,
	glass: null,
	lily: null,
	urchin: null,
	star: null,
};
/** Of what grows or lies along the way, the shapes that throw shadows. */
export const castsShadow: ReadonlySet<ShapeName> = new Set<ShapeName>([
	...stoneShapeNames.filter((shape) => !shape.startsWith("pebble")),
	"mound",
	"stack",
	"brain",
	"starCoral",
	"knobs",
	"massive",
	"sprigs",
	"thicketA",
	"thicketB",
	"thicketC",
	"table",
	"pillar",
	"barrel",
	"bamboo",
	"cylinder",
]);
