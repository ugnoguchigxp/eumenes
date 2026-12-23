/** What spans a street from house to house: gates and bridges, in the forms that its run of the road is dressed with (./sights.ts). */
import { sectionOf, type Tint } from "../megacity/kinds";
import { scale } from "../megacity/writer";
import { Kind, inks, type Town, type TownStretch } from "./kinds";
import { dressOf, type BridgeForm, type GateForm } from "./sights";
import { every, wallsAt } from "./street";

/** Metres between two of them; they stand clear of the lamps by the rest. */
const SPANS = 36;
const SPAN_OFF = 9;
/** Half as long as a gate is, and a little: a street must be straight there. */
const GATE = 4;

/** Sets aside what the two piers of an arch take, `deep` metres along the road and `thick` out from the walls. */
export function piers(
	draft: Town,
	s: number,
	[left, right]: readonly [number, number],
	deep: number,
	thick: number,
) {
	draft.hold(s, left + thick / 2, deep, thick);
	draft.hold(s, right - thick / 2, deep, thick);
}
/** A lantern `size` high on a rod of `rod` metres from `h` downwards. */
function hung(
	draft: Town,
	s: number,
	u: number,
	h: number,
	rod: number,
	size: number,
) {
	draft.box(s, u, h - rod, [0.03, rod, 0.03], Kind.iron, inks.iron);
	draft.round(
		s,
		u,
		h - rod - size * 0.95,
		[size * 0.55, size, size * 0.55],
		Kind.lantern,
		inks.amber,
	);
}
/** A roof of slates over something `deep` along the road, `high` in the middle, its ends closed; `mid` and `span` as of a gate. */
function saddle(
	draft: Town,
	s: number,
	mid: number,
	h: number,
	[deep, high, span]: readonly [number, number, number],
	stone: Tint,
) {
	const half = deep / 2 + 0.25;
	for (const way of [-1, 1])
		draft.box(
			s + (way * half) / 2,
			mid,
			h + high / 2 - 0.1,
			[half + 0.02, 0.16, span + 0.3],
			Kind.roof,
			inks.slate,
			{ shear: (-way * high) / half },
		);
	draft.box(s, mid, h + high, [0.24, 0.14, span + 0.3], Kind.iron, inks.copper);
	for (let i = 0; i < 4; i++)
		draft.box(
			s,
			mid,
			h + (i * high) / 4,
			[deep * (1 - (i + 0.8) / 4), high / 4, span - 0.06],
			Kind.stone,
			stone,
		);
}

type Spanning = (draft: Town, s: number, mid: number, span: number) => void;
const bridges: Record<BridgeForm, Spanning> = {
	/** An open footbridge of iron. */
	truss(draft, s, mid, span) {
		draft.box(s, mid, 8.3, [2.4, 0.22, span], Kind.iron, inks.copper);
		for (const off of [-1.2, 1.2]) {
			draft.box(
				s + off,
				mid,
				8.52,
				[0.04, 1.05, span],
				Kind.railing,
				inks.iron,
			);
			draft.box(s + off, mid, 5.3, [0.16, 3, span], Kind.truss, inks.copper);
		}
		for (const k of [-0.25, 0.25])
			hung(draft, s, mid + k * span, 8.32, 0.72, 0.8);
		draft.cover(s - 1.2, s + 1.2, 0.8);
	},
	/** One with walls and a roof, on two bows of iron. */
	covered(draft, s, mid, span) {
		const paint = scale(inks.verdigris, 0.62);
		draft.box(s, mid, 7.62, [2.9, 0.3, span], Kind.iron, scale(inks.wood, 0.8));
		draft.box(s, mid, 7.9, [2.6, 2.95, span], Kind.gallery, paint);
		draft.box(s, mid, 10.85, [2.95, 0.16, span], Kind.iron, scale(paint, 0.7));
		saddle(draft, s, mid, 10.95, [2.7, 1.25, span], paint);
		for (const off of [-1.25, 1.25])
			draft.box(s + off, mid, 5.7, [0.14, 1.95, span], Kind.truss, inks.cast);
		hung(draft, s, mid, 7.64, 0.5, 0.85);
		draft.cover(s - 1.4, s + 1.4, 1);
	},
};

