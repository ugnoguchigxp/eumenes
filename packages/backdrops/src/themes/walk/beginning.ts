import type { Road } from "../../parts/megacity/kinds";
import { randomOf } from "../../parts/megacity/writer";
import type { ViewName } from "./nature/kinds";
import type { Route } from "./nature/route";

/** Once round the ring in space, and past several rounds of a town's districts and of a country's lands. */
const SPREAD = 5000;
/** Metres before an area begins that one sets out who walks to it: its first houses are in sight, or its gate. */
export const SHORT_OF = 15;

/**
 * Metres along its road where a walk through the land of number `seed` begins: anywhere, so that no two
 * walks set out from the same place. (At 0 a town always begins with the first of its districts.)
 */
export const beginningOf = (seed: number) =>
	Math.floor(randomOf(seed, 401)() * SPREAD);

/** Where one sets out on a road that keeps to an area past `past`: a little before `first`, the district it begins with. */
export function beforeDistrict<D extends string>(
	road: Pick<Road<D>, "at" | "stretches">,
	first: D,
	past: number,
) {
	const STEP = 500;
	for (let from = past; ; from += STEP)
		for (const seg of road.stretches(from, from + STEP))
			if (
				seg.from > past &&
				seg.district === first &&
				road.at(seg.from - 1).district !== first
			)
				return seg.from - SHORT_OF;
}
/** The same in nature: at the end of the scene, shut in, in which the far view goes over into `view`. */
export function beforeView(route: Route, view: ViewName, past: number) {
	let here = route.visitAt(past);
	for (;;) {
		const next = route.visitAt(here.to + 1);
		if (here.from > past && here.joint && next.view === view)
			return here.to - SHORT_OF;
		here = next;
	}
}
