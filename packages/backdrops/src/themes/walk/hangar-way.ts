import { isHall, mastSide, type HangarRoad } from "../../parts/hangar/kinds";
import { meltSide, meltsOf } from "../../parts/hangar/smelter";
import { BLOCK } from "../../parts/megacity/kinds";
import { cityWay, type Way } from "./way";

/** Metres before what is molten in the scrapyard from where one looks at it, and to where. */
const [FROM_AFAR, NEARLY_BY] = [36, 4];
/**
 * The way through the hangar: one looks at the machines on either side, high up between them and more so at
 * their feet; in the scrapyard at the heaps that are lit, at the furnace as one comes up to it and at the moulds behind it; along the guns out of the windows; in the command room at the great one ahead; else straight on.
 */
export function hangarWay(road: HangarRoad): Way {
	const usual = cityWay(road);
	const districtAt = (s: number) => road.at(s).district;
	/** Where the scrapyard begins that one is in. */
	const yardAt = (s: number) => {
		const here = road.stretches(s, s + 1)[0];
		return here?.district === "scrap" ? here.from : undefined;
	};
	return {
		...usual,
		keepAt: () => 0,
		aimAt: () => 0,
		liftAt(s) {
			const district = districtAt(s);
			if (district === "floor") return 0.17;
			if (district === "command") return 0.07;
			return district === "gantry" || district === "scrap" ? 0.05 : 0;
		},
		turn: 0.55,
		opennessAt(s, _, angle) {
			const { district, heading, open } = road.at(s);
			const off = Math.sin(angle - heading);
			if (isHall(district)) return Math.abs(off) > 0.3 ? 0.8 : 0.2;
			if (district === "scrap") {
				const from = yardAt(s) ?? s;
				const lit = mastSide(
					meltSide(road.seed, from),
					Math.floor((s - from) / BLOCK),
				);
				return off * lit > 0.3 ? 0.75 : Math.abs(off) > 0.3 ? 0.6 : 0.25;
			}
			if (district === "guns") return off * open > 0.3 ? 0.9 : 0.1;
			if (district === "command") return Math.abs(off) > 0.3 ? 0.35 : 0.6;
			return 0;
		},
		sightAt(s) {
			const from = yardAt(s);
			if (from === undefined) return;
			const on = s - from;
			const next = meltsOf(road.seed, from).find(
				({ along }) => on < along - NEARLY_BY,
			);
			if (!next || on < next.along - FROM_AFAR) return;
			const { x, y, z, heading } = road.at(from + next.along);
			return [
				x - Math.sin(heading) * next.u,
				y + next.h + 0.9,
				z + Math.cos(heading) * next.u,
			];
		},
		moodAt(s) {
			const district = districtAt(s);
			if (isHall(district)) return 0.55 + 0.45 * usual.moodAt(s);
			if (district === "scrap") return 0.4 + 0.4 * usual.moodAt(s);
			if (district === "guns") return 0.35 + 0.5 * usual.moodAt(s);
			return district === "command" ? 0.4 * usual.moodAt(s) : 0;
		},
	};
}
