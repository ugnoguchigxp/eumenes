import { AREA, SHAFT, type RingRoad } from "../../parts/ringtown/kinds";
import { cityWay, type Way } from "./way";

/** Metres before the lift's shaft from which one begins to look up into it. */
const FROM = 34;

/** The way through the ring: as through a town, but one looks up the shafts, and out where there is a view. */
export function ringWay(road: RingRoad): Way {
	const usual = cityWay(road);
	return {
		...usual,
		liftAt(s) {
			const { district } = road.at(s);
			if (district === "view") return 0.2;
			if (district !== "lift") return usual.liftAt(s);
			const left = AREA / 2 + SHAFT - 5 - (s % AREA);
			if (left < 0 || left > FROM) return usual.liftAt(s);
			// More the nearer it is; past its middle the eyes come down again.
			return usual.liftAt(s) + 0.42 * Math.min(1, (FROM - left) / 16);
		},
		turn: 0.5,
		opennessAt(s, eye, angle) {
			const { district, open } = road.at(s);
			if (district === "view" || district === "water")
				return Math.sin(angle) * open > 0.3 ? 0.9 : 0.1;
			return usual.opennessAt(s, eye, angle);
		},
		moodAt: (s) => (road.at(s).district === "view" ? 1 : usual.moodAt(s)),
	};
}
