import {
	createFlock,
	type Craft,
	type ShoalFloor,
	type ShoalPlan,
} from "./flock";
import { fear, hold, swim, wish } from "./steer";

export {
	shoalFish,
	type Craft,
	type Mood,
	type ShoalFish,
	type ShoalFloor,
	type ShoalPlan,
} from "./flock";
export { CLEAR, CRAFT_NEAR } from "./steer";

/**
 * A shoal, every fish minding only the ones round it: it keeps clear of those too close, swims the
 * way they swim and closes up to those farther off, the ones ahead of it counting for more (Calovi
 * and others 2014). A fish that takes fright darts off, and those beside it copy it a moment later,
 * a little more weakly (after Pertzelan and others 2023): the turn runs through the shoal as a wave.
 */

/** Numbers to a fish as it is drawn: x, y, z, length; its way x, y, z, the beat's phase; bend, lean, beat, its own number. */
export const FISH_STRIDE = 12;

/** The room round the eye in a still picture, metres. */
const ROOMY = 2.6;

export type Shoal = {
	plan: ShoalPlan;
	/** Moves it on by `dt` seconds to `time`. `hunters`: x, y, z of each. */
	step(
		dt: number,
		time: number,
		craft: Craft,
		hunters: ArrayLike<number>,
	): void;
	/** Writes every fish, FISH_STRIDE numbers each; returns how many. */
	write(into: Float32Array, at: number): number;
	/** Frightens the fish within `radius` of a place, off along a way. */
	startle(
		x: number,
		y: number,
		z: number,
		radius: number,
		way: readonly [number, number, number],
	): number;
	/** Opens a room round a place, for a still picture: moving, they make way of themselves. */
	part(x: number, y: number, z: number): void;
	/** How alike they swim (1: all one way), how much they circle, and the metres from the middle. */
	measure(): { order: number; swirl: number; spread: number };
	/** Their places, from the plan's middle, and how long since each took fright, in steps. */
	places: Float32Array;
	since: Int32Array;
};

export function createShoal(plan: ShoalPlan, floor?: ShoalFloor): Shoal {
	const flock = createFlock(plan, floor);
	const { n, next, speed, p, h, alarm, flee, since, own, phase, bend } = flock;
	const { course, at, apart } = plan;
	const hovers = plan.mood === "hover";

	/** Fright at the edge, of itself. */
	function start() {
		let most = -1;
		let edge = 0;
		// (The outermost of a few taken at random.)
		for (let k = 0; k < 24; k++) {
			const i = Math.floor(next() * n);
			const o = i * 3;
			const d = Math.hypot(p[o]!, p[o + 1]!, p[o + 2]!);
			if (d > most) {
				most = d;
				edge = i;
			}
		}
		const o = edge * 3;
		const d = most || 1;
		startle(p[o]!, p[o + 1]!, p[o + 2]!, 0.5 * apart, [
			-p[o]! / d,
			0.15,
			-p[o + 2]! / d,
		]);
	}
	function startle(
		x: number,
		y: number,
		z: number,
		radius: number,
		way: readonly [number, number, number],
	) {
		let many = 0;
		for (let i = 0; i < n; i++) {
			const o = i * 3;
			if (Math.hypot(p[o]! - x, p[o + 1]! - y, p[o + 2]! - z) >= radius)
				continue;
			alarm[i] = 1;
			since[i] = 0;
			flee.set(way, o);
			many++;
		}
		return many;
	}

	return {
		plan,
		places: p,
		since,
		startle,
		step(dt, time, craft, hunters) {
			if (dt <= 0) return;
			const cx = craft.x - at[0];
			const cy = craft.y - at[1];
			const cz = craft.z - at[2];
			flock.starts -= dt;
			// (One that hovers does not start of itself.)
			if (flock.starts <= 0 && !hovers) {
				flock.starts = flock.pause();
				start();
			}
			fear(flock, cx, cy, cz, craft, hunters);
			if (hovers) {
				hold(flock, dt, time, cx, cy, cz, craft);
				return;
			}
			const gone = plan.mood === "travel" ? speed * (time - plan.when) : 0;
			wish(flock, course[0] * gone, course[1] * gone);
			swim(flock, dt, cx, cy, cz, craft);
		},
		write(into, offset) {
			const many = Math.min(
				n,
				Math.floor((into.length - offset) / FISH_STRIDE),
			);
			for (let i = 0; i < many; i++) {
				const o = i * 3;
				const w = offset + i * FISH_STRIDE;
				into[w] = p[o]! + at[0];
				into[w + 1] = p[o + 1]! + at[1];
				into[w + 2] = p[o + 2]! + at[2];
				into[w + 3] = flock.length(i);
				into[w + 4] = h[o]!;
				into[w + 5] = h[o + 1]!;
				into[w + 6] = h[o + 2]!;
				into[w + 7] = phase[i]!;
				// It curves into its turn, and leans.
				const turning = bend[i]!;
				into[w + 8] = Math.max(-1.1, Math.min(1.1, turning * 0.22));
				into[w + 9] = Math.max(-0.61, Math.min(0.61, turning * 0.25));
				into[w + 10] = (hovers ? 0.3 : 0.75) + 0.6 * alarm[i]!;
				into[w + 11] = own[i]!;
			}
			return many;
		},
		part(x, y, z) {
			for (let i = 0; i < n; i++) {
				const o = i * 3;
				const dx = p[o]! + at[0] - x;
				const dy = p[o + 1]! + at[1] - y;
				const dz = p[o + 2]! + at[2] - z;
				const d = Math.max(1e-3, Math.hypot(dx, dy, dz));
				// As if so much water had been let in at the middle: none crowd at its edge.
				const k = Math.cbrt(1 + (ROOMY / d) ** 3) - 1;
				p[o] = p[o]! + dx * k;
				p[o + 1] = Math.min(
					-0.5 - at[1],
					Math.max(p[o + 1]! + dy * k, flock.under(p[o]!, p[o + 2]!) + 0.15),
				);
				p[o + 2] = p[o + 2]! + dz * k;
			}
		},
		measure() {
			let [mx, my, mz] = [0, 0, 0];
			let [sx, sy, sz] = [0, 0, 0];
			for (let i = 0; i < n; i++) {
				const o = i * 3;
				mx += p[o]! / n;
				my += p[o + 1]! / n;
				mz += p[o + 2]! / n;
				sx += h[o]! / n;
				sy += h[o + 1]! / n;
				sz += h[o + 2]! / n;
			}
			let swirl = 0;
			let spread = 0;
			for (let i = 0; i < n; i++) {
				const o = i * 3;
				const x = p[o]! - mx;
				const z = p[o + 2]! - mz;
				const r = Math.hypot(x, z) || 1;
				swirl += (x * h[o + 2]! - z * h[o]!) / r / n;
				spread += Math.hypot(x, p[o + 1]! - my, z) / n;
			}
			return { order: Math.hypot(sx, sy, sz), swirl: Math.abs(swirl), spread };
		},
	};
}
