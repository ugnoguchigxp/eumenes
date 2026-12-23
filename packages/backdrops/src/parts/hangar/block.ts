/** One block of the hangar's way: what of its halls and its passages lies there. */
import { BLOCK, type Block } from "../megacity/kinds";
import { createDraft } from "../megacity/writer";
import { baysOf } from "./bays";
import { bays, bridgeAt, deck, end, overhead, shell } from "./hall";
import { sorts, type HangarRoad } from "./kinds";
import { passage } from "./passage";

export function buildHangar(road: HangarRoad, index: number, coarse: boolean): Block {
	const [s0, s1] = [index * BLOCK, (index + 1) * BLOCK];
	const draft = createDraft(road, index, coarse, sorts);
	// (Each district is of whole blocks.)
	const { district, from, to } = road.stretches(s0, s1)[0]!;
	if (district === "gantry") {
		const all = baysOf(road.seed, from);
		deck(
			draft,
			s0,
			s1,
			all.filter(({ machine }) => machine).map((bay) => ({ side: bay.side, s: bridgeAt(from, bay) })),
		);
		shell(draft, s0, s1);
		bays(draft, from, s0, s1, all);
		overhead(draft, from, s0, s1);
		if (from === s0) end(draft, from, 1);
		if (to === s1) end(draft, to, -1);
	} else passage(draft, s0, s1);
	draft.cover(s0, s1, 1);
	return draft.finish();
}
