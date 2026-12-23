/** One block of the ring's town: the pieces of the areas in it, and the bulkhead where one begins. */
import { BLOCK, LAP, STRIDE, type Road } from "../megacity/kinds";
import { dressed } from "./ends";
import { bulkhead, draftOf, type Builder } from "./frame";
import { BLOCKS, RING, type District } from "./kinds";
import { lift } from "./hall";
import { aquaria, waterwall } from "./aqua";
import { landmark } from "./middles";
import { homes } from "./homes";
import { clinic, shops } from "./living";
import { engine, farm, water, works } from "./making";
import type { RingBlock } from "./planting";
import { view } from "./views";
import { woods } from "./woods";

const builders: Readonly<Record<District, Builder>> = {
	lift,
	view,
	homes,
	shops,
	clinic,
	works,
	engine,
	farm,
	water,
	aquaria,
	waterwall,
	woods,
};
/** The road's `index`th block; after once round the ring they are the same again, only further on. */
export function buildRing(
	road: Road<District>,
	index: number,
	coarse: boolean,
): RingBlock {
	const own = index % BLOCKS;
	const [s0, s1] = [own * BLOCK, (own + 1) * BLOCK];
	const draft = draftOf(road, own, coarse);
	for (const area of road.stretches(s0, s1)) {
		if (area.from >= s0) {
			// (Before the first lies the last.)
			const before = road.at(area.from + RING - 1).district;
			bulkhead(draft, area.from, before, area.district);
			dressed(draft, area.from, before);
		}
		const [from, to] = [Math.max(area.from, s0), Math.min(area.to, s1)];
		builders[area.district](draft, area, from, to);
		landmark(draft, area, from, to);
		draft.cover(from, to, 1);
	}
	return moved(draft.finish(), index, (index - own) * BLOCK);
}
/** The block as it stands `by` metres further on. */
function moved(block: RingBlock, index: number, by: number): RingBlock {
	if (!by) return block;
	const lapped = (s: number) => (s + by) % LAP;
	for (const list of [
		block.boxes,
		block.rounds,
		block.signs,
		block.shops,
		block.panes as number[],
		block.airy as number[],
		block.airyRounds as number[],
		block.bubbles as number[],
		block.ponds as number[],
	])
		for (let i = 12; i < list.length; i += STRIDE) list[i] = lapped(list[i]!);
	const along = <T extends { from: number; to: number }>(part: T): T => ({
		...part,
		from: part.from + by,
		to: part.to + by,
	});
	return {
		...block,
		index,
		origin: [block.origin[0] + by, block.origin[1]],
		glows: block.glows.map(along),
		covers: block.covers.map(along),
		props: block.props.map((prop) => ({ ...prop, s: lapped(prop.s) })),
		feet: block.feet.map((foot) => ({ ...foot, s: lapped(foot.s) })),
	};
}
