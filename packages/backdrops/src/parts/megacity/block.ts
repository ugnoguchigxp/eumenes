/** All that stands along one block of the road. */
import {
	BLOCK,
	type Block,
	type Road,
	type ShopKind,
	type Side,
} from "./kinds";
import { house } from "./frontage";
import { furniture, rail } from "./kerb";
import { posts, stalls, steam } from "./market";
import { bridges, crossings, gate, trusses, viaduct, wires } from "./overhead";
import { groundOf, lotsOf, nextKind } from "./shops";
import { createDraft } from "./writer";

/** Metres before and after a block whose stretches may put something into it. */
const AROUND = 40;

/** The last two shops along `side` before `s`, counted from where their district begins. */
function shopsBefore(road: Road, s: number, side: Side) {
	// A district is shorter than this.
	const list = road.stretches(Math.max(0, s - 500), s);
	let start = list.length - 1;
	while (start > 0 && !list[start]!.begins) start--;
	const seen: ShopKind[] = [];
	for (const seg of list.slice(Math.max(0, start)))
		for (const lot of lotsOf(road, seg, side)) {
			if (lot.from >= s) break;
			for (const bay of groundOf(road, seg, side, lot).bays)
				if (bay.as === "shop") nextKind(road.seed, lot, side, bay.col, seen);
		}
	return seen;
}

export function buildBlock(road: Road, index: number, coarse: boolean): Block {
	const [s0, s1] = [index * BLOCK, (index + 1) * BLOCK];
	const draft = createDraft(road, index, coarse);
	const seen: Partial<Record<Side, ShopKind[]>> = {};
	const stretches = road.stretches(Math.max(0, s0 - AROUND), s1 + AROUND);
	for (const [i, seg] of stretches.entries()) {
		for (const side of [-1, 1] as Side[])
			for (const lot of lotsOf(road, seg, side)) {
				if (lot.from < s0 || lot.from >= s1) continue;
				if (seg.begins && lot.from === seg.from) seen[side] = [];
				seen[side] ??= shopsBefore(road, lot.from, side);
				house(draft, seg, side, lot, seen[side]);
			}
		const from = Math.max(seg.from, s0);
		const to = Math.min(seg.to, s1);
		if (to > from) {
			rail(draft, seg, from, to);
			viaduct(draft, seg, from, to);
			furniture(draft, seg, from, to);
			wires(draft, seg, from, to);
			bridges(draft, seg, from, to);
			trusses(draft, seg, from, to);
			if (seg.district === "market") posts(draft, from, to);
		}
		if (seg.begins && seg.from >= s0 && seg.from < s1 && i > 0)
			gate(draft, stretches[i - 1]!, seg);
	}
	crossings(draft, s0, s1);
	stalls(draft, s0, s1);
	steam(draft, s0, s1);
	return draft.finish();
}
