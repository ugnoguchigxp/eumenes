import { SAMPLE, type Dive } from "../dive-plan";
import { floorAt, type Floor } from "../ground";
import { mixSeed, random } from "../noise";
import { spotAt } from "./habitat";
import {
	TILE,
	type Footprint,
	type Garden,
	type GardenKind,
	type Way,
} from "./kinds";
import { headingNear } from "./way";

/** Where much grows together by the way of one dive, one garden after another to either side. */

/** Metres along the way from one garden to the next, and off it to a garden's middle. */
const APART = [40, 70] as const;
const ASIDE = [9, 22] as const;
/** A kelp forest may stand across the way itself; its stalks keep their own distance. */
const KELP_ASIDE = [0, 22] as const;
/** Metres along the way from a dive's start and to its end before a garden may stand. */
const FROM_START = 50;
const FROM_END = 50;
/**
 * At either end the floor's tiles pass from one dive to the other, by the side of the line across
 * the way that their middles lie on; neither knows the other's gardens. A garden keeps this far
 * beyond its own radius from the line, so that all of it lies in its own dive's tiles: half a
 * tile's corner, and how far things reach past the radius.
 */
const CLEAR = TILE * Math.SQRT1_2 + 2.5;
/** The floor is out of sight where the craft is higher over it than this. */
const SEEN = 30;
const MOST = 14;
/** Nothing grows on the new lava this far round a volcano. */
const LAVA = 70;

const radii: Record<GardenKind, readonly [number, number]> = {
	coral: [7, 14],
	kelp: [14, 24],
	grove: [8, 14],
	cold: [6, 10],
	sponge: [6, 12],
};

export const onLava = ({ from, to }: Floor, x: number, z: number) =>
	[from, to].some(
		(g) => g?.mode === 1 && Math.hypot(x - g.centre[0], z - g.centre[1]) < LAVA,
	);

/** What grows together at a depth; where coral and kelp both may, they take turns. */
function kindAt(
	depth: number,
	last: GardenKind | undefined,
	roll: number,
): GardenKind | undefined {
	if (depth < 5) return undefined;
	if (depth <= 40) {
		if (depth < 8 || depth > 35) return "coral";
		if (last === "coral") return "kelp";
		if (last === "kelp") return "coral";
		return roll < 0.5 ? "coral" : "kelp";
	}
	if (depth <= 200) return "grove";
	if (depth <= 1000) return "cold";
	return depth <= 2000 && roll < 0.5 ? "cold" : "sponge";
}

export function planGardens(
	dive: Dive,
	way: Way,
	footprint: Footprint,
): Garden[] {
	const next = random(mixSeed(dive.seed, 6100));
	const between = ([a, b]: readonly [number, number]) => a + (b - a) * next();
	const p = dive.path;
	const along: number[] = [0];
	for (let at = SAMPLE; at < p.length; at += SAMPLE)
		along.push(
			along.at(-1)! +
				Math.hypot(p[at]! - p[at - SAMPLE]!, p[at + 2]! - p[at - SAMPLE + 2]!),
		);
	const long = along.at(-1)!;
	/** Each end of the way, and the direction from it into the dive's own side. */
	const ends = [0, p.length - SAMPLE].map((at) => {
		const into = at ? -1 : 1;
		const heading = p[at + 3]!;
		return [
			p[at]!,
			p[at + 2]!,
			Math.cos(heading) * into,
			Math.sin(heading) * into,
		] as const;
	});
	const gardens: Garden[] = [];
	let wanted = FROM_START;
	let side = next() < 0.5 ? -1 : 1;

	/** A garden beside this step of the path, if one side has room for it. */
	const placed = (step: number): Garden | undefined => {
		const [x, y, z] = [p[step]!, p[step + 1]!, p[step + 2]!];
		const under = floorAt(dive.floor, x, z);
		if (y - under > SEEN || under > -5) return undefined;
		const heading = headingNear(dive, x, z)!;
		const [ux, uz] = [Math.cos(heading), Math.sin(heading)];
		const last = gardens.at(-1);
		for (let attempt = 0; attempt < 6; attempt++) {
			const turn = attempt % 2 ? -side : side;
			const roll = next();
			// Mostly near the way, where it is seen full.
			const off = ASIDE[0] + (ASIDE[1] - ASIDE[0]) * next() ** 2;
			// (The depth a little way out decides the kind, and a forest then comes nearer.)
			const kind = kindAt(
				-floorAt(dive.floor, x - uz * off * turn, z + ux * off * turn),
				last?.kind,
				roll,
			);
			if (!kind) continue;
			const far = kind === "kelp" ? between(KELP_ASIDE) : off;
			const cx = x - uz * far * turn;
			const cz = z + ux * far * turn;
			const radius = between(radii[kind]);
			const spot = spotAt(dive.floor, cx, cz);
			if (kind !== "kelp" && way.near(cx, cz).off < ASIDE[0] - 1) continue;
			if (kind === "kelp" && (spot.depth < 8 || spot.depth > 35)) continue;
			if (kind === "coral" && (spot.depth < 5 || spot.depth > 40)) continue;
			// Not on a wall, on new lava, among the sight's own parts or into the last garden.
			if (spot.slope > 1.2 || onLava(dive.floor, cx, cz)) continue;
			// Clear of where the tiles pass to another dive's (and alike where it surfaces).
			if (
				ends.some(
					([ex, ez, ux, uz]) =>
						(cx - ex) * ux + (cz - ez) * uz < radius + CLEAR,
				)
			)
				continue;
			if (footprint.covers(cx, cz, radius * 0.4)) continue;
			if (
				last &&
				Math.hypot(cx - last.centre[0], cz - last.centre[1]) <
					(radius + last.radius) * 0.85
			)
				continue;
			side = -turn;
			return {
				key: `${dive.index}.${gardens.length}`,
				kind,
				centre: [cx, cz],
				radius,
				depth: spot.depth,
				seed: mixSeed(dive.seed, 6200 + gardens.length),
			};
		}
		return undefined;
	};

	for (let i = 0; i < along.length && gardens.length < MOST; i++) {
		const s = along[i]!;
		if (s < wanted || s > long - FROM_END) continue;
		const garden = placed(i * SAMPLE);
		if (garden) gardens.push(garden);
		wanted = s + (garden ? between(APART) : 8);
	}
	return gardens;
}
