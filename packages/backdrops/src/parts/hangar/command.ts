/** The command room, its way sunk in the middle, and the tunnel by which that goes down under the great window and up again. */
import { randomOf, scale } from "../megacity/writer";
import { doorway, sides } from "./built";
import {
	DOOR,
	Kind,
	PANELS,
	POSTS,
	ROOM,
	Shows,
	TUNNEL,
	WINDOW,
	backwards,
	inks,
	type Hangar,
} from "./kinds";

const { half: WIDE, high: HIGH, side: SIDE, stage: STAGE } = ROOM;
/** Where the floor beside the way begins, and the stage: metres back from where the way goes down. */
const EDGE = 3.05;
const FRONT = 1.1;
/** Metres from rib to rib along the walls. */
const RIBS = 4;
/** What a desk shows leans back by so much to the metre: the charts, and the keys before them. */
const LEAN = { chart: 1.095, keys: 0.222 } as const;
const pale = scale(inks.wall, 1.45);
const trim = scale(inks.steel, 0.9);

/** Every so many metres from `s0` on; `s1` is no more among them. */
const steps = (s0: number, s1: number, every: number) =>
	Array.from(
		{ length: Math.ceil((s1 - s0) / every - 0.001) },
		(_, i) => s0 + i * every,
	);

/** Rails along the way, a lamp in the foot of each post; they go down with it. */
function rails(d: Hangar, s0: number, s1: number) {
	const high = (s: number) => d.road.at(s).y;
	const { every, aside } = POSTS;
	for (const side of sides) {
		const u = side * aside;
		for (const s of steps(s0 + every / 2, s1, every)) {
			d.box(s, u, 0, [0.26, 0.05, 0.26], Kind.beam, inks.steel);
			d.round(s, u, 0.04, [0.09, POSTS.high, 0.09], Kind.pipe, inks.rail);
			d.box(
				s - 0.045,
				u - side * 0.02,
				0.08,
				[0.03, 0.2, 0.05],
				Kind.lamp,
				inks.warm,
			);
		}
		for (const s of steps(s0, s1, every)) {
			const shear = (high(s + every) - high(s)) / every;
			for (const [h, r] of [
				[POSTS.high, 0.12],
				[-0.03, 0.12],
			] as const)
				d.box(
					s + every / 2,
					h < 0 ? side * (aside + 0.02) : u,
					h,
					[every, r, h < 0 ? 0.3 : r],
					h < 0 ? Kind.beam : Kind.tube,
					h < 0 ? trim : scale(inks.rail, 1.25),
					{ shear },
				);
		}
	}
}

/** A desk whose sitter looks on along the way, with what it shows; and a chair at it. */
function desk(
	d: Hangar,
	s: number,
	u: number,
	h: number,
	size = 1,
	chair: number | undefined = 1.35,
) {
	const side = u < 0 ? -1 : 1;
	const look = {
		size: [size, size, size],
		turn: backwards(side),
		tint: inks.dull,
	} as const;
	d.prop("desk", s, u, h, look);
	if (chair !== undefined)
		d.prop("chair", s - chair * size, u - 0.45 * size, h, look);
	d.box(
		s + 0.15 * size,
		u,
		h + 1.185 * size,
		[0.4 * size, 0.015, 2.72 * size],
		Kind.screen,
		inks.lamp,
		{ shear: LEAN.chart, flag: Shows.chart },
	);
	d.box(
		s - 0.32 * size,
		u,
		h + 0.905 * size,
		[0.42 * size, 0.012, 2.66 * size],
		Kind.screen,
		inks.lamp,
		{ shear: LEAN.keys, flag: Shows.keys },
	);
}

