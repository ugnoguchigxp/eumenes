/**
 * A station within a building: the way runs along a platform, on one side the gates, machines, stairs
 * and shops, on the other two tracks behind beams of light, and a second platform beyond them. No train
 * ever comes.
 */
import { ENTRY, escalator, frameOf, framesOf, railing, runOf } from "./hall";
import { bench } from "./arcade";
import {
	BARE,
	Bore,
	Kind,
	Shop,
	Sign,
	TRACKS,
	inks,
	sections,
	type ShopKind,
	type Side,
	type Stretch,
	type Tint,
} from "./kinds";
import { gateTone } from "./landmark";
import { casings, pick } from "./market";
import type { Front } from "./ground";
import { shop } from "./shop-front";
import { hash, randomOf, toneOf, type Draft, type Look } from "./writer";

const { closed: WALL, right: EDGE, far: FAR, roof } = sections.station;
/** How high its roof is, and from which height and over how many metres it slants up to that. */
const HIGH = roof! - 1;
const SLANT = 2.8;
/** Metres down to the tracks. */
const DOWN = 1.25;
/** Metres from the middle to the edge of the other platform. */
const OTHER = 13.1;
/** Between the tracks stand its pillars. */
const MIDDLE = (TRACKS[0] + TRACKS[1]) / 2;
/** How far up its escalators go. */
const UP = 4.4;
const BAY = frameOf("station");
/** The colour of its line, on its walls, at its edge and on its gates. */
const lines: readonly Tint[] = [
	[0.34, 0.62, 0.64],
	[0.76, 0.6, 0.28],
	[0.66, 0.4, 0.66],
];
/** Its concrete is paler than the streets': the lamps have to light it. */
const stone: Tint = [0.5, 0.485, 0.475];
const steel: Tint = [0.5, 0.52, 0.54];
const amber: Tint = [0.76, 0.56, 0.24];
/** What there is along its wall, one after the other. */
const rows = [
	["bills", "machines", "gates", "shop", "stairs", "bills", "shop"],
	["shop", "stairs", "gates", "machines", "bills", "shop", "bills"],
	["bills", "shop", "machines", "gates", "stairs", "shop", "bills"],
] as const;
type What = (typeof rows)[number][number];

/** What of a station every part of it needs. */
type Place = {
	draft: Draft;
	seg: Stretch;
	line: Tint;
	/** The place `inward` metres from the middle towards the tracks. */
	at(inward: number): number;
	box(
		s: number,
		inward: number,
		h: number,
		size: readonly [number, number, number],
		kind: number,
		tint: Tint,
		look?: Look,
	): void;
};
const bare = { flag: BARE };

export function station(draft: Draft, seg: Stretch, from: number, to: number) {
	const { seed } = draft.road;
	const { open } = seg;
	const line = lines[hash(seed, seg.from, 101) % lines.length]!;
	const at = (inward: number) => open * inward;
	const place: Place = {
		draft,
		seg,
		line,
		at,
		box: (s, inward, h, size, kind, tint, look) =>
			draft.box(s, at(inward), h, size, kind, tint, look),
	};
	const row = rows[hash(seed, seg.from, 102) % rows.length]!;
	for (const { i, s } of framesOf(seg, from, to)) {
		walls(place, s, s + BAY);
		roofOver(place, s);
		along(place, i, s + BAY / 2, row[i % row.length]!);
		beyond(place, i, s + BAY / 2);
	}
	for (const [start, end] of [
		[seg.from, seg.from + ENTRY],
		[seg.to - ENTRY, seg.to],
	] as const)
		if (start >= from && start < to) {
			walls(place, start, end);
			platform(place, (start + end) / 2, ENTRY);
			bill(place, (start + end) / 2, -WALL + 0.14, 1.1, [2.9, 1.9], start);
		}
	if (seg.from === from) trackEnd(place, from, 1);
	if (seg.to === to) trackEnd(place, to, -1);
	guards(place, from, to);
	bed(place, from, to);
}

