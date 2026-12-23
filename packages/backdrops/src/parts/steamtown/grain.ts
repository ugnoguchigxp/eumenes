import { GRIME } from "../megacity/grime";

/** Metres over which the grain is laid, and the steepest lean its picture holds. */
export const LAID = 1.37;
export const STEEP = 0.8;

/**
 * The grain of hewn stone, out of the picture of dirt (../megacity/grime.ts): r and g how it leans
 * along and up, b its grit, a its pits, where the weather got in. Laid without a seam, as that is.
 */
export function grainOf(grime: Uint8Array) {
	const at = (i: number, j: number) => ((j % GRIME) * GRIME + (i % GRIME)) * 4;
	const high = (k: number) => (0.7 * grime[k]! + 0.5 * grime[k + 1]!) / 255;
	const lean = (from: number, to: number) =>
		Math.round(255 * (0.5 + (2.4 * (from - to)) / (2 * STEEP)));
	const out = new Uint8ClampedArray(grime.length);
	for (let j = 0; j < GRIME; j++)
		for (let i = 0; i < GRIME; i++) {
			const k = at(i, j);
			const here = high(k);
			const grit = grime[k + 1]! / 255;
			const pit = Math.min(1, Math.max(0, (0.36 - grit) / 0.12));
			out[k] = lean(here, high(at(i + 1, j)));
			out[k + 1] = lean(here, high(at(i, j + 1)));
			out[k + 2] = grime[k + 1]!;
			out[k + 3] = 255 * pit * pit * (3 - 2 * pit);
		}
	return new Uint8Array(out.buffer);
}
