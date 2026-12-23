/** The canal: its banks and their railing, the wharf over there, the barges tied up at it, and what goes over the water: a viaduct across it and the street, or a rail hung over the length of it. */
import { LAMPS, WHARF, sectionOf, type Tint } from "../megacity/kinds";
import { randomOf, scale } from "../megacity/writer";
import { Kind, inks, type Town, type TownStretch } from "./kinds";
import { dressOf } from "./sights";
import { piers } from "./spans";

/** Metres from the street down to below the water. */
export const DEEP = 2.2;
const stone = inks.stones[1];

/** The two banks along the canal from `from` to `to`. */
export function banks(draft: Town, seg: TownStretch, from: number, to: number) {
	const section = sectionOf(draft.road, seg);
	if (section.beyond !== "canal") return;
	const { bend, open } = seg;
	const s = (from + to) / 2;
	/** Something from end to end, `u` metres off on the open side. */
	const along = (
		off: number,
		h: number,
		[high, deep]: readonly [number, number],
		kind: number,
		tint: Tint,
	) => {
		const u = open * off;
		const wide = (to - from) * (1 - bend * u) + 0.02;
		draft.box(s, u, h, [wide, high, deep], kind, tint, { bend });
	};
	const { right, far } = section;
	along(right - 0.05, -DEEP, [DEEP - 0.01, 0.3], Kind.stone, scale(stone, 0.8));
	along(right - 0.05, -0.02, [0.12, 0.36], Kind.stone, scale(stone, 1.15));
	along(right - 0.05, 0.1, [0.98, 0.04], Kind.railing, inks.iron);
	along(
		far - WHARF / 2,
		-DEEP,
		[DEEP + 0.02, WHARF],
		Kind.stone,
		scale(stone, 0.9),
	);
	const u = open * (right - 0.05);
	for (let at = Math.ceil(from / 6) * 6; at < to; at += 6)
		draft.round(at, u, 0.1, [0.2, 1.15, 0.2], Kind.post, inks.iron);
	// Rings to tie a boat to, and lanterns on the warehouses, where their light falls (../megacity/light-glsl.ts).
	for (let at = Math.ceil(from / 6) * 6; at < to; at += 6)
		draft.round(
			at,
			open * (far - 0.35),
			5.2,
			[0.36, 0.7, 0.36],
			Kind.lantern,
			inks.amber,
		);
}

/** Metres to the rails of the viaduct. */
const RAILS = 11;
const THICK = 3.4;
/** Over a straight part of the canal, between two lamps: one arch for the street, three for the water. */
export function crossing(
	draft: Town,
	seg: TownStretch,
	from: number,
	to: number,
) {
	const section = sectionOf(draft.road, seg);
	if (section.beyond !== "canal" || seg.bend || seg.to - seg.from < 40) return;
	if (dressOf(seg).canal !== "viaduct") return;
	const middle = (seg.from + seg.to) / 2 - LAMPS / 2;
	const s = Math.round(middle / LAMPS) * LAMPS + LAMPS / 2;
	if (s < from || s >= to) return;
	const { open } = seg;
	const stone = inks.stones[2];
	const yaw = Math.PI / 2;
	const arch = (near: number, far: number, foot: number) =>
		draft.box(
			s,
			(open * (near + far)) / 2,
			foot,
			[Math.abs(far - near) + 0.02, RAILS - foot, THICK],
			Kind.viaduct,
			stone,
			{ yaw },
		);
	arch(-section.closed, section.right, 0);
	const ways = [-section.closed * open, section.right * open];
	piers(draft, s, [Math.min(...ways), Math.max(...ways)], THICK, 1.3);
	const over = (section.far - section.right) / 3;
	for (let i = 0; i < 3; i++)
		arch(section.right + i * over, section.right + (i + 1) * over, -DEEP);
	const long = section.closed + section.far;
	const u = (open * (section.far - section.closed)) / 2;
	draft.box(
		s,
		u,
		RAILS - 0.2,
		[long, 0.4, THICK + 0.5],
		Kind.stone,
		scale(stone, 1.2),
		{ yaw },
	);
	for (const off of [-1, 1])
		draft.box(
			s + (off * (THICK + 0.3)) / 2,
			u,
			RAILS + 0.2,
			[long, 1, 0.04],
			Kind.railing,
			inks.iron,
			{ yaw },
		);
	draft.cover(s - THICK / 2, s + THICK / 2, 1);
}