/** The walls on both sides from `a` to `b`, with the line's colour along the near one. */
function walls({ draft, seg, line, box }: Place, a: number, b: number) {
	const [s, long, deep] = [(a + b) / 2, b - a, 9];
	for (const [inward, side] of [
		[-WALL, -seg.open],
		[FAR, seg.open],
	] as [number, Side][]) {
		box(
			s,
			inward + (Math.sign(inward) * deep) / 2,
			-4,
			[long + 0.02, roof! + 6, deep],
			Kind.wall,
			stone,
			bare,
		);
		draft.block.fronts.push({
			side,
			from: a,
			to: b,
			u: seg.open * inward,
			bend: 0,
			width: long,
		});
	}
	box(s, -WALL + 0.04, 3.3, [long, 0.2, 0.08], Kind.metal, line);
	// Ducts and pipes over the heads, near and over there.
	for (const [inward, h, thick, tint] of [
		[-WALL + 0.35, 6.3, 0.4, steel],
		[-WALL + 0.22, 5.85, 0.16, inks.rust],
		[FAR - 0.3, 6.2, 0.34, inks.rust],
		[FAR - 0.24, 5.7, 0.2, inks.dark],
	] as const)
		box(s, inward, h, [long, thick, thick], Kind.pipe, tint);
}

/** A bay of the roof: flat over the middle, slanting down to both walls, on beams that go on down them; its rows of lamps. */
function roofOver({ draft, seg, box }: Place, s: number) {
	const middle = s + BAY / 2;
	const [near, over] = [-WALL + SLANT, FAR - SLANT];
	box(
		middle,
		(near + over) / 2,
		HIGH,
		[BAY + 0.02, 0.9, over - near + 0.1],
		Kind.wall,
		stone,
		bare,
	);
	const slants = [
		[-WALL + SLANT / 2, seg.open],
		[FAR - SLANT / 2, -seg.open],
	] as const;
	const h = HIGH - SLANT / 2;
	for (const [inward, shear] of slants)
		box(middle, inward, h, [SLANT + 0.1, 1.2, BAY + 0.02], Kind.wall, stone, {
			...bare,
			yaw: Math.PI / 2,
			shear,
		});
	for (const off of [0, BAY / 2]) {
		box(
			s + off,
			(near + over) / 2,
			HIGH - 0.6,
			[0.6, 0.62, over - near],
			Kind.wall,
			stone,
			bare,
		);
		for (const [inward, shear] of slants)
			box(s + off, inward, h - 0.6, [SLANT, 0.62, 0.6], Kind.wall, stone, {
				...bare,
				yaw: Math.PI / 2,
				shear,
			});
		box(
			s + off,
			FAR - 0.2,
			0,
			[0.6, HIGH - SLANT, 0.4],
			Kind.wall,
			stone,
			bare,
		);
		for (const inward of [near - 0.1, 2.6, over + 0.1])
			box(
				s + off + BAY / 4,
				inward,
				HIGH - 0.16,
				[BAY / 2 - 0.9, 0.12, 0.24],
				Kind.lamp,
				inks.warm,
			);
	}
	// Between the tracks a pillar, its head spread under the roof.
	box(s, MIDDLE, -DOWN, [1, HIGH + DOWN, 0.7], Kind.wall, stone, bare);
	for (const end of [-1, 1])
		box(s, MIDDLE + end * 0.9, HIGH - 1.7, [1.3, 1.2, 0.6], Kind.wall, stone, {
			...bare,
			yaw: Math.PI / 2,
			shear: end * seg.open * 0.9,
		});
	box(s, MIDDLE, 1.4, [1.04, 0.9, 0.74], Kind.metal, inks.rail);
	for (const track of TRACKS)
		draft.box(
			middle,
			seg.open * track,
			5.4,
			[BAY, 0.05, 0.05],
			Kind.cable,
			inks.dark,
		);
}

