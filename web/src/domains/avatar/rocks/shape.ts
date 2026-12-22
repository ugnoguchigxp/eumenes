import { createRandom } from "../backdrop-gl";
import { add, cross, dot, unit, type V } from "../vector";
import { bedsOf, blockOf, proportionsOf } from "./block";
import {
	depthIn,
	facesOf,
	joined,
	stretched,
	trianglesOf,
	worn,
	type Plane,
} from "./cut";
import { rockKinds, type RockName } from "./kinds";
import { pileUp } from "./pile";

/**
 * The shapes of a kind of rock, worked out from a number and kept: a few single rocks, and a few
 * heaps that are one shape each. Every one is 1 wide, stands on y = 0 and goes on below it, open
 * underneath, where the ground hides it.
 */
export type RockShape = {
	points: V[];
	/** The way out at each corner: that of the faces about it, the larger the more. */
	normals: V[];
	/** How much light finds its way to each corner past the other rocks and the ground, 0 to 1. */
	open: number[];
	/** Corners by number, going round as seen from outside. */
	triangles: [number, number, number][];
	/** The corners that are in the ground, and have to stay there wherever it is laid. */
	foot: number[];
	high: number;
	deep: number;
	/** Whether its edges are worn round: its corners' own directions then tell all of its light. */
	round: boolean;
};
export const singles = [0, 1, 2, 3] as const;
export const heaps = [4, 5, 6] as const;

/** Of a rock's height: how much more of it there is in the ground. */
const FOOT = 0.28;
/** The shortest edge kept, for a rock 2 across: of a sharp one, of a bed, and of a worn one for the width of its edges. */
const SHORTEST = 0.24;
const OF_BED = 0.05;
const OF_WORN = 0.6;
/** Rocks in a heap, the least and the most. */
const HEAPED = [7, 10] as const;

/** One closed rock, or a bed of one: the shortest edge it keeps, and how wide those worn off it are. */
type Body = { planes: readonly Plane[]; least: number; wear: number };

const made = new Map<string, RockShape>();
export function rockShape(name: RockName, number: number): RockShape {
	const key = `${name} ${number}`;
	let shape = made.get(key);
	if (!shape) made.set(key, (shape = make(name, number)));
	return shape;
}

function make(name: RockName, number: number): RockShape {
	const kind = rockKinds[name];
	const next = createRandom(
		(Object.keys(rockKinds).indexOf(name) + 1) * 7919 + number * 104729,
	);
	// The first numbers of neighbouring seeds are much alike.
	for (let i = 0; i < 4; i++) next();
	if (number >= singles.length) {
		const [few, most] = HEAPED;
		const many = few + Math.floor(next() * (most - few + 1));
		// Sharp whatever the kind: worn edges would cost a heap three times its corners.
		return finished(
			pileUp(kind, next, many).map(({ planes, size }) => ({
				planes,
				least: (SHORTEST * size) / 2,
				wear: 0,
			})),
			0,
		);
	}
	const block = blockOf(kind, next, true);
	// Its middle is at 0: as much of it is seen as makes it as high as its kind is.
	const ground = -highest(block) * (1 - 2 * FOOT);
	const [west, low, north, east, high, south] = boundsOf(
		cornersOf([...block, floorAt(ground)]),
	);
	const wide = (east - west) / 2;
	const [tall, deep] = proportionsOf(kind, next);
	const fitted = stretched(block, [
		1 / wide,
		(2 * tall) / (high - low),
		(2 * deep) / (south - north),
	]);
	const at = (ground * 2 * tall) / (high - low);
	const least = kind.worn ? kind.worn * OF_WORN : kind.beds ? OF_BED : SHORTEST;
	return finished(
		bedsOf(kind, [...fitted, floorAt(at - 2 * tall * FOOT)], at, next).map(
			(planes) => ({ planes, least, wear: kind.worn }),
		),
		at,
	);
}

/** The ground as a rock's lowest face. */
const floorAt = (y: number): Plane => ({ way: [0, -1, 0], most: -y });
const cornersOf = (planes: readonly Plane[]) =>
	facesOf(planes).flatMap((ring) => ring.map(({ at }) => at));
