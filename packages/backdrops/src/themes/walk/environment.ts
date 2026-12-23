import {
	scenerySeasons,
	sceneryTimes,
	sceneryWeathers,
	type SceneryChoice,
} from "../../parts/climate/choice";
import type { WalkLand } from "./world";

export { walkLands, type WalkLand } from "./world";

/**
 * What the walker chose for the walk: the time of day, the season and the weather, as for the
 * train window (and lit the same way), how they go (on foot, jogging or on a road bike) and the
 * country walked through (any as it comes, or one kind all the way).
 * `auto` follows the device's clock and date. Saved with the other general settings, apart from
 * the train window's.
 */
export const walkTimes = sceneryTimes;
export const walkSeasons = scenerySeasons;
export const walkWeathers = sceneryWeathers;
export const walkPaces = ["walk", "jog", "bike"] as const;
export type WalkPace = (typeof walkPaces)[number];
export type WalkChoice = SceneryChoice & { pace: WalkPace; land: WalkLand };
/** The device's time and season, fine weather, on foot, through any country. */
export const defaultWalkChoice: WalkChoice = {
	time: "auto",
	season: "auto",
	weather: "fine",
	pace: "walk",
	land: "auto",
};
