/** A tower at the end of every straight street, over the houses of the bend beyond it. */
import { liesOpen, sectionOf } from "../megacity/kinds";
import { randomOf, scale } from "../megacity/writer";
import {
	Kind,
	inks,
	type Town,
	type TownRoad,
	type TownStretch,
} from "./kinds";
import { fan } from "./square";

/** Metres from the end of the street to where it may stand. */
const NEAREST = 24;
const FARTHEST = 160;
/** Half as wide as it is with the two towers beside it. */
const HALF = 11;
/** Metres that its middle and its sides keep from any road: a street's half, the houses, and its own half. */
const BESIDE = 9 + 9;
const CLEAR = 5.8 + BESIDE;
/** Metres of the road beyond the street's end that are looked over, and to each point of them. */
const LOOKED = 200;
const STEP = 4;

/** Where the tower at the end of `seg` stands: metres beyond that end, and in the world. */
export function placeOf(road: TownRoad, seg: TownStretch) {
	if (seg.bend) return;
	const { to } = seg;
	const end = road.at(to);
	const [c, t] = [Math.cos(end.heading), Math.sin(end.heading)];
	// Squares and canals reach farther from the road than a street does.
	const lying = Array.from({ length: LOOKED / STEP }, (_, i) =>
		road.at(to + i * STEP),
	).filter((p) => sectionOf(road, p).far);
	const open = (x: number, z: number) =>
		lying.some((p) => {
			const [on, off] = [Math.cos(p.heading), Math.sin(p.heading)];
			const [dx, dz] = [x - p.x, z - p.z];
			if (Math.abs(dx * on + dz * off) > STEP) return false;
			const u = dz * on - dx * off;
			const section = sectionOf(road, p);
			return (
				liesOpen(section, p.open, u < 0 ? -1 : 1) &&
				Math.abs(u) < section.far + BESIDE
			);
		});
	const blocked = (away: number) =>
		[0, HALF, -HALF].some((off) => {
			const x = end.x + c * away - t * off;
			const z = end.z + t * away + c * off;
			return road.near(x, z, 60) < CLEAR || open(x, z);
		});
	let away = NEAREST;
	while (away < FARTHEST && blocked(away)) away += 2;
	if (away >= FARTHEST) return;
	return { away, x: end.x + c * away, z: end.z + t * away };
}

export function vista(draft: Town, seg: TownStretch) {
	const { road } = draft;
	const place = placeOf(road, seg);
	if (!place) return;
	const { to } = seg;
	const { away } = place;
	const random = randomOf(road.seed, to, 77);
	const wide = 12 + random() * 4;
	const high = 34 + random() * 10;
	const stone = scale(inks.stones[Math.floor(random() * 4)]!, 0.95);
	const from = { from: to };
	const s = to + away;
	const drum = (
		h: number,
		[w, tall]: readonly [number, number],
		kind: number,
		tint: typeof stone,
		[on, off]: readonly [number, number] = [0, 0],
	) => draft.round(s + on, off, h, [w, tall, w], kind, tint, from);
	drum(-2, [wide, high], Kind.turret, stone);
	drum(high - 2, [wide * 0.72, wide * 0.7], Kind.turret, scale(stone, 1.05));
	drum(
		high - 2 + wide * 0.7,
		[wide * 0.82, wide * 0.55],
		Kind.dome,
		inks.verdigris,
	);
	drum(
		high - 2 + wide * 1.22,
		[wide * 0.12, wide * 0.6],
		Kind.spire,
		inks.brass,
	);
	for (const side of [-1, 1]) {
		const beside = [1, side * wide * 0.62] as const;
		drum(
			-2,
			[wide * 0.3, high * 0.86],
			Kind.turret,
			scale(stone, 0.95),
			beside,
		);
		drum(
			high * 0.86 - 2,
			[wide * 0.36, wide * 0.34],
			Kind.dome,
			inks.verdigris,
			beside,
		);
	}
	if (random() < 0.4) {
		const side = random() < 0.5 ? 1 : -1;
		fan(draft, s, side * wide * 0.36, high + 1.5, side, from);
	}
	draft.box(
		s - wide * 0.5,
		0,
		high * 0.66,
		[0.4, 4.4, 4.4],
		Kind.clock,
		inks.brass,
		from,
	);
}
