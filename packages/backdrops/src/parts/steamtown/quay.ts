/** The canal: its banks and their railing, the wharf over there, and the viaduct that crosses it and the street. */
import { LAMPS, WHARF, sectionOf, type Tint } from "../megacity/kinds";
import { scale } from "../megacity/writer";
import { Kind, inks, type Town, type TownStretch } from "./kinds";
import { piers } from "./street";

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
