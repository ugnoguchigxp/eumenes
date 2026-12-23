import type { RingRoad } from "../../parts/ringtown/kinds";
import { cityWay, type Way } from "./way";

/** The way through the ring: as through a town, but one looks out where there is a view. */
export function ringWay(road: RingRoad): Way {
	const usual = cityWay(road);
	return {
		...usual,
		turn: 0.5,
		opennessAt(s, eye, angle) {
			const { district, open } = road.at(s);
			if (district === "view" || district === "water")
				return Math.sin(angle) * open > 0.3 ? 0.9 : 0.1;
			// (On both sides there is something to look into.)
			if (district === "aquaria" || district === "waterwall")
				return Math.abs(Math.sin(angle)) > 0.3 ? 0.7 : 0.2;
			return usual.opennessAt(s, eye, angle);
		},
		moodAt: (s) => (road.at(s).district === "view" ? 1 : usual.moodAt(s)),
	};
}
