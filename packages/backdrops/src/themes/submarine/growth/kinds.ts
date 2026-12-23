import type { CreatureId } from "../../../parts/creatures/kinds";
import type { Dive } from "../dive";
import type { Part, ShapeName } from "../parts";
import type { Point } from "../sight-kit";

/**
 * What grows on the floor of the sea and on what has sunk to it: the names of its shapes, and what
 * those who choose where it grows (./tile.ts, ./site.ts), who shape it (./forms.ts, ./cards.ts)
 * and who draw it (../scene-floor.ts, ./tufts-layer.ts) hand to one another.
 */

/** What lives on the floor and was modelled (../../../parts/creatures): one whole colony or creature each. */
export const livingShapeNames = [
	"coral-massive-1",
	"coral-massive-2",
	"coral-head",
	"coral-sprig",
	"coral-branch-1",
	"coral-branch-2",
	"coral-branch-3",
	"coral-table",
	"coral-plate",
	"coral-pillar",
	"bamboo-coral",
	"sponge-barrel",
	"sponge-tube",
	"sponge-glass",
	"anemone",
	"sea-cucumber",
	"crab",
	"tube-worms",
	"barnacles",
	"mussels",
	"urchin",
	"starfish",
	"brittle-star",
	"sea-lily",
] as const satisfies readonly CreatureId[];
/** The bones of a whale, modelled too. */
export const boneShapeNames = [
	"whale-skull",
	"whale-vertebra",
	"whale-rib",
] as const satisfies readonly CreatureId[];
export const modelledShapeNames = [
	...livingShapeNames,
	...boneShapeNames,
] as const;
export type ModelledShape = (typeof modelledShapeNames)[number];
const modelled: ReadonlySet<string> = new Set(modelledShapeNames);
export const isModelled = (shape: ShapeName): shape is ModelledShape =>
	modelled.has(shape);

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

/** Stone and the chimneys of vents, made here (./forms.ts). */
const rockShapeNames = [
	...stoneShapeNames,
	"mound",
	"stack",
	"lump",
	"chimney",
] as const;
export type RockShape = (typeof rockShapeNames)[number];
/** All that grows or lies along the way, put down as parts. */
export const growthShapeNames = [
	...rockShapeNames,
	...livingShapeNames,
] as const;
export type GrowthShape = (typeof growthShapeNames)[number];

/** Soft growth drawn as crossed cards with pictures on them. */
export const tuftForms = [
	"blades",
	"turf",
	"ribbon",
	"whips",
	"pen",
	"kelp",
	"kelpFar",
] as const;
export type TuftForm = (typeof tuftForms)[number];

/** What a part's surface is covered with: growth of the bright water, of the dusk, of the deep and about hot vents. */
export const Skin = {
	plain: 0,
	shallow: 1,
	sponge: 2,
	deep: 3,
	vent: 4,
} as const;

/** One tuft: `size` its height in metres, `look` which way round its picture is by whether it is odd, `tint` the row of its colours, 0 or 1. */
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
/**
 * The shape that stands for another far off; null: it is not drawn there. One not named has the
 * far shape it was modelled with, or stays as it is, as the larger stones do.
 */
export const farShape: Partial<Record<ShapeName, ShapeName | null>> = {
	mound: "lump",
	stack: "lump",
	pebbleA: null,
	pebbleB: null,
	"sponge-tube": null,
	"sponge-glass": null,
	anemone: null,
	"sea-cucumber": null,
	crab: null,
	"tube-worms": null,
	barnacles: null,
	mussels: null,
	urchin: null,
	starfish: null,
	"brittle-star": null,
	"sea-lily": null,
};
/** Narrower than so many metres, a rounded coral is its far shape near by too: what that lacks is not seen on it. */
export const plainUnder: Partial<Record<ShapeName, number>> = {
	"coral-massive-1": 1.1,
	"coral-massive-2": 1.1,
};
/** Of what grows or lies along the way, the shapes that throw shadows. */
export const castsShadow: ReadonlySet<ShapeName> = new Set<ShapeName>([
	...stoneShapeNames.filter((shape) => !shape.startsWith("pebble")),
	"mound",
	"stack",
	"coral-massive-1",
	"coral-massive-2",
	"coral-head",
	"coral-sprig",
	"coral-branch-1",
	"coral-branch-2",
	"coral-branch-3",
	"coral-table",
	"coral-pillar",
	"sponge-barrel",
	"bamboo-coral",
	"cylinder",
]);
