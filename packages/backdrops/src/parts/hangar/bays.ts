/** Which machine stands in which bay of a hall. */
import type { Side, Tint } from "../megacity/kinds";
import { randomOf } from "../megacity/writer";
import { BAY, long } from "./kinds";
import type { Machine } from "./machines";

/** Bays along one side of a hall. */
export const BAYS = long.gantry / BAY;
/** The share of the bays that each state has; the rest is empty. */
const shares: readonly [Machine, number][] = [
	["closed", 0.55],
	["open", 0.2],
	["bare", 0.15],
];
export type Bay = {
	side: Side;
	/** Metres from where the hall begins to its middle. */
	at: number;
	machine?: Machine;
	/** Its paint: some are dirtier than others, none has another colour. */
	tone: Tint;
};

/** The bays of the hall that begins at `from`, by pairs, the left one first. */
export function baysOf(seed: number, from: number): readonly Bay[] {
	const random = randomOf(seed, from, 613);
	const drawn = (): Machine | undefined => {
		let roll = random();
		for (const [machine, share] of shares) if ((roll -= share) < 0) return machine;
		return undefined;
	};
	const bays: Bay[] = [];
	/** The first four show all there is: the three states and one more, in any order. */
	const first: (Machine | undefined)[] = ["closed", "open", "bare", "closed"];
	for (let i = first.length - 1; i > 0; i--) {
		const k = Math.floor(random() * (i + 1));
		[first[i], first[k]] = [first[k], first[i]];
	}
	for (let i = 0; i < 2 * BAYS; i++) {
		const [last, before] = [bays[i - 2], bays[i - 4]];
		let machine = i < first.length ? first[i] : drawn();
		// Never three alike in a row on one side.
		while (before && last!.machine === machine && before.machine === machine) machine = drawn();
		const worn = 0.84 + random() * 0.2;
		bays.push({
			side: i % 2 ? 1 : -1,
			at: (Math.floor(i / 2) + 0.5) * BAY,
			machine,
			tone: [worn, worn * (0.985 + random() * 0.015), worn * (0.96 + random() * 0.03)],
		});
	}
	return bays;
}
