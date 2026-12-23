/** All that stands along one block of the road. */
import { arcade, arcadeFront } from "./arcade";
import { bridge } from "./bridge";
import {
	BLOCK,
	type Block,
	type Road,
	type ShopKind,
	type Side,
} from "./kinds";
import { bank } from "./across";
import { banners, strings } from "./festoon";
import { house } from "./frontage";
import { lamps, marks, planters, rail } from "./kerb";
import { machines, posts, stalls, steam } from "./market";
import {
	bridges,
	crossings,
	gate,
	trusses,
	viaduct,
	washing,
	wires,
} from "./overhead";
import { station } from "./station";
import { groundOf, lotsOf, mouths, nextKind } from "./shops";
import { createDraft } from "./writer";

/** Metres before and after a block whose stretches may put something into it. */
const AROUND = 40;
/** Metres before and after it in which what stands by the road is looked at: a block and a stall. */
const BY = 30;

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
			const { bays, cell } = groundOf(road, seg, side, lot);
			for (const bay of bays)
				if (bay.as === "shop")
					nextKind(road.seed, seg.district, lot, side, bay, cell, seen);
		}
	return seen;
}

export function buildBlock(road: Road, index: number, coarse: boolean): Block {
	const [s0, s1] = [index * BLOCK, (index + 1) * BLOCK];
	const draft = createDraft(road, index, coarse);
	const seen: Partial<Record<Side, ShopKind[]>> = {};
	const stretches = road.stretches(Math.max(0, s0 - AROUND), s1 + AROUND);
	// First what stands by the road by its place alone, this block's and its neighbours': whatever
	// comes after keeps off it.
	const span = { s0, s1, from: Math.max(0, s0 - BY), to: s1 + BY };
	for (const [i, seg] of stretches.entries())
		if (seg.begins && i > 0)
			gate(draft, stretches[i - 1]!, seg, seg.from >= s0 && seg.from < s1);
	mouths(draft, stretches, span);
	lamps(draft, span);
	stalls(draft, span);
	for (const from of [s0 - BLOCK, s0, s1]) machines(draft, from);
	planters(draft, span);
	posts(draft, span);
	marks(draft, s0, s1);
	for (const seg of stretches) {
		for (const side of [-1, 1] as Side[])
			for (const lot of lotsOf(road, seg, side)) {
				if (lot.from < s0 || lot.from >= s1) continue;
				if (seg.begins && lot.from === seg.from) seen[side] = [];
				seen[side] ??= shopsBefore(road, lot.from, side);
				if (seg.district === "arcade")
					arcadeFront(draft, seg, side, lot, seen[side]);
				else if (seg.district !== "station")
					house(draft, seg, side, lot, seen[side]);
			}
		const from = Math.max(seg.from, s0);
		const to = Math.min(seg.to, s1);
		if (to <= from) continue;
		if (seg.district === "arcade") arcade(draft, seg, from, to);
		else if (seg.district === "station") station(draft, seg, from, to);
		else {
			rail(draft, seg, from, to);
			bridge(draft, seg, from, to);
			bank(draft, seg, from, to);
			viaduct(draft, seg, from, to);
			wires(draft, seg, from, to);
			bridges(draft, seg, from, to);
			trusses(draft, seg, from, to);
			washing(draft, seg, from, to);
			strings(draft, seg, from, to);
			banners(draft, seg, from, to);
		}
	}
	crossings(draft, s0, s1);
	steam(draft, s0, s1);
	return draft.finish();
}
