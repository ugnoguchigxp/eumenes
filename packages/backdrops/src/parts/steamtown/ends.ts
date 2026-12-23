/** What closes a square or a canal where the next street begins: houses that look along it. */
import { across, sectionOf, type Side } from "../megacity/kinds";
import { randomOf, scale } from "../megacity/writer";
import { heightOf, ruleFor, storeysWithin } from "./heights";
import {
	Bay,
	BAY_KINDS,
	FOOTING,
	Kind,
	PER_BAY,
	inks,
	type Town,
	type TownStretch,
} from "./kinds";
import { DEEP as WATER } from "./quay";

/** Metres each goes back, and how far their row stands behind the last house's side. */
const DEEP = 9;
const BACK = 0.6;

/** At both ends of an open district, as far as they lie from `from` to before `to`. */
export function ends(draft: Town, seg: TownStretch, from: number, to: number) {
	const { road } = draft;
	if (!sectionOf(road, seg).far) return;
	const within = (s: number) => s >= from && s < to;
	if (seg.begins && seg.from > 0 && within(seg.from)) row(draft, seg, -1);
	if (within(seg.to) && road.stretches(seg.to, seg.to + 1)[0]?.begins)
		row(draft, seg, 1);
}

/** The row at its beginning (-1) or its end (1), between the houses of the next street and its own over there. */
function row(draft: Town, seg: TownStretch, end: Side) {
	const { road } = draft;
	const { open } = seg;
	const { right, far, beyond } = sectionOf(road, seg);
	const s = end > 0 ? seg.to : seg.from;
	const next = road.at(Math.max(0, s + end * 1.5));
	const wall = across(sectionOf(road, next), next.open, open);
	// (Another one that lies open there goes on from this one.)
	if (wall > 20) return;
	const random = randomOf(road.seed, Math.round(s * 4), 919);
	// It looks back at those who come, or after those who go.
	const yaw = (-end * open * Math.PI) / 2;
	const from = { from: s, yaw };
	const [first, last] = [wall + DEEP - 1, far + 6];
	const count = Math.max(1, Math.round((last - first) / 10));
	const wide = (last - first) / count;
	for (let i = 0; i < count; i++) {
		const u = open * (first + (i + 0.5) * wide);
		const stone = scale(
			inks.stones[Math.floor(random() * inks.stones.length)]!,
			0.88 + random() * 0.24,
		);
		const floors = storeysWithin(ruleFor(far).wall) - (random() < 0.5 ? 1 : 0);
		const tall = heightOf(floors);
		const bays = Math.max(3, Math.min(5, Math.round(wide / 2.4)));
		const kinds = [Bay.window, Bay.low, Bay.door, Bay.low, Bay.window];
		const code = kinds
			.slice(0, bays)
			.reduce<number>((sum, bay) => sum * BAY_KINDS + bay, 0);
		const back = s + end * (BACK + DEEP / 2);
		draft.box(
			back,
			u,
			-FOOTING,
			[wide, tall + FOOTING, DEEP],
			Kind.facade,
			stone,
			{ ...from, flag: floors + bays * PER_BAY, sign: code },
		);
		const front = s + end * BACK;
		for (const [h, high, reach] of [
			[heightOf(1) - 0.32, 0.36, 0.42],
			[tall - 0.62, 0.66, 0.75],
		] as const)
			draft.shop(
				front - end * (reach / 2 - 0.02),
				u,
				h,
				[wide + 0.03, high, reach],
				Kind.cornice,
				scale(stone, 1.13),
				from,
			);
		draft.shop(
			back,
			u,
			tall,
			[wide, 5 + random(), DEEP],
			Kind.roof,
			random() < 0.35 ? inks.verdigris : inks.slate,
			from,
		);
		for (const off of [-0.3, 0.32])
			draft.round(
				back,
				u + off * wide,
				tall + 1.5,
				[0.7, 5 + random() * 2, 0.7],
				Kind.chimney,
				scale(inks.copper, 0.8),
				{ from: s },
			);
	}
	if (beyond !== "canal") return;
	// The bank under them, and the water's way on through it.
	const bank = inks.stones[1];
	const span = last - right;
	draft.box(
		s + end * (BACK / 2 + 0.1),
		open * (right + span / 2),
		-WATER,
		[span, WATER - 0.02, BACK],
		Kind.stone,
		scale(bank, 0.85),
		from,
	);
	const mouth = open * (first + (far - first) / 2 - 1);
	draft.box(
		s - end * 0.5,
		mouth,
		-WATER,
		[9, 6.2, 1.4],
		Kind.viaduct,
		scale(bank, 1.1),
		from,
	);
	draft.box(
		s + end * 0.02,
		mouth,
		-WATER,
		[7, 5.4, 0.1],
		Kind.iron,
		[0.035, 0.04, 0.04],
		from,
	);
	draft.box(
		s - end * 0.2,
		open * (right + (wall - right) / 2),
		0,
		[wall - right, 1, 0.04],
		Kind.railing,
		inks.iron,
		from,
	);
}
