import { sceneryTimes, type SceneryTime } from "../../parts/climate/choice";

/**
 * What the flight flies over: any in turn, or one kind all the way. A sea of clouds with a peak
 * breaking through now and then, the open ocean with a few islands, desert dunes, an ice field, or
 * a land of volcanoes.
 */
export const flightLands = [
	"auto",
	"clouds",
	"ocean",
	"desert",
	"glacier",
	"volcano",
] as const;
export type FlightLand = (typeof flightLands)[number];
/** The kinds of country the flight crosses (every land but `auto`). */
export type FlightCountry = Exclude<FlightLand, "auto">;
export const flightCountries: readonly FlightCountry[] = [
	"clouds",
	"ocean",
	"desert",
	"glacier",
	"volcano",
];

/**
 * The flight's own choice: the time of day (the device's clock with `auto`) and the country flown
 * over. There is no weather or season: the sky is always clear. Saved with the other general
 * settings, apart from the other scenes'.
 */
export const flightTimes = sceneryTimes;
export type FlightChoice = { time: SceneryTime; land: FlightLand };
/** The device's time, over any country. */
export const defaultFlightChoice: FlightChoice = { time: "auto", land: "auto" };
