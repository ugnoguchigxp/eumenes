/** The rare sight of a canal: a great wheel behind the houses over the water, which turns, and has neither spokes nor an axle. */
import { across, sectionOf, type Side } from "../megacity/kinds";
import { scale } from "../megacity/writer";
import {
	Kind,
	inks,
	type District,
	type Town,
	type TownRoad,
	type TownStretch,
} from "./kinds";
import { placeOf } from "./vista";

/** Metres across it with the cabins, to its middle from the ground, and to its lowest point. */
const WIDE = 58;
const HIGH = 33;
/** Metres from the road's middle to its own, and how far it is turned towards those who come. */
const AWAY = 63;
const TURN = 0.62;
/** The houses' depth and a little; and what it keeps from a street where it hangs over the roofs. */
const HOUSES = 9.5;
const OVER = 3;
/** Higher than this there are no roofs; and none over its own canal (`LOW`, ./house.ts). */
const ROOFS = 27;
const LOW_ROOFS = 19;
/** Metres of the way before it, from where one is to see it. */
const BEFORE = 40;
/** Metres of the road before and after it that are looked over, and to each point of them. */
const LOOKED = 150;
const STEP = 3;
/** Metres beyond an open district that the row which closes it reaches (./ends.ts). */
const ROW = 11;
/** Metres that its middle keeps from a tower's, as far as they lie one behind the other. */
const TOWER = 12;

/** Its place in the world, `off` metres from its middle towards the road's right. */
function pointOf(road: TownRoad, s: number, open: number, off: number) {
	const { x, z, heading } = road.at(s);
	const [on, u] = [
		-open * Math.sin(TURN) * off,
		open * AWAY + Math.cos(TURN) * off,
	];
	const [c, t] = [Math.cos(heading), Math.sin(heading)];
	return [x + c * on - t * u, z + t * on + c * u] as const;
}
/** What lies across the road at one of its points: metres to the houses on either side, and how high they are. */
type Lying = {
	p: ReturnType<TownRoad["at"]>;
	left: number;
	right: number;
	roofs: number;
};
function lyingAt(road: TownRoad, s: number, own: District): Lying {
	const near = [s, s - ROW, s + ROW].map((at) => road.at(Math.max(0, at)));
	const to = (side: Side) =>
		Math.max(...near.map((q) => across(sectionOf(road, q), q.open, side)));
	return {
		p: near[0]!,
		left: to(-1),
		right: to(1),
		roofs: near[0]!.district === own ? LOW_ROOFS : ROOFS,
	};
}
const known = new WeakMap<TownStretch, { s: number | undefined }>();
/** Where on the straight `seg` it can stand without touching a street, its houses or a tower: as far on as may be. */
function roomOn(road: TownRoad, seg: TownStretch) {
	let room = known.get(seg);
	if (!room) known.set(seg, (room = { s: lookOn(road, seg) }));
	return room.s;
}
function lookOn(road: TownRoad, seg: TownStretch) {
	const { from, to, open } = seg;
	const lying: Lying[] = [];
	for (let s = Math.max(0, from - LOOKED); s < to + LOOKED; s += STEP)
		lying.push(lyingAt(road, s, seg.district));
	const towers = road
		.stretches(Math.max(0, from - LOOKED), to + LOOKED)
		.flatMap((other) => placeOf(road, other) ?? []);
	const clear = (s: number) => {
		for (let off = -WIDE / 2; off <= WIDE / 2; off += WIDE / 29) {
			const [x, z] = pointOf(road, s, open, off);
			const low = HIGH - Math.sqrt(Math.max(0, (WIDE / 2) ** 2 - off * off));
			if (towers.some((tower) => Math.hypot(tower.x - x, tower.z - z) < TOWER))
				return false;
			for (const { p, left, right, roofs } of lying) {
				const [c, t] = [Math.cos(p.heading), Math.sin(p.heading)];
				const [dx, dz] = [x - p.x, z - p.z];
				const u = dz * c - dx * t;
				// (Farther out the lines across a bend lie farther apart.)
				const apart = (STEP / 2 + 0.5) * (1 + Math.abs(p.bend * u));
				if (Math.abs(dx * c + dz * t) > apart) continue;
				const keeps = low > roofs ? OVER : HOUSES;
				if (Math.abs(u) < (u < 0 ? left : right) + keeps) return false;
			}
		}
		return true;
	};
	for (let s = to - 4; s >= from + BEFORE; s -= 4) if (clear(s)) return s;
}
/** Where it stands beside `seg`, if it does: on the first straight of a run with a rare sight that has room for it. */
export function wheelOf(road: TownRoad, seg: TownStretch): number | undefined {
	if (!seg.rare || seg.bend) return;
	let first = seg;
	// (The run's earlier straights, back to where it begins.)
	while (!first.begins && first.from > 0) {
		const [before] = road.stretches(first.from - 1, first.from);
		if (!before?.rare) break;
		first = before;
		if (!first.bend && roomOn(road, first) !== undefined) return;
	}
	return roomOn(road, seg);
}
/** Those between `from` and `to`, in the world, with half their width. */
export function wheelsWithin(road: TownRoad, from: number, to: number) {
	return road.stretches(Math.max(0, from), to).flatMap((seg) => {
		const s = wheelOf(road, seg);
		if (s === undefined) return [];
		const [x, z] = pointOf(road, s, seg.open, 0);
		return [{ x, z, half: WIDE / 2 }];
	});
}

export function wheel(draft: Town, seg: TownStretch, from: number, to: number) {
	const s = wheelOf(draft.road, seg);
	if (s === undefined || s < from || s >= to) return;
	const { open } = seg;
	const yaw = open * TURN;
	const u = open * AWAY;
	draft.box(
		s,
		u,
		HIGH - WIDE / 2,
		[0.6, WIDE, WIDE],
		Kind.wheel,
		scale(inks.verdigris, 0.62),
		{ yaw },
	);
	// What it runs on: two pairs of legs under its lowest part.
	for (const side of [-1, 1])
		for (const on of [-2, 2])
			draft.box(
				s - open * Math.sin(TURN) * side * 9 + Math.cos(TURN) * on,
				u + Math.cos(TURN) * side * 9 + open * Math.sin(TURN) * on,
				-2,
				[0.7, 13, 0.9],
				Kind.iron,
				inks.cast,
				// (Straight out from where it stands, though the road should bend there.)
				{ yaw, from: s },
			);
}
