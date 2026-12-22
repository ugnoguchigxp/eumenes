import type { Craft, ShoalFloor, ShoalPlan } from "./flock";
import { shoalFish } from "./kinds";
import { createShoal, FISH_STRIDE, type Shoal } from "./rules";

/** What the page asks for: the shoals about now, moved on by `step` seconds. */
export type Tide = {
	/** Those that were not there before, with the floor under them. */
	come: { plan: ShoalPlan; floor: ShoalFloor | undefined }[];
	/** The keys of all that are there. */
	here: string[];
	time: number;
	step: number;
	craft: Craft;
	hunters: Float32Array;
	/** Memory to write into, handed back and forth: one for each kind of fish. */
	into: Float32Array[];
};
/** What it gets: the fish of each kind, and how many. */
export type Shown = { into: Float32Array[]; counts: number[] };

const shoals = new Map<string, Shoal>();
/** A step longer than this is made in two. */
const LONGEST = 1 / 20;

const here = globalThis as unknown as {
	onmessage: ((event: MessageEvent<Tide>) => void) | null;
	postMessage(message: Shown, transfer: ArrayBufferLike[]): void;
};
here.onmessage = ({ data }) => {
	const { come, time, craft, hunters, into } = data;
	const kept = new Set(data.here);
	for (const key of shoals.keys()) if (!kept.has(key)) shoals.delete(key);
	for (const { plan, floor } of come)
		shoals.set(plan.key, createShoal(plan, floor));
	const steps = Math.ceil(Math.min(0.2, data.step) / LONGEST);
	for (let k = 0; k < steps; k++)
		for (const shoal of shoals.values())
			shoal.step(
				Math.min(0.2, data.step) / steps,
				time - (data.step * (steps - 1 - k)) / steps,
				craft,
				hunters,
			);
	const counts = shoalFish.map((fish, i) => {
		let count = 0;
		for (const shoal of shoals.values())
			if (shoal.plan.fish === fish)
				count += shoal.write(into[i]!, count * FISH_STRIDE);
		return count;
	});
	here.postMessage(
		{ into, counts },
		into.map(({ buffer }) => buffer),
	);
};