/** A block of the room; the way in is at `from`, and at `to` the way goes down. */
export function room(
	d: Hangar,
	from: number,
	to: number,
	s0: number,
	s1: number,
) {
	rails(d, s0, s1);
	const last = s1 === to;
	/** The floor beside ends at the stage's edge. */
	const until = last ? s1 - FRONT : s1;
	for (const side of sides) {
		d.box(
			(s0 + until) / 2,
			side * (EDGE + 0.12),
			0,
			[until - s0, SIDE, 0.24],
			Kind.wall,
			pale,
		);
		d.box(
			(s0 + until) / 2,
			side * ((EDGE + WIDE) / 2 + 0.1),
			SIDE - 0.2,
			[until - s0, 0.2, WIDE - EDGE],
			Kind.plate,
			scale(inks.plate, 0.85),
		);
		if (last) stage(d, to, side);
		wallOf(d, s0, s1, side);
	}
	ceiling(d, s0, s1);
	if (from === s0) {
		for (const side of sides)
			d.box(
				from + 0.2,
				side * (DOOR.half + (WIDE - DOOR.half) / 2),
				0,
				[0.4, HIGH + 0.4, WIDE - DOOR.half],
				Kind.wall,
				pale,
			);
		d.box(
			from + 0.2,
			0,
			DOOR.high,
			[0.4, HIGH + 0.4 - DOOR.high, 2 * DOOR.half],
			Kind.wall,
			pale,
		);
		for (const side of sides)
			d.box(
				from + 0.45,
				side * (DOOR.half + 0.16),
				0,
				[0.12, DOOR.high, 0.32],
				Kind.stripe,
				inks.hazard,
			);
		d.box(
			from + 0.45,
			0,
			DOOR.high,
			[0.12, 0.32, 2 * DOOR.half + 0.64],
			Kind.stripe,
			inks.hazard,
		);
	}
	// The desks: rows of them, those of a row not quite in line, and one large one for whoever commands.
	const random = randomOf(d.road.seed, s0, 67);
	const captain = d.road.seed % 2 ? 1 : -1;
	for (let k = 0; k < 4; k++) {
		const s = s0 + 3.6 + k * 5.4;
		if (s > until - 2.6 || s < from + 4) continue;
		for (const side of sides) {
			const large = last && k === 2 && side === captain;
			if (large) desk(d, s, side * 6, SIDE, 1.32, 1.9);
			for (const u of [6.3, 10.1, 13.9]) {
				if ((large && u < 10) || random() < 0.12) continue;
				desk(
					d,
					s + (random() - 0.5) * 0.7,
					side * (u + (large ? 0.6 : 0) + (k % 2 ? 0.5 : -0.3)),
					SIDE,
				);
			}
		}
	}
	// Cases by the rail.
	for (const side of sides) {
		if (random() < 0.4) continue;
		const s = s0 + 6.4 + random();
		d.box(s, side * 4.1, SIDE, [1.5, 0.56, 1], Kind.crate, inks.pale);
		d.box(s, side * 4.1, SIDE + 0.56, [1.58, 0.1, 1.08], Kind.beam, trim);
	}
}

/** What lies under the window on one side, up to where the way goes down at `s`: a stage, with steps up to it beside the way. */
function stage(d: Hangar, s: number, side: -1 | 1) {
	const front = s - FRONT;
	for (let k = 0; k < 4; k++) {
		const high = ((STAGE - SIDE) * (k + 1)) / 5;
		d.box(
			front - 0.18 - 0.36 * (3 - k),
			side * 4.5,
			SIDE,
			[0.36, high, 1.6],
			Kind.plate,
			inks.plate,
		);
	}
	const inner = 3.7;
	d.box(
		(front + s) / 2,
		side * ((inner + WIDE) / 2),
		0,
		[FRONT, STAGE, WIDE - inner],
		Kind.wall,
		pale,
	);
	d.box(
		front,
		side * ((inner + WIDE) / 2),
		STAGE - 0.09,
		[0.12, 0.11, WIDE - inner],
		Kind.beam,
		trim,
	);
	// A rail along its edge, beyond the steps.
	const [a, b] = [9.6, WIDE - 0.4];
	for (const h of [0.5, 0.98])
		d.box(
			front + 0.12,
			side * ((a + b) / 2),
			STAGE + h,
			[0.05, 0.05, b - a],
			Kind.tube,
			inks.copper,
		);
	for (let u = a; u <= b + 0.01; u += (b - a) / 4)
		d.round(
			front + 0.12,
			side * u,
			STAGE,
			[0.05, 1, 0.05],
			Kind.pipe,
			inks.copper,
		);
}

