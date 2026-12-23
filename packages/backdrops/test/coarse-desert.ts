import { greatDunes, smallDunes } from "../src/parts/dunes/kinds";
import { rockStock } from "../src/parts/dunes/outcrops";
import { picturesOf } from "../src/parts/dunes/pictures";
import { grow } from "../src/parts/dunes/sand";
import { greatNames } from "../src/parts/dunes/sea";
import { setDesert } from "../src/themes/flight/ground";
import { erode } from "../src/parts/mountains/erosion";

/** The tests' dunes lie on a grid so many times coarser than the page's. */
export const COARSER = 2;

/**
 * The desert made in place (in the page workers make it), its dunes on a coarser grid: the same
 * shapes, less waiting.
 */
export function coarseDesert() {
	const great = greatNames.map((name) => grow(greatDunes[name], 7, COARSER));
	const small = grow(smallDunes, 7, COARSER);
	const rocks = rockStock.map(({ kind, seed }) => erode(kind, seed, 256));
	setDesert({
		dunes: {
			great: great.map((d) => d.height),
			room: great.map((d) => picturesOf(d, true).room!),
			small: small.height,
		},
		rocks: rocks.map((r) => r.height),
	});
	return { great, small };
}
