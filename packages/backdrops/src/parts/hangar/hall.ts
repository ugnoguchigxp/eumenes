/** One block of a hall: its floor and its walls, what hangs below its ceiling, and the ends that close it. */
import { BLOCK, type Side, type Tint } from "../megacity/kinds";
import { randomOf, scale } from "../megacity/writer";
import type { Bay } from "./bays";
import { ASIDE, BACK, BAY, DECK_HALF, DEEP, DOOR, HIGH, Kind, LAMPS, LOOKS, MARKED, STOREY, Stands, WALL, inks, type Hangar } from "./kinds";

/** Metres from column to column. */
const COLUMNS = 8;
const FULL = DEEP + HIGH;
/** Metres from the middle of the way to the backs of the walls. */
const OUTER = WALL + BACK;
/** The floors in the walls, from the gantry's level. */
const storeys = [1, 2, 3, 4].map((n) => n * STOREY - DEEP);
const sides = [-1, 1] as const;
/** From the hall's beginning, in metres: its cranes, and the bridge over the gantry. */
const CRANES = [34, 90, 146];
const BRIDGE = 114;
/** Whether something that is `at` metres into the hall belongs to the block from `s0` to `s1`. */
const within = (s: number, s0: number, s1: number) => s >= s0 && s < s1;

/** A railing along the way from `a` to `b`, or with `across` from the `u` of one to the other. */
function railing(d: Hangar, a: number, b: number, at: number, h: number, { high = 1.1, every = 2, thick = 0.1, tint = inks.rail, across = false, collars = false }: { high?: number; every?: number; thick?: number; tint?: Tint; across?: boolean; collars?: boolean } = {}) {
	const [length, middle] = [b - a, (a + b) / 2];
	for (const [up, share] of [[high, 1], [high * 0.52, 0.62], [0.12, 0.8]] as const) {
		const r = thick * share;
		d.box(across ? at : middle, across ? middle : at, h + up - r / 2, across ? [r, r, length] : [length, r, r], Kind.tube, tint);
	}
	const posts = Math.max(1, Math.round(length / every));
	for (let i = 0; i <= posts; i++) {
		const p = a + (length * i) / posts;
		const [s, u] = across ? [at, p] : [p, at];
		d.round(s, u, h, [thick * 0.86, high, thick * 0.86], Kind.pipe, tint);
		if (!collars) continue;
		// Where a post meets the rails there is a joint round both.
		d.box(s, u, h + high - thick * 0.72, across ? [thick * 1.44, thick * 1.44, 0.2] : [0.2, thick * 1.44, thick * 1.44], Kind.tube, scale(tint, 0.92));
		d.round(s, u, h + high * 0.52 - 0.08, [thick * 1.3, 0.16, thick * 1.3], Kind.pipe, scale(tint, 0.92));
		d.round(s, u, h, [thick * 1.9, 0.05, thick * 1.9], Kind.pipe, scale(tint, 0.8));
	}
}

/** The gantry: what carries its deck, its edges, its railings with a gap at each bay's own short bridge. */
export function deck(d: Hangar, s0: number, s1: number, gaps: readonly { side: Side; s: number }[]) {
	const middle = (s0 + s1) / 2;
	const length = s1 - s0;
	d.box(middle, 0, -0.5, [length, 0.42, 2 * DECK_HALF - 0.2], Kind.beam, inks.dark);
	for (const side of sides) {
		d.box(middle, side * (DECK_HALF + 0.04), -0.62, [length, 0.68, 0.14], Kind.beam, inks.steel);
		d.box(middle, side * (DECK_HALF - 0.32), 0.004, [length, 0.012, 0.44], Kind.grating, inks.dark);
		const own = gaps.filter((gap) => gap.side === side).sort((a, b) => a.s - b.s);
		let from = s0;
		for (const { s } of [...own, { s: s1 + 1 }]) {
			const to = Math.min(s - 1, s1);
			if (to - from > 0.3) railing(d, from, to, side * (DECK_HALF - 0.02), 0, { thick: 0.11, collars: true });
			from = s + 1;
		}
	}
	for (let s = s0 + 2; s < s1; s += 4) d.box(s, 0, -1, [0.3, 0.5, 2 * DECK_HALF - 0.4], Kind.beam, inks.steel);
	// It stands on pairs of legs, a brace between them.
	for (const side of sides) {
		d.box(s0, side * 1.9, -DEEP, [0.5, DEEP - 0.6, 0.5], Kind.beam, inks.steel);
		d.box(s0, side * 1.9, -DEEP, [1, 0.12, 1], Kind.beam, inks.dark);
	}
	for (const h of [-4.6, -8.8]) d.box(s0, 0, h, [0.24, 0.3, 3.4], Kind.beam, inks.steel);
}

