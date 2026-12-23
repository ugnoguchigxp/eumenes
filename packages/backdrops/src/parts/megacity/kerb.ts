/** What stands on the ground along the road: rails, the quay's edge, lamps, planters and marks. */
import {
	Kind,
	LAMPS,
	Sign,
	inks,
	lampAt,
	sections,
	type Side,
	type Stretch,
} from "./kinds";
import { randomOf, type Draft } from "./writer";

/** The fence along an open street, and over water the quay's face. */
export function rail(draft: Draft, seg: Stretch, from: number, to: number) {
	const { right, far, beyond } = sections[seg.district];
	if (!far) return;
	const m = seg.open;
	const bend = seg.bend;
	for (let s = Math.ceil(from / 2) * 2; s < to; s += 2) {
		const shear = draft.road.at(s).grade;
		draft.box(s, m * right, 0, [0.14, 1.05, 0.14], Kind.metal, inks.rail);
		for (const h of [0.55, 0.98])
			draft.box(
				s + 1,
				m * right,
				h,
				[2.03 * (1 - bend * m * right), 0.08, 0.08],
				Kind.metal,
				inks.rail,
				{ shear, bend },
			);
	}
	if (beyond !== "canal") return;
	const u = m * (right + 0.35);
	for (let s = Math.ceil(from / 4) * 4; s < to; s += 4)
		draft.box(
			s,
			u,
			-3,
			[4.04 * (1 - bend * u), 3.25, 0.5],
			Kind.wall,
			inks.concrete,
			{ bend },
		);
}

/** Street lamps, floor marks and planters. The floor's light of the lamps is the shaders' own. */
export function furniture(
	draft: Draft,
	seg: Stretch,
	from: number,
	to: number,
) {
	const { road } = draft;
	const { right, far } = sections[seg.district];
	const open = seg.open;
	for (let s = Math.ceil(from / LAMPS) * LAMPS; s < to; s += LAMPS)
		draft.prop("lamp", s, open * lampAt(seg.district), 0, { tint: inks.dark });
	if (draft.coarse) return;
	for (let s = Math.ceil(from / 31) * 31; s < to; s += 31)
		draft.box(s, 0.2, 0.004, [1.6, 0.006, 1.6], Kind.paint, [0.2, 0.2, 0.2], {
			sign: Sign.mark,
			shear: road.at(s).grade,
		});
	// A market's kerbs belong to its stalls.
	if (seg.district === "market") return;
	for (let s = Math.ceil(from / 13) * 13; s < to; s += 13) {
		const random = randomOf(road.seed, s, 43);
		if (random() < 0.5) continue;
		const side: Side = far ? open : random() < 0.5 ? 1 : -1;
		const u = side * (right - 0.55);
		draft.box(s, u, 0, [1.6, 0.5, 0.55], Kind.metal, inks.concrete);
		draft.foot(s, u, [1.6, 0.55, 0.8], inks.leaf);
		for (let i = 0; i < 5; i++)
			draft.round(
				s + (i - 2) * 0.3,
				u + (random() - 0.5) * 0.2,
				0.42,
				[0.42, 0.35 + random() * 0.4, 0.42],
				Kind.leaf,
				inks.leaf,
			);
	}
}
