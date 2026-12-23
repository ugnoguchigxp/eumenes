/** At most this many pieces are on their way at once. */
export const DEBRIS_COUNT = 12;
/**
 * The numbers kept of one piece: across and up from the viewer's path, how far ahead, its size
 * (all in the same units), how far it has turned, a number of its own, its colour, and its speed.
 */
export const DEBRIS_STRIDE = 10;
/** A piece comes into sight this far ahead and is gone once it is this near. */
export const DEBRIS_FAR = 70;
const gone = 0.8;
/** Time is cut into spans of this many seconds; in this share of them something comes by. */
const span = 2.4;
const share = 0.6;
/** No flight lasts longer than this many spans, so only so many need looking at. */
const spansBack = 2;

/** A number from 0 to 1 that is always the same for the same voyage, span and use. */
function chance(seed: number, at: number, use: number) {
	let mixed = Math.imul(
		seed ^ Math.imul(at + 1, 374761393) ^ Math.imul(use + 1, 668265263),
		2246822519,
	);
	mixed = Math.imul(mixed ^ (mixed >>> 15), 3266489917);
	mixed = Math.imul(mixed ^ (mixed >>> 13), 2654435761);
	return ((mixed ^ (mixed >>> 16)) >>> 0) / 4294967296;
}

/**
 * The debris the viewer is passing at this moment of the voyage: now and then a rock, or a few
 * together, comes from far ahead and sweeps by on one side. It shows that the viewer still moves
 * though the worlds, far away, hardly change. It follows nothing but time: the same voyage at the
 * same moment has the same pieces. Returns how many were written to `out`.
 */
export function strew(seed: number, clock: number, out: Float32Array) {
	let count = 0;
	const now = Math.floor(clock / span);
	for (let at = Math.max(0, now - spansBack); at <= now; at++) {
		if (chance(seed, at, 0) >= share) continue;
		const side = chance(seed, at, 1) < 0.5 ? -1 : 1;
		// Mostly one piece; now and then a few that travel together.
		const pieces = 1 + Math.floor(chance(seed, at, 2) ** 2 * 4);
		// Well off the viewer's path: it passes beside the figure, never through the middle.
		const across = side * (1.8 + 3.4 * chance(seed, at, 3));
		const up = -1.6 + 3.2 * chance(seed, at, 4);
		const pace = 18 + 22 * chance(seed, at, 5);
		const start = (at + chance(seed, at, 6)) * span;
		for (let piece = 0; piece < pieces && count < DEBRIS_COUNT; piece++) {
			const use = 10 + piece * 10;
			const since = clock - start - piece * 0.3 * chance(seed, at, use);
			if (since < 0) continue;
			const speed = pace * (0.85 + 0.3 * chance(seed, at, use + 1));
			const ahead = DEBRIS_FAR - speed * since;
			if (ahead < gone) continue;
			const grey = 0.44 + 0.26 * chance(seed, at, use + 7);
			const warm = (chance(seed, at, use + 8) - 0.4) * 0.1;
			const o = count++ * DEBRIS_STRIDE;
			// Those that follow the first lie further out, not nearer the path.
			out[o] = across + side * piece * 0.9 * chance(seed, at, use + 2);
			out[o + 1] = up + (chance(seed, at, use + 3) - 0.5) * 1.6;
			out[o + 2] = ahead;
			out[o + 3] =
				piece === 0
					? 0.1 + 0.25 * chance(seed, at, use + 4) ** 2
					: 0.05 + 0.1 * chance(seed, at, use + 4);
			out[o + 4] = use + since * (chance(seed, at, use + 5) - 0.5) * 6;
			out[o + 5] = 1 + 60 * chance(seed, at, use + 6);
			out[o + 6] = grey + warm;
			out[o + 7] = grey;
			out[o + 8] = grey - warm;
			out[o + 9] = speed;
		}
	}
	return count;
}