/** Where a bay's short bridge leaves the gantry. */
export const bridgeAt = (from: number, { at }: Bay) => from + at - 1.9;
/** The bridge from the gantry to a machine's chest, and the steps up to its hatch. */
function bridge(d: Hangar, s: number, side: Side) {
	const [near, foot, end] = [DECK_HALF, 3.75, 4.9];
	const at = (u: number) => side * u;
	const middle = (near + end) / 2;
	d.box(s, at(middle), -0.09, [2, 0.09, end - near], Kind.plate, inks.plate);
	for (const k of [-0.94, 0.94]) d.box(s + k, at(middle), -0.42, [0.12, 0.34, end - near], Kind.beam, inks.steel);
	d.box(s, at(end), -0.42, [2, 0.42, 0.08], Kind.stripe, inks.hazard);
	for (const k of [-0.97, 0.97]) railing(d, ...(side > 0 ? ([near, foot] as const) : ([-foot, -near] as const)), s + k, 0, { every: 1.25, thick: 0.07, across: true });
	const steps = 6;
	for (let i = 0; i < steps; i++) d.box(s, at(foot + 0.12 + ((end - foot) * i) / steps), 0.2 * (i + 1) - 0.04, [1.1, 0.04, 0.24], Kind.grating, inks.steel);
	// (Its two sides, and a rail over each, as steep as the steps.)
	const run = end - foot;
	const yaw = (side * Math.PI) / 2;
	for (const k of [-0.58, 0.58]) {
		d.box(s + k, at(foot + run / 2), 0.46, [run, 0.2, 0.05], Kind.beam, inks.rail, { yaw, shear: 1.2 / run });
		d.box(s + k, at(foot + run / 2), 1.5, [run, 0.06, 0.06], Kind.tube, inks.rail, { yaw, shear: 1.2 / run });
		for (const share of [0.04, 0.96]) d.round(s + k, at(foot + run * share), 1.2 * share, [0.055, 0.95, 0.055], Kind.pipe, inks.rail);
	}
}

/** What stands in the hall's bays that lie in this block, on its floor. */
export function bays(d: Hangar, from: number, s0: number, s1: number, all: readonly Bay[]) {
	for (const bay of all) {
		const s = from + bay.at;
		if (within(bridgeAt(from, bay), s0, s1) && bay.machine) bridge(d, bridgeAt(from, bay), bay.side);
		if (!within(s, s0, s1)) continue;
		if (bay.machine) d.prop(bay.machine, s, bay.side * ASIDE, -DEEP, { turn: bay.side * LOOKS, tint: bay.tone });
		if (bay.side > 0) continue;
		const pair = all.filter(({ at, machine }) => at === bay.at && machine);
		const stands = pair.reduce((sum, { side }) => sum + (side < 0 ? Stands.left : Stands.right), Stands.none as number);
		d.box(s, 0, -DEEP - 0.4, [BAY, 0.4, 2 * OUTER], Kind.slab, inks.floor, { flag: stands });
	}
}

