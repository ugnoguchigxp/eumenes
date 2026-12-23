/** What lies over the road or the water from the walk: a pavement along the shops there, or a wharf before stores. */
import { BARGE, barge } from "./boats";
import type { Front } from "./ground";
import {
	BARE,
	Kind,
	LAMPS,
	Sign,
	inks,
	liesOpen,
	openSides,
	sections,
	type Side,
	type Stretch,
	type Tint,
	FLOOD,
	FLOODS,
	WHARF,
} from "./kinds";
import { pick } from "./market";
import { randomOf, scale, type Draft } from "./writer";

/** Metres of a wharf to each stack of cargo, and how large one container is. */
const STACKS = 13;
const BOX = [6.1, 2.5, 2.4] as const;
/** Metres of a wharf to each crane, and how high its beam is. */
const CRANES = 78;
const BEAM = 7.4;
/** Metres of a wharf to each place for a barge. */
const BERTHS = 41;
/** Paint on containers and store doors, greyed by the weather. */
const paints: Tint[] = [
	[0.25, 0.1, 0.085],
	[0.28, 0.19, 0.08],
	[0.09, 0.14, 0.19],
	[0.11, 0.16, 0.13],
	[0.2, 0.19, 0.18],
];

/** Whether the houses on `side` stand over water: no one can walk up to them but from a wharf. */
export const overWater = (seg: Stretch, side: Side) =>
	sections[seg.district].beyond === "canal" &&
	liesOpen(sections[seg.district], seg.open, side);

/** The ground before the houses over there, and on a wharf the cargo. */
export function bank(draft: Draft, seg: Stretch, from: number, to: number) {
	for (const side of openSides(seg)) bankOn(draft, seg, side, from, to);
}
function bankOn(
	draft: Draft,
	seg: Stretch,
	side: Side,
	from: number,
	to: number,
) {
	const { far, beyond } = sections[seg.district];
	const { bend } = seg;
	const { road } = draft;
	const canal = beyond === "canal";
	const deep = WHARF;
	const stretch = (u: number) => 1 - bend * u;
	const u = side * (far - deep / 2 + 0.2);
	const pieces = Math.ceil((to - from) / 4);
	const long = (to - from) / pieces;
	for (let i = 0; i < pieces; i++) {
		const s = from + (i + 0.5) * long;
		const shear = road.at(s).grade / stretch(u);
		const look = { bend, shear, flag: BARE };
		const wide = (long + 0.04) * stretch(u);
		const foot = canal ? -3 : -0.4;
		draft.box(
			s,
			u,
			foot,
			[wide, -foot, deep + 0.4],
			Kind.wall,
			inks.concrete,
			look,
		);
		if (!canal) continue;
		// Its edge, striped where boats lie, and a fender below.
		const edge = side * (far - deep + 0.12);
		draft.box(
			s,
			edge,
			0,
			[(long + 0.04) * stretch(edge), 0.22, 0.3],
			Kind.metal,
			i % 3 ? inks.concrete : inks.rail,
			{ bend, shear },
		);
		if (i % 2)
			draft.box(
				s,
				side * (far - deep - 0.12),
				-1.9,
				[0.35, 1.7, 0.25],
				Kind.metal,
				inks.dark,
			);
	}
	if (draft.coarse) return;
	if (!canal) return pavement(draft, seg, from, to);
	for (let s = Math.ceil(from / CRANES) * CRANES; s < to; s += CRANES)
		if (s > seg.from + 6 && s < seg.to - 6) crane(draft, s, side, far, bend);
	for (let s = Math.ceil(from / BERTHS) * BERTHS; s < to; s += BERTHS) {
		const free = Math.min(s - seg.from, seg.to - s) > BARGE[0] + 2;
		if (!free || randomOf(road.seed, s, side, 65)() < 0.4) continue;
		barge(draft, s, side * (far - WHARF - BARGE[1] - 0.7), road.seed + s);
	}
	// Floodlights: the wharf is a place of work, and what lights it lies on the water too.
	for (let s = Math.ceil(from / FLOODS) * FLOODS; s < to; s += FLOODS) {
		const at = side * (far - 0.8);
		draft.box(s, at, FLOOD, [1.1, 0.12, 0.34], Kind.lamp, inks.warm, { bend });
		draft.box(
			s,
			side * (far - 0.4),
			FLOOD + 0.12,
			[0.08, 0.08, 0.9],
			Kind.metal,
			inks.dark,
		);
		const half = 1.5 / stretch(at);
		draft.glow(side, s - half, s + half, 0.2, FLOOD, inks.warm, 0.16);
		draft.glow(side, s - half, s + half, FLOOD - 0.3, FLOOD, inks.warm, 0.7);
	}
	for (let k = Math.ceil(from / STACKS); k * STACKS < to; k++) {
		const random = randomOf(road.seed, k, side, 61);
		const s = k * STACKS;
		const at = side * (far - 1.9);
		const half = BOX[0] / 2 / stretch(at) + 0.3;
		const high = 1 + Math.floor(random() * 2.4);
		// (A crane has its own place.)
		const off = Math.abs(s - Math.round(s / CRANES) * CRANES);
		if (random() < 0.25 || s - half < seg.from || s + half > seg.to) continue;
		if (off < half + 2) continue;
		for (let i = 0; i < high; i++)
			draft.box(
				s + (random() - 0.5) * 0.3,
				at,
				i * BOX[1],
				BOX,
				Kind.metal,
				scale(pick(paints, random()), 0.85 + random() * 0.3),
				{ yaw: (random() - 0.5) * 0.03 },
			);
	}
}

