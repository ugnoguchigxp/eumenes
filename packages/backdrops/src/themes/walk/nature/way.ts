import { noise2 } from "../../../parts/value-noise";
import type { Way } from "../way";
import type { SceneName } from "./kinds";
import type { Land } from "./land";

/** How much the view to the side the land falls to is worth a look in each scene, and that to the other side. */
const views: Partial<Record<SceneName, readonly [number, number]>> = {
	stream: [0.45, 0.45],
	waterfall: [0, 0.6],
	cliff: [0.8, 0],
	shore: [0.7, 0],
	flowers: [0.5, 0.4],
	silverGrass: [0.45, 0.4],
	pond: [0.75, 0.1],
	rockPath: [0.75, 0],
	ridge: [0.6, 0.55],
	pass: [0.55, 0],
};
/** The eyes rest no further on than where the way has turned so far, nor nearer than this. */
const BENT = 0.45;
const NEAR = 6;

/** The path through the natural land: along its middle, the eyes on what there is to see. */
export function natureWay(land: Land): Way {
	const { route } = land;
	return {
		// (The route lays itself as far as it is asked for.)
		extend: () => {},
		at: route.at,
		keepAt: () => 0,
		aheadAt(s, usual) {
			const { heading } = route.at(s);
			for (let d = NEAR; d < usual; d++)
				if (Math.abs(route.at(s + d).heading - heading) > BENT) return d;
			return usual;
		},
		aimAt: () => 0,
		liftAt: () => 0.05,
		turn: 0.62,
		opennessAt(s, _, angle) {
			const { scene, side } = route.visitAt(s);
			const off = Math.sin(angle - route.at(s).heading) * side;
			if (Math.abs(off) < 0.3) return 0.2;
			return views[scene]?.[off > 0 ? 0 : 1] ?? 0;
		},
		moodAt: (s) => noise2(s / 90, 4.5, land.seed),
		sightAt(s) {
			const sight = land.sights.get(route.visitAt(s).index);
			return sight && s > sight.from && s < sight.to ? sight.at : undefined;
		},
	};
}
