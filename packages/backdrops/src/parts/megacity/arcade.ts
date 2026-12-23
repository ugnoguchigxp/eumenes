/**
 * A shopping street within a building: shops on three floors along two galleries, under a vault of
 * glass on steel ribs, with walks from side to side, escalators and large lit boards over the middle.
 */
import {
	ENTRY,
	ESCALATOR,
	escalator,
	framesOf,
	frameOf,
	railing,
	runOf,
} from "./hall";
import {
	BARE,
	Kind,
	Shop,
	Sign,
	inks,
	sections,
	type ShopKind,
	type Side,
	type Stretch,
	type Tint,
} from "./kinds";
import { groundFloor, type Front } from "./ground";
import { gateTone } from "./landmark";
import { between, neonTone } from "./neon";
import { groundOf, shopTints, type Lot } from "./shops";
import { hash, randomOf, scale, type Draft } from "./writer";

const WALL = sections.arcade.right;
/** Metres up to its two galleries, and from the middle to their edge. */
export const FLOORS = [4.4, 8.4] as const;
export const EDGE = 5.4;
const SLAB = 0.32;
/** How high its shops are on the ground, below their boards. */
const LOW = 2.7;
/** Where the vault springs from the walls, and how much higher its middle is. */
const SPRING = 12.6;
const RISE = 4.2;
const PANES = 8;
/** The line of light along its galleries. */
const lines: readonly Tint[] = [
	[0.5, 0.66, 0.7],
	[0.74, 0.52, 0.3],
	[0.68, 0.42, 0.6],
];
const walls: readonly Tint[] = [
	[0.33, 0.3, 0.29],
	[0.29, 0.29, 0.32],
	[0.31, 0.26, 0.26],
];
/** What is upstairs. */
const upper: readonly ShopKind[] = [
	Shop.eatery,
	Shop.workshop,
	Shop.lodging,
	Shop.eatery,
	Shop.clinic,
];

/** One plot of its shops, on all three floors. */
export function arcadeFront(
	draft: Draft,
	seg: Stretch,
	side: Side,
	lot: Lot,
	seen: ShopKind[],
) {
	const { road } = draft;
	const key = Math.round(lot.from * 16);
	const random = randomOf(road.seed, key, side, 14);
	const ground = groundOf(road, seg, side, lot);
	const { wide, cell } = ground;
	const s = (lot.from + lot.to) / 2;
	const wall = walls[hash(road.seed, seg.from, 94) % walls.length]!;
	const deep = 9;
	const out = (from: number) => lot.u - side * from;
	const front: Front = {
		draft,
		side,
		lot,
		bend: 0,
		u: lot.u,
		floor: LOW,
		deep,
		near: true,
		market: false,
		neon: true,
		tone: neonTone,
		sAt: (col, across, off = 0) =>
			s + (col + across / 2) * cell - wide / 2 + off,
		out,
		half: (across) => (across * cell) / 2,
		random,
	};
	draft.block.fronts.push({
		side,
		from: lot.from,
		to: lot.to,
		u: lot.u,
		bend: 0,
		width: wide,
	});
	draft.box(
		s,
		out(-deep / 2),
		-4,
		[wide + 0.02, SPRING + RISE + 5, deep],
		Kind.wall,
		scale(wall, 0.9 + random() * 0.2),
		{ flag: BARE },
	);
	groundFloor(front, ground, wall, seen);
	between(front, ground);
	for (const [floor, y] of FLOORS.entries())
		for (const bay of ground.bays) {
			const at = front.sAt(bay.col, bay.cols);
			// (No room behind a front is made wider.)
			const long = Math.min(bay.cols * cell - 0.4, 9);
			if (long < 2.4) continue;
			const pick = hash(road.seed, key, side, bay.col, floor, 95);
			const kind = upper[pick % upper.length]!;
			const lit = shopTints[kind];
			const board = neonTone(random(), random());
			const high = floor ? 2.7 : 2.5;
			draft.shop(at, out(-0.15), y, [long, high, 0.4], kind, lit);
			draft.box(
				at,
				out(0.16),
				y + high + 0.04,
				[long + 0.1, 0.9, 0.3],
				Kind.sign,
				board.colour,
				{ sign: Sign.head, flag: board.flag },
			);
			const reach = long / 2;
			draft.glow(side, at - reach, at + reach, y, y + high, lit, 0.7);
			draft.glow(
				side,
				at - reach,
				at + reach,
				y + high,
				y + high + 0.9,
				board.mean,
				0.8,
			);
			for (const end of [-1, 1])
				draft.box(
					at + end * (reach + 0.1),
					out(0.1),
					y,
					[0.2, high + 1, 0.3],
					Kind.metal,
					inks.concrete,
				);
		}
	blades(front, ground.bays, seg);
}