const highest = (planes: readonly Plane[]) =>
	Math.max(...cornersOf(planes).map(([, y]) => y));
/** The least and then the most of x, y and z. */
function boundsOf(points: readonly V[]) {
	const along = (axis: 0 | 1 | 2) => points.map((p) => p[axis]);
	const axes = [along(0), along(1), along(2)];
	return [
		...axes.map((all) => Math.min(...all)),
		...axes.map((all) => Math.max(...all)),
	] as [number, number, number, number, number, number];
}

/** The rocks as one shape: only the faces that can be seen, the light at each corner, 1 across. */
function finished(bodies: readonly Body[], ground: number): RockShape {
	const top = Math.max(...bodies.map(({ planes }) => highest(planes)));
	const bottom = ground - (top - ground) * FOOT;
	const inGround = ([, y]: V) => Math.abs(y - bottom) < 1e-6;
	const points: V[] = [];
	const normals: V[] = [];
	const open: number[] = [];
	const triangles: RockShape["triangles"] = [];
	for (const body of bodies) {
		const others = bodies.filter((other) => other !== body);
		const rings = facesOf([...worn(body.planes, body.wear), floorAt(bottom)])
			.map((ring) => ring.map(({ at }) => at))
			.filter(
				(ring) =>
					ring.length > 2 &&
					// The ground hides what lies on its floor.
					!ring.every(inGround) &&
					// Whole inside another rock: that one is convex, so the face's corners tell.
					!others.some(({ planes }) =>
						ring.every((p) => depthIn(planes, p) > 0),
					),
			);
		const { points: own, faces } = joined(rings, body.least, inGround);
		const from = points.length;
		const flat = faces.flatMap((face) => trianglesOf(face, own));
		const outward = normalsOf(own, flat);
		const used = [...new Set(flat.flat())];
		const at = new Map(used.map((k, i) => [k, from + i]));
		for (const k of used) {
			points.push(own[k]!);
			normals.push(outward[k]!);
			open.push(openness(own[k]!, outward[k]!, others, ground));
		}
		triangles.push(
			...flat.map(([a, b, c]): [number, number, number] => [
				at.get(a)!,
				at.get(b)!,
				at.get(c)!,
			]),
		);
	}
	const [west, , north, east, high, south] = boundsOf(points);
	const wide = east - west;
	return {
		points: points.map(([x, y, z]): V => [
			(x - (west + east) / 2) / wide,
			(y - ground) / wide,
			(z - (north + south) / 2) / wide,
		]),
		normals,
		open,
		triangles,
		foot: points.flatMap((p, i) => (p[1] < ground ? [i] : [])),
		high: (high - ground) / wide,
		deep: (south - north) / wide,
		round: bodies.some(({ wear }) => wear > 0),
	};
}

function normalsOf(points: readonly V[], triangles: RockShape["triangles"]) {
	const out: V[] = points.map(() => [0, 0, 0]);
	for (const [a, b, c] of triangles) {
		const from = points[a]!;
		const face = cross(add(points[b]!, from, -1), add(points[c]!, from, -1));
		for (const k of [a, b, c]) out[k] = add(out[k]!, face);
	}
	return out.map(unit);
}

/** Ways looked along from a corner, how far (heaps are some 2 across), and how dark the closest crack is. */
const WAYS = Array.from({ length: 24 }, (_, k): V => {
	const y = 1 - (2 * (k + 0.5)) / 24;
	const r = Math.sqrt(1 - y * y);
	return [r * Math.cos(k * 2.4), y, r * Math.sin(k * 2.4)];
});
const STEPS = [0.06, 0.14, 0.26, 0.42] as const;
const DARKEST = 0.3;

function openness(p: V, out: V, others: readonly Body[], ground: number) {
	let sum = 0;
	let whole = 0;
	for (const way of WAYS) {
		const facing = dot(way, out);
		if (facing <= 0) continue;
		whole += facing;
		const shut = STEPS.some((far) => {
			const probe = add(p, way, far);
			return (
				(probe[1] < ground && way[1] < 0) ||
				others.some(({ planes }) => depthIn(planes, probe) > 0.01)
			);
		});
		if (!shut) sum += facing;
	}
	return DARKEST + (1 - DARKEST) * (whole ? sum / whole : 0);
}
