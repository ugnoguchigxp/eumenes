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
export type TrainTime = (typeof trainTimes)[number];
export type TrainSeason = (typeof trainSeasons)[number];
export type TrainWeather = (typeof trainWeathers)[number];
export type TrainChoice = {
	time: TrainTime;
	season: TrainSeason;
	weather: TrainWeather;
};
/** The device's time and season, and fine weather. */
export const defaultTrainChoice: TrainChoice = {
	time: "auto",
	season: "auto",
	weather: "fine",
};
