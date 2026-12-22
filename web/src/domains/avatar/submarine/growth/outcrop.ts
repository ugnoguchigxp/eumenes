import { noise2, random } from "../noise";

/**
 * The outcrops of rock that corals grow on (`mound`, broad and low; `stack`, a tall head of rock),
 * as heights over a unit square: several boulders grown together, a shelf with a steep face on one
 * side, and clefts between. A mesh of rings out from the middle to a ragged outline, where it runs
 * down to nothing, is both what is drawn (./forms.ts) and what `outcropHeight` reads, so that
 * whatever is planted by it sits on the face that is seen. Each fills -0.5 to 0.5 across and 0 to 1
 * high; outside the outline it is 0, and whoever sets it down sinks it some 0.3 m into the sand.
 */

export type OutcropShape = "mound" | "stack";

export type OutcropMesh = {
	/** x, y, z of each point. */
	points: Float32Array;
	/** Three points each, wound so that they look up. */
	faces: Uint16Array;
	/** For each point, how much darker it lies in its cleft or at its foot, or paler on its crest. */
	shade: Float32Array;
};

/** One boulder of an outcrop: where, how far out, how high, and how flat its head is. */
type Lump = { x: number; z: number; r: number; h: number; flat: number };

const lumps: Record<OutcropShape, readonly Lump[]> = {
	mound: [
		{ x: -0.04, z: -0.02, r: 0.34, h: 0.92, flat: 3 },
		{ x: 0.2, z: -0.13, r: 0.23, h: 0.66, flat: 2.4 },
		{ x: -0.25, z: 0.12, r: 0.22, h: 0.6, flat: 2.6 },
		{ x: 0.03, z: 0.24, r: 0.21, h: 0.52, flat: 2 },
		{ x: -0.2, z: -0.24, r: 0.18, h: 0.44, flat: 2.2 },
		{ x: 0.3, z: 0.19, r: 0.15, h: 0.3, flat: 2 },
		{ x: -0.36, z: -0.05, r: 0.12, h: 0.24, flat: 2 },
	],
	stack: [
		{ x: -0.03, z: 0.02, r: 0.27, h: 1, flat: 2.6 },
		{ x: 0.17, z: 0.12, r: 0.24, h: 0.72, flat: 3 },
		{ x: -0.21, z: -0.13, r: 0.25, h: 0.56, flat: 3 },
		{ x: 0.16, z: -0.22, r: 0.22, h: 0.42, flat: 2.4 },
		{ x: -0.22, z: 0.21, r: 0.2, h: 0.32, flat: 2.4 },
		{ x: 0.32, z: -0.04, r: 0.16, h: 0.2, flat: 2 },
	],
};

/** Rings of points from the middle to the outline: the i-th has 6i points, so 6 × rings² faces. */
const rings: Record<OutcropShape, number> = { mound: 14, stack: 12 };

/** How thick a bed of the rock is, for a height of 1; and the steps a face is felt out in. */
const BED = 0.23;
const FELT = 48;

const smooth = (t: number) => {
	const c = Math.min(1, Math.max(0, t));
	return c * c * (3 - 2 * c);
};

/**
 * The rock's height at a place `share` of the way out to the outline, before it is scaled to 1,
 * and how far into a cleft it lies (0 to 1).
 */
function rough(
	shape: OutcropShape,
	x: number,
	z: number,
	share: number,
	seed: number,
) {
	let high = 0;
	for (const l of lumps[shape]) {
		// Each boulder's side bulges in and out.
		const d =
			(Math.hypot(x - l.x, z - l.z) / l.r) *
			(0.82 + 0.36 * noise2(x * 8 + l.x * 30, z * 8 + l.z * 30, seed + 1));
		if (d >= 1) continue;
		const h = l.h * (1 - d ** l.flat) ** 0.65;
		// Run together where they meet, with no knife of a crease.
		const over = Math.max(0, 0.08 - Math.abs(high - h)) / 0.08;
		high = Math.max(high, h) + over * over * 0.02;
	}
	// The shelf: on one side the rock runs out level and then drops away.
	const side = Math.cos(Math.atan2(z, x) - (shape === "mound" ? 2.5 : -0.6));
	if (side > 0.45 && share > 0.3 && share < 0.82) {
		const level = shape === "mound" ? 0.42 : 0.5;
		if (high < level) high += (level - high) * smooth((side - 0.45) / 0.2);
	}
	// Knobs and pits, and a few clefts where the boulders have split.
	const knob = noise2(x * 9 + 7, z * 9 + 3, seed + 2) - 0.5;
	const cleft = Math.abs(noise2(x * 5 + 2, z * 5 + 9, seed + 3) - 0.5);
	const split = smooth(1 - cleft / 0.09);
	let y = Math.max(0.05, high * (1 - 0.34 * split) + knob * 0.2 + 0.05);
	// Ledges: the rock lies in beds, which stand out as steps that wander a little.
	const level = y / BED + noise2(x * 3, z * 3, seed + 4);
	const run = level - Math.floor(level);
	y += (smooth(run * 2.5 - 0.7) - run) * BED * 0.75;
	// Its skirt runs down gently into the sand.
	return [y * smooth((1 - share) / 0.3), split] as const;
}