/** Metres over the street to the rail that hangs over the water, and between two of the frames that hold it, which stand midway between lamps. */
const RAIL = 8.9;
const FRAMES = 36;
const FRAME_OFF = LAMPS / 2;
/** Metres from its middle to where a frame's legs meet it. */
const HEAD = 3;
/**
 * A rail under a girder all along the canal, from the houses at its one end to those at its other,
 * on frames whose legs lean out over the water from both banks. No car ever comes: only light runs
 * along it.
 */
export function hanging(
	draft: Town,
	seg: TownStretch,
	from: number,
	to: number,
) {
	const { road } = draft;
	const section = sectionOf(road, seg);
	if (section.beyond !== "canal" || dressOf(seg).canal !== "hanging") return;
	const { bend, open } = seg;
	const [near, far] = [section.right + 0.75, section.far - WHARF - 0.4];
	const middle = (near + far) / 2;
	const u = open * middle;
	const top = RAIL + 3.1;
	const paint = scale(inks.copper, 0.78);
	const dark = scale(inks.copper, 0.6);
	const count = bend ? Math.max(1, Math.round((to - from) / 4)) : 1;
	const step = (to - from) / count;
	for (let i = 0; i < count; i++) {
		const s = from + (i + 0.5) * step;
		const long = (off: number) => step * (1 - bend * (u + off)) + 0.02;
		for (const off of [-0.9, 0.9])
			draft.box(
				s,
				u + off,
				RAIL + 1,
				[long(off), 1.5, 0.16],
				Kind.truss,
				paint,
				{ bend },
			);
		draft.box(s, u, RAIL + 0.9, [long(0), 0.12, 2], Kind.iron, dark, { bend });
		draft.box(s, u, RAIL + 0.3, [long(0), 0.6, 0.12], Kind.iron, dark, {
			bend,
		});
		draft.box(
			s,
			u,
			RAIL,
			[long(0), 0.3, 0.26],
			Kind.groove,
			scale(inks.iron, 1.5),
			{ bend },
		);
	}
	const yaw = Math.PI / 2;
	for (
		let s = Math.ceil((from - FRAME_OFF) / FRAMES) * FRAMES + FRAME_OFF;
		s < to;
		s += FRAMES
	) {
		for (const [foot, head] of [
			[near, middle - HEAD],
			[far, middle + HEAD],
		] as const) {
			const wide = Math.abs(head - foot);
			const lean = (open * Math.sign(head - foot) * (top + DEEP)) / wide;
			for (const off of [-0.8, 0.8])
				draft.box(
					s + off,
					(open * (foot + head)) / 2,
					(top - DEEP) / 2 - 0.4,
					[wide, 0.75, 0.3],
					Kind.iron,
					paint,
					{ yaw, shear: lean },
				);
			// Rungs between the two.
			for (let i = 1; i < 6; i++)
				draft.box(
					s,
					open * (foot + ((head - foot) * i) / 6),
					-DEEP + ((top + DEEP) * i) / 6 - 0.05,
					[1.6, 0.14, 0.14],
					Kind.iron,
					dark,
				);
		}
		draft.box(s, u, top - 0.2, [2, 0.6, 2 * HEAD + 0.4], Kind.iron, paint);
		draft.box(s, u, RAIL + 0.6, [0.2, 2.5, 2 * HEAD], Kind.truss, paint);
	}
	// Where the canal begins and ends it goes into the houses that stand there.
	const mouth = (s: number, end: number) => {
		const look = { from: s, yaw: (-end * open * Math.PI) / 2 };
		draft.box(
			s + end * 0.2,
			u,
			RAIL - 1.7,
			[5.4, 6, 0.8],
			Kind.viaduct,
			scale(stone, 1.15),
			look,
		);
		draft.box(
			s + end * 0.45,
			u,
			RAIL - 1.7,
			[3, 5, 0.2],
			Kind.iron,
			[0.035, 0.04, 0.04],
			look,
		);
	};
	if (seg.begins && seg.from > 0 && from === seg.from) mouth(from, -1);
	if (to === seg.to && road.stretches(to, to + 1)[0]?.begins) mouth(to, 1);
}