/** Small boards hung below the first gallery, to be read from along the street. */
function blades(
	{ draft, side, sAt, out, random }: Front,
	bays: readonly { col: number; cols: number }[],
	seg: Stretch,
) {
	const every = frameOf("arcade");
	for (const { col, cols } of bays) {
		const s = sAt(col, cols, (random() - 0.5) * 1.6);
		const board = neonTone(random(), random() * 0.8);
		const off = (s - seg.from - ENTRY) / every;
		// (A pillar of the galleries stands at every frame.)
		if (cols < 3 || Math.abs(off - Math.round(off)) * every < 0.5) continue;
		draft.box(s, out(1.2), 3.2, [0.14, 0.74, 1], Kind.sign, board.colour, {
			sign: Sign.head,
			flag: board.flag,
		});
		for (const end of [-0.35, 0.35])
			draft.box(
				s,
				out(1.2 + end),
				3.94,
				[0.03, 0.2, 0.03],
				Kind.metal,
				inks.dark,
			);
		draft.glow(side, s - 0.6, s + 0.6, 3.1, 3.9, board.mean, 0.7);
	}
}

/** Where its two escalators come up to the first gallery, one on either side: the `s` of their feet and which way they go. */
export function risers(seed: number, seg: Stretch) {
	const long = seg.to - seg.from;
	const run = runOf(FLOORS[0]);
	const side: Side = hash(seed, seg.from, 96) % 2 ? 1 : -1;
	return ([side, -side] as Side[]).map((side, i) => {
		const middle = seg.from + long * (i ? 0.68 : 0.27);
		const way: Side = i ? -1 : 1;
		return { side, way, s: middle - (way * run) / 2, run };
	});
}

/** What spans it from side to side, block by block. */
export function arcade(draft: Draft, seg: Stretch, from: number, to: number) {
	const { seed } = draft.road;
	const every = frameOf("arcade");
	const line = lines[hash(seed, seg.from, 97) % lines.length]!;
	const ways = risers(seed, seg);
	const [s, long] = [(from + to) / 2, to - from];
	for (const side of [-1, 1] as Side[]) {
		for (const [floor, y] of FLOORS.entries()) {
			const deep = WALL + 0.2 - EDGE;
			draft.box(
				s,
				side * (EDGE + deep / 2),
				y - SLAB,
				[long, SLAB, deep],
				Kind.wall,
				inks.concrete,
				{ flag: BARE },
			);
			draft.box(
				s,
				side * (EDGE - 0.04),
				y - SLAB - 0.05,
				[long, SLAB + 0.12, 0.08],
				Kind.metal,
				inks.dark,
			);
			draft.box(
				s,
				side * (EDGE - 0.1),
				y - SLAB + 0.02,
				[long, 0.07, 0.05],
				Kind.lamp,
				line,
			);
			const gaps = floor
				? []
				: ways
						.filter((way) => way.side === side)
						.map(({ s, way, run }) => s + way * (run + 0.8))
						.map((at) => ({ from: at - 0.8, to: at + 0.8 }));
			railing(draft, side * (EDGE + 0.06), y, from, to, gaps);
			for (let at = Math.ceil(from / 3) * 3; at < to; at += 3)
				draft.box(
					at,
					side * (EDGE + 0.75),
					y - SLAB - 0.07,
					[1.7, 0.07, 0.12],
					Kind.lamp,
					inks.warm,
				);
		}
		draft.glow(side, from, to, FLOORS[0] - 0.45, FLOORS[0], line, 0.5);
	}
	for (const { side, way, s, run } of ways) {
		const u = side * (EDGE - ESCALATOR / 2 - 0.1);
		draft.hold(s + (way * run) / 2, u, run + 2, ESCALATOR);
		const top = s + way * (run + 0.8);
		if (s < from || s >= to) continue;
		escalator(draft, s, u, way, FLOORS[0], line);
		const slab = [1.6, SLAB, ESCALATOR + 0.1] as const;
		draft.box(top, u, FLOORS[0] - SLAB, slab, Kind.metal, inks.concrete);
		railing(draft, u - (side * ESCALATOR) / 2, FLOORS[0], top - 0.8, top + 0.8);
	}
	const last = seg.to - ENTRY;
	for (const { i, s } of framesOf(seg, from, to)) {
		vault(draft, s, every);
		pillars(draft, s);
		over(draft, seg, i, s + every / 2);
	}
	if (last >= from && last < to) pillars(draft, last);
	furniture(draft, seg, from, to);
}

