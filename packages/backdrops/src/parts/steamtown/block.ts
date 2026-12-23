/** All that stands along one block of the road. */
import { BLOCK, type Side } from "../megacity/kinds";
import { lotsOf } from "../megacity/shops";
import { createDraft } from "../megacity/writer";
import { ends } from "./ends";
import { house, townSorts } from "./house";
import type { District, Town, TownRoad } from "./kinds";
import type { PropName } from "./props";
import { barges, banks, crossing, hanging } from "./quay";
import { square } from "./square";
import { spans, threshold } from "./spans";
import { lamps, mail, strings, wares } from "./street";
import { vista } from "./vista";
import { wheel } from "./wheel";

/** Metres before and after a block whose stretches may put something into it. */
const AROUND = 40;
/** The longest a house can be. */
const LOT = 18;

/** Sets places aside as `town` does, and puts nothing there. */
function unseen(town: Town): Town {
	const nothing = () => {};
	return {
		...town,
		box: nothing,
		round: nothing,
		shop: nothing,
		prop: nothing,
		foot: nothing,
		vent: nothing,
		cover: nothing,
	};
}

export function buildTown(road: TownRoad, index: number, coarse: boolean) {
	const [s0, s1] = [index * BLOCK, (index + 1) * BLOCK];
	const draft = createDraft<District, PropName>(road, index, coarse, townSorts);
	const near = road.stretches(Math.max(0, s0 - AROUND), s1 + AROUND);
	/** What stands by the road by its place alone. */
	const fixed = (town: Town, from: number, to: number) => {
		spans(town, from, to);
		for (const seg of near) {
			crossing(town, seg, from, to);
			if (seg.from >= from && seg.from < to) threshold(town, seg);
		}
		lamps(town, from, to);
		wares(town, from, to);
	};
	// The houses' things keep off it, and off what the next block will have where a house reaches into it.
	fixed(draft, s0, s1);
	fixed(unseen(draft), s1, s1 + LOT);
	for (const seg of near) {
		for (const side of [-1, 1] as Side[])
			for (const lot of lotsOf(road, seg, side))
				if (lot.from >= s0 && lot.from < s1) house(draft, seg, side, lot);
		ends(draft, seg, s0, s1);
		const [from, to] = [Math.max(seg.from, s0), Math.min(seg.to, s1)];
		if (to <= from) continue;
		mail(draft, seg, from, to);
		square(draft, seg, from, to);
		banks(draft, seg, from, to);
		hanging(draft, seg, from, to);
		barges(draft, seg, from, to);
		wheel(draft, seg, from, to);
		if (seg.to <= s1) vista(draft, seg);
	}
	strings(draft, s0, s1);
	return draft.finish();
}
