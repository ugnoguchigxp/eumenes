import { add, cross, dot, length, scale, unit, type V } from "../vector";

/**
 * A rock as what it is: a block closed in by flat faces. Its corners are worked out from the planes
 * themselves, so a rock of N faces has 2N − 4 corners at the most, no point is spent inside a face,
 * however large, and every edge is a clean line.
 */

/** The half space where `way` · p is at most `most`; `way` is a unit vector, out of the rock. */
export type Plane = { way: V; most: number };
/** Corners in the order they go round, seen from outside, each with the plane past the edge that starts there. */
type Ring = { at: V; by: number }[];
/** `faces` are corners by number, each going round as a ring does. */
export type Facets = { points: V[]; faces: number[][] };

/** Wider than any rock: what each face is cut out of. */
const SHEET = 8;
/** Corners nearer to one another than this are one. */
const SAME = 1e-5;

export function plane(way: V, most: number): Plane {
	const k = 1 / length(way);
	return { way: scale(way, k), most: most * k };
}
/** How deep a point lies inside a rock; negative (how far is not told) outside. */
export function depthIn(planes: readonly Plane[], p: V) {
	let least = Infinity;
	for (const { way, most } of planes) {
		const deep = most - way[0] * p[0] - way[1] * p[1] - way[2] * p[2];
		if (deep < least) least = deep;
		if (least < 0) break;
	}
	return least;
}

/** The lowest and highest of a rock over (x, z); none where it does not reach. */
export function spanAt(
	planes: readonly Plane[],
	x: number,
	z: number,
): readonly [low: number, high: number] | undefined {
	let low = -Infinity;
	let high = Infinity;
	for (const { way, most } of planes) {
		const rest = most - way[0] * x - way[2] * z;
		if (way[1] > 1e-6) {
			if (rest / way[1] < high) high = rest / way[1];
		} else if (way[1] < -1e-6) {
			if (rest / way[1] > low) low = rest / way[1];
		} else if (rest < 0) return undefined;
		if (low >= high) return undefined;
	}
	return [low, high];
}

/** The planes of a rock made `by` times as large along each axis. */
export const stretched = (planes: readonly Plane[], by: V) =>
	planes.map(({ way, most }) =>
		plane([way[0] / by[0], way[1] / by[1], way[2] / by[2]], most),
	);
/** The planes of a rock turned so that its own axes lie along `axes`, and moved to `at`. */
export const moved = (
	planes: readonly Plane[],
	axes: readonly [V, V, V],
	at: V,
): Plane[] =>
	planes.map(({ way, most }) => {
		const turned = add(
			add(scale(axes[0], way[0]), axes[1], way[1]),
			axes[2],
			way[2],
		);
		return { way: turned, most: most + dot(turned, at) };
	});

/** The part of a ring on the inner side of plane number `k`. */
function kept(ring: Ring, { way, most }: Plane, k: number): Ring {
	const out: Ring = [];
	for (let i = 0; i < ring.length; i++) {
		const a = ring[i]!;
		const b = ring[(i + 1) % ring.length]!;
		const da = most - dot(way, a.at);
		const db = most - dot(way, b.at);
		if (da >= 0) out.push(a);
		if (da >= 0 === db >= 0) continue;
		const t = da / (da - db);
		out.push({
			at: add(scale(a.at, 1 - t), b.at, t),
			by: da >= 0 ? k : a.by,
		});
	}
	return out;
}

/** The face each plane of a rock leaves on it, in the planes' order; empty where it leaves none. */
export function facesOf(planes: readonly Plane[]): Ring[] {
	return planes.map(({ way, most }, own) => {
		const u = unit(cross(Math.abs(way[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0], way));
		const v = cross(way, u);
		const middle = scale(way, most);
		let ring: Ring = [
			[-1, -1],
			[1, -1],
			[1, 1],
			[-1, 1],
		].map(([a, b]) => ({
			at: add(add(middle, u, a! * SHEET), v, b! * SHEET),
			by: -1,
		}));
		for (let k = 0; k < planes.length && ring.length; k++)
			if (k !== own) ring = kept(ring, planes[k]!, k);
		return ring.length > 2 ? ring : [];
	});
}

/** Edges flatter than this (the cosine between their faces) are left as they are. */
const FLAT = 0.93;

/** The planes of a rock with its edges worn off, a strip `wide` along each. */
export function worn(planes: readonly Plane[], wide: number): Plane[] {
	if (!wide) return [...planes];
	const out = [...planes];
	facesOf(planes).forEach((ring, i) => {
		for (const { at, by } of ring) {
			if (by <= i) continue;
			const [a, b] = [planes[i]!.way, planes[by]!.way];
			const facing = dot(a, b);
			if (facing > FLAT) continue;
			const way = unit(add(a, b));
			// A strip this wide lies this far in from the edge: half its width by the edge's slope.
			const slope = Math.sqrt((1 - facing) / (1 + facing));
			out.push({ way, most: dot(way, at) - (wide / 2) * slope });
		}
	});
	return out;
}

/**
 * Faces joined where they share a corner, every edge shorter than `least` drawn together to one
 * point: slivers go, and the corners they cost. A corner that is `held` stays where it is.
 */
export function joined(
	rings: readonly (readonly V[])[],
	least: number,
	held: (p: V) => boolean = () => false,
): Facets {
	const points: V[] = [];
	const apart = (a: V, b: V) =>
		Math.sqrt((a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2);
	const numberOf = (p: V) => {
		const at = points.findIndex((q) => apart(p, q) < SAME);
		return at < 0 ? points.push(p) - 1 : at;
	};
	let faces = rings.map((ring) => once(ring.map(numberOf)));
	for (;;) {
		let shortest = least;
		let edge: readonly [number, number] | undefined;
		for (const face of faces)
			for (let i = 0; i < face.length; i++) {
				const [a, b] = [face[i]!, face[(i + 1) % face.length]!];
				const long = apart(points[a]!, points[b]!);
				if (long < shortest) [shortest, edge] = [long, [a, b]];
			}
		if (!edge) break;
		const [a, b] = edge;
		const [p, q] = [points[a]!, points[b]!];
		points[a] = held(p) === held(q) ? scale(add(p, q), 0.5) : held(p) ? p : q;
		faces = faces.map((face) => once(face.map((k) => (k === b ? a : k))));
	}
	return { points, faces: faces.filter((face) => face.length > 2) };
}
/** A ring of corners with no corner twice in a row. */
const once = (ring: number[]) =>
	ring.filter((k, i) => k !== ring[(i + 1) % ring.length]);

export const areaOf = (a: V, b: V, c: V) =>
	length(cross(add(b, a, -1), add(c, a, -1))) / 2;

/** The triangles of a face, all from the one corner that leaves the widest of them. */
export function trianglesOf(face: readonly number[], points: readonly V[]) {
	let best: [number, number, number][] = [];
	let widest = -1;
	for (let from = 0; from < face.length; from++) {
		const fan = Array.from(
			{ length: face.length - 2 },
			(_, k): [number, number, number] => [
				face[from]!,
				face[(from + k + 1) % face.length]!,
				face[(from + k + 2) % face.length]!,
			],
		);
		const least = Math.min(
			...fan.map(([a, b, c]) => areaOf(points[a]!, points[b]!, points[c]!)),
		);
		if (least > widest) [widest, best] = [least, fan];
	}
	return best;
}
