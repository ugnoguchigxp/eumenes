import type { Atmosphere } from "../../../parts/climate/atmosphere";
import {
	aboutIn,
	wintering,
	type Haunt,
	type Passage,
} from "../../../parts/birds/passing";
import { smooth } from "../../../parts/vector";
import type { Land } from "./land";
import { bare } from "./soil";

/** How the birds come along the walk (../../../parts/birds): over the land beside and ahead, never near. */
export const walkPassage: Passage = {
	gap: [22, 60],
	most: 2,
	reach: 210,
	distance: 1,
	crowd: 1,
	slope: [0.05, 0.32],
	along: 0,
};

/** Metres the woods stand over the ground. */
const WOODS = 17;

/**
 * Which birds the land has round `x`: kites over the hills, the highland and the shore, crows by the woods,
 * sparrows over open grass, gulls by the sea (the common gull only in winter). `under`: how far one goes
 * under leaves, 0 to 1.
 */
export function walkHaunt(
	land: Land,
	x: number,
	under: number,
	light: Atmosphere,
): Haunt {
	const { sea, share } = land.viewsAt(x);
	const high = share("highland");
	const soil = bare();
	return {
		birds: {
			kite: 0.7 + 1.3 * share("mountain") + high + 0.8 * sea,
			crow: (0.8 + 0.8 * under) * (1 - 0.7 * sea) * (1 - 0.6 * high),
			sparrow: 2 * (1 - under) * (1 - sea),
			gull: 2.5 * sea * wintering(light.season),
			blacktail: 3 * sea,
		},
		lively: aboutIn(light),
		top(x, z) {
			land.soil(Math.max(0, x), z, soil);
			// (The sea lies at 0.)
			return soil.h <= 0 ? 0 : soil.h + WOODS * smooth(0.2, 0.5, soil.woods);
		},
	};
}
