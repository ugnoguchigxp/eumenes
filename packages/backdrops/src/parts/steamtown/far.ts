/** The town beyond the street: towers, domes and chimneys over the roofs, a few to each square of the world. */
import type { Tint } from "../megacity/kinds";
import { randomOf, scale } from "../megacity/writer";
import { Kind, inks, sections, type TownRoad } from "./kinds";
import { wheelsWithin } from "./wheel";

/** Metres of a square of the world. */
const CELL = 46;
const AHEAD = 17;
const ASIDE = 16;
/** Farther off than so many metres the haze has all but taken them. */
const SEEN = 760;
/** Metres from the road: past the widest street, its houses and a tower's half. One for all streets, or a tower would come and go as one walks. */
const CLEAR = Math.max(...Object.values(sections).map(({ far }) => far)) + 27;

/** What is seen of it from `here` metres along the road, as numbers (../megacity/kinds.ts, `STRIDE`), counted from the road there. */
export function farTown(road: TownRoad, here: number) {
	const eye = road.at(here);
	const boxes: number[] = [];
	const rounds: number[] = [];
	const put = (
		list: number[],
		[x, y, z]: readonly [number, number, number],
		[wide, high]: readonly [number, number],
		kind: number,
		tint: Tint,
		seed: number,
		yaw = 0,
	) =>
		list.push(
			x - eye.x,
			y,
			z - eye.z,
			0,
			wide,
			high,
			wide,
			kind,
			...tint,
			seed,
			// (No place along the road: ./wall-glsl.ts knows it by that.)
			0,
			0,
			0,
			0,
			0,
			0,
			yaw,
		);
	const wheels = wheelsWithin(road, here - CELL, here + SEEN);
	const [ci, cj] = [Math.round(eye.x / CELL), Math.round(eye.z / CELL)];
	for (let i = ci - 2; i < ci + AHEAD; i++)
		for (let j = cj - ASIDE; j <= cj + ASIDE; j++) {
			const random = randomOf(road.seed, i, j, 313);
			const x = (i + random() * 0.6 - 0.3) * CELL;
			const z = (j + random() * 0.6 - 0.3) * CELL;
			if (Math.hypot(x - eye.x, z - eye.z) > SEEN) continue;
			if (road.near(x, z, CLEAR) < CLEAR) continue;
			// (No tower stands within the great wheel.)
			if (wheels.some((w) => Math.hypot(x - w.x, z - w.z) < w.half + 14))
				continue;
			const stone = scale(inks.stones[Math.floor(random() * 5)]!, 0.8);
			const seed = Math.floor(random() * 997);
			const wide = 13 + random() * 13;
			const high = 24 + random() * random() * 46;
			const kind = random();
			// (Their feet are far below: no gap shows under them where the land falls.)
			const wall = (
				list: number[],
				w: number,
				h: number,
				of: number,
				yaw?: number,
			) => put(list, [x, -30, z], [w, h + 30], of, stone, seed, yaw);
			if (kind < 0.45) {
				wall(rounds, wide, high, Kind.farRound);
				put(
					rounds,
					[x, high, z],
					[wide * 1.06, wide * 0.55],
					Kind.dome,
					inks.verdigris,
					seed,
				);
				put(
					rounds,
					[x, high + wide * 0.5, z],
					[wide * 0.28, wide * 0.34],
					Kind.farRound,
					stone,
					seed,
				);
				put(
					rounds,
					[x, high + wide * 0.8, z],
					[wide * 0.26, wide * 0.8],
					Kind.spire,
					inks.brass,
					seed,
				);
			} else if (kind < 0.8) {
				wall(boxes, wide, high * 0.8, Kind.far, random());
				put(
					rounds,
					[x, high * 0.8, z],
					[wide * 1.15, wide * (0.5 + random())],
					Kind.spire,
					inks.slate,
					seed,
				);
			} else
				for (let k = 0; k < 3; k++)
					put(
						rounds,
						[x + (k - 1) * 5, -30, z + random() * 6],
						[2.2 + random() * 0.9, high + 45 + random() * 20],
						Kind.chimney,
						inks.brick,
						seed,
					);
		}
	return { origin: [eye.x, eye.z] as const, boxes, rounds };
}
