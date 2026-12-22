import { add, cross, length, scale, unit, type V } from "../vector";
import { axesOf } from "./block";
import type { RockName } from "./kinds";
import { rockShape, type RockShape } from "./shape";

/** One rock, or heap, where it lies. */
export type Rock = {
	kind: RockName;
	/** Which of the kind's shapes (see `singles` and `heaps`). */
	shape: number;
	/** Where the middle of its foot is, in metres. */
	at: V;
	/** Metres across, and how many times as high as its shape is. */
	width: number;
	tall: number;
	/** The way it stands, and how far it is turned about that. */
	up: V;
	yaw: number;
	/** How light it is, about 1; and a whole number that its marks are drawn from. */
	shade: number;
	seed: number;
};
export type Placed = { shape: RockShape; points: V[]; normals: V[] };
export type Spot = { at: V; normal: V };

const kept = new WeakMap<Rock, Placed>();
/** The corners of a rock where it lies, just as it is drawn. */
export function placed(rock: Rock): Placed {
	let own = kept.get(rock);
	if (!own) kept.set(rock, (own = place(rock)));
	return own;
}
function place({
	kind,
	shape: number,
	at,
	width,
	tall,
	up,
	yaw,
}: Rock): Placed {
	const shape = rockShape(kind, number);
	const [x, y, z] = axesOf(up, yaw);
	const turned = ([a, b, c]: V) => add(add(scale(x, a), y, b), z, c);
	return {
		shape,
		points: shape.points.map((p) =>
			add(at, turned([p[0], p[1] * tall, p[2]]), width),
		),
		normals: shape.normals.map((n) => unit(turned([n[0], n[1] / tall, n[2]]))),
	};
}

/** The highest place on the rocks over (x, z), in metres; null where none lies. */
export function topAt(
	rocks: Rock | readonly Rock[],
	x: number,
	z: number,
): { y: number; normal: V } | null {
	let top: { y: number; normal: V } | null = null;
	for (const rock of "kind" in rocks ? [rocks] : rocks) {
		// No shape is much deeper than it is wide.
		if (Math.hypot(x - rock.at[0], z - rock.at[2]) > rock.width * 1.2) continue;
		const { shape, points } = placed(rock);
		for (const [a, b, c] of shape.triangles) {
			const [p, q, r] = [points[a]!, points[b]!, points[c]!];
			const [bx, bz, cx, cz] = [
				q[0] - p[0],
				q[2] - p[2],
				r[0] - p[0],
				r[2] - p[2],
			];
			const area = bx * cz - bz * cx;
			// Seen from above its corners go round the other way: x and z are left-handed there.
			if (area >= 0) continue;
			const u = ((x - p[0]) * cz - (z - p[2]) * cx) / area;
			const v = (bx * (z - p[2]) - bz * (x - p[0])) / area;
			if (u < 0 || v < 0 || u + v > 1) continue;
			const y = p[1] + u * (q[1] - p[1]) + v * (r[1] - p[1]);
			if (!top || y > top.y) top = { y, normal: faceOf(p, q, r) };
		}
	}
	return top;
}
const faceOf = (a: V, b: V, c: V) => unit(cross(add(b, a, -1), add(c, a, -1)));

/** Faces that look up less than this bear nothing. */
const BEARING = 0.25;

/** Metres: a place this little under the top is on it. */
const ON_TOP = 1e-4;
/**
 * Places for things to grow, spread evenly over what faces up of a rock, with none of it above
 * them, and stands out of the ground, which is `ground` high at a place.
 */
export function pointsOn(
	rock: Rock,
	count: number,
	ground: (x: number, z: number) => number,
	random: () => number,
) {
	const { shape, points } = placed(rock);
	const faces = shape.triangles.flatMap(([a, b, c]) => {
		const corners = [points[a]!, points[b]!, points[c]!] as const;
		const across = cross(
			add(corners[1], corners[0], -1),
			add(corners[2], corners[0], -1),
		);
		const area = length(across);
		if (!area || across[1] / area < BEARING) return [];
		return [{ corners, normal: scale(across, 1 / area), area }];
	});
	const whole = faces.reduce((sum, { area }) => sum + area, 0);
	const spots: Spot[] = [];
	for (
		let tries = 0;
		faces.length && spots.length < count && tries < count * 8;
		tries++
	) {
		let left = random() * whole;
		const face = faces.find(({ area }) => (left -= area) <= 0) ?? faces[0]!;
		let [u, v] = [random(), random()];
		if (u + v > 1) [u, v] = [1 - u, 1 - v];
		const [p, q, r] = face.corners;
		const at = add(add(p, add(q, p, -1), u), add(r, p, -1), v);
		const [x, y, z] = at;
		if (y > ground(x, z) && topAt(rock, x, z)!.y - y < ON_TOP)
			spots.push({ at, normal: face.normal });
	}
	return spots;
}