/** A lit advertisement on a wall, [wide, tall], its foot at `h`. */
function bill(
	{ draft, seg, box }: Place,
	s: number,
	inward: number,
	h: number,
	[wide, tall]: readonly [number, number],
	key: number,
) {
	const board =
		hash(key, 103) % 5 < 2
			? gateTone(draft.road.seed, key)
			: toneOf((hash(key, 104) % 97) / 97, (hash(key, 105) % 97) / 97);
	box(s, inward, h, [wide, tall, 0.14], Kind.sign, board.colour, {
		sign: Sign.wide,
		flag: board.flag,
	});
	for (const foot of [h - 0.08, h + tall])
		box(s, inward, foot, [wide + 0.16, 0.08, 0.2], Kind.metal, steel);
	const side = (inward < 0 ? -seg.open : seg.open) as Side;
	draft.glow(side, s - wide / 2, s + wide / 2, h, h + tall, board.mean, 0.9);
}

/** What stands along the near wall in the bay about `s`, and the board that hangs over the platform there. */
function along(place: Place, i: number, s: number, what: What) {
	const { draft, seg, line, box } = place;
	({ bills, machines, gates, shop: kiosk, stairs })[what](place, i, s);
	// Where to go: read from along the platform.
	const low = 4.25;
	const wide = i % 2 ? 5.4 : 3.4;
	const middle = i % 2 ? -1.1 : -2.4;
	box(s, middle, low, [0.18, 0.84, wide], Kind.sign, amber, {
		sign: Sign.head,
	});
	box(s, middle, low - 0.07, [0.24, 0.07, wide], Kind.metal, line);
	const hung = i % 2 ? [middle - 2, middle + 2] : [middle - 1.2, middle + 1.2];
	for (const inward of hung)
		box(
			s,
			inward,
			low + 0.84,
			[0.05, HIGH - low - 1, 0.05],
			Kind.metal,
			inks.dark,
		);
	if (i % 2) return;
	// The next trains, in lines of light.
	box(s, 1.35, low - 0.1, [0.24, 1, 2.3], Kind.sign, [0.3, 0.56, 0.58], {
		sign: Sign.wide,
	});
	for (const inward of [0.6, 2.1])
		box(
			s,
			inward,
			low + 0.9,
			[0.05, HIGH - low - 1, 0.05],
			Kind.metal,
			inks.dark,
		);
	draft.glow(seg.open, s - 1, s + 1, low, low + 0.8, line, 0.2);
}

