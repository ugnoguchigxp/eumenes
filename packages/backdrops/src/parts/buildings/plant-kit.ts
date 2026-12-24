import type { Unit, Yard } from "./plant";
import { designsOf } from "./sign-sheet";
import { Lamp, plate, Sign } from "./signs";
import { Kind, pick, Ridge, seedOf, shade, Wall, type Writer } from "./writer";

/** What the plant of a factory is put together from (./plant-units.ts): steel, sheet, pipes, rails, lamps. */
export type Raise = (yard: Yard, unit: Unit, random: () => number) => void;
type Spot = readonly [x: number, y: number, z: number];
type Size = readonly [w: number, h: number, d: number];
export type Look = readonly number[];

/** Rusty brown, greys, and dull greens and blues. */
export const sheets = [
	[0.47, 0.4, 0.36],
	[0.55, 0.56, 0.55],
	[0.62, 0.61, 0.57],
	[0.42, 0.49, 0.46],
	[0.42, 0.48, 0.53],
	[0.52, 0.45, 0.4],
	[0.5, 0.54, 0.5],
] as const;
export const roofs = [
	[0.44, 0.45, 0.46],
	[0.36, 0.43, 0.45],
	[0.43, 0.36, 0.33],
	[0.37, 0.44, 0.4],
	[0.52, 0.52, 0.5],
] as const;
export const steels = [
	[0.66, 0.67, 0.65],
	[0.6, 0.62, 0.62],
	[0.7, 0.68, 0.62],
	[0.52, 0.57, 0.55],
	[0.5, 0.55, 0.58],
] as const;
export const pipes = [
	[0.62, 0.63, 0.62],
	[0.5, 0.42, 0.37],
	[0.55, 0.6, 0.57],
	[0.7, 0.68, 0.62],
	[0.46, 0.52, 0.56],
] as const;
export const concrete = [0.6, 0.59, 0.56] as const;
/** From one slat of a shutter, or of a gallery's wall, to the next. */
export const SLAT = 0.16;
const yellow = [0.66, 0.55, 0.32] as const;
const dark = [0.3, 0.31, 0.32] as const;

export function box(
	out: Writer,
	at: Spot,
	size: Size,
	look: Look,
	kind: number = Kind.plain,
	turn = 0,
) {
	out.put("box", [...at, turn], [...size, kind], look);
}
export function drum(out: Writer, at: Spot, size: Size, look: Look) {
	out.put("cylinder", [...at, 0], [...size, Kind.plain], look);
}
/** Anything long from `a` to `b` in a plane across the view: a pipe, or a gallery with `shape` "box". */
export function strut(
	out: Writer,
	a: readonly [number, number],
	b: readonly [number, number],
	z: number,
	size: readonly [thick: number, deep: number],
	look: Look,
	shape: "box" | "cylinder" = "cylinder",
	flags = 0,
	seed = 0,
) {
	const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
	out.put(
		shape,
		[a[0], a[1], z, Math.atan2(-dx, dy)],
		[size[0], Math.hypot(dx, dy), size[1], Kind.plain],
		look,
		seed,
		[3, SLAT, 0, flags],
	);
}
/** The same along z, at (x, y) from z to z + long. */
export function lengthwise(
	out: Writer,
	[x, y, z]: Spot,
	long: number,
	thick: number,
	look: Look,
) {
	box(out, [x, y - thick / 2, z + long / 2], [thick, thick, long], look);
}

/** A tank or a column of steel plates, with lamps to light it every `storey` metres, or none. */
export function vessel(
	out: Writer,
	at: Spot,
	size: Size,
	look: Look,
	random: () => number,
	storey = 0,
) {
	out.put("cylinder", [...at, 0], [...size, Kind.plain], look, seedOf(random), [
		storey || 6,
		0,
		storey ? 0.9 : 0,
		Wall.plated,
	]);
}
/** One lying along x, its middle at `at`. */
export function lying(
	out: Writer,
	[x, y, z]: Spot,
	long: number,
	thick: number,
	look: Look,
	random: () => number,
) {
	out.put(
		"cylinder",
		[x - long / 2, y, z, -Math.PI / 2],
		[thick, long, thick, Kind.plain],
		look,
		seedOf(random),
		[6, 0, 0, Wall.plated],
	);
	for (const side of [-1, 1])
		box(
			out,
			[x + side * long * 0.32, y - thick * 0.9, z],
			[0.4, thick * 0.5, thick * 0.8],
			concrete,
		);
}

