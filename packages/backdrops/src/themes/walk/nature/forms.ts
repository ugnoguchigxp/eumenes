import { smooth } from "../../../parts/vector";
import type { FormName } from "./kinds";
import type { Route, Visit } from "./route";
import { rolling } from "./soil";

/** Hills that rise by `slope` from `d` = 0 on, and level out `high` metres up. */
export const hill = (d: number, slope: number, high: number) =>
	d <= 0 ? 0 : high * (1 - Math.exp((-d * slope) / high));

type Side = readonly [slope: number, high: number];
/** How steeply the land begins to rise on the upper side of the way and on the lower one, and by how much in all; below 0 it falls. */
const forms: Record<FormName, { upper: Side; lower: Side; knoll?: true }> = {
	/** Down between two hills. */
	hollow: { upper: [0.52, 36], lower: [0.4, 24] },
	/** The same narrower on the upper side, for a brook to come down. */
	glen: { upper: [0.6, 46], lower: [0.2, 12] },
	/** Round a pond. */
	basin: { upper: [0.44, 32], lower: [0.36, 26] },
	/** Along the side of one. */
	hillside: { upper: [0.5, 42], lower: [-0.44, 26] },
	/** Over the top: it falls away on both sides. */
	crest: { upper: [-0.32, 17], lower: [-0.46, 28] },
	/** By the foot of a round hill that stands alone. */
	knoll: { upper: [0.04, 2], lower: [-0.24, 12], knoll: true },
	/** As the scene itself (./lies.ts) and the far view have it. */
	own: { upper: [0, 1], lower: [0, 1] },
};
/** The round hill: metres from the way to its middle, how wide and how high it is. */
const KNOLL = { off: 47, wide: 42, high: 25 } as const;

/** Metres before and after the end of a scene over which one form goes over into the next. */
const OVER = 27;
/** Metres off the way over which it goes over into the far view alone. */
const GONE = [150, 420] as const;

/** Metres off the way that the form begins: beyond what the scene has there. */
function beginsAt({ scene, unique }: Visit, low: boolean) {
	if (scene === "pond") return low ? 42 : 9;
	if (unique === "stoneRing") return 24;
	return scene === "stream" || scene === "woods" ? 11 : 5;
}

/** The forms that share a place along the way: how much of each there is, and how far it is to the middle of its scene. */
export type Forms = readonly { visit: Visit; share: number; l: number }[];

export function formsAt(route: Route, s: number): Forms {
	const begun = ({ from }: Visit) =>
		from > 0 ? smooth(from - OVER, from + OVER, s) : 1;
	return route
		.between(Math.max(0, s - OVER), s + OVER)
		.map((visit) => ({
			visit,
			share: begun(visit) - begun(route.visitAt(visit.to + 1)),
			l: s - (visit.from + visit.to) / 2,
		}))
		.filter(({ visit, share }) => share > 0 && visit.form !== "own");
}

/** How much higher the land lies for its forms at `d` metres off the way, right of it; on the lower side only as far as it is `dry`. */
export function formed(
	list: Forms,
	d: number,
	dry: number,
	x: number,
	z: number,
	seed: number,
) {
	const off = Math.abs(d);
	if (!list.length || off > GONE[1]) return 0;
	let high = 0;
	for (const { visit, share, l } of list) {
		const { upper, lower, knoll } = forms[visit.form];
		const low = d * visit.side > 0;
		const [slope, most] = low ? lower : upper;
		const out = off - beginsAt(visit, low);
		high +=
			share *
			(low ? dry : 1) *
			Math.sign(slope) *
			hill(out, Math.abs(slope), most);
		if (knoll && !low) {
			const from = Math.hypot(l, off - KNOLL.off) / KNOLL.wide;
			high += share * KNOLL.high * (1 - smooth(0, 1, from));
		}
	}
	return (
		high * (1 + 0.4 * rolling(x, z, 58, seed + 15)) * (1 - smooth(...GONE, off))
	);
}