/** One wall of the room along a block, or along as much of the next as is still the room's. */
function wallOf(d: Hangar, s0: number, s1: number, side: -1 | 1) {
	const [middle, long] = [(s0 + s1) / 2, s1 - s0];
	const at = (u: number) => side * u;
	d.box(
		middle,
		at(WIDE + 0.1),
		0,
		[long, HIGH + 0.4, 0.2],
		Kind.wall,
		scale(inks.wall, 1.2),
	);
	// It leans in under the ceiling.
	d.box(
		middle,
		at(WIDE - 1.45),
		(7.6 + HIGH) / 2,
		[3.1, 0.24, long],
		Kind.wall,
		pale,
		{ yaw: (side * Math.PI) / 2, shear: -(HIGH + 0.2 - 7.6) / 3.1 },
	);
	for (const [h, r, tint] of [
		[4.9, 0.22, inks.steel],
		[5.35, 0.14, inks.copper],
		[6.25, 0.28, inks.dark],
	] as const)
		d.box(middle, at(WIDE - 0.4), h, [long, r, r], Kind.tube, tint);
	for (let s = s0; s < s1 - 1; s += RIBS) {
		d.box(s + 0.25, at(WIDE - 0.25), 0, [0.5, 7.7, 0.5], Kind.beam, inks.steel);
		d.box(
			s + 0.25,
			at(WIDE - 1.6),
			(7.5 + 9.9) / 2 - 0.25,
			[2.8, 0.5, 0.5],
			Kind.beam,
			inks.steel,
			{ yaw: (side * Math.PI) / 2, shear: -2.4 / 2.8 },
		);
		if (s + RIBS > s1) continue;
		d.box(
			s + 1.7,
			at(WIDE - 0.08),
			SIDE + 0.1,
			[1.7, 2.6, 0.16],
			Kind.beam,
			trim,
		);
		d.box(
			s + 1.7,
			at(WIDE - 0.18),
			SIDE + 0.2,
			[1.4, 2.35, 0.1],
			Kind.wall,
			pale,
		);
		d.box(s + 2.2, at(WIDE - 0.2), 3.5, [3.2, 0.8, 0.3], Kind.crate, inks.pale);
		d.box(
			s + 1.9,
			at(WIDE - 1.3),
			8.05,
			[1.7, 0.09, 0.3],
			Kind.lamp,
			inks.lamp,
		);
		for (const [k, r] of [
			[2.9, 0.16],
			[3.15, 0.1],
			[3.4, 0.14],
			[3.62, 0.09],
		] as const)
			d.round(
				s + k,
				at(WIDE - 0.2),
				SIDE,
				[r, 7.2, r],
				Kind.pipe,
				k === 3.15 ? inks.copper : inks.steel,
			);
	}
}

/** Girders along and across, and the lamps deep between them. */
function ceiling(d: Hangar, s0: number, s1: number) {
	const [middle, long] = [(s0 + s1) / 2, s1 - s0];
	d.box(middle, 0, HIGH + 0.4, [long, 0.2, 2 * WIDE], Kind.wall, inks.dark);
	for (const u of [-10.6, -8, -2.7, 0, 2.7, 8, 10.6]) {
		d.box(middle, u, 9.45, [long, 1, 0.44], Kind.beam, scale(inks.wall, 1.3));
		d.box(middle, u, 9.38, [long, 0.08, 0.62], Kind.beam, trim);
	}
	for (const [u, r] of [
		[-6.9, 0.24],
		[-6.5, 0.14],
		[6.7, 0.24],
		[9.3, 0.18],
		[-9.3, 0.18],
	] as const)
		d.box(middle, u, 9.5, [long, r, r], Kind.tube, inks.steel);
	const { every, rows } = PANELS;
	for (let s = s0; s < s1 - 0.5; s += every) {
		d.box(s + 0.2, 0, 9.6, [0.4, 0.9, 2 * WIDE], Kind.beam, inks.steel);
		if (s + every / 2 > s1) continue;
		for (const row of rows)
			for (const side of sides) {
				d.box(
					s + every / 2,
					side * row,
					PANELS.high,
					[1.4, 0.08, 1.24],
					Kind.lamp,
					inks.lamp,
				);
				for (const [k, w, deep] of [
					[-0.95, 0.24, 2],
					[0.95, 0.24, 2],
				] as const)
					d.box(
						s + every / 2 + k,
						side * row,
						9.5,
						[w, 0.6, deep],
						Kind.beam,
						trim,
					);
				for (const k of [-0.88, 0.88])
					d.box(
						s + every / 2,
						side * row + k,
						9.5,
						[1.7, 0.6, 0.24],
						Kind.beam,
						trim,
					);
			}
		for (const u of [-1.35, 1.35])
			d.box(
				s + every / 2 + 0.2,
				u,
				9.72,
				[every - 0.6, 0.05, 1.9],
				Kind.grating,
				inks.steel,
			);
	}
}

