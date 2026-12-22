import type { Sight } from "./dive";
import { vary, type Part, type Parts } from "./parts";
import type { Rgb } from "./optics/kinds";

/** What every sight is built with: the kinds of thing a build holds, its colours, and growth. */

export type Point = [number, number, number];

/** Something that moves along a path through the sight: a car in a tube, a work boat. */
export type Mover = {
	path: Point[];
	speed: number;
	size: Point;
	colour: Rgb;
	emit: Rgb;
	/** Where along its path it starts, 0 to 1. */
	offset: number;
};
/** Where smoke or bubbles rise from. */
export type Source = { at: Point; kind: "smoke" | "bubbles"; spread: number };
/** Fish that live at the sight. */
export type Haunt = { at: Point; radius: number; count: number; reef: boolean };
/** A light the sight throws on its surroundings, seen as a glow from far off. */
export type Lamp = { at: Point; colour: Rgb; reach: number };

export type Build = {
	parts: Part[];
	movers: Mover[];
	sources: Source[];
	haunts: Haunt[];
	lamps: Lamp[];
};

export const stone: Rgb = [0.6, 0.57, 0.5];
export const bone: Rgb = [0.78, 0.76, 0.68];
export const wood: Rgb = [0.4, 0.31, 0.22];
export const iron: Rgb = [0.24, 0.23, 0.22];
export const steel: Rgb = [0.42, 0.37, 0.33];
export const rust: Rgb = [0.46, 0.3, 0.22];
export const metal: Rgb = [0.36, 0.4, 0.44];
export const warm: Rgb = [1, 0.82, 0.58];
export const cool: Rgb = [0.62, 0.86, 0.9];
export const teal: Rgb = [0.5, 0.86, 0.78];
export const lava: Rgb = [1, 0.5, 0.24];

/** The sight's own frame: its centre on the floor, local +x along its axis, +z to its side. */
export function frameOf(sight: Sight) {
	const [ax, az] = sight.axis;
	const yaw = Math.atan2(-az, ax);
	return {
		at: [sight.centre[0], sight.ground.base, sight.centre[1]] as Point,
		yaw,
	};
}

export type Context = {
	out: Parts;
	build: Build;
	next: () => number;
	floor: (x: number, z: number) => number;
	world: (x: number, y: number, z: number) => Point;
	sight: Sight;
};

export const between = (next: () => number, a: number, b: number) =>
	a + (b - a) * next();

/**
 * Growth on stone and wrecks: coral and weed in the shallows, glass sponges and sea lilies in
 * the deep. `y` is the surface it grows on, over `spread` each way of the present frame; each
 * settles a little into it, so none stands clear of it.
 */
export function overgrow(
	c: Context,
	x: number,
	y: number,
	z: number,
	spread: number,
	count: number,
) {
	const { out, next, sight } = c;
	for (let i = 0; i < count; i++) {
		const px = x + (next() * 2 - 1) * spread;
		const pz = z + (next() * 2 - 1) * spread;
		const py = y - next() * 0.12;
		if (!sight.deep && sight.floorDepth < 200) {
			const roll = next();
			const colour = vary(
				coralColours[Math.floor(next() * coralColours.length)]!,
				next,
			);
			if (roll < 0.45) {
				const r = between(next, 0.25, 0.8);
				out.put("brain", [px, py - 0.05, pz], [r * 2, r * 1.3, r * 1.8], {
					turn: [next() * 6, 0, 0],
					colour,
				});
			} else if (roll < 0.6) {
				const s = between(next, 0.5, 1);
				out.put("anemone", [px, py, pz], [s, s, s], { colour, swayTop: 0.3 });
			} else
				for (let k = 0; k < 3; k++)
					out.put(
						"frond",
						[px + (next() - 0.5) * 0.4, py, pz + (next() - 0.5) * 0.4],
						[0.8, between(next, 0.6, 2), 1],
						{
							turn: [next() * 6, (next() - 0.5) * 0.4, (next() - 0.5) * 0.4],
							colour: vary([0.36, 0.5, 0.3], next),
							swayTop: 0.4,
						},
					);
		} else if (next() < 0.6) {
			const h = between(next, 0.5, 1.5);
			out.put("glass", [px, py, pz], [h * 0.7, h, h * 0.7], {
				turn: [next() * 6, 0, 0],
				colour: vary(glassColour, next, 0.04),
			});
		} else {
			const h = between(next, 0.8, 1.8);
			out.put("lily", [px, py, pz], [h, h, h], {
				turn: [next() * 6, 0, 0],
				colour: vary(
					lilyColours[Math.floor(next() * lilyColours.length)]!,
					next,
				),
				sway: 0.01,
				swayTop: 0.15,
			});
		}
	}
}

/** The pale glass of the deep's sponges, and the sea lilies' cream, straw, rust and rose. */
export const glassColour: Rgb = [0.78, 0.76, 0.68];
export const lilyColours: Rgb[] = [
	[0.8, 0.76, 0.66],
	[0.8, 0.7, 0.5],
	[0.76, 0.56, 0.44],
	[0.72, 0.5, 0.52],
];

export const coralColours: Rgb[] = [
	[0.86, 0.52, 0.56],
	[0.92, 0.66, 0.42],
	[0.66, 0.5, 0.78],
	[0.8, 0.78, 0.44],
	[0.46, 0.72, 0.7],
	[0.9, 0.58, 0.68],
];
