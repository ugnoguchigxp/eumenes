import {
	scenerySeasons,
	sceneryTimes,
	sceneryWeathers,
	type SceneryChoice,
} from "../../parts/climate/choice";

/**
 * What the walker chose for the walk: the time of day, the season and the weather, as for the
 * train window (and lit the same way), how they go (on foot, jogging or on a road bike) and
 * where: a path through nature, or a town.
 * `auto` follows the device's clock and date. Saved with the other general settings, apart from
 * the train window's.
 */
export const walkTimes = sceneryTimes;
export const walkSeasons = scenerySeasons;
export const walkWeathers = sceneryWeathers;
export const walkPaces = ["walk", "jog", "bike"] as const;
export type WalkPace = (typeof walkPaces)[number];
/** Where one walks: the natural land (./nature/), or one of the towns. */
export const walkLands = [
	"nature",
	"cyberpunk",
	"steampunk",
	"spacestation",
	"hangar",
] as const;
export type WalkLand = (typeof walkLands)[number];
export type WalkChoice = SceneryChoice & { pace: WalkPace; land: WalkLand };
/** The device's time and season, fine weather, on foot, through nature. */
export const defaultWalkChoice: WalkChoice = {
	time: "auto",
	season: "auto",
	weather: "fine",
	pace: "walk",
	land: "nature",
};
