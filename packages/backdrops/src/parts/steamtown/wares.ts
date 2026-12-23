/** What people have put out in the street: each has its place set aside, or is left out. */
import type { Tint } from "../megacity/kinds";
import type { Town } from "./kinds";
import { onGround, type GroundProp } from "./props";

type Look = { turn?: number; loose?: boolean; tint?: Tint };

/** Stands a prop there, if there is room; whether there was. */
export function stand(
	draft: Town,
	name: GroundProp,
	s: number,
	u: number,
	look: Look = {},
) {
	const [wide, deep] = onGround[name].size;
	// (Turned aside, it takes as much of the road's length as of its breadth.)
	const long = Math.max(wide, deep);
	const turned = Math.abs(Math.sin(look.turn ?? 0)) > 0.3;
	if (!draft.claim(s, u, turned ? long : wide, turned ? long : deep))
		return false;
	draft.prop(name, s, u, 0, look);
	return true;
}

/** A small round table with two chairs drawn up to it, before a shop; `aside` turns them a little. */
export function cafe(draft: Town, s: number, u: number, aside: number) {
	if (!draft.claim(s, u, 1.9, 0.95)) return;
	draft.prop("cafetable", s, u, 0, { loose: true });
	for (const end of [-1, 1])
		draft.prop("cafechair", s + end * 0.62, u + aside * end * 0.12, 0, {
			// Its front to the table.
			turn: (-end * Math.sign(u) * Math.PI) / 2 + aside * 0.5,
			loose: true,
		});
}
