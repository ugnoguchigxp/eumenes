/** What a way for feet is laid with: beside a road on its kerb, or a path of its own. */
export type PavingKind = {
	/** How the shader tells it apart (./glsl.ts). */
	id: number;
	/** Whether a path of it is held by a row of edging stones, or runs out into the ground beside it. */
	edged: boolean;
	/** Metres its middle stands over its edges on a path of its own; less than 0 where feet have worn it down. */
	crown: number;
	/** The width that suits it as a path of its own, in metres. */
	width: number;
};
export const pavings = {
	/** Asphalt of finer stones than a road's, and paler. */
	asphalt: { id: 0, edged: true, crown: 0.02, width: 2 },
	/** Blocks of 20 by 10 cm in courses, each course half a block on from the last. */
	tiles: { id: 1, edged: true, crown: 0.02, width: 2 },
	/** Hewn stones in rows across the way, no two of a size, moss between them. */
	stones: { id: 2, edged: true, crown: 0.02, width: 1.8 },
	/** Bare trodden earth with stones in it, the grass creeping in from either side. */
	earth: { id: 3, edged: false, crown: -0.03, width: 1.1 },
} as const satisfies Record<string, PavingKind>;
export type Paving = keyof typeof pavings;

/** What lies beyond a road's asphalt on one side: a kerb and a pavement, a ditch, or the bare verge. */
export type Beside = "pavement" | "ditch" | "verge";
/** A road of two lanes. All in metres. */
export type RoadShape = {
	kind: "road";
	/** From its middle to the asphalt's edge. */
	half: number;
	/** From its middle to a lane's, between the tyres' tracks. */
	lane: number;
	/** From its middle to the edge line. */
	line: number;
	/** The gutter's concrete, how high the kerb stands, and how wide the pavement and the ditch are. */
	apron: number;
	kerb: number;
	pavement: number;
	ditch: number;
	left: Beside;
	right: Beside;
};
/** A path for feet alone. */
export type FootpathShape = {
	kind: "footpath";
	/** From its middle to its edge. */
	half: number;
	paving: Paving;
};
export type PathShape = RoadShape | FootpathShape;

/** Two lanes of 2.75 m and a strip outside each edge line. */
export const countryRoad = {
	kind: "road",
	half: 3.4,
	lane: 1.48,
	line: 2.95,
	apron: 0.3,
	kerb: 0.15,
	pavement: 2,
	ditch: 0.45,
	left: "ditch",
	right: "pavement",
} as const satisfies RoadShape;

export const footpath = (
	paving: Paving,
	width: number = pavings[paving].width,
): FootpathShape => ({ kind: "footpath", half: width / 2, paving });
