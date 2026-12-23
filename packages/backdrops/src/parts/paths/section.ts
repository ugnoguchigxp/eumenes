import {
	pavings,
	type Beside,
	type FootpathShape,
	type Paving,
	type PathShape,
	type RoadShape,
} from "./kinds";

/** What a band across a path is: see ./glsl.ts. */
export const Part = {
	asphalt: 0,
	apron: 1,
	kerb: 2,
	pavement: 3,
	ditch: 4,
	lip: 5,
} as const;
/** How the centre line is painted: broken white, whole yellow (no overtaking), whole white. */
export const Line = { broken: 0, yellow: 1, white: 2 } as const;

/** Metres right of the path's middle, metres over it, and how far down a ditch, 0 at its top to 1 at its floor. */
export type Corner = { u: number; lift: number; depth: number };
export type Band = { part: number; from: Corner; to: Corner };
/** A path across at one place, as bands from its left edge to its right, and what the shader is told of it. */
export type Section = {
	bands: Band[];
	line: number;
	lidded: boolean;
	paving: Paving;
};

/** Metres of an edging stone's top. */
const EDGING = 0.1;
/** Metres the lip of gravel runs down to the verge beside a road, and to the ground beside a footpath. */
export const LIP = 0.4;

/** How far out a path's hard edge is on `side` (1: its right). */
export function edgeOf(shape: PathShape, side: number) {
	if (shape.kind === "footpath")
		return shape.half + (pavings[shape.paving].edged ? EDGING : 0);
	const beside = side > 0 ? shape.right : shape.left;
	if (beside === "pavement")
		return shape.half + shape.apron + shape.pavement + EDGING;
	if (beside === "ditch") return shape.half + shape.apron + shape.ditch + 0.12;
	return shape.half;
}

/**
 * The surface `u` metres right of the middle, over the middle line's height. A road: its crown and
 * `bank` (the fall across it for each metre) out to the asphalt's edge, and a pavement up on its kerb.
 * A footpath lies level across, but for its crown.
 */
export function surfaceAt(shape: PathShape, u: number, bank = 0) {
	const at = Math.min(shape.half, Math.max(-shape.half, u));
	if (shape.kind === "footpath") {
		const out = at / shape.half;
		return pavings[shape.paving].crown * (1 - out * out);
	}
	const asphalt = 0.03 - 0.02 * Math.abs(at) - bank * at;
	const beside = u > 0 ? shape.right : shape.left;
	return beside === "pavement" && Math.abs(u) > shape.half + shape.apron
		? asphalt + shape.kerb + 0.015
		: asphalt;
}

/** Runs of one part, each a chain of corners going outward: metres out, metres up, how far down a ditch. */
type Run = [part: number, ...corners: [number, number, number?][]];

function beyond(
	shape: RoadShape,
	beside: Beside,
	edge: number,
	lidded: boolean,
): Run[] {
	const { half, apron } = shape;
	const inner = half + apron;
	if (beside === "ditch") {
		const outer = inner + shape.ditch;
		const floor = lidded ? edge - 0.02 : edge - 0.42;
		return [
			[Part.apron, [half, edge], [inner, edge - 0.02]],
			// Open or covered: the shader tells them apart by `lidded`, which (unlike a part's number)
			// changes cleanly between two points.
			[
				Part.ditch,
				[inner, edge - 0.02],
				[inner, floor, 1],
				[outer, floor, 1],
				[outer, edge - 0.02],
			],
			[Part.ditch, [outer, edge - 0.02], [outer + 0.12, edge - 0.02]],
			[Part.lip, [outer + 0.12, edge - 0.05], [outer + 0.12 + LIP, -0.2]],
		];
	}
	if (beside === "pavement") {
		const top = edge + shape.kerb;
		const back = inner + shape.pavement;
		return [
			[Part.apron, [half, edge], [inner, edge - 0.03]],
			[Part.kerb, [inner, edge - 0.03], [inner, top], [inner + 0.18, top]],
			[Part.pavement, [inner + 0.18, top], [back, top + 0.03]],
			[
				Part.kerb,
				[back, top + 0.03],
				[back + EDGING, top + 0.03],
				[back + EDGING, edge - 0.12],
			],
			[Part.lip, [back + EDGING, edge - 0.12], [back + EDGING + LIP, -0.2]],
		];
	}
	return [[Part.lip, [half, edge - 0.02], [half + LIP, -0.2]]];
}

/** Runs going outward, as bands from left to right on `side`. */
function bandsOf(runs: Run[], side: 1 | -1): Band[] {
	const bands = runs.flatMap(([part, ...corners]) =>
		corners.slice(1).map((end, i): Band => {
			const [from, to] = [corners[i]!, end].map(([out, lift, depth = 0]) => ({
				u: side * out,
				lift,
				depth,
			})) as [Corner, Corner];
			return side > 0 ? { part, from, to } : { part, from: to, to: from };
		}),
	);
	return side > 0 ? bands : bands.reverse();
}

/** Where the asphalt's own points lie across it, as shares of its half. */
const lanes = [-17, -12, -6, 0, 6, 12, 17].map((k) => k / 17);

/** A road across, with its gutters, a ditch (open, or with lids on), kerb and pavement as `shape` has them. */
export function roadSection(
	shape: RoadShape,
	here: { bank?: number; line?: number; lidded?: boolean; paving?: Paving },
): Section {
	const { half } = shape;
	const { bank = 0, lidded = false } = here;
	const at = (u: number): Corner => ({
		u,
		lift: surfaceAt(shape, u, bank),
		depth: 0,
	});
	const across = lanes.map((share) => at(share * half));
	return {
		bands: [
			...bandsOf(beyond(shape, shape.left, at(-half).lift, lidded), -1),
			...across
				.slice(1)
				.map((to, i): Band => ({ part: Part.asphalt, from: across[i]!, to })),
			...bandsOf(beyond(shape, shape.right, at(half).lift, lidded), 1),
		],
		line: here.line ?? Line.broken,
		lidded,
		paving: here.paving ?? "asphalt",
	};
}

/** Parts a footpath's surface is made of, across. */
const ACROSS = 6;

/** A footpath across: its surface, its edging where it has one, and a low lip down to the ground. */
export function footpathSection(shape: FootpathShape): Section {
	const { half, paving } = shape;
	const across = Array.from({ length: ACROSS + 1 }, (_, i): Corner => {
		const u = half * ((2 * i) / ACROSS - 1);
		return { u, lift: surfaceAt(shape, u), depth: 0 };
	});
	const edge = edgeOf(shape, 1);
	const side: Run[] = [];
	if (pavings[paving].edged) side.push([Part.kerb, [half, 0], [edge, 0]]);
	side.push([Part.lip, [edge, 0], [edge + LIP, -0.07]]);
	return {
		bands: [
			...bandsOf(side, -1),
			...across
				.slice(1)
				.map((to, i): Band => ({ part: Part.pavement, from: across[i]!, to })),
			...bandsOf(side, 1),
		],
		line: Line.broken,
		lidded: false,
		paving,
	};
}

/**
 * How the ground must lie for a path: metres its verge is under the path's middle line, how much further
 * down it keeps under the path itself, and how far out from the middle it has come up again.
 */
export const bedOf = (shape: PathShape, side: number) =>
	shape.kind === "road"
		? { verge: 0.18, tuck: 0.45, out: edgeOf(shape, side) + 0.45 }
		: { verge: 0.05, tuck: 0.3, out: edgeOf(shape, side) + 0.35 };