/**
 * What tells a pavement from afar, where one looks along it so flat that it is a mere line: the rail
 * along its kerb, lamps, and a tree halfway between them.
 */
function pavement(draft: Draft, seg: Stretch, from: number, to: number) {
	const { open: side, bend } = seg;
	const { road } = draft;
	const kerb = sections[seg.district].far - WHARF;
	const at = (inward: number) => side * (kerb + inward);
	// (As many as the kerb is long there: in a bend that is far more, or less, than the road.)
	const long = 1 - bend * at(0.3);
	const all = (to - from) * long;
	const rails = all < 1.3 ? 0 : Math.round(all / 2);
	const step = (to - from) / rails;
	for (let i = 0; i < rails; i++)
		// (Now and then a way through.)
		if (i % 8 !== 5)
			draft.prop("rail", from + (i + 0.5) * step, at(0.3), 0, {
				size: [(step * long) / 2, 1, 1],
				tint: inks.rail,
			});
	const half = LAMPS / 2;
	for (let s = Math.ceil(from / half) * half; s < to; s += half) {
		if (s % LAMPS) {
			draft.prop("lamp", s, at(0.75), 0, { tint: inks.dark });
			continue;
		}
		if (Math.min(s - seg.from, seg.to - s) < 3) continue;
		const random = randomOf(road.seed, s, side, 66);
		const tall = 2.1 + random() * 0.5;
		draft.prop("planter", s, at(1), 0);
		draft.round(s, at(1), 0.5, [0.17, tall, 0.17], Kind.metal, inks.rust);
		for (const [along, out, up, wide] of [
			[-0.75, 0.2, -0.1, 1.9],
			[0.7, -0.25, 0.1, 2],
			[0, 0.35, 0.9, 2.1],
			[0.15, -0.1, 1.7, 1.5],
		] as const)
			draft.round(
				s + along * (0.8 + random() * 0.4),
				at(1 + out),
				0.1 + tall + up,
				[wide * (0.9 + random() * 0.25), 1.25, wide],
				Kind.leaf,
				inks.leaf,
			);
	}
}

