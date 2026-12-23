import type { Atmosphere } from "../../parts/climate/atmosphere";
import {
	aboutIn,
	wintering,
	type Haunt,
	type Passage,
} from "../../parts/birds/passing";
import { smooth } from "../../parts/vector";
import type { Place, World } from "./world";

/** How the birds come along the walk (../../parts/birds): over the land beside and ahead, never near. */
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
const WOODS = 16;

/**
 * Which birds the country has: kites over the hills, the highland and the shore, crows by the woods,
 * sparrows over open grass, gulls by the sea (the common gull only in winter).
 */
export function walkHaunt(
	world: World,
	{ sea, relief, forest, plateau }: Place,
	light: Atmosphere,
): Haunt {
	const inland = 1 - sea;
	return {
		birds: {
			kite: 0.7 + 1.3 * relief * inland + plateau + 0.8 * sea,
			crow: (0.8 + 0.8 * forest) * (1 - 0.7 * sea) * (1 - 0.6 * plateau),
			sparrow: 2 * smooth(0.65, 0.15, forest) * (1 - plateau) * inland,
			gull: 2.5 * sea * wintering(light.season),
			blacktail: 3 * sea,
		},
		lively: aboutIn(light),
		top(x, z) {
			const place = world.placeAt(x);
			const ground = world.heightAt(x, z, place);
			// (The sea lies at 0.)
			return ground <= 0 ? 0 : ground + WOODS * smooth(0.2, 0.5, place.forest);
		},
	};
}
