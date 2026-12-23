import { hash2, mixSeed } from "../../parts/value-noise";
import { edgeOf, groundAt, STEP, type Road } from "./road";

/**
 * The cherries that line the road: along some stretches a row of them stands on either side, near enough
 * for their crowns to meet over it. One walks under their boughs, an arm's length from the blossom.
 */

/** From the start of one such stretch to the next, how far it may stray, and from the shortest to the longest. */
const EVERY = 1400;
const STRAY = 420;
const LONG = [320, 460] as const;
/** The first begins so far on, in sight of where the walk begins. */
const FIRST = 40;
/** Road points from one tree to the next of its row; the rows stand half that apart. */
const GAP = 4;
/** Metres from the road's hard edge to a trunk: behind the pavement, and behind the ditch. */
const BEHIND = { right: 0.95, left: 1.1 } as const;
/** A row is not without gaps. */
const MISSING = 0.05;
/** Land lower or higher than the road by more than this bears none. */
const LEVEL = 1;
/** On lower land a tree is so much taller for every metre, so that its boughs hang over the walker's head. */
const TALLER = 2;
/** Where the road comes back, a tree of one leg keeps so far from the middle of the other. */
const ELSEWHERE = 10;
/** Any other tree keeps so far from one. */
export const APART = 7;

export type RoadsideTree = {
	x: number;
	z: number;
	tall: number;
	turn: number;
	seed: number;
	shade: number;
};

/** Whether `s` metres along the road of `seed` lie in a stretch to be lined with cherries. */
export function lined(seed: number, s: number) {
	const own = mixSeed(seed, 0xc4e2);
	const k = Math.floor((s - FIRST) / EVERY);
	if (k < 0) return false;
	const from = FIRST + k * EVERY + (k ? STRAY * hash2(k, 0, own) : 0);
	const long = LONG[0] + (LONG[1] - LONG[0]) * hash2(k, 1, own);
	return s >= from && s < from + long;
}

/** Whether cherries line the road `s` metres along it: not up the slopes that it climbs, nor on the bare heights. */
export function cherriesAt({ world, at }: Road, s: number) {
	if (!lined(world.seed, s)) return false;
	const { kind } = world.placeAt(at(s).x).region;
	return kind !== "climb" && kind !== "highland";
}

/** The cherries along the road within a box, the same whichever box they are asked for in. */
export function roadsideTrees(
	road: Road,
	minX: number,
	minZ: number,
	maxX: number,
	maxZ: number,
): RoadsideTree[] {
	const { world } = road;
	const own = mixSeed(world.seed, 0x7a11);
	const trees: RoadsideTree[] = [];
	const out = edgeOf(-1) + BEHIND.left + 1;
	for (const n of road.inBox(minX - out, minZ - out, maxX + out, maxZ + out)) {
		if (n % (GAP / 2) || !cherriesAt(road, n * STEP)) continue;
		const side = n % GAP ? -1 : 1;
		const chance = (use: number) => hash2(n, use, own);
		if (chance(0) < MISSING) continue;
		const p = road.point(n)!;
		if (p.hairpin || p.bridge) continue;
		const off =
			side *
			(edgeOf(side) +
				(side > 0 ? BEHIND.right : BEHIND.left) +
				0.3 * chance(1));
		const along = 1.2 * (chance(2) - 0.5);
		const c = Math.cos(p.heading);
		const s = Math.sin(p.heading);
		const x = p.x - s * off + c * along;
		const z = p.z + c * off + s * along;
		if (x < minX || x >= maxX || z < minZ || z >= maxZ) continue;
		const ground = groundAt(road, x, z);
		if (ground < 1.5 || Math.abs(ground - p.y) > LEVEL) continue;
		const comesBack = road
			.inBox(x - ELSEWHERE, z - ELSEWHERE, x + ELSEWHERE, z + ELSEWHERE)
			.some((m) => {
				if (Math.abs(m - n) * STEP < 4 * ELSEWHERE) return false;
				const q = road.point(m)!;
				return Math.hypot(q.x - x, q.z - z) < ELSEWHERE;
			});
		if (comesBack) continue;
		trees.push({
			x,
			z,
			tall: 10.2 + 1.2 * chance(3) + TALLER * Math.max(0, p.y - ground),
			turn: chance(4) * Math.PI * 2,
			seed: Math.floor(chance(5) * 997),
			shade: 0.94 + 0.12 * chance(6),
		});
	}
	return trees;
}
