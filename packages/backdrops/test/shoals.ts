import type { Craft, ShoalPlan } from "../src/parts/shoal/flock";

/** One picture of 24 a second. */
export const STEP = 1 / 24;
/** No hunters about. */
export const none = new Float32Array(0);
/** A craft too far off to be minded. */
export const away: Craft = { x: 1e4, y: 0, z: 0, vx: 0, vy: 0, vz: 0 };

export const plan = (over: Partial<ShoalPlan>): ShoalPlan => ({
	key: "test",
	fish: "sardine",
	mood: "travel",
	count: 600,
	seed: 11,
	at: [0, -40, 0],
	when: 0,
	course: [1, 0],
	half: [6, 2.4, 2.6],
	axis: [1, 0],
	size: 0.2,
	apart: 1.4,
	...over,
});