/** A block of the way down, which begins at `from` and ends at `to`; its first metres lie below the room's window. */
export function descent(
	d: Hangar,
	from: number,
	to: number,
	s0: number,
	s1: number,
) {
	const { half, high, every } = TUNNEL;
	const lift = (s: number) => d.road.at(s).y;
	rails(d, s0, s1);
	const dark = scale(inks.wall, 0.95);
	for (const s of steps(s0, s1, every)) {
		const mid = s + every / 2;
		const shear = (lift(s + every) - lift(s)) / every;
		const pitch = { shear };
		for (const side of sides) {
			d.box(
				mid,
				side * (half + 0.22),
				-0.1,
				[every, high + 0.24, 0.1],
				Kind.wall,
				dark,
				pitch,
			);
			d.box(
				mid,
				side * (half - 0.16),
				1.9,
				[every, 0.11, 0.11],
				Kind.tube,
				inks.steel,
				pitch,
			);
			d.box(
				mid,
				side * (half - 0.14),
				2.1,
				[every, 0.07, 0.07],
				Kind.tube,
				inks.copper,
				pitch,
			);
		}
		d.box(
			mid,
			0,
			high + 0.12,
			[every, 0.1, 2 * half + 0.5],
			Kind.wall,
			dark,
			pitch,
		);
		frame(d, mid, 0.42);
		d.box(mid - 0.23, 0, high - 0.14, [0.05, 0.11, 1], Kind.lamp, inks.lamp);
	}
	if (s0 === from) under(d, from);
	if (s1 === to) {
		doorway(d, to, -1, half + 0.2, high + 0.2);
	}
}

/** The tunnel's frame at `s`: upright, cut across the corners, and level. */
function frame(d: Hangar, s: number, deep: number) {
	const { half, high } = TUNNEL;
	const steel = scale(inks.steel, 1.05);
	for (const side of sides) {
		d.box(s, side * half, 0, [deep, high - 0.75, 0.3], Kind.beam, steel);
		d.box(
			s,
			side * (half - 0.42),
			high - 0.52,
			[0.98, 0.34, deep],
			Kind.beam,
			steel,
			{ yaw: (side * Math.PI) / 2, shear: -0.9 },
		);
	}
	d.box(s, 0, high - 0.08, [deep, 0.3, 2 * half - 1.6], Kind.beam, steel);
}

