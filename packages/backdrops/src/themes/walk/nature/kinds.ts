import type { Country } from "./groves";

/** How far one sees out of a scene: shut in on both sides, open on one, or open all round. */
export type Openness = "closed" | "half" | "open";
/** One side of the way: 1 its right (+z), -1 its left. */
export type Side = 1 | -1;

/** What stands far off, for a kilometre or two. */
export const viewNames = ["seaside", "valley", "highland", "mountain"] as const;
export type ViewName = (typeof viewNames)[number];

type SceneKind = {
	/** Metres from its beginning to its end, the least and the most. */
	long: readonly [number, number];
	open: Openness;
	/** What it looks like from one time to the next. */
	dresses: readonly [string, string, string];
	/** What there is only one of, now and then. */
	uniques: readonly [string, string];
	/** The middle part of it, 0 to 1, in which the way keeps to one level. */
	level: number;
};

/** What lies within forty metres of the way, for a hundred metres or so. */
export const scenes = {
	woods: {
		long: [90, 140],
		open: "closed",
		dresses: ["broadleaf", "cedars", "birches"],
		uniques: ["giantTree", "fallenTrunk"],
		level: 0.1,
	},
	stream: {
		long: [76, 100],
		open: "half",
		dresses: ["maples", "mossy", "boulders"],
		uniques: ["spring", "bluePool"],
		level: 0.3,
	},
	waterfall: {
		long: [76, 100],
		open: "half",
		dresses: ["wide", "slender", "steps"],
		uniques: ["greatFall", "fallToWalkBehind"],
		level: 0.3,
	},
	cutting: {
		long: [46, 62],
		open: "closed",
		dresses: ["mossy", "banded", "ferny"],
		uniques: ["rockArch", "columns"],
		level: 0.1,
	},
	cliff: {
		long: [100, 140],
		open: "open",
		dresses: ["pines", "grassy", "rocky"],
		uniques: ["seaCave", "lighthouse"],
		level: 0.2,
	},
	shore: {
		long: [90, 120],
		open: "open",
		dresses: ["ledges", "boulders", "shingle"],
		uniques: ["oldBoat", "blowhole"],
		level: 0.4,
	},
	flowers: {
		long: [90, 140],
		open: "open",
		dresses: ["white", "violet", "yellow"],
		uniques: ["loneTree", "stoneRing"],
		level: 0.1,
	},
	silverGrass: {
		long: [90, 140],
		open: "open",
		dresses: ["field", "slope", "pines"],
		uniques: ["bleachedTree", "stoneLanterns"],
		level: 0.1,
	},
	pond: {
		long: [84, 120],
		open: "open",
		dresses: ["lilies", "reeds", "mirror"],
		uniques: ["drownedTrees", "mistyIsland"],
		level: 0.7,
	},
	rockPath: {
		long: [80, 110],
		open: "half",
		dresses: ["chain", "rail", "overhang"],
		uniques: ["hangingBridge", "leaningPine"],
		level: 0.1,
	},
	ridge: {
		long: [84, 120],
		open: "open",
		dresses: ["rocks", "pines", "grassy"],
		uniques: ["seaOfClouds", "balancedRocks"],
		level: 0.1,
	},
	pass: {
		long: [120, 200],
		open: "half",
		dresses: ["bridge", "bends", "avenue"],
		uniques: ["brickArches", "stoneTunnel"],
		level: 0.1,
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
		long: [1200, 2000],
		scenes: ["woods", "stream", "cutting", "cliff", "shore", "flowers"],
	},
	valley: {
		long: [1000, 1600],
		scenes: [
			"woods",
			"stream",
			"waterfall",
			"cutting",
			"pond",
			"silverGrass",
			"pass",
		],
	},
	highland: {
		long: [1000, 1800],
		scenes: ["flowers", "silverGrass", "pond", "ridge", "woods", "stream"],
	},
	mountain: {
		long: [1000, 1800],
		scenes: ["woods", "waterfall", "cutting", "rockPath", "ridge", "pass"],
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
	/** The far view changes at its middle to the next scene's. */
	joint: boolean;
};

/**
 * The footbridge on ropes: metres from its middle to the posts at its ends, from there to where its ropes are
 * made fast, and how far it sags. It hangs by its own weight: straight as seen from above, and bent only downwards.
 */
export const HANGING = { reach: 13.6, held: 4.2, sag: 0.6 } as const;
