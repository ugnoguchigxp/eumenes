import {
	scenerySeasons,
	sceneryTimes,
	sceneryWeathers,
	type SceneryChoice,
} from "../../parts/climate/choice";

/**
 * What the walker chose for the walk: the time of day, the season and the weather, as for the
 * train window (and lit the same way), how they go (on foot, jogging or on a road bike),
 * where: a path through nature, or a town, and through which area of it.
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
/**
 * The areas of each place that one can keep to; `auto` goes through all of them by turns. What an area is made
 * of stands with what lays the way: ./nature/order.ts, ./areas.ts.
 */
export const walkAreas = {
	nature: ["auto", "seaside", "valley", "highland", "mountain"],
	cyberpunk: [
		"auto",
		"neon",
		"avenue",
		"backstreet",
		"market",
		"quay",
		"arcade",
		"station",
	],
	steampunk: ["auto", "galerie", "portes", "ruelle", "place", "quai"],
	spacestation: [
		"auto",
		"lift",
		"view",
		"homes",
		"shops",
		"works",
		"engine",
		"farm",
		"water",
		"aquaria",
		"woods",
		"waterwall",
		"clinic",
	],
	hangar: ["auto", "gantry", "floor", "guns", "command", "scrap"],
} as const satisfies Record<WalkLand, readonly ["auto", ...string[]]>;
export type WalkArea<L extends WalkLand = WalkLand> =
	(typeof walkAreas)[L][number];
/** The area chosen in each place, by the place's name: it is kept while one walks elsewhere. */
export type WalkAreas = { [L in WalkLand]: WalkArea<L> };
export type WalkChoice = SceneryChoice & {
	pace: WalkPace;
	land: WalkLand;
} & WalkAreas;
/** The device's time and season, fine weather, on foot, through all of nature. */
export const defaultWalkChoice: WalkChoice = {
	time: "auto",
	season: "auto",
	weather: "fine",
	pace: "walk",
	land: "nature",
	nature: "auto",
	cyberpunk: "auto",
	steampunk: "auto",
	spacestation: "auto",
	hangar: "auto",
};
