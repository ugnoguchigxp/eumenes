/** What stands on the ground along the road: rails, the quay's edge, lamps, planters and marks. */
import {
	BARE,
	Kind,
	LAMPS,
	Sign,
	inks,
	lampAt,
	openSides,
	sections,
	type Side,
	type Stretch,
} from "./kinds";
import { globes } from "./neon";
import { randomOf, type Draft } from "./writer";

/**
 * A block, from `s0` to `s1`, and between which `s` things by the road are looked at for it: those
 * of its neighbours take their places on the ground as well.
 */
export type Span = { s0: number; s1: number; from: number; to: number };

/** The fence along an open street, and over water the quay's face. */
export function rail(draft: Draft, seg: Stretch, from: number, to: number) {
	const { right, beyond } = sections[seg.district];
	const { bend, district } = seg;
	for (const m of openSides(seg)) {
		for (let s = Math.ceil(from / 2) * 2; s < to; s += 2)
			draft.prop("rail", s + 1, m * right, 0, {
				size: [1 - bend * m * right, 1, 1],
				tint: inks.rail,
			});
		if (beyond !== "canal" || district === "bridge") continue;
		const u = m * (right + 0.35);
		for (let s = Math.ceil(from / 4) * 4; s < to; s += 4)
			draft.box(
				s,
				u,
				-3,
				[4.04 * (1 - bend * u), 3.25, 0.5],
				Kind.wall,
				inks.concrete,
				{ bend, flag: BARE },
			);
	}
}

/** Marks on the ground. */
export function marks(draft: Draft, from: number, to: number) {
	if (draft.coarse) return;
	for (let s = Math.ceil(from / 31) * 31; s < to; s += 31)
		// (A hall's floor has its own.)
		if (!sections[draft.road.at(s).district].roof)
			draft.box(s, 0.2, 0.004, [1.6, 0.006, 1.6], Kind.paint, [0.2, 0.2, 0.2], {
				sign: Sign.mark,
				shear: draft.road.at(s).grade,
			});
}

/**
 * Street lamps, but where a gate with lamps of its own stands. The floor's light of them is the
 * shaders' own.
 */
export function lamps(draft: Draft, { s0, s1, from, to }: Span) {
	for (let s = Math.ceil(from / LAMPS) * LAMPS; s < to; s += LAMPS) {
		const { district, open } = draft.road.at(s);
		if (sections[district].roof) continue;
		const u = open * lampAt(district);
		if (draft.claim(s, u, 0.3, 0.3) && s >= s0 && s < s1)
			if (district === "neon") globes(draft, s, u);
			else draft.prop("lamp", s, u, 0, { tint: inks.dark });
	}
}

export function planters(draft: Draft, { s0, s1, from, to }: Span) {
	const { road } = draft;
	for (let s = Math.ceil(from / 13) * 13; s < to; s += 13) {
		const { district, open } = road.at(s);
		// A market's kerbs belong to its stalls, a neon street's to its lamps; a bridge is kept clear.
		if (["market", "neon", "bridge"].includes(district)) continue;
		const { right, far, roof } = sections[district];
		if (roof) continue;
		const random = randomOf(road.seed, s, 43);
		if (random() < 0.5) continue;
		const side: Side = far ? open : random() < 0.5 ? 1 : -1;
		const u = side * (right - 0.55);
		if (!draft.claim(s, u, 1.6, 0.55) || s < s0 || s >= s1) continue;
		draft.prop("planter", s, u, 0, { turn: random() < 0.5 ? Math.PI : 0 });
		draft.foot(s, u, [1.6, 0.55, 0.8], inks.leaf);
	}
}
