/**
 * What the passenger chose for the window: the time of day, the season and the weather. `auto`
 * follows the device's clock and date; for the weather, it changes by itself as the season has it. Saved with the other general settings.
 */
export const trainTimes = [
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
export const trainSeasons = [
	"auto",
	"spring",
	"summer",
	"autumn",
	"winter",
] as const;
export const trainWeathers = [
	"auto",
	"clear",
	"fine",
	"cloudy",
	"drizzle",
	"rain",
	"fog",
	"snow",
] as const;
export const trainLandscapes = [
	"auto",
	"city",
	"suburb",
	"mountains",
	"fields",
	"sea",
] as const;
export type TrainTime = (typeof trainTimes)[number];
export type TrainSeason = (typeof trainSeasons)[number];
export type TrainWeather = (typeof trainWeathers)[number];
export type TrainLandscape = (typeof trainLandscapes)[number];
/** Time, season and weather shared by the train window, walk and lab. */
export type SceneryChoice = {
	time: TrainTime;
	season: TrainSeason;
	weather: TrainWeather;
};
export type TrainChoice = SceneryChoice & {
	landscape: TrainLandscape;
};
/** The device's time and season, fine weather. */
export const defaultSceneryChoice: SceneryChoice = {
	time: "auto",
	season: "auto",
	weather: "fine",
};
export const defaultTrainChoice: TrainChoice = {
	...defaultSceneryChoice,
	landscape: "auto",
};
