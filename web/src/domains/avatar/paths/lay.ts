import { mix, smooth } from "../vector";
import { pavings, type PathShape } from "./kinds";
import { bedOf, Line, type Section } from "./section";

/** One place on a path's middle line, in metres. */
export type PathPoint = {
	/** Metres along it. */
	s: number;
	x: number;
	y: number;
	z: number;
	/** Radians from +x towards +z. */
	heading: number;
};

/**
 * A path's patterns along it repeat every FOLD metres (a whole number of every period its shader
 * draws: lids, grates, dashes, joints, patches, rows of stones), so what is laid is given its distances
 * from a multiple of it and they stay small enough for the GPU's numbers to be exact.
 */
export const FOLD = 10920;

/** What ./three.ts makes a mesh of. */
export type LaidPath = {
	position: Float32Array;
	normal: Float32Array;
	/** Across (metres, right positive), along (metres from a multiple of FOLD), whether the centre line is whole, the paving's number. */
	road: Float32Array;
	/** The band (Part), whether the ditch is lidded, how far down the ditch, whether the centre line is yellow. */
	edge: Float32Array;
	index: Uint32Array;
};

/**
 * Lays a path along `points`, across at each as `sectionOf` has it: every section with the same bands,
 * so the same edges and the same width (./glsl.ts counts its pavings across by one shape).
 * Its places are counted from `origin` (x and z).
 */
export function layPath<P extends PathPoint>(
	points: readonly P[],
	sectionOf: (point: P) => Section,
	origin: readonly [number, number] = [0, 0],
): LaidPath {
	const position: number[] = [];
	const normal: number[] = [];
	const road: number[] = [];
	const edge: number[] = [];
	const index: number[] = [];
	const sections = points.map(sectionOf);
	const fold = Math.floor((points[0]?.s ?? 0) / FOLD) * FOLD;
	const bands = sections[0]?.bands.length ?? 0;
	if (sections.some((section) => section.bands.length !== bands))
		throw new Error(
			"A path cannot change its edges on the way: lay another from there",
		);
	for (let band = 0; band < bands; band++) {
		const first = position.length / 3;
		points.forEach((p, i) => {
			const { bands, line, lidded, paving } = sections[i]!;
			const { part, from, to } = bands[band]!;
			const right = [-Math.sin(p.heading), Math.cos(p.heading)] as const;
			// The band's face, square to it across the path: up, or towards the path or away.
			// Bands run left to right, walls up or down: (−rise, across) faces out of the solid.
			const du = to.u - from.u;
			const dl = to.lift - from.lift;
			const l = Math.hypot(du, dl) || 1;
			const nu = -dl / l;
			for (const c of [from, to]) {
				position.push(
					p.x + right[0] * c.u - origin[0],
					p.y + c.lift,
					p.z + right[1] * c.u - origin[1],
				);
				normal.push(right[0] * nu, du / l, right[1] * nu);
				road.push(
					c.u,
					p.s - fold,
					line === Line.broken ? 0 : 1,
					pavings[paving].id,
				);
				edge.push(part, lidded ? 1 : 0, c.depth, line === Line.yellow ? 1 : 0);
			}
		});
		for (let i = 0; i + 1 < points.length; i++) {
			const v = first + i * 2;
			index.push(v, v + 1, v + 2, v + 1, v + 3, v + 2);
		}
	}
	return {
		position: new Float32Array(position),
		normal: new Float32Array(normal),
		road: new Float32Array(road),
		edge: new Float32Array(edge),
		index: new Uint32Array(index),
	};
}

/**
 * The middle line of a path through `places` (x, y, z), in smooth bends, a point about every `apart`
 * metres. A bend tighter than the path is wide would fold its inner edge.
 */
