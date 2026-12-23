import { Matrix4 } from "three";
import { floorAt } from "../ground";
import { vary } from "../parts";
import type { Rgb } from "../optics/kinds";
import { stoneShapeNames } from "./kinds";
import { FOOT, stoneProportions } from "./stones";
import {
	pick,
	rockSkin,
	tipped,
	type Boulder,
	type Planting,
} from "./tile-kit";

/** Stones laid on the floor: leaning as it does, and let down until no light shows under them. */

export type StoneKind = "pebble" | "boulder" | "heap";
const shapesOf = (kind: StoneKind) =>
	stoneShapeNames.filter((shape) => shape.startsWith(kind));
export const pebbles = shapesOf("pebble");
export const boulders = shapesOf("boulder");
const shapes = { pebble: pebbles, boulder: boulders, heap: shapesOf("heap") };

/** Narrower than this a stone is a mark on the floor (../shaders/ground.ts), or else a pebble; wider, a boulder. */
export const SMALL = 0.35;
export const PEBBLE = 0.7;
/** Wider than this what stands alone in a garden is a heap. */
export const HEAPED = 1.7;

/** Steeper than this no heap comes to rest; a single boulder may be stuck there. */
const STEEP = 0.9;
/** The share of its foot a stone may lose to a hollow, and of its height it may be let down to make up for more. */
const SPARED = 0.8;
const LOWERED = 0.25;
/** Places round a stone where the floor is felt for hollows. */
const FELT = 8;

type Floor = (x: number, z: number) => number;
type Size = readonly [width: number, height: number, depth: number];

/** How much the floor rises to the metre along x and along z, under something `width` across. */
function slopeAt(floor: Floor, x: number, z: number, width: number) {
	const run = width * 0.35;
	return [
		(floor(x + run, z) - floor(x - run, z)) / (2 * run),
		(floor(x, z + run) - floor(x, z - run)) / (2 * run),
	] as const;
}

/** Where a stone lying on the floor at (x, z) has its foot, and its turn: it leans as the floor does. `more`: metres it is let down besides. */
export function lying(
	floor: Floor,
	x: number,
	z: number,
	size: Size,
	yaw: number,
	more = 0,
) {
	const [gx, gz] = slopeAt(floor, x, z, size[0]);
	const long = Math.hypot(gx, 1, gz);
	const up = [-gx / long, 1 / long, -gz / long] as const;
	const down = FOOT * size[1] + more;
	const at: [number, number, number] = [
		x - up[0] * down,
		floor(x, z) - up[1] * down,
		z - up[2] * down,
	];
	return { at, turn: tipped(yaw, up) };
}

/** How much deeper a stone must lie for the hollows about its foot not to show; nothing where they are too deep. */
function hollowUnder(floor: Floor, x: number, z: number, [width, high]: Size) {
	const [gx, gz] = slopeAt(floor, x, z, width);
	const y = floor(x, z);
	let hollow = 0;
	for (let k = 0; k < FELT; k++) {
		const a = (k / FELT) * Math.PI * 2;
		const [dx, dz] = [Math.cos(a) * width * 0.42, Math.sin(a) * width * 0.42];
		hollow = Math.max(hollow, y + gx * dx + gz * dz - floor(x + dx, z + dz));
	}
	const more = Math.max(0, hollow - FOOT * high * SPARED);
	return more > high * LOWERED ? undefined : more;
}

/**
 * Lays one stone `width` across, a little higher or lower than its shape is: answers it, or nothing
 * where the ground is taken or too rough for it, or it had to be made smaller to keep out of the way.
 */
export function layStone(
	plant: Planting,
	kind: StoneKind,
	x: number,
	z: number,
	width: number,
	colour: Rgb,
	shade = 0.05,
): Boulder | undefined {
	const { site, next } = plant;
	const floor = (a: number, b: number) => floorAt(site.dive.floor, a, b);
	if (site.footprint.covers(x, z, width * 0.4)) return undefined;
	const tall = 0.85 + 0.3 * next();
	const shape = pick(shapes[kind], next);
	const yaw = next() * Math.PI * 2;
	const [high, deep] = stoneProportions[shape];
	const size = [width, width * high * tall, width * deep] as const;
	if (kind === "heap" && Math.hypot(...slopeAt(floor, x, z, width)) > STEEP)
		return undefined;
	const more = kind === "pebble" ? 0 : hollowUnder(floor, x, z, size);
	if (more === undefined) return undefined;
	const { at, turn } = lying(floor, x, z, size, yaw, more);
	const put = plant.put(shape, at, size, {
		turn,
		colour: vary(colour, next, shade),
		...rockSkin(-floor(x, z)),
	});
	if (!put) return undefined;
	const { matrix: m } = plant.parts.list.at(-1)!;
	const whole = Math.hypot(m[0]!, m[1]!, m[2]!) > width * 0.999;
	// What is to grow on it needs room over it too.
	if (!whole || plant.ceiling(x, z, width / 2) < at[1] + size[1] + 0.6)
		return undefined;
	return { shape, at, size, matrix: new Matrix4().fromArray(m) };
}
