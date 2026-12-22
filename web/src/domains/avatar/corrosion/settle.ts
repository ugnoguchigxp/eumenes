import { createRandom } from "../backdrop-gl";
import { add, cross, dot, length, sub, unit, type V } from "../vector";
import { colonyAt } from "./colony";
import type { CorrosionFeatures, CorrosionValues } from "./kinds";

/** A barnacle too large to be only drawn on: where it sits, and how it differs from the next. */
export type Shell = {
	at: V;
	normal: V;
	/** Metres across. */
	wide: number;
	yaw: number;
	/** Two numbers of its own, 0 to 1. */
	own: readonly [number, number];
};

/** How many tries a shell more than is wanted, at the most. */
const TRIES = 16;
/** Shells may crowd until their middles are this share of their two radii apart. */
const CROWD = 0.72;

/**
 * Sets the largest barnacles on a thing, in the colonies the shader draws the small ones in.
 * `corners`: its triangles, nine numbers each, in metres of its own frame; `up`: the world's way up
 * there; `heightAt`: metres up in the world of a place on it. The same `seed` gives the same shells.
 */
export function settle(options: {
	corners: ArrayLike<number>;
	up: V;
	heightAt: (at: V) => number;
	features: CorrosionFeatures;
	values: CorrosionValues;
	most: number;
	seed: number;
}): Shell[] {
	const { corners, up, heightAt, features, values, most, seed } = options;
	if (!features.barnacles || values.barnacleAmount <= 0) return [];
	const random = createRandom(seed);
	const faces: { from: V; one: V; two: V; normal: V }[] = [];
	/** The area of the faces up to each. */
	const upTo: number[] = [];
	let whole = 0;
	const corner = (i: number): V => [
		corners[i]!,
		corners[i + 1]!,
		corners[i + 2]!,
	];
	for (let i = 0; i + 8 < corners.length; i += 9) {
		const from = corner(i);
		const one = sub(corner(i + 3), from);
		const two = sub(corner(i + 6), from);
		const across = cross(one, two);
		const area = length(across) / 2;
		if (area <= 0) continue;
		faces.push({ from, one, two, normal: unit(across) });
		upTo.push((whole += area));
	}
	const size = values.barnacleScale * values.globalScale;
	const tries = Math.min(most * TRIES, Math.ceil(whole / (size * size)));
	const near = new Map<string, Shell[]>();
	/** No two shells that touch lie more than one of these apart. */
	const cell = size * 2.4;
	const cellOf = (at: V) =>
		[
			Math.floor(at[0] / cell),
			Math.floor(at[1] / cell),
			Math.floor(at[2] / cell),
		] as const;
	const free = (at: V, wide: number) => {
		const [x, y, z] = cellOf(at);
		for (let k = 0; k < 27; k++) {
			const key = `${x + (k % 3) - 1},${y + (Math.floor(k / 3) % 3) - 1},${z + Math.floor(k / 9) - 1}`;
			for (const other of near.get(key) ?? [])
				if (length(sub(other.at, at)) < (CROWD * (other.wide + wide)) / 2)
					return false;
		}
		return true;
	};
	const shells: Shell[] = [];
	for (let k = 0; k < tries && shells.length < most; k++) {
		const face = faces[after(upTo, random() * whole)]!;
		let [u, v] = [random(), random()];
		if (u + v > 1) [u, v] = [1 - u, 1 - v];
		const at = add(add(face.from, face.one, u), face.two, v);
		const [first, second, yaw, chance] = [
			random(),
			random(),
			random(),
			random(),
		];
		const upward = dot(face.normal, up);
		if (chance >= colonyAt(at, heightAt(at), upward, features, values) ** 2)
			continue;
		const wide = size * (0.7 + 1.5 * first ** 4);
		if (!free(at, wide)) continue;
		const shell: Shell = {
			at,
			normal: face.normal,
			wide,
			yaw: yaw * 2 * Math.PI,
			own: [first, second],
		};
		shells.push(shell);
		const key = cellOf(at).join();
		near.set(key, [...(near.get(key) ?? []), shell]);
	}
	return shells;
}
/** The first of the rising numbers that is more than `value`. */
function after(rising: readonly number[], value: number) {
	let [low, high] = [0, rising.length - 1];
	while (low < high) {
		const middle = (low + high) >> 1;
		if (rising[middle]! > value) high = middle;
		else low = middle + 1;
	}
	return low;
}

/** Corners round a shell: six plates of three, a seam after each. */
const ROUND = 24;
/** Its rings from the scum about its foot to its mouth: how wide and how high. The lip is there twice, for its edge. */
const RINGS = [
	[0.57, -0.035],
	[0.52, 0.012],
	[0.45, 0.05],
	[0.36, 0.17],
	[0.27, 0.31],
	[0.22, 0.37],
	[0.178, 0.38],
	[0.178, 0.38],
	[0.14, 0.28],
] as const;
/** Between this ring and the next nothing is drawn: they are the lip's two copies. */
const LIP = 6;

/**
 * One barnacle, a metre across, its edge a little under y = 0: 270 triangles, wound to be seen from
 * outside. What is finer than that is drawn on it (./shell-glsl.ts).
 */
export function shellShape() {
	const points: V[] = [];
	RINGS.forEach(([wide, high], ring) => {
		for (let k = 0; k < ROUND; k++) {
			const angle = (k / ROUND) * 2 * Math.PI;
			const seam = k % 3 === 0 && ring > 1 && ring < LIP;
			const r = wide * (seam ? 0.92 : 1.02);
			points.push([
				Math.cos(angle) * r,
				// The plates' tips stand up round the mouth.
				high * (k % 3 === 0 && high > 0.3 ? 0.9 : 1),
				Math.sin(angle) * r,
			]);
		}
	});
	const triangles: [number, number, number][] = [];
	for (let ring = 0; ring < RINGS.length - 1; ring++) {
		if (ring === LIP) continue;
		for (let k = 0; k < ROUND; k++) {
			const [a, b] = [ring * ROUND + k, ring * ROUND + ((k + 1) % ROUND)];
			const [c, d] = [a + ROUND, b + ROUND];
			triangles.push([a, c, b], [b, c, d]);
		}
	}
	const last = (RINGS.length - 1) * ROUND;
	points.push([0, 0.32, 0]);
	for (let k = 0; k < ROUND; k++)
		triangles.push([last + k, points.length - 1, last + ((k + 1) % ROUND)]);
	return { points, triangles };
}
