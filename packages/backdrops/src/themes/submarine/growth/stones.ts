import { BufferGeometry, Float32BufferAttribute, Plane, Vector3 } from "three";
import { random } from "../noise";
import { stoneShapeNames, type StoneShape } from "./kinds";
import {
	cutStone,
	depthIn,
	facesOf,
	joined,
	trianglesOf,
	type Facets,
} from "./stone-cut";
import { facesSeen, pileUp, type Stone } from "./stone-heap";

/**
 * The stones of the sea floor, made with as few corners as they can be: single boulders and
 * pebbles, and heaps of boulders that are one shape each. A corner is never doubled for the sake of
 * an edge: the parts' shader reads each face's own direction off the picture, and what a corner
 * carries is only the direction that rounds the edge, and how much light finds its way to it.
 */

/** The share of a stone's height that is under the sand: its unit shape stands on what lies below that. */
export const FOOT = 0.22;

/**
 * Each shape's height and depth for a width of 1, the number it is made from, and the boulders of a
 * heap. The numbers were chosen among a hundred: a single stone's for having no one face much larger
 * than the others, a heap's for lying low and broad.
 */
type Recipe = {
	proportions: readonly [height: number, depth: number];
	seed: number;
	many?: number;
};
const recipes: Record<StoneShape, Recipe> = {
	boulderA: { proportions: [0.62, 0.84], seed: 25 },
	boulderB: { proportions: [0.5, 0.72], seed: 85 },
	boulderC: { proportions: [0.72, 0.9], seed: 91 },
	boulderD: { proportions: [0.42, 0.8], seed: 56 },
	boulderE: { proportions: [0.66, 0.66], seed: 102 },
	boulderF: { proportions: [0.55, 0.95], seed: 47 },
	pebbleA: { proportions: [0.52, 0.8], seed: 43 },
	pebbleB: { proportions: [0.42, 0.7], seed: 30 },
	heapA: { proportions: [0.45, 1], seed: 4, many: 10 },
	heapB: { proportions: [0.39, 0.94], seed: 4, many: 8 },
	heapC: { proportions: [0.52, 0.87], seed: 12, many: 10 },
	heapD: { proportions: [0.54, 0.69], seed: 2, many: 9 },
	heapE: { proportions: [0.41, 0.89], seed: 1, many: 9 },
	heapF: { proportions: [0.53, 0.96], seed: 12, many: 8 },
};

export const stoneProportions = Object.fromEntries(
	stoneShapeNames.map((shape) => [shape, recipes[shape].proportions]),
) as Record<StoneShape, readonly [number, number]>;

/** Corners broken off a boulder and off a pebble, and the shortest edge each keeps (they are 2 across). */
const BOULDER = { chips: 6, least: 0.3 };
const PEBBLE = { chips: 3, least: 0.46 };
/** The shortest edge of any boulder in a heap, whose largest is 1 across: the smaller ones are the plainer. */
const HEAPED = 0.17;

type Form = {
	/** Corners in the unit box, and three of them to a triangle. */
	points: Vector3[];
	triangles: [number, number, number][];
	open: number[];
};

const forms: Partial<Record<StoneShape, Form>> = {};
function formOf(shape: StoneShape): Form {
	return (forms[shape] ??= make(shape));
}

function make(shape: StoneShape): Form {
	const { seed, many } = recipes[shape];
	const next = random(seed);
	const facets: Facets = { points: [], faces: [] };
	let stones: readonly Stone[] = [];
	if (many) {
		stones = pileUp(next, many);
		const high = Math.max(
			...stones.flatMap(({ planes }) =>
				facesOf(planes).flatMap((face) => face.map((p) => p.y)),
			),
		);
		facesSeen(stones, (high * FOOT) / (1 - FOOT)).forEach((faces) => {
			const one = joined(faces, HEAPED);
			const from = facets.points.length;
			facets.points.push(...one.points);
			facets.faces.push(...one.faces.map((face) => face.map((p) => p + from)));
		});
	} else {
		const { chips, least } = shape.startsWith("pebble") ? PEBBLE : BOULDER;
		// Cut off where the sand hides the rest, and left open there.
		const planes = [
			...cutStone(next, chips, true),
			new Plane(new Vector3(0, 1, 0), FOOT / (1 - FOOT)),
		];
		const faces = facesOf(planes);
		Object.assign(facets, joined(faces.slice(0, -1), least));
	}
	return finished(facets, stones);
}