/** Large advertisements over a bench, and a machine for drinks. */
function bills(place: Place, _: number, s: number) {
	const { draft, seg, at } = place;
	const random = randomOf(draft.road.seed, Math.round(s), 106);
	for (const off of [-3.7, -1.1, 1.5])
		bill(
			place,
			s + off,
			-WALL + 0.14,
			0.95,
			[2.1, 2.05],
			Math.round(s + off * 9),
		);
	bench(draft, s - 1.1, at(-WALL + 0.7), 3.4);
	const u = at(-WALL + 0.12);
	for (const off of [3.5, 4.7])
		draft.prop("vending", s + off, u, 0, { tint: pick(casings, random()) });
	draft.prop("bin", s + 5.55, u, 0, { tint: inks.dark });
	draft.glow(-seg.open as Side, s + 3, s + 5, 0.6, 1.8, inks.cold, 0.5);
}
/** Where one buys a ticket: a row of machines with lit faces, under the map of the lines. */
function machines({ draft, seg, line, at, box }: Place, _: number, s: number) {
	for (let k = 0; k < 6; k++) {
		const here = s - 3.5 + k * 1.4;
		box(here, -WALL + 0.42, 0, [1.02, 1.95, 0.72], Kind.metal, steel);
		box(here, -WALL + 0.8, 1.05, [0.66, 0.52, 0.06], Kind.sign, line, {
			sign: Sign.wide,
			flag: 1,
		});
		box(here, -WALL + 0.83, 0.86, [0.8, 0.06, 0.16], Kind.metal, inks.dark);
		box(here, -WALL + 0.8, 1.72, [0.8, 0.07, 0.05], Kind.lamp, inks.cold);
		draft.foot(here, at(-WALL + 0.42), [1.02, 0.72, 1.95], steel);
	}
	const side = -seg.open as Side;
	draft.glow(side, s - 4, s + 4, 0.9, 1.8, line, 0.6);
	const map: Tint = [0.74, 0.75, 0.74];
	box(s, -WALL + 0.2, 2.12, [8.6, 1.1, 0.16], Kind.sign, map, {
		sign: Sign.wide,
		flag: 1,
	});
	draft.glow(side, s - 4.3, s + 4.3, 2.1, 3.2, map, 0.8);
	box(s, -WALL + 0.45, 3.6, [6, 0.8, 0.2], Kind.sign, amber, {
		sign: Sign.head,
	});
}
/** The gates, and the way out behind them. */
function gates({ draft, seg, line, at, box }: Place, _: number, s: number) {
	const [wide, tall] = [7.4, 3];
	box(s, -WALL + 0.02, 0, [wide, tall, 0.12], Kind.tunnel, stone, {
		flag: Bore.passage,
	});
	for (const end of [-1, 1])
		box(
			s + end * (wide / 2 + 0.2),
			-WALL + 0.25,
			0,
			[0.4, tall + 0.5, 0.6],
			Kind.metal,
			steel,
		);
	box(s, -WALL + 0.25, tall, [wide, 0.5, 0.6], Kind.metal, steel);
	box(s, -WALL + 0.6, tall - 0.06, [wide - 0.4, 0.07, 0.1], Kind.lamp, line);
	box(s, -WALL + 0.62, tall + 0.62, [6.6, 0.95, 0.24], Kind.sign, amber, {
		sign: Sign.head,
		flag: 1,
	});
	const side = -seg.open as Side;
	draft.glow(side, s - 3.6, s + 3.6, 0.2, tall, inks.warm, 0.8);
	draft.glow(side, s - 3.3, s + 3.3, 3.7, 4.6, amber, 0.9);
	const middle = -WALL + 1.75;
	for (let k = 0; k <= 6; k++) {
		const here = s + (k - 3) * 1.12;
		box(here, middle, 0, [0.26, 0.98, 1.7], Kind.metal, steel);
		box(here, middle, 0.98, [0.14, 0.035, 1.5], Kind.lamp, line);
		box(
			here,
			middle + 0.87,
			0.62,
			[0.18, 0.18, 0.05],
			Kind.lamp,
			k % 3 ? line : amber,
		);
		draft.foot(here, at(middle), [0.26, 1.7, 0.98], steel);
		// Its two leaves, shut.
		if (k < 6)
			for (const end of [0.29, 0.83])
				box(here + end, middle, 0.35, [0.44, 0.5, 0.05], Kind.metal, amber);
	}
}
/** Two escalators to the floor above, and the way on from there. */
function stairs({ draft, seg, line, at, box }: Place, _: number, s: number) {
	const run = runOf(UP);
	const way: Side = hash(draft.road.seed, Math.round(s), 107) % 2 ? 1 : -1;
	const foot = s - way * (run / 2 + 1.35);
	const top = foot + way * (run + 1.3);
	for (const [k, inward] of [-WALL + 0.95, -WALL + 2.5].entries())
		escalator(draft, foot, at(inward), way, UP, k ? line : inks.warm);
	const deep = 3.3;
	const edge = -WALL + deep;
	box(
		top,
		-WALL + deep / 2,
		UP - 0.35,
		[2.6, 0.35, deep],
		Kind.wall,
		stone,
		bare,
	);
	box(top, -WALL + deep / 2, UP - 0.42, [1.8, 0.07, 0.2], Kind.lamp, inks.warm);
	box(top + way * 0.9, edge - 0.3, 0, [0.4, UP - 0.35, 0.4], Kind.metal, steel);
	railing(draft, at(edge - 0.06), UP, top - 1.3, top + 1.3);
	box(top, -WALL + 0.02, UP, [2.4, 2.4, 0.12], Kind.tunnel, stone, {
		flag: Bore.passage,
	});
	// Below the landing machines for drinks, and on the wall over the lower end an advertisement.
	const random = randomOf(draft.road.seed, Math.round(s), 109);
	for (const off of [-0.62, 0.62])
		draft.prop("vending", top + off, at(-WALL + 0.12), 0, {
			tint: pick(casings, random()),
		});
	draft.glow(-seg.open as Side, top - 1.1, top + 1.1, 0.6, 1.8, inks.cold, 0.6);
	bill(
		{ draft, seg, line, at, box },
		foot + way * 1.6,
		-WALL + 0.14,
		3.7,
		[4.4, 2.1],
		Math.round(s) + 3,
	);
}
/** A shop let into the wall. */
function kiosk({ draft, seg }: Place, i: number, s: number) {
	const side = -seg.open as Side;
	const u = side * WALL;
	const random = randomOf(draft.road.seed, Math.round(s), 108);
	const [wide, cols] = [9.6, 6];
	const front: Front = {
		draft,
		side,
		lot: { from: s - wide / 2, to: s + wide / 2, u, stretch: 1 },
		bend: 0,
		u,
		floor: 2.9,
		deep: 9,
		near: true,
		market: false,
		neon: false,
		tone: toneOf,
		sAt: (col, across, off = 0) =>
			s + ((col + across / 2) / cols - 0.5) * wide + off,
		out: (from) => u - side * from,
		half: () => 4.8,
		random,
	};
	const seen: ShopKind[] = i < 3 ? [Shop.cafe] : [Shop.convenience];
	shop(front, { col: 0, cols, as: "shop", stall: false }, s, wide, seen);
}

