/** A random number in [0, 1), the same for the same seed; and the helpers built on it. */
export type Dice = {
	(): number;
	between(from: number, to: number): number;
	whole(from: number, to: number): number;
	pick<T>(list: readonly T[]): T;
	chance(share: number): boolean;
};

export function dice(seed: number): Dice {
	// The number is mixed thoroughly first (MurmurHash3's finaliser), so that neighbouring numbers
	// give unrelated craft; then each draw is a Mulberry32 step.
	let state = Math.imul(seed ^ (seed >>> 16), 0x85ebca6b);
	state = Math.imul(state ^ (state >>> 13), 0xc2b2ae35);
	state = (state ^ (state >>> 16)) >>> 0;
	const random = () => {
		state = (state + 0x6d2b79f5) >>> 0;
		let t = Math.imul(state ^ (state >>> 15), state | 1);
		t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
	const roll = (() => random()) as Dice;
	roll.between = (from, to) => from + (to - from) * random();
	roll.whole = (from, to) => Math.floor(from + (to - from + 1) * random());
	roll.pick = (list) => list[Math.floor(random() * list.length)]!;
	roll.chance = (share) => random() < share;
	return roll;
}