/** Of a barge: its length and width, and how high its deck lies; the water is at `WATER`. */
const BARGE = [13.6, 3.3] as const;
const WATER = -1.7;
const DECK = WATER + 0.75;
/** The share of the places between two lamps on a straight wharf where one is tied up. */
const TIED = 0.4;
/** Barges at the wharf over there, laid up under their canvas, somebody's lamp burning in the cabin. */
export function barges(
	draft: Town,
	seg: TownStretch,
	from: number,
	to: number,
) {
	const { road } = draft;
	const section = sectionOf(road, seg);
	if (section.beyond !== "canal" || seg.bend) return;
	const { open } = seg;
	const [long, wide] = BARGE;
	for (let s = Math.ceil(from / LAMPS) * LAMPS; s < to; s += LAMPS) {
		if (s - 9 < seg.from || s + 9 > seg.to) continue;
		const random = randomOf(road.seed, s, 733);
		if (random() > TIED) continue;
		const u = open * (section.far - WHARF - 0.35 - wide / 2);
		const way = random() < 0.5 ? 1 : -1;
		const hull = scale(
			[inks.wood, inks.cast, inks.slate][Math.floor(random() * 3)]!,
			0.8 + random() * 0.4,
		);
		const canvas = scale(inks.stones[1], 0.5 + random() * 0.25);
		const cabin = scale(
			random() < 0.5 ? inks.verdigris : inks.stones[2],
			0.6 + random() * 0.2,
		);
		const at = (x: number) => s + way * x;
		// Its hull, round at both ends, and a strake of worn wood along it.
		draft.box(
			s,
			u,
			WATER - 0.4,
			[long - wide, DECK - WATER + 0.4, wide],
			Kind.iron,
			hull,
		);
		draft.box(
			s,
			u,
			DECK - 0.2,
			[long - wide, 0.14, wide + 0.1],
			Kind.iron,
			scale(inks.wood, 1.5),
		);
		for (const end of [-1, 1]) {
			const x = at((end * (long - wide)) / 2);
			draft.round(
				x,
				u,
				WATER - 0.4,
				[wide, DECK - WATER + 0.52, wide],
				Kind.iron,
				hull,
			);
			draft.round(
				x,
				u,
				DECK - 0.2,
				[wide + 0.1, 0.14, wide + 0.1],
				Kind.iron,
				scale(inks.wood, 1.5),
			);
			draft.round(
				at(end * (long / 2 - 0.7)),
				u,
				DECK,
				[0.24, 0.5, 0.24],
				Kind.brass,
				inks.iron,
			);
		}
		// What it carries, under canvas laid over a ridge pole.
		const half = wide / 2 - 0.2;
		for (const side of [-1, 1])
			draft.box(
				at(1.7),
				u + side * half * 0.5,
				DECK + 0.42,
				[half + 0.05, 0.14, 6.8],
				Kind.iron,
				canvas,
				{ yaw: Math.PI / 2, shear: (-side * 0.75) / half },
			);
		draft.box(
			at(1.7),
			u,
			DECK,
			[6.6, 0.55, half * 1.9],
			Kind.iron,
			scale(hull, 1.3),
		);
		// The cabin: portholes, a stove's pipe and a lamp on a short mast.
		draft.box(at(-4), u, DECK, [2.6, 1.25, 2.3], Kind.iron, cabin);
		draft.box(
			at(-4),
			u,
			DECK + 1.25,
			[2.9, 0.1, 2.6],
			Kind.iron,
			scale(hull, 1.4),
		);
		for (const x of [-4.8, -4, -3.2])
			draft.round(
				at(x),
				u - open * 1.02,
				DECK + 0.6,
				[0.32, 0.34, 0.32],
				Kind.bulb,
				inks.amber,
			);
		draft.round(
			at(-4.8),
			u + 0.6,
			DECK + 1.3,
			[0.2, 1.1, 0.2],
			Kind.chimney,
			inks.iron,
		);
		draft.vent(at(-4.8), u + 0.6, DECK + 2.4, 0.7);
		draft.round(at(5.4), u, DECK, [0.1, 3.4, 0.1], Kind.brass, inks.wood);
		draft.round(
			at(5.4),
			u,
			DECK + 3.3,
			[0.3, 0.55, 0.3],
			Kind.lantern,
			inks.amber,
		);
	}
}
