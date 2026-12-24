/** The corridor along the guns: a wall of windows on the side that lies open, the ship's hull and the guns beyond it, and doors on the other. */
import { BLOCK, type Side } from "../megacity/kinds";
import { randomOf, scale } from "../megacity/writer";
import { sides } from "./built";
import { CORRIDOR, DOOR, HULL, Kind, Shows, inks, type Hangar } from "./kinds";

const { sill, wall, high, lights, post } = CORRIDOR;
/** Metres from frame to frame overhead, and from door to door. */
const FRAMES = 3;
const DOORS = 6;
/** How far out the windows' upper edge is, and how high. */
const HEAD = { u: 3.45, h: 3.38 } as const;

export function corridor(d: Hangar, from: number, s0: number, s1: number) {
	const out: Side = d.road.at(s0 + 1).open;
	const middle = (s0 + s1) / 2;
	const pale = scale(inks.wall, 1.5);
	const trim = scale(inks.steel, 0.95);
	const grey = scale(inks.dull, 0.8);
	/** Metres off the middle: those over 0 lie on the windows' side. */
	const at = (u: number) => out * u;
	const along = (
		u: number,
		h: number,
		up: number,
		deep: number,
		kind: number,
		tint = trim,
	) => d.box(middle, at(u), h, [BLOCK, up, deep], kind, tint);
	/** A box that rises or falls away from the middle, from one place across the corridor to another; the lesser `u` first. */
	const slope = (
		s: number,
		[u0, h0]: readonly [number, number],
		[u1, h1]: readonly [number, number],
		wide: number,
		thick: number,
		kind: number,
		tint = trim,
	) =>
		d.box(
			s,
			at((u0 + u1) / 2),
			(h0 + h1) / 2 - thick / 2,
			[u1 - u0, thick, wide],
			kind,
			tint,
			{ yaw: (out * Math.PI) / 2, shear: (h1 - h0) / (u1 - u0) },
		);

	// Below the windows: a wall of plates with lamps set in it, and the sill.
	along(sill + 0.08, 0, 0.54, 0.16, Kind.wall, pale);
	along(sill + 0.27, 0.52, 0.14, 0.62, Kind.beam, scale(inks.steel, 1.1));
	along(sill + 0.02, 0.6, 0.07, 0.07, Kind.tube, inks.rail);
	along(sill + 0.5, 0.64, 0.12, 0.12, Kind.beam);
	for (let s = s0 + 2; s < s1; s += 4) {
		d.box(s, at(sill - 0.01), 0.21, [1.12, 0.2, 0.05], Kind.beam, inks.dark);
		d.box(s, at(sill - 0.04), 0.26, [0.96, 0.1, 0.03], Kind.lamp, inks.lamp);
	}
	for (let s = s0; s < s1; s += post)
		d.prop("windowpost", s, at(2.47), 0, { tint: inks.dull });
	along(HEAD.u, HEAD.h, 0.42, 0.36, Kind.beam, scale(inks.steel, 1.1));
	along(HEAD.u - 0.2, HEAD.h - 0.1, 0.12, 0.12, Kind.beam);

	// Overhead: a slope to either side, frames across, lamps between them, gratings, what runs along.
	along(0, high, 0.1, 2.9, Kind.wall, scale(inks.wall, 1.2));
	slope(middle, [1.4, high + 0.1], [3.6, 3.62], BLOCK, 0.1, Kind.wall, pale);
	slope(middle, [-3.4, 3.3], [-1.4, high + 0.1], BLOCK, 0.1, Kind.wall, pale);
	for (let s = s0 + FRAMES / 2; s < s1; s += FRAMES) {
		d.box(s, 0, high - 0.24, [0.3, 0.24, 2.9], Kind.beam, inks.steel);
		slope(s, [1.36, high], [3.5, 3.56], 0.24, 0.28, Kind.beam, inks.steel);
		slope(s, [-2.9, 3.1], [-1.36, high], 0.24, 0.28, Kind.beam, inks.steel);
		d.box(s, at(-2.86), 2.2, [0.22, 0.95, 0.22], Kind.beam, inks.steel);
	}
	for (let s = s0 + lights / 2; s < s1; s += lights) {
		d.box(s, 0, high - 0.09, [0.92, 0.08, 1.56], Kind.beam, inks.dark);
		d.box(s, 0, high - 0.12, [0.56, 0.05, 1.24], Kind.lamp, inks.lamp);
	}
	for (let s = s0 + FRAMES; s <= s1; s += FRAMES) {
		if ((s - s0) % lights === lights / 2) continue;
		for (const u of [-0.95, 0.95])
			d.box(
				s,
				u,
				high - 0.07,
				[2.3, 0.05, 0.75],
				Kind.grating,
				scale(inks.steel, 0.9),
			);
	}
	for (const [u, h, r, tint] of [
		[2.95, 3.42, 0.16, inks.steel],
		[2.66, 3.5, 0.1, inks.copper],
		[2.36, 3.56, 0.2, inks.steel],
		[-2.3, 3.42, 0.16, inks.steel],
		[-2.56, 3.24, 0.2, inks.dark],
	] as const)
		along(u, h, r, r, Kind.tube, tint);

	// The other wall: a door, then what is mounted there, by turns.
	along(-wall - 0.06, 0, 3.4, 0.12, Kind.wall, inks.wall);
	for (let s = s0; s < s1; s += DOORS) {
		d.prop("bulkhead", s + 1.4, at(-wall), 0, { tint: grey });
		const rack = s + 4.45;
		d.prop("rack", rack, at(-wall), 0, { tint: grey });
		// (What the rack's screen shows. Its own right is the way on or the way back.)
		d.box(
			rack + out * 0.38,
			at(-wall + 0.775),
			1.72,
			[0.46, 0.34, 0.02],
			Kind.screen,
			inks.lamp,
			{ flag: Shows.wall },
		);
	}
	for (let s = s0 + 1.5; s < s1; s += FRAMES)
		for (const side of sides)
			d.box(s, side * 2.14, 0.002, [1.4, 0.012, 0.3], Kind.grating, inks.dark);

	outside(d, s0, s1, out);
	for (const [s, inward, here] of [
		[from, 1, from === s0],
		[s1, -1, s1 === d.road.stretches(s0, s1)[0]!.to],
	] as const)
		if (here) ends(d, s, inward, out);
}

