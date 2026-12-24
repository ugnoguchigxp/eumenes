/** One block of the hangar's way: what of its halls, its passages and its rooms lies there. */
import { BLOCK, STRIDE, type Block } from "../megacity/kinds";
import { createDraft } from "../megacity/writer";
import { hallOf } from "./bays";
import { descent, room } from "./command";
import { corridor } from "./guns";
import { deck, end, overhead, shell } from "./hall";
import { DEEP, isHall, raised, sorts, type HangarRoad } from "./kinds";
import { passage } from "./passage";
import { scrapyard } from "./scrap";
import { stands } from "./stands";

export function buildHangar(
	road: HangarRoad,
	index: number,
	coarse: boolean,
): Block {
	const [s0, s1] = [index * BLOCK, (index + 1) * BLOCK];
	const draft = createDraft(road, index, coarse, sorts);
	// (Each district is of whole blocks.)
	const here = road.stretches(s0, s1);
	const { district, from } = here[0]!;
	const to = here.at(-1)!.to;
	if (isHall(district)) {
		const high = district === "gantry";
		// (Written as from its gantry: on the hall's floor all is as much higher.)
		const d = raised(draft, high ? 0 : DEEP);
		const hall = hallOf(road.seed, from);
		if (high)
			deck(
				d,
				s0,
				s1,
				hall.bays
					.filter(({ machine }) => machine)
					.map(({ side, at }) => ({ side, s: from + at })),
				from === s0,
			);
		shell(
			d,
			s0,
			s1,
			hall.gates.filter(({ at }) => from + at > s0 && from + at < s1),
			from === s0,
		);
		stands(d, from, s0, s1, hall, high);
		overhead(d, from, s0, s1);
		const foot = high ? 0 : -DEEP;
		if (from === s0) end(d, from, 1, foot);
		if (to === s1) end(d, to, -1, foot);
	} else if (district === "passage") passage(draft, s0, s1);
	else if (district === "guns") corridor(draft, from, s0, s1);
	else if (district === "scrap") scrapyard(draft, from, to, s0, s1);
	else if (district === "command") room(draft, from, to, s0, s1);
	else descent(draft, from, to, s0, s1);
	draft.cover(s0, s1, 1);
	const block = draft.finish();
	block.boxes = nearestFirst(block.boxes);
	block.rounds = nearestFirst(block.rounds);
	return block;
}

/** About where the eyes of one who walks there are. */
const EYES = 1.6;
/** The rows of a list by how far off the way each thing is: what is drawn first hides the rest, which then costs little. */
function nearestFirst(list: readonly number[]) {
	return Array.from({ length: list.length / STRIDE }, (_, i) => {
		const row = list.slice(i * STRIDE, (i + 1) * STRIDE);
		const [low, wide, high, deep, u] = [1, 4, 5, 6, 13].map((k) => row[k]!);
		const across = Math.abs(u!) - (row[18] ? wide! : deep!) / 2;
		const up = Math.max(low! - EYES, EYES - low! - high!, 0);
		return { row, off: Math.hypot(Math.max(across, 0), up) };
	})
		.sort((a, b) => a.off - b.off)
		.flatMap(({ row }) => row);
}
