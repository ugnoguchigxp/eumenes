import type { ShoalFloor, ShoalPlan } from "../../../parts/shoal/flock";
import { usualLength } from "../../../parts/shoal/kinds";
import type { Dive } from "../dive";
import { CRUISE } from "../course";
import { floorAt } from "../ground";
import { poseAt } from "../journey";
import { mixSeed, random } from "../noise";
import type { Haunt } from "../sight-kit";

/**
 * Where the shoals of a dive are: those that live at its sight, and those of the open water, laid
 * so that the craft goes right through the middle of one or two, and past the rest, wherever it
 * would else see no living thing for a while.
 */

/** A shoal of the open water: as it is made, when the craft is level with it, and whether it goes through. */
export type Passing = { plan: ShoalPlan; level: number; through: boolean };

/** A shoal is there from this far off, metres, past anything seen. */
const THERE = 80;
/** Whether a shoal is there for a craft at `eye`: near it over the ground, and near its depth. */
export const isThere = (
	{ at: [x, y, z], half }: ShoalPlan,
	eye: { x: number; y: number; z: number },
) =>
	Math.hypot(x - eye.x, z - eye.z) < THERE &&
	Math.abs(y - eye.y) < THERE + half[1];
/** The most fish of the open water there at once: a shoal the craft goes through, and one beside it. */
export const MOST = 4000;
/** Two shoals met within so many seconds may be there at once. */
const BESIDE = (2 * THERE) / CRUISE;
/** No longer than this between the great shoals, the animals and the sight, seconds (small companies fill what is left: ./company.ts). */
const EMPTY = 26;
/** How long before and after the craft is level with it a shoal is in sight. */
const COMES = 9;
const GOES = 3;
/** None is level with the craft nearer than this to the dive's ends: where two dives meet none is in sight. */
const ENDS = 15;
/** Below this it is the fish of the deep that are met. */
const DARK = 180;
/** A shoal's fish thin out toward the abyss: this share of them there. */
const FEW = 0.55;
/** No higher than this under the surface. */
const TOP = -1.2;

const smooth = (a: number, b: number, x: number) => {
	const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
	return t * t * (3 - 2 * t);
};

function passing(
	dive: Dive,
	level: number,
	through: boolean,
): Passing | undefined {
	const number = Math.round(level - dive.start);
	const next = random(mixSeed(dive.seed, 8800 + number));
	const between = (a: number, b: number) => a + (b - a) * next();
	const here = poseAt(dive, level);
	const depth = -here.y;
	if (depth < 6) return;
	const dark = depth > DARK;
	const few = 1 - (1 - FEW) * smooth(150, 900, depth);
	const ball = !through && next() < 0.6;
	const [ux, uz] = [Math.cos(here.heading), Math.sin(here.heading)];
	const side = next() < 0.5 ? -1 : 1;
	const tall = through ? between(3.6, 4.4) : ball ? 3 : between(2, 2.8);
	const out = through ? 0 : side * (ball ? between(8, 10.5) : between(9, 12));
	const x = here.x - uz * out;
	const z = here.z + ux * out;
	const ground = floorAt(dive.floor, x, z);
	const y = Math.min(
		TOP - tall,
		Math.max(here.y + (through ? 0 : between(-1, 2)), ground + tall + 0.8),
	);
	// Lifted off a slope so far that the craft would pass under it, or pressed under the surface.
	if (Math.abs(y - here.y) > (through ? 2.5 : 6)) return;
	// It swims across the craft's way or against it, never along: it shows its side, then is past.
	const heading = here.heading + side * between(1.6, 2.5);
	return {
		level,
		through,
		plan: {
			key: `${dive.index}.${number}`,
			fish: dark ? "lantern" : "sardine",
			mood: ball ? "ball" : "travel",
			count: Math.round(
				(through ? between(2500, 2900) : ball ? 1100 : between(500, 800)) * few,
			),
			seed: mixSeed(dive.seed, 8900 + number),
			at: [x, y, z],
			when: level,
			course: [Math.cos(heading), Math.sin(heading)],
			half: through
				? [between(13, 17), tall, between(4.5, 5.5)]
				: ball
					? [2.8, 2.8, 2.8]
					: [between(5, 8), tall, between(2, 3)],
			axis: [ux, uz],
			size: dark ? between(0.11, 0.14) : between(0.17, 0.22),
			apart: through ? 1.9 : ball ? 1 : 1.5,
		},
	};
}