/** The wall that closes the corridor round its door, and what one sees of the ship out there: it goes up like a cliff. */
function ends(d: Hangar, s: number, inward: Side, out: Side) {
	const at = s + inward * 0.15;
	const pale = scale(inks.wall, 1.5);
	for (const side of sides)
		d.box(
			at,
			side * (DOOR.half + 1.25),
			0,
			[0.3, high + 0.1, 2.5],
			Kind.wall,
			pale,
		);
	d.box(
		at,
		0,
		DOOR.high,
		[0.3, high + 0.1 - DOOR.high, 2 * DOOR.half],
		Kind.wall,
		pale,
	);
	d.box(
		s + inward * 0.34,
		0,
		DOOR.high,
		[0.1, 0.3, 2 * DOOR.half + 0.5],
		Kind.stripe,
		inks.hazard,
	);
	for (const side of sides)
		d.box(
			s + inward * 0.34,
			side * (DOOR.half + 0.13),
			0,
			[0.1, DOOR.high, 0.26],
			Kind.stripe,
			inks.hazard,
		);
	const wide = HULL.wide - 1;
	const cliff = s + inward * 0.6;
	d.box(
		cliff,
		out * (3.7 + wide / 2),
		HULL.high - 4,
		[1, 19, wide],
		Kind.hull,
		inks.hull,
	);
	const random = randomOf(d.road.seed, s, 29);
	for (let k = 0; k < 9; k++) {
		const [w, h] = [1.5 + random() * 4, 1 + random() * 2.6];
		d.box(
			cliff + inward * 0.6,
			out * (6 + random() * (wide - 6)),
			0.6 + random() * 8,
			[0.3 + random() * 0.8, h, w],
			Kind.hull,
			scale(inks.hull, 0.85 + random() * 0.2),
		);
	}
	for (let k = 0; k < 5; k++)
		d.box(
			cliff + inward * 0.52,
			out * (6 + k * 3.7),
			2.4 + (k % 2) * 3.1,
			[0.06, 0.24, 0.7],
			Kind.lamp,
			inks.warm,
		);
}

/** The hull along one block, plate by plate, with what sits on it, and its gun. */
function outside(d: Hangar, s0: number, s1: number, out: Side) {
	const random = randomOf(d.road.seed, s0, 41);
	const from = sill + 0.45;
	const wide = HULL.wide - from;
	d.box(
		(s0 + s1) / 2,
		out * (from + wide / 2),
		HULL.high - 0.8,
		[BLOCK, 0.8, wide],
		Kind.hull,
		inks.hull,
	);
	// Its edge falls off in a step.
	d.box(
		(s0 + s1) / 2,
		out * (HULL.wide + 1.6),
		HULL.high - 3,
		[BLOCK, 1.8, 3.2],
		Kind.hull,
		scale(inks.hull, 0.9),
	);
	const gun = s0 + HULL.at;
	for (let k = 0; k < 14; k++) {
		const [s, u] = [
			s0 + 1.2 + random() * (BLOCK - 2.4),
			from + 1.2 + random() * (wide - 2.4),
		];
		// (Not below the gun.)
		if (Math.hypot(s - gun, u - HULL.gun) < 4.2) continue;
		const [w, deep, h] = [
			0.7 + random() * 1.7,
			0.6 + random() * 1.4,
			0.06 + random() * 0.3,
		];
		d.box(
			s,
			out * u,
			HULL.high,
			[w, h, deep],
			Kind.hull,
			scale(inks.hull, 0.8 + random() * 0.3),
		);
		if (random() < 0.5)
			d.box(
				s,
				out * u,
				HULL.high + h,
				[w * 0.5, 0.05 + random() * 0.12, deep * 0.5],
				Kind.hull,
				scale(inks.hull, 0.7 + random() * 0.3),
			);
	}
	// A row of lids along the edge.
	for (let s = s0 + 1.5; s < s1; s += 3)
		d.box(
			s,
			out * (HULL.wide - 2.4),
			HULL.high,
			[1.7, 0.34, 1.1],
			Kind.hull,
			scale(inks.hull, 0.94),
		);
	for (const part of ["gunfoot", "gunhouse", "gunbarrels"])
		d.prop(part, gun, out * HULL.gun, HULL.high, {
			// (They look away from the ship, and a little on.)
			turn: Math.PI + out * HULL.aim,
			tint: scale(inks.own, 0.66),
		});
}