/** `long` metres of the platform over there, about `s`. */
function platform({ box }: Place, s: number, long: number) {
	const deep = FAR - OTHER;
	box(
		s,
		OTHER + deep / 2 + 0.1,
		-DOWN - 0.4,
		[long + 0.02, DOWN + 0.4, deep + 0.2],
		Kind.wall,
		stone,
		bare,
	);
	box(s, OTHER + 0.5, 0, [long, 0.02, 0.36], Kind.metal, inks.rail);
}
/** The other platform, with benches, its name on boards and advertisements all along the wall. */
function beyond(place: Place, i: number, s: number) {
	const { draft, seg, line, at, box } = place;
	platform(place, s, BAY);
	for (const off of [-3, 3])
		bill(place, s + off, FAR - 0.14, 1.2, [4.6, 2.6], Math.round(s + off) + 41);
	bench(draft, s, at(FAR - 1.1), 2.6);
	box(s, OTHER + 0.9, 3.5, [3, 0.76, 0.14], Kind.sign, [0.72, 0.73, 0.72], {
		sign: Sign.head,
		flag: 1,
	});
	box(s, OTHER + 0.9, 3.42, [3, 0.08, 0.18], Kind.metal, line);
	for (const off of [-1.1, 1.1])
		box(s + off, OTHER + 0.9, 4.26, [0.05, 5.6, 0.05], Kind.metal, inks.dark);
	draft.glow(seg.open, s - 1.5, s + 1.5, 3.5, 4.2, [0.72, 0.73, 0.72], 0.3);
	if (i % 2)
		draft.prop("vending", s + 5.4 - 0.4, at(FAR - 0.6), 0, {
			tint: casings[i % casings.length]!,
		});
}

