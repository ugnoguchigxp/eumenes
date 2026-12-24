import type { StreamPoint } from "../../../parts/streams/shape";
import { mix, smooth } from "../../../parts/vector";
import type { Plan } from "./lies";
import { lumps, rolling, type Carve } from "./soil";

/** A brook's bed: how it lies about the way that crosses it. */
export type Brook = {
	/** Metres its water lies under the way where they cross, and half its width there. */
	drop: number;
	half(down: number): number;
	/** Its middle's place along the way, and its level over that where it crosses, `down` metres on; so far `aside`, that of its banks. */
	middle(down: number): number;
	level(down: number, aside?: number): number;
	from: number;
	to: number;
	/** How steeply its banks rise, and how far out they are the brook's. */
	bank: number;
	wide: number;
};

/** Falls higher than this come over a cliff, not down a step of the brook's bed. */
const CLIFF = 3.2;
/**
 * A stair of falls: `steps` are where each is and how high. Aside from the water a low one is a slope, the longer the
 * further: a step no wider than there would break up into the corners of the ground's grid.
 */
export const stair =
	(slope: number, steps: readonly (readonly [at: number, high: number])[]) =>
	(down: number, aside = 0) => {
		let level = -slope * down;
		for (const [at, high] of steps) {
			const wide = 0.35 + (high < CLIFF ? 0.9 * Math.min(3.5, aside) : 0);
			level +=
				high * (1 - smooth(at - wide, at + wide, down)) - (at > 0 ? high : 0);
		}
		return level;
	};

/** Digs a brook's bed into the ground, with shingle beside it and a bank up from there. */
export function digging(
	brook: Brook,
	level: number,
	within: Plan["within"],
	seed: number,
): Carve {
	return (soil, x, z) => {
		const { along, down } = within(x, z);
		if (down < brook.from || down > brook.to) return;
		const off = Math.abs(along - brook.middle(down));
		if (off > 40) return;
		const half = brook.half(down);
		const out = off - half;
		const bed =
			level +
			brook.level(down, Math.max(0, out - 0.8)) +
			0.22 +
			0.45 * lumps(x, z, 3.2, seed + 20) -
			(out < 0
				? 0.75 * Math.sqrt(Math.max(0, 1 - (off / half) ** 2)) + 0.12
				: 0) +
			Math.max(0, out - 0.6) * brook.bank +
			1.1 * smooth(1.5, 6, out) * (1 + rolling(x, z, 7, seed + 21));
		const share =
			smooth(brook.from, brook.from + 10, down) *
			(1 - smooth(brook.to - 14, brook.to, down));
		const carved = Math.min(
			soil.h,
			mix(bed, soil.h, smooth(brook.wide * 0.4, brook.wide, out)),
		);
		soil.h = mix(soil.h, carved, share);
		if (share < 0.5) return;
		soil.bank = Math.min(soil.bank, out);
		soil.clear = Math.max(soil.clear, 1 - smooth(1.6, 3, out));
		soil.grass *= smooth(0.8, 1.8, out);
	};
}
/** Its water, from place to place down it. */
export const run = (brook: Brook, level: number, place: Plan["place"]) => {
	const points: StreamPoint[] = [];
	for (let down = brook.from + 4; down <= brook.to - 6;) {
		points.push({
			...place(brook.middle(down), down),
			level: level + brook.level(down),
			half: brook.half(down) + 0.35,
		});
		// (Closer together where it falls.)
		const drop = brook.level(down) - brook.level(down + 1);
		down += drop > 0.4 ? 0.1 : 1;
	}
	return points;
};
