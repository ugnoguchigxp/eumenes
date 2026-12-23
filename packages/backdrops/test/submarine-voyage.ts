import { createJourney } from "../src/themes/submarine/journey";
import type { Dive } from "../src/themes/submarine/dive";
import { seaStock, setSeaMassif } from "../src/themes/submarine/relief";
import { raiseCoarse } from "./coarse-mountains";

/** The hills of the sea floor, as every voyage needs them. */
export const raiseSea = () => raiseCoarse(seaStock, setSeaMassif);

/** The first `count` dives of a voyage. */
export function dives(seed: number, count: number) {
	const journey = createJourney(seed);
	const list: Dive[] = [];
	let t = 0;
	for (let i = 0; i < count; i++) {
		const dive = journey.diveAt(t);
		list.push(dive);
		t = dive.end + 0.01;
	}
	return list;
}