/** What is still the room's where the way has begun to go down at `s`: the mouth of the tunnel, the rest of the stage, and the window over it. */
function under(d: Hangar, s: number) {
	const end = s + WINDOW.at;
	/** As high as in the room, though the way goes down there. */
	const box: Hangar["box"] = (at, u, h, ...rest) =>
		d.box(at, u, h - (Math.abs(u) <= 5 ? d.road.at(at).y : 0), ...rest);
	const beam = scale(inks.steel, 1.1);
	// The mouth: a heavy frame whose flanks lean outward to the floor.
	for (const side of sides) {
		box(s - 0.7, side * 3.35, 0, [1.4, 2.75, 0.62], Kind.beam, beam);
		box(s - 0.7, side * 2.9, 2.98, [1.15, 0.72, 1.4], Kind.beam, beam, {
			yaw: (side * Math.PI) / 2,
			shear: -0.95,
		});
		box(s - 1.42, side * 3.42, 1.22, [0.05, 0.18, 0.1], Kind.lamp, inks.lamp);
		wallOf(d, s, end, side);
		const inner = 3.7;
		box(
			(s + end) / 2,
			side * ((inner + ROOM.half) / 2),
			0,
			[WINDOW.at, STAGE, ROOM.half - inner],
			Kind.wall,
			pale,
		);
		box(
			(s + end) / 2,
			side * ((inner + ROOM.half) / 2),
			STAGE,
			[WINDOW.at, 0.01, ROOM.half - inner],
			Kind.plate,
			scale(inks.plate, 0.85),
		);
		// Between the tunnel and the stage.
		box((s + end) / 2, side * 3.62, 0, [WINDOW.at, 3.7, 0.2], Kind.wall, pale);
		for (const [k, u] of [6.9, 10.3, 13.7].entries())
			desk(d, s + 2.2 + (k % 2) * 0.3, side * u, STAGE);
	}
	box(s - 0.7, 0, 3.42, [1.4, 0.34, 4.6], Kind.beam, beam);
	box(s - 1.42, 0, 3.17, [0.1, 0.34, 1.3], Kind.beam, trim);
	box(s - 1.48, 0, 3.23, [0.05, 0.13, 1.1], Kind.lamp, inks.lamp);
	box((s + end) / 2, 0, 3.72, [WINDOW.at, 0.16, 7.4], Kind.wall, pale);
	// Below the window: what is built along it, with lamps.
	const { low, high, half } = WINDOW;
	for (const side of sides) {
		box(
			end,
			side * ((3.6 + ROOM.half) / 2),
			0,
			[0.9, 4.3, ROOM.half - 3.6],
			Kind.wall,
			pale,
		);
		for (const u of [5.6, 10.2, 13.6]) {
			box(end - 0.5, side * u, 3.52, [0.06, 0.36, 1.1], Kind.beam, trim);
			box(end - 0.55, side * u, 3.62, [0.05, 0.16, 0.84], Kind.lamp, inks.lamp);
		}
	}
	box(end, 0, 3.8, [0.9, 0.5, 7.4], Kind.wall, pale);
	box(end - 0.4, 0, 4.05, [1.7, 0.28, 2 * ROOM.half], Kind.beam, inks.steel, {
		shear: 0.26,
	});
	for (let k = -15; k <= 15; k++)
		box(end - 1.28, k * 1.1, 3.86, [0.06, 0.2, 1], Kind.beam, trim);
	// Round the window: level below and above, slanted at both ends, a bright line within.
	const top = HIGH + 0.4;
	box(end + 0.1, 0, high, [0.8, top - high, 2 * ROOM.half], Kind.wall, pale);
	box(end - 0.35, 0, high - 0.02, [0.3, 0.3, 2 * half - 1.8], Kind.beam, beam);
	box(end - 0.35, 0, low - 0.26, [0.3, 0.3, 2 * half - 1.8], Kind.beam, beam);
	const line = scale(inks.lamp, 0.9);
	box(
		end - 0.51,
		0,
		high - 0.05,
		[0.03, 0.035, 2 * half - 2.2],
		Kind.lamp,
		line,
	);
	box(end - 0.51, 0, low + 0.03, [0.03, 0.035, 2 * half - 2], Kind.lamp, line);
	for (const side of sides) {
		const yaw = (side * Math.PI) / 2;
		// (Widest where the two slants meet.)
		for (const [h0, h1, u0, u1] of [
			[low, 7.25, half - 1, half],
			[7.25, high, half, half - 1.1],
		] as const) {
			const [a, b] = u0 < u1 ? [u0, u1] : [u1, u0];
			const shear = ((h1 - h0) / (b - a)) * (u0 < u1 ? 1 : -1);
			const mid = (h0 + h1) / 2;
			for (const [off, thick, at, deep] of [
				[0.16, 0.9, -0.35, 0.3],
				[0.75, 2.6, 0.1, 0.8],
			] as const)
				box(
					end + at,
					side * ((a + b) / 2 + off),
					mid - (shear > 0 ? thick : 0) + (shear > 0 ? 0.2 : -0.2),
					[b - a, thick, deep],
					Kind.beam,
					beam,
					{ yaw, shear },
				);
			box(
				end - 0.51,
				side * ((a + b) / 2 - 0.04),
				mid - 0.05,
				[b - a, 0.1, 0.03],
				Kind.lamp,
				line,
				{ yaw, shear },
			);
		}
		box(
			end + 0.1,
			side * (half + 0.95),
			4,
			[0.8, HIGH - 4, 1.3],
			Kind.wall,
			pale,
		);
	}
	// Overhead the room goes on to the window, a great beam before it.
	box(
		(s + end) / 2,
		0,
		HIGH + 0.4,
		[WINDOW.at, 0.2, 2 * ROOM.half],
		Kind.wall,
		inks.dark,
	);
	box(end - 2.5, 0, 8.6, [1.4, 1.6, 2 * ROOM.half], Kind.wall, pale);
	for (let k = -12; k <= 12; k++)
		box(end - 3.23, k * 1.35, 8.62, [0.08, 1, 0.1], Kind.beam, trim);
	for (const u of [-10.6, -8, -2.7, 0, 2.7, 8, 10.6])
		box(
			(s + end) / 2,
			u,
			9.45,
			[WINDOW.at, 1, 0.44],
			Kind.beam,
			scale(inks.wall, 1.3),
		);
}