/** A lamp out in the works, lit at night alone. */
export function lamp(out: Writer, at: Spot, random: () => number, size = 0.42) {
	const look = random() < 0.62 ? [0.96, 0.7, 0.42] : [0.9, 0.91, 0.86];
	box(out, at, [size, size * 0.8, size], look, Kind.light);
}
/** The red light on what stands high. */
export function warning(out: Writer, at: Spot, size = 0.9) {
	box(out, at, [size, size, size], [0.86, 0.32, 0.27], Kind.light);
}
/** Yellow rails, and the posts that hold them. */
export function rails(
	out: Writer,
	at: Spot,
	size: Size,
	shape: "box" | "cylinder" = "box",
) {
	out.put(shape, [...at, 0], [...size, Kind.fence], yellow, 0, [
		3,
		3,
		0,
		Wall.free,
	]);
}
/** A platform round a column or the rim of a tank, its rail and its lamps. */
export function platform(
	out: Writer,
	[x, y, z]: Spot,
	across: number,
	random: () => number,
	lamps = 2,
) {
	const wide = across + 2.2;
	drum(out, [x, y, z], [wide, 0.2, wide], [0.42, 0.43, 0.43]);
	rails(out, [x, y + 0.2, z], [wide, 1.1, wide], "cylinder");
	for (let i = 0; i < lamps; i++) {
		const a = ((i + 0.3 + random() * 0.4) / lamps) * Math.PI;
		lamp(
			out,
			[x + (Math.cos(a) * wide) / 2, y - 0.5, z + (Math.sin(a) * wide) / 2],
			random,
		);
	}
}
/** A stair wound round a tank from its foot to its rim, in steps of a man's height. */
export function winding(
	out: Writer,
	[x, y, z]: Spot,
	across: number,
	high: number,
	from: number,
) {
	const steps = Math.ceil(high / 0.9);
	const r = across / 2 + 0.45;
	for (let i = 0; i < steps; i++) {
		// Only the side that faces the line: half way round at the most.
		const a = from + (i / steps) * 1.9;
		const at: Spot = [
			x + Math.cos(a) * r,
			y + (i / steps) * high,
			z + Math.sin(a) * r,
		];
		const long = ((r * 1.9) / steps) * 1.25;
		const stand = { at, yaw: Math.PI / 2 - a };
		box(out.turned(stand), [0, 0, 0], [long, 0.16, 0.8], [0.45, 0.46, 0.46]);
		box(out.turned(stand), [0, 1, 0.38], [long, 0.09, 0.07], yellow);
	}
}
/** An open frame `w` by `d` and `floors` high, seen through, with its floors. Answers its height. */
export function openFrame(
	out: Writer,
	[x, y, z]: Spot,
	[w, d]: readonly [number, number],
	floors: number,
	storey: number,
	look: Look,
	random: () => number,
	lit = 0.5,
) {
	const seed = seedOf(random);
	const high = floors * storey;
	const bay = 5.5;
	// Each side is a sheet of its own, so that the far ones are seen through the near.
	for (const side of [1, -1]) {
		out.put(
			"box",
			[x, y, z + (side * d) / 2, 0],
			[w, high, 0.1, Kind.frame],
			look,
			seed + side,
			[storey, bay, side > 0 ? lit : 0, 0],
		);
		out.put(
			"box",
			[x + (side * w) / 2, y, z, 0],
			[0.1, high, d, Kind.frame],
			look,
			seed + side * 2,
			[storey, bay, 0, 0],
		);
	}
	for (let i = 1; i <= floors; i++)
		box(out, [x, y + i * storey - 0.12, z], [w, 0.12, d], [0.4, 0.41, 0.41]);
	return high;
}
/** Walls of ribbed sheet, without windows; by night lamps under the eaves shine down them. */
export function hull(
	out: Writer,
	at: Spot,
	size: Size,
	look: Look,
	random: () => number,
) {
	out.put("box", [...at, 0], [...size, Kind.building], look, seedOf(random), [
		size[1],
		4,
		0.55,
		Wall.blind | Wall.sheet | Wall.free,
	]);
}
/** A roof of sheet over it, `wall` in its gables; `ridge` as in ./writer.ts. */
export function cap(
	out: Writer,
	at: Spot,
	size: Size,
	look: Look,
	wall: Look,
	random: () => number,
	ridge = 0,
	seed = seedOf(random),
) {
	const [r, g, b] = wall;
	// The upright side of a saw's tooth is all window.
	const glazed = ridge > Ridge.across ? Wall.fromGround : 0;
	out.put("prism", [...at, ridge], [...size, Kind.plain], look, seed, [
		r!,
		g!,
		b!,
		Wall.sheet | glazed,
	]);
}
/** A row of windows in a wall whose face is at z, its upper edge at `top`. */
export function windowBand(
	out: Writer,
	[x, top, z]: Spot,
	w: number,
	random: () => number,
	lit = 0.35,
) {
	out.put(
		"box",
		[x, top - 2.5, z + 0.04, 0],
		[w, 2.5, 0.12, Kind.building],
		[0.5, 0.51, 0.5],
		seedOf(random),
		[1.8, 1.7, lit, Wall.fromGround | Wall.free],
	);
}
/** Shutters in a wall, side by side, each in its frame, and a lamp over every other one. */
export function shutters(
	out: Writer,
	[x, y, z]: Spot,
	w: number,
	high: number,
	random: () => number,
) {
	const count = Math.max(1, Math.floor(w / 6));
	const look = shade(pick([concrete, steels[3], sheets[4]], random), random);
	for (let i = 0; i < count; i++) {
		const at = x + ((i + 0.5) / count - 0.5) * w;
		box(out, [at, y, z], [4.8, high + 0.3, 0.14], dark);
		out.put(
			"box",
			[at, y, z + 0.06, 0],
			[4.2, high, 0.12, Kind.plain],
			look,
			0,
			[3, SLAT, random() < 0.6 ? 0.8 : 0.15, Wall.sheet],
		);
		if (i % 2 === 0) lamp(out, [at, y + high + 0.7, z + 0.3], random);
	}
}
/** A round ventilator that the wind turns. */
export function turbine(out: Writer, at: Spot) {
	drum(out, at, [0.5, 0.6, 0.5], [0.5, 0.51, 0.52]);
	drum(
		out,
		[at[0], at[1] + 0.5, at[2]],
		[0.95, 0.75, 0.95],
		[0.68, 0.69, 0.68],
	);
}
/** The firm's name, in letters or an emblem of its own, on a wall whose face is at z. */
export function name(
	out: Writer,
	[x, y, z]: Spot,
	size: readonly [number, number],
	random: () => number,
	pale: boolean,
) {
	plate(
		out,
		[x, y, z + 0.05],
		[...size, 0.02],
		{
			design: pick(designsOf.long, random),
			scheme: Math.floor(random() * 8),
			lamp: Lamp.none,
		},
		Sign.cut | (pale ? Sign.pale : 0),
	);
}