/** What keeps one from the platform's edge: posts, and between them beams of light that go out when a train comes. */
function guards(
	{ draft, seg, line, at, box }: Place,
	from: number,
	to: number,
) {
	const every = 6;
	const u = EDGE - 0.05;
	for (let s = Math.ceil(from / every) * every; s < to; s += every) {
		if (s < seg.from + 1.5 || s > seg.to - 1.5) continue;
		box(s, u, 0, [0.4, 1.36, 0.3], Kind.metal, steel);
		box(s, u, 1.36, [0.46, 0.07, 0.36], Kind.metal, inks.dark);
		box(s, u - 0.17, 0.3, [0.06, 0.9, 0.04], Kind.lamp, line);
		draft.foot(s, at(u), [0.4, 0.3, 1.36], steel);
		if (s + every > seg.to - 1.5) continue;
		for (const h of [0.5, 0.85, 1.2])
			box(s + every / 2, u, h, [every - 0.4, 0.028, 0.028], Kind.lamp, line);
	}
}
/** What bears the platform's edge over the tracks, with a line of light below it. */
function bed({ line, box }: Place, from: number, to: number) {
	const [s, long] = [(from + to) / 2, to - from];
	box(
		s,
		EDGE + 0.32,
		-DOWN - 0.4,
		[long, DOWN + 0.34, 0.44],
		Kind.wall,
		stone,
		bare,
	);
	box(s, EDGE + 0.56, -0.24, [long, 0.05, 0.04], Kind.lamp, line);
}

/** The wall across the tracks at the station's end `b`, and the mouths into which they go on. */
function trackEnd({ draft, line, at, box }: Place, b: number, into: Side) {
	const top = 3.9;
	const [low, high] = [-DOWN, 6.6];
	const half = 2.05;
	const part = (
		x: number,
		[from, to]: readonly [number, number],
		foot: number,
		head: number,
		thick: number,
	) =>
		box(
			b + into * x,
			(from + to) / 2,
			foot,
			[thick, head - foot, to - from],
			Kind.wall,
			stone,
			{ from: b, flag: BARE },
		);
	const bores = TRACKS.map((track) => [track - half, track + half] as const);
	const [first, second] = bores as [
		readonly [number, number],
		readonly [number, number],
	];
	part(0.6, [EDGE - 0.3, first[0]], low - 1, high, 1.2);
	part(0.6, [first[1], second[0]], low - 1, high, 1.2);
	part(0.6, [second[1], FAR + 0.4], low - 1, high, 1.2);
	part(0.6, [first[0], second[1]], top, high, 1.2);
	for (const [k, [from, to]] of bores.entries()) {
		const middle = (from + to) / 2;
		box(
			b + into * 0.4,
			middle,
			low,
			[0.2, top - low, to - from],
			Kind.tunnel,
			stone,
			{ from: b, flag: Bore.track },
		);
		box(
			b + into * 1.23,
			middle,
			top + 0.02,
			[0.06, 0.22, to - from],
			Kind.metal,
			inks.rail,
			{ from: b },
		);
		// Its signal: one is at stop, one is clear.
		const post = k ? to + 0.4 : from - 0.24;
		box(b + into * 1.3, post, 2.3, [0.16, 0.62, 0.3], Kind.metal, inks.dark, {
			from: b,
		});
		box(
			b + into * 1.4,
			post,
			k ? 2.62 : 2.38,
			[0.05, 0.18, 0.18],
			Kind.lamp,
			k ? inks.red : [0.36, 0.62, 0.5],
			{ from: b },
		);
	}
	box(b + into * 1.3, FAR - 2, 4.4, [0.14, 1, 3], Kind.sign, line, {
		from: b,
		sign: Sign.head,
		flag: 1,
	});
	const door = at(FAR - 2);
	const turn = (into * Math.sign(door) * Math.PI) / 2;
	const near = b + into * 1.24;
	draft.prop("door", near, door, 0, { turn: -turn, tint: [0.3, 0.34, 0.39] });
	draft.prop("sconce", near, door, 2.26, { turn: -turn, tint: inks.warm });
}
