import type { Country } from "./groves";

/** How far one sees out of a scene: shut in on both sides, open on one, or open all round. */
export type Openness = "closed" | "half" | "open";
/** One side of the way: 1 its right (+z), -1 its left. */
export type Side = 1 | -1;

/** How the land lies about a scene, from a few metres off the way on: ./forms.ts. */
export type FormName =
	"hollow" | "glen" | "basin" | "hillside" | "crest" | "knoll" | "own";

/** What stands far off, for some hundreds of metres. */
export const viewNames = ["seaside", "valley", "highland", "mountain"] as const;
export type ViewName = (typeof viewNames)[number];

export type SceneKind = {
	/** Metres from its beginning to its end, the least and the most. */
	long: readonly [number, number];
	open: Openness;
	/** What it looks like from one time to the next. */
	dresses: readonly [string, string, string];
	/** What there is only one of, now and then. */
	uniques: readonly [string, string];
	/** The middle part of it, 0 to 1, in which the way keeps to one level. */
	level: number;
	/** The land about it is one of these: not the same as about the scene before, where that can be helped. */
	forms: readonly [FormName, ...FormName[]];
	/** Metres that the way goes up to it from the last scene, the least and the most; below 0 it goes down. Without: either. */
	rises?: readonly [number, number];
};

/** What lies within forty metres of the way, for a hundred metres or so. (No bridge is built with a bend in its deck.) */
export const scenes = {
	woods: {
		long: [85, 115],
		open: "closed",
		dresses: ["broadleaf", "cedars", "birches"],
		uniques: ["giantTree", "fallenTrunk"],
		level: 0.1,
		forms: ["hollow", "hillside", "crest"],
	},
	stream: {
		long: [76, 100],
		open: "half",
		dresses: ["maples", "mossy", "boulders"],
		uniques: ["spring", "bluePool"],
		level: 0.3,
		forms: ["glen"],
		rises: [-13, -7],
	},
	waterfall: {
		long: [76, 100],
		open: "half",
		dresses: ["wide", "slender", "steps"],
		uniques: ["greatFall", "fallToWalkBehind"],
		level: 0.3,
		forms: ["own"],
		rises: [-9, -4],
	},
	cutting: {
		long: [46, 62],
		open: "closed",
		dresses: ["mossy", "banded", "ferny"],
		uniques: ["rockArch", "columns"],
		level: 0.1,
		forms: ["own"],
	},
	cliff: {
		long: [90, 120],
		open: "open",
		dresses: ["pines", "grassy", "rocky"],
		uniques: ["seaCave", "lighthouse"],
		level: 0.2,
		forms: ["hillside"],
	},
	shore: {
		long: [90, 120],
		open: "open",
		dresses: ["ledges", "boulders", "shingle"],
		uniques: ["oldBoat", "blowhole"],
		level: 0.4,
		forms: ["own"],
	},
	flowers: {
		long: [85, 115],
		open: "open",
		dresses: ["white", "violet", "yellow"],
		uniques: ["loneTree", "stoneRing"],
		level: 0.1,
		forms: ["hillside", "knoll", "crest", "hollow"],
		rises: [4, 10],
	},
	silverGrass: {
		long: [85, 115],
		open: "open",
		dresses: ["field", "slope", "pines"],
		uniques: ["bleachedTree", "stoneLanterns"],
		level: 0.1,
		forms: ["crest", "knoll", "hillside", "hollow"],
	},
	pond: {
		long: [84, 120],
		open: "open",
		dresses: ["lilies", "reeds", "mirror"],
		uniques: ["mooredBoat", "morningMist"],
		level: 0.7,
		forms: ["basin"],
		rises: [-12, -6],
	},
	rockPath: {
		long: [80, 110],
		open: "half",
		dresses: ["chain", "rail", "overhang"],
		uniques: ["hangingBridge", "leaningPine"],
		level: 0.1,
		forms: ["own"],
		rises: [5, 12],
	},
	ridge: {
		long: [84, 120],
		open: "open",
		dresses: ["rocks", "pines", "grassy"],
		uniques: ["seaOfClouds", "balancedRocks"],
		level: 0.1,
		forms: ["own"],
		rises: [9, 14],
	},
	pass: {
		long: [110, 120],
		open: "half",
		dresses: ["bridge", "bends", "avenue"],
		uniques: ["brickArches", "stoneTunnel"],
		level: 0.4,
		forms: ["own"],
		rises: [6, 12],
	},
} as const satisfies Record<string, SceneKind>;
export type SceneName = keyof typeof scenes;
export type UniqueName = (typeof scenes)[SceneName]["uniques"][number];
export type DressName = (typeof scenes)[SceneName]["dresses"][number];
export const sceneNames = Object.keys(scenes) as SceneName[];

/** Which scenes a far view goes with, and how many metres it lasts. */
export const views: Record<
	ViewName,
	{ long: readonly [number, number]; scenes: readonly SceneName[] }
> = {
	seaside: {
		long: [500, 900],
		scenes: ["woods", "stream", "cutting", "cliff", "shore", "flowers"],
	},
	valley: {
		long: [350, 700],
		scenes: [
			"woods",
			"stream",
			"waterfall",
			"cutting",
			"pond",
			"silverGrass",
			"flowers",
			"pass",
		],
	},
	highland: {
		long: [350, 700],
		scenes: ["flowers", "silverGrass", "pond", "ridge", "woods", "stream"],
	},
	mountain: {
		long: [350, 700],
		scenes: [
			"woods",
			"waterfall",
			"cutting",
			"rockPath",
			"ridge",
			"silverGrass",
			"pass",
		],
	},
};

/** One scene of the way, before it is laid out. */
export type Call = {
	scene: SceneName;
	view: ViewName;
	/** The side the sea lies on, or the valley one looks down into. */
	side: Side;
	dress: DressName;
	/** What trees grow there. */
	country: Country;
	unique?: UniqueName;
	/** Metres from its beginning to its end. */
	long: number;
	form: FormName;
	/** The far view changes at its middle to the next scene's. */
	joint: boolean;
};

/**
 * The footbridge on ropes: metres from its middle to the posts at its ends, from there to where its ropes are
 * made fast, and how far it sags. It hangs by its own weight: straight as seen from above, and bent only downwards.
 */
export const HANGING = { reach: 13.6, held: 4.2, sag: 0.6 } as const;