/**
 * The faces of a disc of rings, the middle point first and then ring i with `sectors` × i points,
 * wound so that they look up: `sectors` × `count`² of them.
 */
export function ringFaces(count: number, sectors: number) {
	const faces: number[] = [];
	const first = (i: number) => (i ? 1 + (sectors / 2) * i * (i - 1) : 0);
	const point = (i: number, k: number) =>
		i ? first(i) + (k % (sectors * i)) : 0;
	for (let i = 1; i <= count; i++)
		for (let sector = 0; sector < sectors; sector++)
			for (let k = 0; k < i; k++) {
				const [inner, outer] = [sector * (i - 1) + k, sector * i + k];
				faces.push(point(i, outer), point(i - 1, inner), point(i, outer + 1));
				if (k < i - 1)
					faces.push(
						point(i - 1, inner),
						point(i - 1, inner + 1),
						point(i, outer + 1),
					);
			}
	return faces;
}

/** Darker where a point lies below those about it or near the sand, paler where it stands above. */
function shadeOf(
	points: Float32Array,
	faces: Uint16Array,
	split: Float32Array,
) {
	const count = points.length / 3;
	const about = Array.from({ length: count }, () => new Set<number>());
	for (let f = 0; f < faces.length; f += 3)
		for (let k = 0; k < 3; k++) {
			about[faces[f + k]!]!.add(faces[f + ((k + 1) % 3)]!);
			about[faces[f + ((k + 1) % 3)]!]!.add(faces[f + k]!);
		}
	// What stands two points away too, so a cleft is dark across its width.
	return Float32Array.from({ length: count }, (_, i) => {
		const near = new Set<number>();
		for (const a of about[i]!) for (const b of about[a]!) near.add(b);
		let mean = 0;
		for (const n of near) mean += points[n * 3 + 1]!;
		const high = points[i * 3 + 1]!;
		const stands = high - mean / near.size;
		const hollow = Math.max(-0.45, Math.min(0.14, stands * 4));
		return hollow - 0.25 * split[i]! - 0.2 * (1 - smooth(high / 0.3));
	});
}

/**
 * Draws each point toward the middle of its neighbours, over the ground and in height: steep sides
 * break into flutes and slivers otherwise. The outline stays where it is, on the sand.
 */
function relax(points: Float32Array, faces: Uint16Array) {
	const sum = new Float32Array(points.length);
	const n = new Float32Array(points.length / 3);
	for (let f = 0; f < faces.length; f += 3)
		for (let k = 0; k < 3; k++)
			for (const [a, b] of [
				[faces[f + k]!, faces[f + ((k + 1) % 3)]!],
				[faces[f + ((k + 1) % 3)]!, faces[f + k]!],
			]) {
				for (let c = 0; c < 3; c++) sum[a! * 3 + c]! += points[b! * 3 + c]!;
				n[a!]! += 1;
			}
	for (let i = 0; i < n.length; i++) {
		if (!points[i * 3 + 1]) continue;
		for (let c = i * 3; c < i * 3 + 3; c++)
			points[c]! += (sum[c]! / n[i]! - points[c]!) * 0.3;
	}
}

/**
 * How far out (0 to 1) each ring stands the way `at` leads, the rings evenly spaced along the face
 * of the rock and not over the ground, so that its steep sides and ledges have corners too.
 */
function spaced(at: (share: number) => number, rim: number, count: number) {
	const along = [0];
	let last = at(0);
	for (let i = 1; i <= FELT; i++) {
		const y = at(i / FELT);
		along.push(along[i - 1]! + Math.hypot(rim / FELT, (y - last) * 0.45));
		last = y;
	}
	let j = 1;
	return Array.from({ length: count + 1 }, (_, i) => {
		const want = (i / count) * along[FELT]!;
		while (j < FELT && along[j]! < want) j++;
		const run = (want - along[j - 1]!) / (along[j]! - along[j - 1]!);
		return (j - 1 + run) / FELT;
	});
}