/** How high the vault is over a place `u` from the middle. */
export const vaultAt = (u: number) =>
	SPRING + RISE * (1 - (u / (WALL + 0.1)) ** 2);
/** A length of the vault from its rib at `s` to the next one: the rib, its tie, the glass and two rows of lamps. */
function vault(draft: Draft, s: number, long: number) {
	const half = WALL + 0.1;
	const wide = (2 * half) / PANES;
	for (let i = 0; i < PANES; i++) {
		const [a, b] = [-half + i * wide, -half + (i + 1) * wide];
		const shear = (vaultAt(b) - vaultAt(a)) / wide;
		const h = (vaultAt(a) + vaultAt(b)) / 2;
		const look = { yaw: Math.PI / 2, shear };
		const u = (a + b) / 2;
		draft.box(
			s + long / 2,
			u,
			h,
			[wide, 0.08, long],
			Kind.glass,
			inks.dark,
			look,
		);
		draft.box(
			s,
			u,
			h - 0.42,
			[wide + 0.05, 0.44, 0.22],
			Kind.metal,
			inks.concrete,
			look,
		);
	}
	draft.box(s, 0, SPRING, [0.07, 0.07, half * 2], Kind.metal, inks.dark);
	for (const side of [-1, 1]) {
		draft.box(
			s + long / 2,
			side * (WALL - 0.2),
			SPRING - 0.35,
			[long + 0.02, 0.45, 0.5],
			Kind.wall,
			inks.concrete,
			{ flag: BARE },
		);
		draft.box(s, side * 2.6, 11.33, [0.04, 1.35, 0.04], Kind.cable, inks.dark);
		draft.box(
			s + long / 2,
			side * 2.6,
			11.2,
			[long * 0.74, 0.1, 0.18],
			Kind.lamp,
			inks.warm,
		);
		draft.box(
			s + long / 2,
			side * 2.6,
			11.31,
			[long, 0.05, 0.08],
			Kind.metal,
			inks.dark,
		);
	}
}
/** The pillars that carry the galleries. */
function pillars(draft: Draft, s: number) {
	for (const side of [-1, 1]) {
		const u = side * (EDGE + 0.32);
		draft.hold(s, u, 0.36, 0.36);
		draft.round(
			s,
			u,
			0,
			[0.3, FLOORS[1] - SLAB, 0.3],
			Kind.metal,
			inks.concrete,
		);
		draft.round(s, u, 0, [0.44, 0.3, 0.44], Kind.metal, inks.dark);
	}
}

