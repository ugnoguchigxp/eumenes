import { ExtrudeGeometry, Shape } from "three";
import type { Dice } from "./dice";
import { box, tube, type Kit } from "./kit";
import type { Finish } from "./palette";

export type Point = readonly [number, number, number];
export const full = Math.PI * 2;

/** A point turned about the Y axis: local +Z goes to (sin a, 0, cos a). */
export function aroundY(a: number, [x, y, z]: Point): Point {
	const c = Math.cos(a);
	const s = Math.sin(a);
	return [x * c + z * s, y, -x * s + z * c];
}

/** A point turned about the Z axis. */
export function aroundZ(a: number, [x, y, z]: Point): Point {
	const c = Math.cos(a);
	const s = Math.sin(a);
	return [x * c - y * s, x * s + y * c, z];
}

/** Windows per tile of the windows' picture, across and up (8 by 8). */
export const windowTile = 8;

/**
 * A rocket engine at the back of a craft: its housing, the bell opening backwards, and the light
 * inside it. `at` is the middle of the bell's mouth's plane, `radius` the mouth's.
 */
export function engine(
	kit: Kit,
	at: Point,
	radius: number,
	housing: Finish = "dark",
) {
	const [x, y, z] = at;
	kit.add(tube(radius * 1.05, radius * 0.9, radius * 1.1, 16), housing, {
		at: [x, y, z - radius * 0.9],
	});
	kit.add(tube(radius, radius * 0.62, radius * 0.9, 20, true), "dark", {
		at: [x, y, z - radius * 0.05],
	});
	kit.add(tube(radius * 0.82, radius * 0.82, radius * 0.04, 20), "glow", {
		at: [x, y, z + radius * 0.1],
	});
}

/** A flat outline (across, along) made thick: a wing, a fin, a blade. Its middle plane is y = 0. */
export function plate(
	outline: readonly (readonly [number, number])[],
	thick: number,
) {
	const shape = new Shape();
	shape.moveTo(outline[0]![0], outline[0]![1]);
	for (const [x, y] of outline.slice(1)) shape.lineTo(x, y);
	shape.closePath();
	return new ExtrudeGeometry(shape, {
		depth: thick,
		bevelEnabled: false,
	})
		.translate(0, 0, -thick / 2)
		.rotateX(Math.PI / 2);
}

/** Small boxes scattered over a face: machinery, hatches, vents. */
export function greebles(
	kit: Kit,
	roll: Dice,
	count: number,
	place: (u: number, v: number) => { at: Point; turn?: Point; up: Point },
	scale: number,
) {
	for (let i = 0; i < count; i++) {
		const { at, turn, up } = place(roll(), roll());
		const w = roll.between(0.3, 1) * scale;
		const d = roll.between(0.3, 1.4) * scale;
		const h = roll.between(0.15, 0.6) * scale;
		kit.add(box(w, h, d), roll.pick(["plate", "dark", "hull"] as const), {
			at: [
				at[0] + up[0] * h * 0.5,
				at[1] + up[1] * h * 0.5,
				at[2] + up[2] * h * 0.5,
			],
			turn,
		});
	}
}
