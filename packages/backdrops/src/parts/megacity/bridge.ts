/**
 * The bridge over the canal: its deck, girders and piers, and over it either two arches that it
 * hangs from or a mast with stays. A stretch of its own, from bank to bank.
 */
import {
	BARE,
	Kind,
	Sign,
	inks,
	sections,
	type Stretch,
	type Tint,
} from "./kinds";
import { randomOf, type Draft } from "./writer";

/** How high the arches rise over the deck, and where along the bridge they spring from it. */
const ARCH = 8;
const SPRING = 0.07;
/** Metres between hangers, and from the first stay's foot to the next. */
const HANG = 4;
/** How high the mast stands over the deck. */
const MAST = 11;
const steels: readonly Tint[] = [
	[0.44, 0.43, 0.44],
	[0.24, 0.33, 0.35],
	[0.36, 0.27, 0.24],
];
/** The line of light along its arches or its mast. */
const lines: readonly Tint[] = [
	[0.55, 0.68, 0.72],
	[0.74, 0.56, 0.34],
	[0.58, 0.45, 0.66],
];

type Bridge = {
	draft: Draft;
	seg: Stretch;
	from: number;
	to: number;
	/** Metres from the middle to what carries it on either side. */
	side: number;
	steel: Tint;
	line: Tint;
};

export function bridge(draft: Draft, seg: Stretch, from: number, to: number) {
	if (seg.district !== "bridge") return;
	const { road } = draft;
	const { right } = sections.bridge;
	const side = right + 0.35;
	const random = randomOf(road.seed, Math.round(seg.from), 91);
	const steel = steels[Math.floor(random() * steels.length)]!;
	const line = lines[Math.floor(random() * lines.length)]!;
	const pieces = Math.ceil((to - from) / 4);
	const long = (to - from) / pieces;
	for (let i = 0; i < pieces; i++) {
		const s = from + (i + 0.5) * long;
		const shear = road.at(s).grade;
		const look = { shear, flag: BARE };
		draft.box(
			s,
			0,
			-0.86,
			[long + 0.04, 0.5, right * 2],
			Kind.wall,
			inks.dark,
			look,
		);
		for (const m of [-1, 1]) {
			draft.box(
				s,
				m * side,
				-0.95,
				[long + 0.04, 1.2, 0.5],
				Kind.wall,
				inks.concrete,
				look,
			);
			draft.box(
				s,
				m * 2,
				-1.6,
				[long + 0.04, 0.76, 0.34],
				Kind.metal,
				inks.dark,
				{ shear },
			);
			// Lamps let into the kerb, for those who walk, and a line of light under its edge over the water.
			draft.box(
				s,
				m * (right + 0.08),
				0.07,
				[1.1, 0.08, 0.05],
				Kind.lamp,
				inks.warm,
				{ shear },
			);
			draft.box(
				s,
				m * (side + 0.27),
				-0.7,
				[long * 0.86, 0.07, 0.05],
				Kind.lamp,
				line,
				{ shear },
			);
		}
	}
	const all = seg.to - seg.from;
	for (const share of [0.26, 0.5, 0.74]) {
		const s = seg.from + share * all;
		if (s < from || s >= to) continue;
		const foot = -(road.at(s).lift ?? 0) - 3.2;
		draft.box(
			s,
			0,
			foot,
			[1.4, -1.6 - foot, right * 1.7],
			Kind.wall,
			inks.concrete,
			{ flag: BARE },
		);
		draft.box(s, 0, foot + 1.2, [2, 0.5, right * 2], Kind.wall, inks.concrete, {
			flag: BARE,
		});
	}
	const it = { draft, seg, from, to, side, steel, line };
	if (random() < 0.6) arches(it);
	else mast(it);
}

function arches({ draft, seg, from, to, side, steel, line }: Bridge) {
	const { road } = draft;
	const all = seg.to - seg.from;
	/** How high it is over the deck at `s`; below nought it is not there yet, or no more. */
	const high = (s: number) => {
		const x = ((s - seg.from) / all - SPRING) / (1 - 2 * SPRING);
		return ARCH * 4 * x * (1 - x);
	};
	const first = seg.from + SPRING * all;
	const parts = Math.round(((1 - 2 * SPRING) * all) / HANG);
	const long = ((1 - 2 * SPRING) * all) / parts;
	const level = (s: number) => road.at(s).y + high(s);
	for (let i = 0; i < parts; i++) {
		const [a, b] = [first + i * long, first + (i + 1) * long];
		const s = (a + b) / 2;
		if (s < from || s >= to) continue;
		const shear = (level(b) - level(a)) / long;
		const h = (level(a) + level(b)) / 2 - road.at(s).y;
		for (const m of [-1, 1]) {
			draft.box(
				s,
				m * side,
				h - 0.24,
				[long + 0.06, 0.48, 0.42],
				Kind.wall,
				steel,
				{ shear, flag: BARE },
			);
			draft.box(
				s,
				m * (side - 0.23),
				h - 0.06,
				[long + 0.02, 0.07, 0.05],
				Kind.lamp,
				line,
				{ shear },
			);
			// The hanger where this length begins.
			const up = high(a);
			if (up > 1.2)
				draft.box(
					a,
					m * side,
					0.2,
					[0.07, up - 0.3, 0.07],
					Kind.cable,
					inks.dark,
					{ from: a },
				);
		}
		if (high(a) > 5.6 && i % 2 === 0)
			draft.box(a, 0, high(a) - 0.16, [0.3, 0.3, side * 2], Kind.wall, steel, {
				flag: BARE,
			});
	}
}

function mast({ draft, seg, from, to, side, steel, line }: Bridge) {
	const { road } = draft;
	const middle = (seg.from + seg.to) / 2;
	if (middle < from || middle >= to) return;
	const leg = side + 0.62;
	const look = { from: middle };
	const deck = road.at(middle).y;
	for (const m of [-1, 1]) {
		draft.box(middle, m * leg, -1.6, [1.1, MAST + 1.6, 0.6], Kind.wall, steel, {
			...look,
			flag: BARE,
		});
		for (const face of [-1, 1])
			draft.box(
				middle + face * 0.57,
				m * leg,
				2.6,
				[0.05, MAST - 3.4, 0.1],
				Kind.lamp,
				line,
				look,
			);
		for (const way of [-1, 1])
			for (let k = 0; k < 6; k++) {
				const off = 6 + k * 5;
				const foot = road.at(middle + way * off).y - deck + 0.2;
				const top = MAST - 4.4 + k * 0.75;
				draft.box(
					middle + (way * off) / 2,
					m * (side + 0.2),
					(foot + top) / 2 - 0.05,
					[off, 0.1, 0.06],
					Kind.cable,
					inks.dark,
					{ ...look, shear: (way * (foot - top)) / off },
				);
			}
	}
	for (const h of [5.6, MAST - 0.8])
		draft.box(middle, 0, h, [0.8, 0.8, leg * 2], Kind.wall, steel, {
			...look,
			flag: BARE,
		});
	for (const face of [-1, 1])
		draft.box(
			middle + face * 0.45,
			0,
			5.62,
			[0.08, 0.76, 0.76],
			Kind.sign,
			inks.concrete,
			{ ...look, sign: Sign.mark, flag: 1 },
		);
	draft.box(middle, 0, 5.5, [0.2, 0.1, 3], Kind.lamp, inks.warm, look);
}