/** What hangs over the middle of a frame: a lit board, cloth, or a walk from gallery to gallery. */
function over(draft: Draft, seg: Stretch, i: number, s: number) {
	const { seed } = draft.road;
	const random = randomOf(seed, seg.from, i, 98);
	const what = (i + (hash(seed, seg.from, 99) % 4)) % 4;
	if (what === 0) {
		const board = gateTone(seed, seg.from + i * 7);
		const [tall, wide] = [2.9, 5.2];
		const low = 7.4;
		draft.box(s, 0, low, [0.34, tall, wide], Kind.sign, board.colour, {
			sign: Sign.wide,
			flag: board.flag,
		});
		for (const h of [low - 0.1, low + tall])
			draft.box(s, 0, h, [0.44, 0.1, wide + 0.2], Kind.metal, inks.dark);
		for (const u of [-wide * 0.4, wide * 0.4])
			draft.box(
				s,
				u,
				low + tall,
				[0.04, vaultAt(u) - low - tall, 0.04],
				Kind.cable,
				inks.dark,
			);
		for (const side of [-1, 1] as Side[])
			draft.glow(side, s - 2.8, s + 2.8, low, low + tall, board.mean, 0.35);
	} else if (what === 2) {
		// A walk, with a board on either side of it.
		const y = FLOORS[1];
		draft.box(s, 0, y - SLAB, [2.4, SLAB, EDGE * 2], Kind.wall, inks.concrete, {
			flag: BARE,
		});
		const board = neonTone(random(), random() * 0.8);
		for (const end of [-1, 1]) {
			draft.box(
				s + end * 1.2,
				0,
				y + 1.02,
				[0.09, 0.07, EDGE * 2],
				Kind.metal,
				inks.rail,
			);
			for (const h of [0.2, 0.6])
				draft.box(
					s + end * 1.2,
					0,
					y + h,
					[0.04, 0.04, EDGE * 2],
					Kind.metal,
					inks.dark,
				);
			draft.box(
				s + end * 1.32,
				0,
				y - 0.62,
				[0.14, 1.1, 6.4],
				Kind.sign,
				board.colour,
				{ sign: Sign.head, flag: board.flag },
			);
		}
		draft.box(s, 0, y - SLAB - 0.08, [0.14, 0.08, 6], Kind.lamp, inks.warm);
	} else if (what === 3) {
		draft.box(s, 0, 11, [0.04, 0.04, EDGE * 2 + 3], Kind.cable, inks.dark);
		const cloth = scale(neonTone(random(), 0).colour, 0.75);
		for (let k = -1; k <= 1; k++) {
			const tall = 2.3 + random() * 0.8;
			draft.box(s, k * 1.7, 11 - tall, [0.03, tall, 1], Kind.sign, cloth, {
				sign: Sign.cloth,
			});
		}
	}
}

/** Benches and green along the galleries' edge, out of the way of those who walk. */
function furniture(draft: Draft, seg: Stretch, from: number, to: number) {
	if (draft.coarse) return;
	const every = 9;
	for (let s = Math.ceil(from / every) * every; s < to; s += every) {
		const random = randomOf(draft.road.seed, s, 100);
		if (Math.min(s - seg.from, seg.to - s) < ENTRY + 2 || random() < 0.25)
			continue;
		const side: Side = random() < 0.5 ? 1 : -1;
		const u = side * (EDGE - 0.7);
		// (All of it in this block, whose claims alone are known here.)
		if (s - 2.2 < from || s + 2.2 > to || !draft.claim(s, u, 4.2, 0.8))
			continue;
		draft.prop("planter", s - 1.1, u, 0, {
			turn: random() < 0.5 ? Math.PI : 0,
		});
		draft.foot(s - 1.1, u, [1.6, 0.55, 0.8], inks.leaf);
		bench(draft, s + 1, u, 1.8);
	}
}
/** A bench `long` metres along the road, a line of light under its seat. */
export function bench(draft: Draft, s: number, u: number, long: number) {
	draft.box(s, u, 0.4, [long, 0.09, 0.46], Kind.metal, [0.44, 0.33, 0.24]);
	draft.box(s, u, 0.34, [long * 0.94, 0.05, 0.3], Kind.lamp, inks.warm);
	for (const end of [-0.38, 0.38])
		draft.box(s + end * long, u, 0, [0.12, 0.36, 0.4], Kind.metal, inks.dark);
	draft.foot(s, u, [long, 0.46, 0.46], inks.dark);
}
