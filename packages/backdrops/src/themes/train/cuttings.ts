import type { Foot } from "../../parts/crags/shape";
import { CUT, type Land } from "./land";
import type { LineEvent } from "./route";

/**
 * The faces of rock before and behind a tunnel, where the hill's foot was cut away to make room for the line: the
 * land drops there between these two (metres back from the line, see `height` in ./land.ts), and the rock stands
 * before the drop (./outcrops.ts).
 */
/** How far a face runs out from a tunnel's mouth, and in behind the end of its lining. */
const RUN = 92;
const INTO = 4;
/** Metres along from one foot to the next. */
const EVERY = 4;

/** The feet of the face at one end of a tunnel, x counted from the mouth; none where the hill is too low there. */
export function faceAt(land: Land, event: LineEvent, end: "start" | "end") {
	const mouth = event[end];
	const out = end === "start" ? -1 : 1;
	const feet: Foot[] = [];
	for (let k = -INTO; k <= RUN; k += EVERY) {
		const x = mouth + out * k;
		const column = land.column(x);
		const low = land.height(x, -CUT.near, column);
		const high = land.height(x, -CUT.far - 0.6, column);
		if (high - low < 1.2) break;
		feet.push({
			x: x - mouth,
			z: -CUT.near + 0.5,
			low: low - 1.2,
			high: high + 0.25,
			// Upright below, and leaning in under the wood's edge.
			back: [0, 0.3, 0.7, 1.3, 2.3, CUT.far - CUT.near + 0.9].map(
				(back) => [0, -back] as const,
			),
			rough: Math.min(1, (high - low) / 7),
		});
	}
	// (Always from left to right as the window sees it.)
	return feet.length > 2 ? (out < 0 ? feet.reverse() : feet) : [];
}