function build(shape: OutcropShape): OutcropMesh {
	const count = rings[shape];
	const seed = shape === "mound" ? 311 : 823;
	const next = random(seed);
	const points = new Float32Array((1 + 3 * count * (count + 1)) * 3);
	const split = new Float32Array(points.length / 3);
	let at = 0;
	for (let i = 0; i <= count; i++)
		for (let k = 0; k < Math.max(1, 6 * i); k++) {
			// A little out of step, so no rings show; the outline itself stays where it is.
			const inner = i > 0 && i < count;
			const angle =
				((k + (i ? (next() - 0.5) * 0.4 : 0)) / Math.max(1, 6 * i)) *
				Math.PI *
				2;
			const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
			const rim =
				0.5 * (0.74 + 0.3 * noise2(cos * 2.3 + 4, sin * 2.3 + 4, seed));
			const on = (share: number) =>
				rough(shape, cos * rim * share, sin * rim * share, share, seed);
			const stands = spaced((share) => on(share)[0], rim, count);
			const jitter = inner ? (next() - 0.5) * 0.3 : 0;
			const share =
				stands[i]! +
				(jitter *
					(stands[Math.min(count, i + 1)]! - stands[Math.max(0, i - 1)]!)) /
					2;
			const [y, cleft] = i < count ? on(share) : [0, 0];
			points.set([cos * rim * share, y, sin * rim * share], at);
			split[at / 3] = cleft;
			at += 3;
		}
	const faces = Uint16Array.from(ringFaces(count, 6));
	relax(points, faces);
	relax(points, faces);
	let top = 0;
	for (let k = 1; k < points.length; k += 3) top = Math.max(top, points[k]!);
	for (let k = 1; k < points.length; k += 3) points[k] = points[k]! / top;
	return { points, faces, shade: shadeOf(points, faces, split) };
}

/** Squares a side of the unit square, each listing the faces over it, so a height is soon found. */
const SQUARES = 24;
type Made = OutcropMesh & { over: number[][] };
const made: Partial<Record<OutcropShape, Made>> = {};

const square = (v: number) =>
	Math.min(SQUARES - 1, Math.max(0, Math.floor((v + 0.5) * SQUARES)));

/** The mesh of an outcrop, made once. */
export function outcropMesh(shape: OutcropShape): Made {
	const found = made[shape];
	if (found) return found;
	const mesh = build(shape);
	const over = Array.from({ length: SQUARES * SQUARES }, () => [] as number[]);
	for (let f = 0; f < mesh.faces.length; f += 3) {
		const corners = [0, 1, 2].map((k) => mesh.faces[f + k]! * 3);
		const xs = corners.map((c) => mesh.points[c]!);
		const zs = corners.map((c) => mesh.points[c + 2]!);
		for (let j = square(Math.min(...zs)); j <= square(Math.max(...zs)); j++)
			for (let i = square(Math.min(...xs)); i <= square(Math.max(...xs)); i++)
				over[j * SQUARES + i]!.push(f);
	}
	const built = { ...mesh, over };
	made[shape] = built;
	return built;
}

/**
 * The height of a unit outcrop of rock at a place on it, `x` and `z` from -0.5 to 0.5: the mesh it
 * is drawn with and whoever plants something on it both read this.
 */
export function outcropHeight(
	shape: OutcropShape,
	x: number,
	z: number,
): number {
	const { points: p, faces, over } = outcropMesh(shape);
	for (const f of over[square(z) * SQUARES + square(x)]!) {
		const a = faces[f]! * 3;
		const b = faces[f + 1]! * 3;
		const c = faces[f + 2]! * 3;
		const ax = p[a]!;
		const az = p[a + 2]!;
		const bx = p[b]! - ax;
		const bz = p[b + 2]! - az;
		const cx = p[c]! - ax;
		const cz = p[c + 2]! - az;
		const det = bx * cz - cx * bz;
		const u = ((x - ax) * cz - cx * (z - az)) / det;
		const v = (bx * (z - az) - (x - ax) * bz) / det;
		if (u < -1e-6 || v < -1e-6 || u + v > 1 + 1e-6) continue;
		const ay = p[a + 1]!;
		return ay + u * (p[b + 1]! - ay) + v * (p[c + 1]! - ay);
	}
	return 0;
}
