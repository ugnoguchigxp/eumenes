import { Plane, Vector3, type Matrix4 } from "three";

/**
 * A stone as what it is: a block closed in by flat faces. Its corners are worked out from the
 * planes themselves, so a stone of N faces has 2N − 4 corners at the most and no point is spent
 * inside a face, however large.
 */

/** Corners in the order they go round, seen from outside. */
type Polygon = Vector3[];
/** `faces` are corners by number, each going round as a polygon does. */
export type Facets = { points: Vector3[]; faces: number[][] };

/** Wider than any stone: what each face is cut out of. */
const SHEET = 8;
/** Corners nearer to one another than this are one. */
const SAME = 1e-5;

/** How far the sides of a block lean from square and stand in from it, and the least and most of a corner that breaks off. */
const LEAN = 0.62;
const SHORT = 0.24;
const BITE = [0.12, 0.42] as const;

/**
 * The planes of one stone about the origin, some 1 to either side: rock parts along three
 * directions nearly square to one another, and then loses corners and edges. `chips` is how many;
 * with `upper` only those over the middle, where the rest is under the sand.
 */
export function cutStone(
	next: () => number,
	chips: number,
	upper: boolean,
): Plane[] {
	const planes: Plane[] = [];
	const leaning = () => (next() * 2 - 1) * LEAN;
	const off = () => 1 - next() * SHORT;
	for (const side of [1, -1])
		planes.push(
			plane(side, leaning(), leaning(), off()),
			plane(leaning() * 0.7, side, leaning() * 0.7, off()),
			plane(leaning(), leaning(), side, off()),
		);
	// Turned on a golden angle, so that the breaks go all round it.
	const from = next() * Math.PI * 2;
	for (let k = 0; k < chips; k++) {
		const angle = from + k * 2.4 + next() * 0.6;
		const high = upper ? 0.15 + 0.95 * next() : next() * 1.9 - 0.8;
		const [x, y, z] = [Math.cos(angle), high, Math.sin(angle)];
		const corner = Math.abs(x) + Math.abs(y) + Math.abs(z);
		planes.push(
			plane(x, y, z, corner * (1 - BITE[0] - (BITE[1] - BITE[0]) * next())),
		);
	}
	return planes;
}

/** The half space where x·a + y·b + z·c is at most `most`. */
const plane = (a: number, b: number, c: number, most: number) =>
	new Plane(new Vector3(-a, -b, -c), most).normalize();

export const moved = (planes: readonly Plane[], by: Matrix4) =>
	planes.map((each) => each.clone().applyMatrix4(by));

/** How deep a point lies inside a stone; negative (how far is not told) outside. */
export function depthIn(planes: readonly Plane[], p: Vector3) {
	let least = Infinity;
	for (const each of planes) {
		least = Math.min(least, each.distanceToPoint(p));
		if (least < 0) break;
	}
	return least;
}

/** Whether a line from `p` along `way` goes through the stone. */
export function blocks(planes: readonly Plane[], p: Vector3, way: Vector3) {
	let enter = 0;
	let leave = Infinity;
	for (const each of planes) {
		const off = each.distanceToPoint(p);
		const turn = each.normal.dot(way);
		if (turn > 0) enter = Math.max(enter, -off / turn);
		else if (turn < 0) leave = Math.min(leave, -off / turn);
		else if (off < 0) return false;
		if (leave - enter < 1e-4) return false;
	}
	return true;
}

/** The lowest and highest of a stone over (x, z); none where it does not reach. */
export function spanAt(
	planes: readonly Plane[],
	x: number,
	z: number,
): readonly [low: number, high: number] | undefined {
	let low = -Infinity;
	let high = Infinity;
	for (const { normal: n, constant } of planes) {
		const rest = n.x * x + n.z * z + constant;
		if (n.y > 1e-6) low = Math.max(low, -rest / n.y);
		else if (n.y < -1e-6) high = Math.min(high, -rest / n.y);
		else if (rest < 0) return undefined;
	}
	return low < high ? [low, high] : undefined;
}

/** The part of a polygon on the inner side of a plane. */
function kept(polygon: Polygon, by: Plane): Polygon {
	const out: Polygon = [];
	for (let i = 0; i < polygon.length; i++) {
		const a = polygon[i]!;
		const b = polygon[(i + 1) % polygon.length]!;
		const [da, db] = [by.distanceToPoint(a), by.distanceToPoint(b)];
		if (da >= 0) out.push(a);
		if (da >= 0 !== db >= 0) out.push(a.clone().lerp(b, da / (da - db)));
	}
	return out;
}

/** The face each plane of a stone leaves on it, in the planes' order; empty where it leaves none. */
export function facesOf(planes: readonly Plane[]): Polygon[] {
	return planes.map((own) => {
		const out = own.normal.clone().negate();
		const side = new Vector3(0, 1, 0);
		if (Math.abs(out.y) > 0.9) side.set(1, 0, 0);
		const u = side.cross(out).normalize();
		const v = out.clone().cross(u);
		const middle = own.normal.clone().multiplyScalar(-own.constant);
		let polygon: Polygon = [
			[-1, -1],
			[1, -1],
			[1, 1],
			[-1, 1],
		].map(([a, b]) =>
			middle
				.clone()
				.addScaledVector(u, a! * SHEET)
				.addScaledVector(v, b! * SHEET),
		);
		for (const other of planes)
			if (other !== own && polygon.length) polygon = kept(polygon, other);
		return polygon.length > 2 ? polygon : [];
	});
}

/**
 * Faces joined where they share a corner, every edge shorter than `least` drawn together to one
 * point: slivers go, and the corners they cost.
 */
export function joined(polygons: readonly Polygon[], least: number): Facets {
	const points: Vector3[] = [];
	const numberOf = (p: Vector3) => {
		const at = points.findIndex((q) => q.distanceToSquared(p) < SAME * SAME);
		return at < 0 ? points.push(p.clone()) - 1 : at;
	};
	let faces = polygons.map((polygon) => once(polygon.map(numberOf)));
	for (;;) {
		let shortest = least;
		let edge: readonly [number, number] | undefined;
		for (const face of faces)
			for (let i = 0; i < face.length; i++) {
				const [a, b] = [face[i]!, face[(i + 1) % face.length]!];
				const long = points[a]!.distanceTo(points[b]!);
				if (long < shortest) [shortest, edge] = [long, [a, b]];
			}
		if (!edge) break;
		const [a, b] = edge;
		points[a]!.lerp(points[b]!, 0.5);
		faces = faces.map((face) => once(face.map((k) => (k === b ? a : k))));
	}
	return { points, faces: faces.filter((face) => face.length > 2) };
}

/** A ring of corners with no corner twice in a row. */
const once = (ring: number[]) =>
	ring.filter((k, i) => k !== ring[(i + 1) % ring.length]);

/** The triangles of a face, all from the one corner that leaves the widest of them. */
export function trianglesOf(
	face: readonly number[],
	points: readonly Vector3[],
): [number, number, number][] {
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
		const least = Math.min(...fan.map((t) => areaOf(t, points)));
		if (least > widest) [widest, best] = [least, fan];
	}
	return best;
}

function areaOf(
	[a, b, c]: readonly [number, number, number],
	points: readonly Vector3[],
) {
	const from = points[a]!;
	return points[b]!.clone()
		.sub(from)
		.cross(points[c]!.clone().sub(from))
		.length();
}
