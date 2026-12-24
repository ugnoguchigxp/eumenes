import { createRandom } from "../../parts/backdrop-gl";
import { BLOCKS, cedarAt, larchAt } from "./farmland";
import { CUT, noise2, WATER, type Land } from "./land";
import { Tree } from "../../parts/buildings/writer";
import { mix } from "./route";

/**
 * Where trees grow, and which. The same jittered grid serves the near trees, built whole in the
 * town's chunks (see city.ts), and the cards further off (see ground.ts): how a tree is drawn
 * changes neither where it stands nor which model it is. Past the cards the woods are the
 * ground's own canopy (see land-shaders.ts).
 */
export { Tree } from "../../parts/buildings/writer";

/** Bands back from the line, each with its own spacing: closer together near the window. */
const bands: [number, number, number][] = [
	[18, 60, 6],
	[60, 120, 7],
	[120, 250, 8],
	[250, 500, 11],
	[500, 850, 16],
	[850, 1300, 26],
];
/** Further than this only one tree in four stands. */
export const SPARSE = 500;
/** Nearer than this a tree is built whole; further, it is a card. */
export const CARDS = 75;
/** And this near its shadow is cast by the whole tree, a card though it may be. */
export const SHADES = 100;
/** No tree stands among a village's houses nearer than this: they would hide them. */
const HOUSES = 150;

export type Planted = {
	x: number;
	z: number;
	y: number;
	species: number;
	/** Height to the top, metres. */
	tall: number;
	turn: number;
	/** Which model of its species it is (see modelOf), and its own small ways. */
	seed: number;
	shade: number;
};

/** The trees whose places lie in [from, to) along the line and [near, far) back from it. */
export function trees(
	land: Land,
	from: number,
	to: number,
	near: number,
	far: number,
): Planted[] {
	const seed = land.seed;
	const out: Planted[] = [];
	for (const [a, b, step] of bands) {
		if (b <= near || a >= far) continue;
		for (let ix = Math.ceil(from / step); ix * step < to; ix++) {
			const column = land.column(ix * step);
			for (let iz = Math.ceil(a / step); iz * step < b; iz++) {
				const random = createRandom(mix(mix(seed + 101, ix * 7 + step), iz));
				const x = (ix + random()) * step;
				const d = (iz + random()) * step;
				if (d < Math.max(a, near) || d >= Math.min(b, far)) continue;
				// Far off the ground shows the crowns itself: one tree in four stands, for the slopes' outline.
				if (d >= SPARSE && random() > 0.25) continue;
				const z = -d;
				// Wide cells: the tree may stand well past the column's own x, by a river.
				const at = step > 10 ? land.column(x) : column;
				const y = land.height(x, z, at);
				if (y < WATER + 0.4) continue;
				// Nor on the brink of the rock before a tunnel.
				if (at.tunnels.length && d < CUT.far + 3) continue;
				const cover = land.cover(x, z, y, at);
				if (d < HOUSES && cover.village > 0.2) continue;
				// Not in the town, nor among the houses scattered on the plain by it.
				if (cover.town > 0.35 || (cover.town > 0.1 && d < at.flat)) continue;
				// The woods by the line are thinned, so they do not wall off the view.
				if (
					d < 90 &&
					(random() > 0.2 + d / 150 || noise2(seed + 58, x / 45, d / 45) < 0.45)
				)
					continue;
				const kind = plant(land, x, z, y, cover, at.look.sea, random);
				if (kind === null) continue;
				const [low, more] = heights[kind] ?? [8, 8];
				const usual = low + random() * more;
				const own = createRandom(Math.floor(random() * 997));
				// Near the window the trees are kept lower, so they pass under the view instead of filling it.
				const kept = Math.min(1, 0.45 + d / 140);
				out.push({
					x,
					z,
					y,
					species: kind,
					tall: ((usual * kept) / 7) * (6 + own() * 2),
					turn: own() * Math.PI * 2,
					seed: Math.floor(own() * 997),
					shade: 0.88 + own() * 0.24,
				});
			}
		}
	}
	return out;
}

/** Tall to and a spread over it, by kind. */
const heights: Record<number, readonly [number, number]> = {
	[Tree.broad]: [8, 8],
	[Tree.cedar]: [16, 14],
	[Tree.cherry]: [6, 4],
	[Tree.pine]: [9, 7],
	[Tree.maple]: [7, 6],
	[Tree.birch]: [9, 6],
	[Tree.ginkgo]: [10, 7],
	[Tree.larch]: [13, 8],
};

function plant(
	land: Land,
	x: number,
	z: number,
	y: number,
	cover: ReturnType<Land["cover"]>,
	sea: number,
	random: () => number,
): number | null {
	const seed = land.seed;
	const roll = random();
	// None on rice terraces, nor before them, where they would hide them.
	if (cover.steps > 0.3 || land.inValley(x, z)) return null;
	// A shrine's grove of tall cedars stands alone among the fields.
	const shrine = noise2(seed + 55, x / 70, z / 70);
	if (cover.farm > 0.3 && shrine > 0.88) return Tree.cedar;
	// Round a village: a windbreak of cedar and a few broadleaf trees.
	if (cover.village > 0.25 && cover.village < 0.85) {
		if (roll > 0.55) return null;
		return roll < 0.26 ? Tree.cedar : Tree.broad;
	}
	// Pines along the shore.
	if (sea > 0.3 && y < 14 && cover.farm < 0.3)
		return roll < 0.75 ? Tree.pine : null;
	if (cover.farm > 0.25 && cover.village < 0.1) return null;
	// Woods are close-set: crowns touch, denser on mountain slopes.
	if (roll > cover.forest * (y > 10 ? 2.1 : 1.75)) return null;
	// Cedar is planted in blocks on the slopes, larch in blocks of its own on the high ground: gold in
	// autumn, bare in winter. The ground between the trees is painted by the same blocks.
	if (cedarAt(seed, x, z)) return Tree.cedar;
	if (y > BLOCKS.high && larchAt(seed, x, z)) return Tree.larch;
	if (y > 260 && roll < 0.12) return Tree.pine;
	// Mix birch and maple into higher mountain woods, and maple/ginkgo into lower hills.
	if (y > 160) {
		const mixRoll = random();
		if (mixRoll < 0.24) return Tree.birch;
		if (mixRoll < 0.44) return Tree.maple;
	}
	const variety = random();
	if (variety < 0.06) return Tree.cherry;
	if (variety < 0.22) return Tree.maple;
	if (variety < 0.29) return Tree.ginkgo;
	return Tree.broad;
}
