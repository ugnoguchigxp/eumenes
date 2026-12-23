/** The passage from one hall to the next: narrow, low, and full of pipes. */
import { BLOCK } from "../megacity/kinds";
import { randomOf, scale } from "../megacity/writer";
import { DOOR, Kind, LIGHTS, PASSAGE, inks, type Hangar } from "./kinds";

/** Metres from frame to frame. */
const FRAMES = 2.4;
const sides = [-1, 1] as const;

export function passage(d: Hangar, s0: number, s1: number) {
	const { half, high } = PASSAGE;
	const random = randomOf(d.road.seed, s0, 17);
	// Whatever runs along it goes round the bend with it.
	for (const { from, to, bend } of d.road.stretches(s0, s1)) {
		const [a, b] = [Math.max(from, s0), Math.min(to, s1)];
		const [middle, length] = [(a + b) / 2, b - a];
		const along = (u: number, h: number, up: number, deep: number, kind: number, tint: readonly [number, number, number]) => d.box(middle, u, h, [length, up, deep], kind, tint, { bend });
		for (const side of sides) {
			along(side * (half + 0.1), -0.1, high + 0.2, 0.2, Kind.wall, scale(inks.wall, 1.5));
			along(side * (half - 0.05), 0, 0.16, 0.1, Kind.beam, inks.dark);
			along(side * (half - 0.1), 0.98, 0.06, 0.06, Kind.tube, inks.rail);
		}
		along(0, high, 0.16, 2 * half + 0.4, Kind.wall, scale(inks.wall, 1.2));
		for (const [u, h, r, tint] of [
			[-1.72, 2.62, 0.24, inks.steel],
			[-1.44, 2.74, 0.13, inks.copper],
			[-1.76, 2.3, 0.1, inks.steel],
			[1.7, 2.58, 0.3, inks.dark],
			[1.42, 2.76, 0.1, inks.steel],
			[1.77, 2.28, 0.12, inks.green],
			[-1.8, 0.2, 0.14, inks.dark],
			[1.8, 0.2, 0.2, inks.steel],
		] as const)
			along(u, h, r, r, Kind.tube, tint);
	}
	for (let s = s0 + FRAMES / 2; s < s1; s += FRAMES) {
		for (const side of sides) d.box(s, side * (half - 0.09), 0, [0.2, high, 0.18], Kind.beam, inks.steel);
		d.box(s, 0, high - 0.18, [0.2, 0.18, 2 * half], Kind.beam, inks.steel);
	}
	for (let s = s0 + LIGHTS / 2; s < s1; s += LIGHTS) {
		d.box(s, 0, high - 0.12, [1.5, 0.07, 0.34], Kind.lamp, inks.lamp);
		d.box(s, 0, high - 0.07, [1.7, 0.07, 0.5], Kind.beam, inks.dark);
	}
	// Between the frames: boxes of switches, a cabinet, pipes that go down.
	for (let i = 1; i < BLOCK / FRAMES - 1; i++)
		for (const side of sides) {
			const s = s0 + i * FRAMES + FRAMES;
			const roll = random();
			if (s > s1 - 1.5) continue;
			if (roll < 0.34) d.box(s, side * (half - 0.14), 1.18, [0.66, 0.86, 0.26], Kind.crate, roll < 0.17 ? inks.pale : inks.blue);
			else if (roll < 0.56) for (const k of [-0.3, 0, 0.26]) d.round(s + k, side * (half - 0.11), 0, [0.1, 2.5, 0.1], Kind.pipe, k ? inks.steel : inks.copper);
			else if (roll < 0.7) d.box(s, side * (half - 0.16), 0.2, [1.1, 1.7, 0.3], Kind.crate, inks.green);
		}
	// The doors stand open, let back into the walls.
	for (const [s, inward] of [[s0, 1], [s1, -1]] as const) {
		const at = s + inward * 0.35;
		for (const side of sides) d.box(at, side * (DOOR.half + (half - DOOR.half) / 2), 0, [0.7, high, half - DOOR.half], Kind.beam, scale(inks.steel, 1.15));
		d.box(at, 0, DOOR.high, [0.7, high - DOOR.high, 2 * DOOR.half], Kind.beam, scale(inks.steel, 1.15));
		d.box(at, 0, 0.002, [0.5, 0.02, 2 * DOOR.half], Kind.stripe, inks.hazard);
		for (const side of sides) d.box(at + inward * 0.37, side * (DOOR.half + 0.1), 0, [0.06, DOOR.high, 0.2], Kind.stripe, inks.hazard);
	}
}