/** The arch of a gate, `deep` and `high`, and a ledge over it; returns how high that is. */
function arch(
	draft: Town,
	s: number,
	mid: number,
	span: number,
	[deep, high]: readonly [number, number],
	stone: Tint,
) {
	piers(draft, s, [mid - span / 2, mid + span / 2], deep, 1.5);
	draft.box(s, mid, 0, [deep, high, span], Kind.gate, stone);
	draft.box(
		s,
		mid,
		high,
		[deep + 0.55, 0.38, span],
		Kind.stone,
		scale(stone, 1.2),
	);
	draft.cover(s - deep / 2, s + deep / 2, 1);
	return high + 0.38;
}
const rails = (
	draft: Town,
	s: number,
	mid: number,
	h: number,
	apart: number,
	span: number,
) => {
	for (const off of [-apart / 2, apart / 2])
		draft.box(s + off, mid, h, [0.04, 1, span], Kind.railing, inks.iron);
};
const gates: Record<GateForm, Spanning> = {
	/** An arch with a round clock tower on it. */
	tower(draft, s, mid, span) {
		const stone = inks.stones[1];
		const top = arch(draft, s, mid, span, [2.6, 12.6], stone);
		rails(draft, s, mid, top, 3, span);
		draft.round(s, mid, top, [4.4, 4.2, 4.4], Kind.turret, scale(stone, 1.1));
		draft.round(s, mid, top + 4.2, [5, 3.1, 5], Kind.dome, inks.verdigris);
		draft.round(s, mid, top + 7.2, [0.9, 2.6, 0.9], Kind.spire, inks.brass);
		draft.box(s, mid, 10, [2.94, 2.2, 2.2], Kind.clock, inks.brass);
		hung(draft, s, mid, 9.5, 1.1, 1.1);
	},
	/** A low arch, and on it a hall behind a dial as high as the hall is. */
	dial(draft, s, mid, span) {
		const stone = inks.stones[2];
		const top = arch(draft, s, mid, span, [3, 9.1], stone);
		const [deep, high, wide] = [2.6, 5.9, 8.2];
		const oak = scale(inks.wood, 1.25);
		draft.box(s, mid, top, [deep, high, wide], Kind.gallery, oak);
		// The dial in its frame of stone, before the hall on either side.
		draft.box(
			s,
			mid,
			top + 0.1,
			[deep + 0.36, high - 0.2, high - 0.2],
			Kind.stone,
			scale(stone, 1.12),
		);
		draft.box(
			s,
			mid,
			top + 0.4,
			[deep + 0.62, high - 0.8, high - 0.8],
			Kind.clock,
			inks.brass,
			{ flag: 1 },
		);
		draft.box(
			s,
			mid,
			top + high,
			[deep + 0.7, 0.3, wide + 0.4],
			Kind.stone,
			scale(stone, 1.2),
		);
		saddle(draft, s, mid, top + high + 0.3, [deep + 0.3, 2.9, wide], stone);
		for (const side of [-1, 1]) {
			draft.round(
				s,
				mid + (side * wide) / 2,
				top + high + 3.1,
				[0.36, 1.5, 0.36],
				Kind.spire,
				inks.brass,
			);
			const beside = (span - wide) / 2;
			rails(draft, s, mid + side * (wide + beside) * 0.5, top, 3.2, beside);
		}
		hung(draft, s, mid, 8.3, 0.7, 1.1);
	},
	/** Two slender posts and a fan of iron and glass between the houses, twice, one behind the other. */
	iron(draft, s, mid, span) {
		const [low, high, deep] = [4.7, 5.4, 2.2];
		piers(draft, s, [mid - span / 2, mid + span / 2], deep + 0.5, 0.9);
		for (const off of [-deep / 2, deep / 2]) {
			for (const side of [-1, 1]) {
				const u = mid + side * (span / 2 - 0.45);
				draft.round(s + off, u, 0, [0.62, low, 0.62], Kind.post, inks.cast);
				draft.round(
					s + off,
					u,
					low + high * 0.36,
					[0.34, 0.62, 0.34],
					Kind.lantern,
					inks.amber,
				);
			}
			draft.box(s + off, mid, low, [0.2, 0.24, span], Kind.iron, inks.cast);
			draft.box(
				s + off,
				mid,
				low + 0.2,
				[0.1, high, span - 0.3],
				Kind.truss,
				inks.cast,
				{ flag: 1 },
			);
		}
		// Held apart by rods over the bow.
		for (let i = 0; i < 9; i++) {
			const turn = (Math.PI * (i + 0.5)) / 9;
			draft.box(
				s,
				mid + Math.cos(turn) * (span / 2 - 0.25),
				low + 0.2 + Math.sin(turn) * (high - 0.1),
				[deep, 0.08, 0.08],
				Kind.iron,
				inks.cast,
			);
		}
		draft.box(
			s - deep / 2 - 0.12,
			mid,
			low - 0.62,
			[0.08, 0.6, 3.6],
			Kind.board,
			inks.brass,
		);
		draft.round(s, mid, low + high, [0.8, 1.7, 0.8], Kind.spire, inks.brass);
		hung(draft, s, mid, low + 0.1, 0.35, 0.95);
	},
};

/** Where the way comes into a closed street from another one: a low gate, unless something spans it there anyhow. */
export function threshold(draft: Town, seg: TownStretch) {
	const { road } = draft;
	const s = seg.from + 2;
	const { section, left, right } = wallsAt(road, s);
	const spanned = Math.abs(((s - SPAN_OFF + SPANS / 2) % SPANS) - SPANS / 2);
	if (!seg.begins || seg.from <= 0 || section.beyond !== "wall") return;
	if (seg.bend || spanned < 12) return;
	const [mid, span] = [(left + right) / 2, right - left];
	const stone = inks.stones[3];
	const top = arch(draft, s, mid, span, [1.8, 9.4], stone);
	rails(draft, s, mid, top, 2, span);
	hung(draft, s, mid, 9, 1.1, 1.1);
}
/** A bridge and a gate by turns, where the street is straight between two walls; in a lane only bridges, and in `portes` only gates. */
export function spans(draft: Town, from: number, to: number) {
	const { road } = draft;
	for (const s of every(SPANS, from, to, SPAN_OFF)) {
		const { section, left, right } = wallsAt(road, s);
		const near = road.stretches(Math.max(0, s - GATE), s + GATE);
		const straight = near.every(
			({ bend, district }) =>
				!bend && sectionOf(road, { district }) === section,
		);
		if (section.beyond !== "wall" || !straight) continue;
		const here = near.find((seg) => seg.from <= s && s < seg.to)!;
		const { gate, bridge } = dressOf(here);
		const gated =
			here.district === "portes" ||
			(here.district !== "ruelle" && !(Math.round((s - SPAN_OFF) / SPANS) & 1));
		(gated ? gates[gate] : bridges[bridge])(
			draft,
			s,
			(left + right) / 2,
			right - left,
		);
	}
}