export function pathThrough(
	places: readonly (readonly [number, number, number])[],
	apart = 1,
): PathPoint[] {
	const at = (i: number) =>
		places[Math.min(places.length - 1, Math.max(0, i))]!;
	/** Between place `i` and the next: a curve through both, bound for the ones either side. */
	const between = (i: number, t: number) => {
		const [a, b, c, d] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
		return [0, 1, 2].map(
			(k) =>
				b[k]! +
				0.5 *
					t *
					(c[k]! -
						a[k]! +
						t *
							(2 * a[k]! -
								5 * b[k]! +
								4 * c[k]! -
								d[k]! +
								t * (3 * (b[k]! - c[k]!) + d[k]! - a[k]!))),
		) as [number, number, number];
	};
	// Finely first, then evenly along its length.
	const fine: { s: number; at: [number, number, number] }[] = [];
	let s = 0;
	for (let i = 0; i + 1 < places.length; i++)
		for (let k = i ? 1 : 0; k <= 64; k++) {
			const here = between(i, k / 64);
			const last = fine.at(-1)?.at;
			if (last) s += Math.hypot(here[0] - last[0], here[2] - last[2]);
			fine.push({ s, at: here });
		}
	const count = Math.max(1, Math.round(s / apart));
	let k = 0;
	const even = Array.from({ length: count + 1 }, (_, i) => {
		const along = (s * i) / count;
		while (k + 2 < fine.length && fine[k + 1]!.s < along) k++;
		const [a, b] = [fine[k]!, fine[k + 1]!];
		const t = (along - a.s) / (b.s - a.s || 1);
		const [x, y, z] = [0, 1, 2].map((n) => mix(a.at[n]!, b.at[n]!, t));
		return { s: along, x: x!, y: y!, z: z! };
	});
	return even.map((p, i) => {
		const a = even[Math.max(0, i - 1)]!;
		const b = even[Math.min(count, i + 1)]!;
		return { ...p, heading: Math.atan2(b.z - a.z, b.x - a.x) };
	});
}

/** Metres from the bed's edge over which the ground goes back to its own height. */
const SHOULDER = 4;
/** Metres over which it comes up from under the path. */
const RISE = 0.35;

/** Where a place lies by a path: how far from its middle, on which side (1: its right), how far along, its height there, and metres past either end of it. */
export type Nearest = {
	away: number;
	side: 1 | -1;
	s: number;
	y: number;
	past: number;
};

/** The ground a path lies in. */
export function createBed(points: readonly PathPoint[], shape: PathShape) {
	function nearest(x: number, z: number): Nearest {
		let best = Number.POSITIVE_INFINITY;
		const found: Nearest = { away: best, side: 1, s: 0, y: 0, past: 0 };
		for (let i = 0; i + 1 < points.length; i++) {
			const a = points[i]!;
			const b = points[i + 1]!;
			const [ex, ez] = [b.x - a.x, b.z - a.z];
			const [dx, dz] = [x - a.x, z - a.z];
			const on = (dx * ex + dz * ez) / (ex * ex + ez * ez || 1);
			const t = Math.min(1, Math.max(0, on));
			const d2 = (dx - ex * t) ** 2 + (dz - ez * t) ** 2;
			if (d2 >= best) continue;
			best = d2;
			found.side = ex * dz - ez * dx >= 0 ? 1 : -1;
			found.s = mix(a.s, b.s, t);
			found.y = mix(a.y, b.y, t);
			const ends = on < 0 ? i === 0 : i + 2 === points.length;
			found.past = ends ? Math.abs(on - t) * Math.hypot(ex, ez) : 0;
		}
		found.away = Math.sqrt(best);
		return found;
	}
	return {
		nearest,
		/** The ground's height at (x, z) once the path lies there, from the height it had: clear of it underneath, level with it beside it. */
		ground(x: number, z: number, natural: number) {
			const { away, side, y, past } = nearest(x, z);
			const { verge, tuck, out } = bedOf(shape, side);
			// Past its ends the ground comes up as it does past its edges.
			const off = past > 0 ? Math.max(away, out - RISE + past) : away;
			const level =
				y - verge - tuck * Math.min(1, Math.max(0, (out - off) / RISE));
			return mix(level, natural, smooth(out + 0.4, out + 0.4 + SHOULDER, off));
		},
	};
}