/** One bay of a wall between two columns, from `s` on: its floors, and what stands and hangs there. */
function wall(d: Hangar, s: number, side: Side) {
	const random = randomOf(d.road.seed, s, side, 71);
	const span = (from: number, to: number) => from + random() * (to - from);
	const u = side * WALL;
	const middle = s + COLUMNS / 2;
	for (const k of [-0.45, 0.45]) d.box(s + k, u, -DEEP, [0.1, FULL, 1], Kind.beam, inks.steel);
	d.box(s, u, -DEEP, [0.84, FULL, 0.12], Kind.beam, scale(inks.steel, 0.85));
	const lower = [-DEEP, ...storeys];
	// Braces between the columns: one bay in two, on every other floor.
	const braced = Math.round(s / COLUMNS) % 2;
	for (const [i, h] of lower.entries()) {
		const top = lower[i + 1] ?? HIGH;
		const high = top - h;
		if ((i + braced) % 2 && high > 4) for (const way of [-1, 1]) d.box(middle, u + side * 0.55, h + high / 2 - 0.12, [COLUMNS, 0.24, 0.14], Kind.beam, scale(inks.steel, 0.9), { shear: (way * (high - 0.5)) / COLUMNS });
		// Pipes and trays lengthwise under each floor.
		for (let k = 0; k < 3; k++) {
			const r = span(0.1, 0.34);
			d.box(middle, u + side * span(0.9, 5), top - span(0.9, 1.6), [COLUMNS, r, r], Kind.tube, random() < 0.2 ? inks.copper : random() < 0.5 ? inks.steel : inks.dark);
		}
		if (random() < 0.5) d.box(middle, u + side * span(1.2, 3), top - 1.5, [COLUMNS, 0.7, 0.9], Kind.beam, scale(inks.steel, 0.8));
		if (random() < 0.72) {
			const at = u + side * span(1.4, 4.4);
			d.box(middle + span(-1.6, 1.6), at, top - 0.75, [1.9, 0.1, 0.42], Kind.lamp, random() < 0.4 ? inks.warm : inks.lamp);
		}
		// What is kept there: rows of cases and cabinets, some of them pale, a room with a window.
		if (random() < 0.24) {
			d.box(middle, u + side * 4.6, h, [5.6, 3.1, 2.4], Kind.wall, scale(inks.wall, 1.3));
			d.box(middle + span(-0.8, 0.8), u + side * 3.36, h + 1.15, [2.8, 1.2, 0.08], Kind.pane, inks.warm);
			continue;
		}
		let at = s + 0.9;
		while (at < s + COLUMNS - 1.4) {
			const [w, high_, deep] = [span(0.7, 2.3), span(0.7, 2.6), span(0.7, 1.7)];
			const tint = random();
			const own = tint < 0.26 ? inks.pale : tint < 0.38 ? inks.green : tint < 0.5 ? inks.blue : tint < 0.56 ? inks.rust : inks.dark;
			if (random() < 0.82) {
				const out = u + side * (random() < 0.5 ? span(1.3, 2) : span(2.6, 4.6));
				d.box(at + w / 2, out, h, [w, high_, deep], Kind.crate, own);
				if (random() < 0.3) d.box(at + w / 2, out, h + high_, [w * 0.7, span(0.3, 0.8), deep * 0.8], Kind.crate, scale(own, 0.85));
			}
			at += w + span(0.1, 0.6);
		}
	}
	for (const h of storeys) {
		d.box(middle, side * (OUTER + WALL - 1.6) * 0.5, h - 0.12, [COLUMNS, 0.12, BACK + 1.6], Kind.plate, scale(inks.plate, 0.8));
		d.box(middle, side * (WALL - 1.56), h - 0.46, [COLUMNS, 0.5, 0.1], Kind.beam, inks.steel);
		d.box(s, side * (OUTER + WALL - 1.6) * 0.5, h - 0.62, [0.3, 0.5, BACK + 1.6], Kind.beam, inks.steel);
		railing(d, s, s + COLUMNS, side * (WALL - 1.5), h, { every: 2.7, thick: 0.07, tint: inks.ochre });
	}
	// Upright: pipes in front of the columns and behind them, and now and then a ladder's cage.
	for (let k = 0; k < 4; k++) {
		const r = span(0.1, 0.42);
		d.round(s + span(0.9, 7.2), u + side * span(0.2, 5.4), -DEEP, [r, FULL, r], Kind.pipe, random() < 0.18 ? inks.copper : random() < 0.5 ? inks.steel : inks.dark);
	}
	if (random() < 0.35) {
		const at = s + span(1.4, 6.4);
		for (const k of [-0.26, 0.26]) d.box(at + k, side * (WALL - 1.72), -DEEP, [0.06, storeys[1]! + DEEP + 1, 0.06], Kind.beam, inks.ochre);
		for (let h = -DEEP + 0.4; h < storeys[1]! + 0.8; h += 0.42) d.box(at, side * (WALL - 1.72), h, [0.5, 0.035, 0.035], Kind.tube, inks.ochre);
	}
}

/** The walls of a block, and the ceiling: girders, what runs along them, and the lamps in pairs. */
export function shell(d: Hangar, s0: number, s1: number) {
	const middle = (s0 + s1) / 2;
	for (const side of sides) {
		d.box(middle, side * (OUTER + 0.2), -DEEP, [BLOCK, FULL, 0.4], Kind.wall, scale(inks.wall, 0.8));
		for (let s = s0; s < s1; s += COLUMNS) wall(d, s, side);
		// The cranes' rails.
		d.box(middle, side * (WALL - 1.1), 10.1, [BLOCK, 0.9, 0.5], Kind.beam, scale(inks.ochre, 0.8));
	}
	d.box(middle, 0, HIGH, [BLOCK, 0.3, 2 * OUTER], Kind.wall, inks.dark);
	for (let s = s0 + 4; s < s1; s += COLUMNS) {
		for (const h of [HIGH - 0.35, HIGH - 1.85]) d.box(s, 0, h, [0.5, 0.15, 2 * OUTER], Kind.beam, inks.steel);
		d.box(s, 0, HIGH - 1.7, [0.1, 1.4, 2 * OUTER], Kind.beam, scale(inks.steel, 0.7));
	}
	for (let k = -5; k <= 5; k++) d.box(middle, k * 3.4, HIGH - 0.9, [BLOCK, 0.4, 0.24], Kind.beam, scale(inks.steel, 0.85));
	for (const [u, h, r, tint] of [
		[-9.2, HIGH - 2.3, 0.5, inks.steel],
		[-8.3, HIGH - 2.2, 0.24, inks.copper],
		[10.4, HIGH - 2.4, 0.7, inks.dark],
		[1.1, HIGH - 2.1, 0.16, inks.steel],
	] as const)
		d.box(middle, u, h, [BLOCK, r, r], Kind.tube, tint);
	for (let s = s0 + LAMPS.every / 2; s < s1; s += LAMPS.every)
		for (const side of sides) {
			for (const k of [-0.62, 0.62]) d.box(s, side * LAMPS.aside + k, LAMPS.high, [1.2, 0.1, 1.1], Kind.lamp, inks.lamp);
			d.box(s, side * LAMPS.aside, LAMPS.high + 0.1, [1.4, 0.22, 2.6], Kind.beam, inks.dark);
			for (const k of [-0.9, 0.9]) d.box(s, side * LAMPS.aside + k, LAMPS.high + 0.3, [0.06, 1.8, 0.06], Kind.beam, inks.steel);
		}
}

