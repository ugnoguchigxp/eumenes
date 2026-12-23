/** The shoals in the ring's tanks: where each fish is at a time. Every tank has fish of one kind, going round in it. */
import type { Finned } from "../shoal/kinds";
import { FISH_STRIDE } from "../shoal/rules";
import { hash, randomOf } from "../megacity/writer";
import { AREA, RING, TANK, TANKS, type RingRoad } from "./kinds";

/** What is kept there: how many to a tank, how long they are and how many metres they swim in a second; and how far the shoal is drawn out along its round, of 1, and to its sides, in metres. */
const kept = [
	{
		fish: "sardine",
		many: 210,
		long: 0.27,
		fast: 0.52,
		drawn: 0.42,
		wide: 0.6,
	},
	{ fish: "bream", many: 30, long: 0.52, fast: 0.3, drawn: 1, wide: 0.7 },
	{ fish: "sardine", many: 160, long: 0.3, fast: 0.44, drawn: 1, wide: 0.42 },
	{ fish: "tuna", many: 6, long: 1.3, fast: 0.95, drawn: 0.7, wide: 0.4 },
] as const satisfies readonly {
	fish: Finned;
	many: number;
	long: number;
	fast: number;
	drawn: number;
	wide: number;
}[];
/** The most of each kind there are in the tanks one may see at once. */
export const SEEN = { behind: 14, ahead: 62 } as const;
const tanks = 2 * (Math.ceil((SEEN.behind + SEEN.ahead) / TANKS) + 1);
export const room: Readonly<Record<Finned, number>> = {
	sardine: tanks * 210,
	bream: tanks * 30,
	tuna: tanks * 6,
	lantern: 0,
	reef: 0,
	rattail: 0,
};

/** Half of the round they swim: along the way, and across it. */
const [LONG, DEEP] = [3.7, 1.15];
export type Shoals = Partial<
	Record<Finned, { data: Float32Array; many: number }>
>;
export const emptyShoals = (): Shoals =>
	Object.fromEntries(
		Object.entries(room)
			.filter(([, most]) => most)
			.map(([fish, most]) => [
				fish,
				{ data: new Float32Array(most * FISH_STRIDE), many: 0 },
			]),
	);

/** Thickest in the middle. */
const spread = (value: number) =>
	(value - 0.5) * (0.6 + 0.8 * Math.abs(value - 0.5));
/** What is by chance in the tank that begins at `own` on that side: which way its shoal goes, where it is and how high, and four numbers for each fish. */
function chances(seed: number, own: number, side: number, many: number) {
	const random = randomOf(seed, own, side, 141);
	return Float32Array.from({ length: 3 + many * 4 }, random);
}
/** Those of the tanks met last. */
const met = new Map<string, Float32Array>();
function chancesOf(seed: number, own: number, side: number, many: number) {
	const key = `${seed},${own},${side}`;
	let found = met.get(key);
	if (!found) {
		if (met.size > 64) met.clear();
		met.set(key, (found = chances(seed, own, side, many)));
	}
	return found;
}

/** Writes all fish of the tanks near `here`, metres along the way, as they are at `clock`; x is counted from `base`. */
export function swim(
	road: RingRoad,
	here: number,
	clock: number,
	base: readonly [number, number],
	into: Shoals,
) {
	for (const shoal of Object.values(into)) shoal.many = 0;
	const first = Math.floor((here - SEEN.behind) / TANKS);
	const last = Math.floor((here + SEEN.ahead) / TANKS);
	for (let i = Math.max(first, 0); i <= last; i++) {
		const from = i * TANKS;
		if (road.at(from + 1).district !== "aquaria") continue;
		const own = ((from % RING) + RING) % RING;
		for (const side of [-1, 1] as const) {
			// (No two tanks next to each other, nor across from each other, keep the same.)
			const which = ((own % AREA) / TANKS + (side > 0 ? 1 : 0)) % kept.length;
			const { fish, many, long, fast, drawn, wide } = kept[which]!;
			const shoal = into[fish]!;
			const chance = chancesOf(road.seed, own, side, many);
			const way = chance[0]! < 0.5 ? 1 : -1;
			const pace = (way * fast) / ((LONG + DEEP) / 2);
			const start = chance[1]! * 2 * Math.PI;
			const high = 1.5 + chance[2]! * 1.3;
			for (let k = 0; k < many; k++) {
				if (shoal.many >= shoal.data.length / FISH_STRIDE) break;
				// Its place in the shoal, where it is never quite still.
				const a = chance[3 + k * 4]!;
				const b = chance[4 + k * 4]!;
				const c = chance[5 + k * 4]!;
				const e = chance[6 + k * 4]!;
				const restless = clock * (0.5 + 0.5 * e) + e * 40;
				const angle =
					start +
					clock * pace +
					spread(a) * 2 * Math.PI * drawn +
					0.03 * Math.sin(restless * 0.7);
				const out = 1 + spread(b) * wide * 0.5 + 0.02 * Math.sin(restless);
				const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
				const lift =
					0.45 * Math.sin(angle + start) + 0.06 * Math.sin(restless * 0.9);
				const [vx, vz] = [-sin * LONG * way, cos * DEEP * way];
				const speed = Math.hypot(vx, vz);
				const vy = (0.45 * Math.cos(angle + start) * way) / Math.max(speed, 1);
				const flat = Math.hypot(vx / speed, vy * 0.6, vz / speed);
				// How sharply it turns there, for its body to bend with.
				const bend = (way * LONG * DEEP) / speed ** 3;
				const size = long * (0.88 + (0.24 * hash(k, own)) / 4294967296);
				const at = shoal.many++ * FISH_STRIDE;
				shoal.data.set(
					[
						from + TANKS / 2 + LONG * out * cos - base[0],
						TANK.low + high + lift + spread(c) * wide * 2.6,
						side * (TANK.glass + 0.55 + DEEP + 0.75 + DEEP * out * sin) -
							base[1],
						size,
						vx / speed / flat,
						(vy * 0.6) / flat,
						vz / speed / flat,
						(clock * fast * 7.5) / long / 3 + e * 2 * Math.PI,
						Math.max(-0.7, Math.min(0.7, -bend * size)),
						Math.max(-0.3, Math.min(0.3, bend * 0.25)),
						0.6 + 0.3 * e,
						e,
					],
					at,
				);
			}
		}
	}
	return into;
}
