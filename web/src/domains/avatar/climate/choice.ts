/**
 * What is chosen for a land scene: the time of day, the season and the weather. `auto` follows the
 * device's clock and date; for the weather, it changes by itself as the season has it. Saved with
 * the other general settings, each theme's apart from the others'.
 */
export const sceneryTimes = [
	"auto",
	"dawn",
	"morning",
	"day",
	"evening",
	"sunset",
	"dusk",
	"night",
	"midnight",
] as const;
export const scenerySeasons = [
	"auto",
	"spring",
	"summer",
	"autumn",
	"winter",
] as const;
export const sceneryWeathers = [
	"auto",
	"clear",
	"fine",
	"cloudy",
	"drizzle",
	"rain",
	"fog",
	"snow",
] as const;
export type SceneryTime = (typeof sceneryTimes)[number];
export type ScenerySeason = (typeof scenerySeasons)[number];
export type SceneryWeather = (typeof sceneryWeathers)[number];
/** Time, season and weather, as every land scene has them. */
export type SceneryChoice = {
	time: SceneryTime;
	season: ScenerySeason;
	weather: SceneryWeather;
};
/** The device's time and season, fine weather. */
export const defaultSceneryChoice: SceneryChoice = {
	time: "auto",
	season: "auto",
	weather: "fine",
};
