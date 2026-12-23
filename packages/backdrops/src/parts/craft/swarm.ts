import { CircleGeometry, TorusGeometry } from "three";
import type { Dice } from "./dice";
import { box, type Kit } from "./kit";
import { full, type Point } from "./parts";

/** The swarm is fitted so that its farthest corner is 1 away; nothing is nearer than this. */
export const SWARM_INNER = 0.83;

function direction(roll: Dice): Point {
	const z = roll.between(-1, 1);
	const a = roll() * full;
	const across = Math.sqrt(1 - z * z);
	return [across * Math.cos(a), across * Math.sin(a), z];
}

/** Two directions at right angles to each other and to `axis`. */
function plane(axis: Point): [Point, Point] {
	const [x, y, z] = axis;
	const helper: Point = Math.abs(y) < 0.9 ? [0, 1, 0] : [1, 0, 0];
	const u: Point = [
		helper[1] * z - helper[2] * y,
		helper[2] * x - helper[0] * z,
		helper[0] * y - helper[1] * x,
	];
	const length = Math.hypot(...u);
	const one: Point = [u[0] / length, u[1] / length, u[2] / length];
	const two: Point = [
		y * one[2] - z * one[1],
		z * one[0] - x * one[2],
		x * one[1] - y * one[0],
	];
	return [one, two];
}

const scaled = ([x, y, z]: Point, r: number): Point => [x * r, y * r, z * r];

/** A point on the circle of radius `r` through `u` and `v`, and the way along the circle there. */
function round(u: Point, v: Point, r: number, a: number): [Point, Point] {
	const c = Math.cos(a);
	const s = Math.sin(a);
	return [
		[
			r * (c * u[0] + s * v[0]),
			r * (c * u[1] + s * v[1]),
			r * (c * u[2] + s * v[2]),
		],
		[-s * u[0] + c * v[0], -s * u[1] + c * v[1], -s * u[2] + c * v[2]],
	];
}

/**
 * A Dyson swarm round the system's star: collectors facing the star, which stands in the empty
 * middle (the sky draws it). The collectors always keep an order, as the swarm is a made thing:
 * they follow orbits, edge to edge and turned along their way. Crossing orbits at many slants, an
 * armillary of orbits turned evenly about one axis with a few at right angles to them, or five to
 * eight narrow bands of panels in rows. Nothing comes nearer the middle than `SWARM_INNER` of the
 * outer radius.
 */
export function swarm(kit: Kit, roll: Dice) {
	const style = roll.pick(["orbits", "armillary", "bands"] as const);
	// Hexagons or oblong panels, all of one kind in one swarm.
	const hexagons = roll.chance(0.5);
	const size = roll.between(0.013, 0.022);
	const spacing = roll.between(1.05, 1.5);
	const lines = roll.chance(0.6);
	/** One orbit of collectors, with gaps between runs of them where the swarm is unfinished. */
	function orbit(axis: Point, r: number, phase: number) {
		const [u, v] = plane(axis);
		const count = Math.round((full * r) / (size * 2 * spacing));
		const run = roll.whole(6, 30);
		const gap = roll.chance(0.6) ? roll.whole(1, 4) : 0;
		for (let j = 0; j < count; j++) {
			if (gap && j % (run + gap) >= run) continue;
			const [at, along] = round(u, v, r, phase + (j / count) * full);
			if (hexagons)
				kit.add(new CircleGeometry(size, 6), "sail", { at, face: at, along });
			else
				kit.add(box(size * 1.8, size * 1.1, 0.004), "sail", {
					at,
					face: at,
					along,
				});
		}
		// The orbit itself, as a thread of cable the collectors hang on.
		if (lines)
			kit.add(new TorusGeometry(r, 0.0012, 4, 128), "dark", { face: axis });
	}
	if (style === "orbits") {
		const orbits = roll.whole(12, 20);
		for (let k = 0; k < orbits; k++)
			orbit(direction(roll), roll.between(0.88, 0.98), roll() * full);
	} else if (style === "armillary") {
		// Orbits turned evenly about one axis, like the lines of longitude, and a few round it.
		const pole = direction(roll);
		const [u, v] = plane(pole);
		const rings = roll.whole(7, 13);
		const r = roll.between(0.9, 0.97);
		for (let k = 0; k < rings; k++) {
			const a = (k / rings) * Math.PI;
			const axis: Point = [
				Math.cos(a) * u[0] + Math.sin(a) * v[0],
				Math.cos(a) * u[1] + Math.sin(a) * v[1],
				Math.cos(a) * u[2] + Math.sin(a) * v[2],
			];
			orbit(axis, r, roll() * full);
		}
		const around = roll.whole(1, 4);
		for (let k = 0; k < around; k++)
			orbit(pole, r * 0.97 - k * 0.02, roll() * full);
	} else {
		const bands = roll.whole(5, 8);
		for (let b = 0; b < bands; b++) {
			const axis = direction(roll);
			const [u, v] = plane(axis);
			const rows = roll.whole(1, 2);
			const per = roll.whole(90, 140);
			const r = roll.between(0.86, 0.96);
			const tall = roll.between(0.018, 0.032);
			for (let row = 0; row < rows; row++) {
				const lift = (row - (rows - 1) / 2) * tall * 1.15;
				const shift = (row % 2) * 0.5;
				const flat = Math.sqrt(r * r - lift * lift);
				for (let j = 0; j < per; j++) {
					const [middle, along] = round(u, v, flat, ((j + shift) / per) * full);
					const at: Point = [
						middle[0] + lift * axis[0],
						middle[1] + lift * axis[1],
						middle[2] + lift * axis[2],
					];
					kit.add(box(((full * flat) / per) * 0.88, tall, 0.004), "sail", {
						at,
						face: at,
						along,
					});
				}
			}
			kit.add(new TorusGeometry(r, 0.0025, 4, 128), "plate", { face: axis });
		}
	}
	// Relay stations on a few of the orbits' crossings: small and quiet.
	for (let k = 0; k < roll.whole(2, 5); k++) {
		const at = scaled(direction(roll), roll.between(0.9, 0.95));
		kit.add(new TorusGeometry(0.025, 0.005, 6, 16), "plate", { at, face: at });
		kit.add(box(0.01, 0.01, 0.01), "glow", { at });
	}
	return style;
}