/** What goes across the hall over one's head. */
export function overhead(d: Hangar, from: number, s0: number, s1: number) {
	const wide = 2 * WALL - 2;
	for (const at of CRANES) {
		const s = from + at;
		if (!within(s, s0, s1)) continue;
		for (const k of [-1.1, 1.1]) {
			for (const [h, high, thick] of [[10.9, 1.7, 0.16], [10.82, 0.12, 0.6], [12.56, 0.12, 0.6]] as const) d.box(s + k, 0, h, [thick, high, wide], Kind.beam, inks.ochre, { flag: MARKED });
			railing(d, -wide / 2, wide / 2, s + k * 1.5, 12.7, { every: 2.4, thick: 0.06, tint: inks.ochre, across: true });
		}
		const trolley = (randomOf(d.road.seed, s, 5)() < 0.5 ? -1 : 1) * 9.6;
		d.box(s, trolley, 12.7, [3, 0.9, 2.6], Kind.crate, inks.ochre);
		for (const side of sides) d.box(s, side * (WALL - 1.1), 10.9, [3.4, 0.9, 0.8], Kind.beam, inks.dark);
		// Its rope, and the block with the hook.
		for (const k of [-0.18, 0.18]) d.round(s + k, trolley, 5.4, [0.05, 6.4, 0.05], Kind.pipe, inks.dark);
		d.box(s, trolley, 4.6, [0.7, 0.9, 0.42], Kind.stripe, inks.hazard);
		d.round(s, trolley, 4.05, [0.16, 0.6, 0.16], Kind.pipe, inks.steel);
	}
	const s = from + BRIDGE;
	if (!within(s, s0, s1)) return;
	d.box(s, 0, 5.1, [2.4, 0.1, 2 * WALL], Kind.plate, inks.plate);
	for (const k of [-1.16, 1.16]) {
		d.box(s + k, 0, 4.5, [0.12, 0.66, 2 * WALL], Kind.beam, inks.steel);
		railing(d, -WALL, WALL, s + k, 5.2, { every: 2.4, thick: 0.07, tint: inks.ochre, across: true });
	}
}

/** The great door that closes a hall at `s`, a small one in it where the way goes through; `inward`: 1 if the hall lies beyond it. */
export function end(d: Hangar, s: number, inward: Side) {
	const at = s + inward * 0.2;
	const beside = OUTER - DOOR.half;
	const put = (u: number, h: number, wide: number, high: number) => d.box(at, u, h, [0.4, high, wide], Kind.shutter, inks.wall);
	for (const side of sides) put(side * (DOOR.half + beside / 2), -DEEP, beside, FULL);
	put(0, -DEEP, 2 * DOOR.half, DEEP);
	put(0, DOOR.high, 2 * DOOR.half, HIGH - DOOR.high);
	// Its frame, a lamp over it, and the ribs that stiffen the whole.
	const face = s + inward * 0.5;
	for (const side of sides) d.box(face, side * (DOOR.half + 0.17), 0, [0.36, DOOR.high + 0.34, 0.34], Kind.stripe, inks.hazard);
	d.box(face, 0, DOOR.high, [0.36, 0.34, 2 * DOOR.half], Kind.stripe, inks.hazard);
	d.box(face, 0, DOOR.high + 0.55, [0.2, 0.16, 1.1], Kind.lamp, inks.lamp);
	for (let k = -3; k <= 3; k++) if (k) d.box(face, k * 5.6, -DEEP, [0.36, FULL - 2, 0.5], Kind.beam, inks.steel);
	for (const h of [-DEEP + 5, 6.2, 12.4]) d.box(face, 0, h, [0.3, 0.44, 2 * WALL], Kind.beam, inks.steel);
}