/** The shoals of the open water the craft meets on a dive, in turn. */
export function shoalsMet(dive: Dive): Passing[] {
	const met: Passing[] = [];
	const from = dive.start + ENDS;
	const to = Math.min(dive.breach, dive.end) - ENDS;
	const next = random(mixSeed(dive.seed, 8700));
	/** When there is something else to see. */
	const busy = [
		{ start: dive.round.from - 12, end: dive.round.to + 2 },
		...dive.encounters.map(({ start, end }) => ({ start, end })),
	];
	const free = (level: number, room: number) =>
		level > from &&
		level < to &&
		!busy.some(({ start, end }) => level > start - room && level < end + room);
	const meets = (level: number, through: boolean): boolean => {
		const found = passing(dive, level, through);
		if (!found) return false;
		const beside = met.reduce(
			(sum, { level: other, plan }) =>
				Math.abs(other - level) < BESIDE ? sum + plan.count : sum,
			0,
		);
		// Too many together: a small one the craft goes past, or none.
		if (beside + found.plan.count > MOST) return through && meets(level, false);
		met.push(found);
		busy.push({ start: level - COMES, end: level + GOES });
		return true;
	};
	if (dive.shoal !== undefined) meets(dive.shoal, true);
	// The rest where it would be empty for too long, at most one more of them met head on.
	const last = Math.min(dive.breach, dive.end);
	let since = dive.start;
	let wait = next();
	for (let t = dive.start; t < to; t += 1) {
		const now = busy.find(({ start, end }) => t >= start && t <= end);
		if (now) {
			since = now.end;
			t = Math.max(t, now.end);
			continue;
		}
		const ahead = busy.reduce(
			(first, { start }) => (start > t ? Math.min(first, start) : first),
			last,
		);
		if (ahead - since < EMPTY) continue;
		// Some way into it; where little time is left, in its middle.
		if (
			t - since <
			Math.min(EMPTY * (0.3 + 0.3 * wait), (ahead - since) / 2 - COMES)
		)
			continue;
		const level = t + COMES;
		const again = met.filter(({ through }) => through).length < 2;
		if (free(level, 2) && meets(level, again && next() < 0.4)) {
			since = level + GOES;
			wait = next();
		}
	}
	return met.sort((a, b) => a.level - b.level);
}

/** The shoals that live at a dive's sight and in the gardens by its way. */
export function shoalsAt(dive: Dive, haunts: readonly Haunt[]): ShoalPlan[] {
	/** The way the current comes from, the same all over the dive: those that hover head into it. */
	const stream = random(mixSeed(dive.seed, 8500))() * Math.PI * 2;
	const course: [number, number] = [Math.cos(stream), Math.sin(stream)];
	return haunts.flatMap(({ at, radius, count, fish, mood, size }, i) =>
		count
			? [
					{
						key: `${dive.index}.home${i}`,
						fish,
						mood,
						count,
						seed: mixSeed(dive.seed, 8600 + i),
						at,
						when: 0,
						course,
						half: [radius, radius * 0.4, radius * 0.7] as [
							number,
							number,
							number,
						],
						axis: dive.sight.axis,
						size: size ?? usualLength[fish],
						apart: 1.6,
					},
				]
			: [],
	);
}

/** Metres between the heights kept of the floor under a shoal, and how many along a side. */
const FLOOR_STEP = 2;
const FLOOR_CELLS = 27;

/** The floor under a shoal; none where it lies far below. */
export function floorUnder(
	dive: Dive,
	plan: ShoalPlan,
): ShoalFloor | undefined {
	const [x, y, z] = plan.at;
	if (y - floorAt(dive.floor, x, z) > 60) return;
	const half = ((FLOOR_CELLS - 1) * FLOOR_STEP) / 2;
	const heights = new Float32Array(FLOOR_CELLS ** 2);
	for (let j = 0; j < FLOOR_CELLS; j++)
		for (let i = 0; i < FLOOR_CELLS; i++)
			heights[j * FLOOR_CELLS + i] = floorAt(
				dive.floor,
				x - half + i * FLOOR_STEP,
				z - half + j * FLOOR_STEP,
			);
	return {
		from: [x - half, z - half],
		step: FLOOR_STEP,
		cells: FLOOR_CELLS,
		heights,
	};
}