/** A crane that lifts cargo off the boats: two legs on the wharf, and a beam out over the water. */
function crane(draft: Draft, s: number, side: Side, far: number, bend: number) {
	const random = randomOf(draft.road.seed, s, side, 62);
	const back = side * (far - 0.9);
	const edge = side * (far - WHARF + 0.6);
	const reach = 7;
	const middle = side * (far - WHARF / 2 - reach / 2);
	const yellow = scale(inks.rail, 0.8);
	const part = (
		off: number,
		u: number,
		h: number,
		size: readonly [number, number, number],
		tint = yellow,
	) =>
		draft.box(s + off / (1 - bend * u), u, h, size, Kind.metal, tint, {
			from: s,
		});
	for (const end of [-1.7, 1.7]) {
		part(end, back, 0, [0.34, BEAM, 0.34]);
		part(end, edge, 0, [0.4, BEAM, 0.4]);
		part(end, (back + edge) / 2, 0.5, [0.26, 0.3, WHARF - 1.2]);
		part(end, middle, BEAM, [0.4, 0.62, WHARF + reach]);
	}
	for (const u of [back, edge, side * (far - WHARF - reach + 0.6)])
		part(0, u, BEAM + 0.1, [3.6, 0.42, 0.4]);
	// Its trolley, with a container on the ropes.
	const at = side * (far - WHARF - 1.5 - random() * 3.5);
	const low = 2.2 + random() * 2.2;
	part(0, at, BEAM + 0.55, [3.4, 0.7, 1.5], inks.dark);
	for (const end of [-1.4, 1.4])
		part(
			end,
			at,
			low + BOX[1],
			[0.05, BEAM - low - BOX[1] + 0.6, 0.05],
			inks.dark,
		);
	part(0, at, low, BOX, pick(paints, random()));
	for (const u of [edge, side * (far - WHARF - reach + 1.4)])
		draft.box(s, u, BEAM - 0.08, [1.5, 0.1, 0.3], Kind.lamp, inks.warm, {
			from: s,
		});
}

/** A store on a wharf: a high door with its number, shut, or drawn up with the light on inside. */
export function store(front: Front, at: number, span: number) {
	const { draft, side, lot, bend, floor, out, random } = front;
	const width = Math.min(7, span - 0.9);
	const high = floor + 1.2;
	const drawn = random() < 0.6;
	/** From how high the door hangs. */
	const foot = drawn ? high * (0.62 + random() * 0.2) : 0;
	const door = pick(paints, random());
	const reach = width / 2 / lot.stretch;
	if (drawn) {
		draft.box(
			at,
			out(0.04),
			0,
			[width, foot + 0.1, 0.1],
			Kind.lamp,
			inks.warm,
			{ bend, flag: BARE },
		);
		// Some of its load stands before that.
		for (const end of [-1, 1]) {
			const wide = width * (0.16 + random() * 0.2);
			draft.box(
				at + (end * width * (0.14 + random() * 0.14)) / lot.stretch,
				out(0.12),
				0,
				[wide, foot * (0.35 + random() * 0.4), 0.12],
				Kind.crate,
				scale(pick(paints, random()), 0.75),
				{ bend },
			);
		}
	}
	draft.box(at, out(0.06), foot, [width, high - foot, 0.16], Kind.crate, door, {
		bend,
	});
	draft.box(
		at,
		out(0.22),
		high,
		[width + 0.5, 0.4, 0.5],
		Kind.metal,
		inks.concrete,
		{ bend },
	);
	if (!drawn) {
		const mark = Math.min(2.8, width * 0.5);
		draft.box(
			at,
			out(0.17),
			high * 0.4,
			[mark, mark * 0.55, 0.06],
			Kind.sign,
			door,
			{ sign: Sign.mark, bend },
		);
	}
	draft.box(
		at,
		out(0.5),
		high - 0.1,
		[width * 0.45, 0.1, 0.16],
		Kind.lamp,
		inks.warm,
		{ bend },
	);
	draft.glow(
		side,
		at - reach,
		at + reach,
		0.2,
		drawn ? foot : high,
		inks.warm,
		drawn ? 1.3 : 0.5,
	);
}
