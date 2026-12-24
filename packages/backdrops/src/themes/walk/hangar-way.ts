import { isHall, type HangarRoad } from "../../parts/hangar/kinds";
import { cityWay, type Way } from "./way";

/**
 * The way through the hangar: one looks at the machines on either side, high up between them and more so at
 * their feet, and at the heaps in the scrapyard; along the guns out of the windows; in the command room at the great one ahead; else straight on.
 */
export function hangarWay(road: HangarRoad): Way {
	const usual = cityWay(road);
	const districtAt = (s: number) => road.at(s).district;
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
			if (district === "scrap") return Math.abs(off) > 0.3 ? 0.75 : 0.25;
			if (district === "guns") return off * open > 0.3 ? 0.9 : 0.1;
			if (district === "command") return Math.abs(off) > 0.3 ? 0.35 : 0.6;
			return 0;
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
