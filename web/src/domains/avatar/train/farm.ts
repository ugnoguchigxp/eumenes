import type { Plan } from "./buildings";
import {
	Kind,
	Tree,
	Wall,
	pick,
	seedOf,
	shade,
	tree,
	type Writer,
} from "./parts";

const walls = [
	[0.8, 0.78, 0.72],
	[0.72, 0.68, 0.6],
	[0.46, 0.4, 0.35],
];
const tiles = [
	[0.36, 0.38, 0.42],
	[0.42, 0.4, 0.4],
	[0.4, 0.34, 0.31],
];

/**
 * A farmstead among the fields: a low house under a big tiled roof, a barn beside it, and the
 * windbreak of cedar and bamboo behind, with a tree or two in the yard.
 */
export function farmhouse(out: Writer, plan: Plan, random: () => number) {
	const w = Math.min(plan.w - 4, 11 + random() * 5);
	const d = Math.min(plan.d - 4, 8 + random() * 3);
	if (w < 7 || d < 6) return;
	const x = plan.x - (plan.w - w) / 2 + 2;
	const z = plan.z;
	const floors = random() < 0.65 ? 1 : 2;
	const h = floors * 3;
	out.put(
		"box",
		[x, 0, z, 0],
		[w, h, d, Kind.house],
		shade(pick(walls, random), random),
		seedOf(random),
		[3, 3.4 + random() * 0.6, 0.45, Wall.fromGround | Wall.homes],
	);
	// The roof spreads well past the walls, steep and heavy.
	out.put(
		"prism",
		[x, h, z, 0],
		[w + 1.6, 2.6 + random() * 1.2, d + 1.6, Kind.plain],
		shade(pick(tiles, random), random),
		seedOf(random),
	);
	// A barn on the far side of the yard.
	const bw = 5 + random() * 3;
	const bx = x + w / 2 + 2.5 + bw / 2;
	if (bx + bw / 2 < plan.x + plan.w / 2) {
		out.put(
			"box",
			[bx, 0, z - 1, 0],
			[bw, 3.2, 5, Kind.plain],
			shade([0.44, 0.4, 0.36], random),
		);
		out.put(
			"prism",
			[bx, 3.2, z - 1, 0],
			[bw + 0.6, 1.6, 5.6, Kind.plain],
			shade([0.46, 0.44, 0.42], random),
			seedOf(random),
		);
	}
	// The windbreak behind the house, and a tree in the yard.
	const back = z - d / 2 - 3.5;
	for (let along = -w / 2 - 2; along < w / 2 + 6; along += 3 + random() * 2.5)
		tree(
			out,
			x + along,
			back - random() * 3,
			random,
			1.4 + random() * 0.5,
			0,
			random() < 0.25 ? Tree.bamboo : Tree.cedar,
		);
	if (random() < 0.7)
		tree(out, x - w / 2 - 3, z + d / 2 + 2, random, 0.8, 0, Tree.broad);
}
