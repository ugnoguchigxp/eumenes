import { greatDunes, smallDunes } from "../flight/dunes/kinds";
import { rockStock } from "../flight/dunes/outcrops";
import { picturesOf } from "../flight/dunes/pictures";
import { grow } from "../flight/dunes/sand";
import { greatNames } from "../flight/dunes/sea";
import { setDesert } from "../flight/ground";
import { erode } from "../mountains/erosion";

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