/** The facets with only the corners in use, the light each has, all fitted to the unit box. */
function finished({ points, faces }: Facets, stones: readonly Stone[]): Form {
	const used = [...new Set(faces.flat())];
	const at = new Map(used.map((k, i) => [k, i]));
	const corners = used.map((k) => points[k]!);
	const triangles = faces.flatMap((face) =>
		trianglesOf(
			face.map((k) => at.get(k)!),
			corners,
		),
	);
	const outward = normalsOf(corners, triangles);
	const open = corners.map((p, i) => openness(p, outward[i]!, stones));
	const low = corners[0]!.clone();
	const high = corners[0]!.clone();
	for (const p of corners) {
		low.min(p);
		high.max(p);
	}
	const size = high.clone().sub(low);
	return {
		points: corners.map((p) =>
			p
				.clone()
				.sub(low)
				.divide(size)
				.sub(new Vector3(0.5, 0, 0.5)),
		),
		triangles,
		open,
	};
}

/** The direction out at each corner: that of the faces about it, the larger the more. */
function normalsOf(points: readonly Vector3[], triangles: Form["triangles"]) {
	const out = points.map(() => new Vector3());
	for (const [a, b, c] of triangles) {
		const from = points[a]!;
		const face = points[b]!.clone()
			.sub(from)
			.cross(points[c]!.clone().sub(from));
		for (const k of [a, b, c]) out[k]!.add(face);
	}
	return out.map((n) => n.normalize());
}

/** Ways looked along from a corner, how far, in steps, and how dark the closest crack is. */
const WAYS = 24;
const STEPS = [0.06, 0.14, 0.26, 0.42] as const;
const DARKEST = 0.3;

/** How much light comes to a corner past the other stones and the sand: 1 where it lies open. */
function openness(p: Vector3, out: Vector3, stones: readonly Stone[]) {
	const near = stones.filter(
		({ centre, size }) => centre.distanceTo(p) < size + STEPS.at(-1)!,
	);
	const way = new Vector3();
	const probe = new Vector3();
	let sum = 0;
	let whole = 0;
	for (let k = 0; k < WAYS; k++) {
		const y = 1 - (2 * (k + 0.5)) / WAYS;
		const r = Math.sqrt(1 - y * y);
		way.set(r * Math.cos(k * 2.4), y, r * Math.sin(k * 2.4));
		const facing = way.dot(out);
		if (facing <= 0) continue;
		whole += facing;
		const shut = STEPS.some((far) => {
			probe.copy(p).addScaledVector(way, far);
			return (
				(probe.y < 0 && way.y < 0) ||
				near.some(({ planes }) => depthIn(planes, probe) > 0.01)
			);
		});
		if (!shut) sum += facing;
	}
	return DARKEST + (1 - DARKEST) * (whole ? sum / whole : 0);
}

/** The drawn shapes: `aOpen` tells the parts' shader that it is a stone, and how open each corner lies. */
export const stoneGeometries = () =>
	Object.fromEntries(
		stoneShapeNames.map((shape) => {
			const { points, triangles, open } = formOf(shape);
			const geometry = new BufferGeometry();
			const flat = (list: readonly Vector3[]) =>
				new Float32BufferAttribute(
					list.flatMap((p) => p.toArray()),
					3,
				);
			geometry.setAttribute("position", flat(points));
			geometry.setAttribute("normal", flat(normalsOf(points, triangles)));
			geometry.setAttribute("aOpen", new Float32BufferAttribute(open, 1));
			geometry.setIndex(triangles.flat());
			return [shape, geometry];
		}),
	) as Record<StoneShape, BufferGeometry>;

/** How high the unit shape stands at a place on it, `x` and `z` from -0.5 to 0.5: read off what is drawn. */
export function stoneTop(shape: StoneShape, x: number, z: number) {
	const { points, triangles } = formOf(shape);
	let top = 0;
	for (const [a, b, c] of triangles) {
		const [p, q, r] = [points[a]!, points[b]!, points[c]!];
		const [bx, bz, cx, cz] = [q.x - p.x, q.z - p.z, r.x - p.x, r.z - p.z];
		const area = bx * cz - bz * cx;
		if (!area) continue;
		const u = ((x - p.x) * cz - (z - p.z) * cx) / area;
		const v = (bx * (z - p.z) - bz * (x - p.x)) / area;
		if (u < 0 || v < 0 || u + v > 1) continue;
		top = Math.max(top, p.y + u * (q.y - p.y) + v * (r.y - p.y));
	}
	return top;
}
