import { z } from "zod";

/**
 * What can move behind the avatar: nothing, ribbons of light that follow the agent's feeling and
 * tone of voice, or one full scene (space, train window, snow globe, the submarine's window, or an
 * endless walk along a road).
 */
export const avatarThemes = [
	"none",
	"ribbons",
	"space",
	"train",
	"snow-globe",
	"submarine",
	"walk",
] as const;

/** The submarine's window: the hours its light and sky can be held at (as the train's). */
export const submarineTimes = [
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
/** Where every dive goes: one sight on the floor, or `auto` for each in turn. */
export const submarineSights = [
	"auto",
	"city",
	"ancient",
	"abyss",
	"galleon",
	"warship",
	"alien",
	"volcano",
	"reef",
] as const;
/** How far one sees through the water. */
export const submarineWaters = ["clear", "normal", "murky"] as const;

/** The submarine window's own choice in the general settings, kept while another theme is chosen. */
export const submarineSettingsShape = {
	/** The window's time of day: the device's clock, or one held. */
	submarineTime: z.enum(submarineTimes).default("auto"),
	/** Where the dives go, from the dive after the choice. */
	submarineSight: z.enum(submarineSights).default("auto"),
	/** How clear the water is. */
	submarineWater: z.enum(submarineWaters).default("normal"),
};

/** The weathers the train window and the walk can show; auto changes by itself, as the season has it. */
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

/** The landscape the train window passes through: any in turn, or one kind all the way. */
export const trainLandscapes = [
	"auto",
	"city",
	"suburb",
	"mountains",
	"fields",
	"sea",
] as const;

/** The walk's own choice in the general settings (the train window's choices, kept apart from them). */
export const walkSettingsShape = {
	/** The walk's time of day: the device's clock, or one held while the walk goes on. */
	walkTime: z
		.enum([
			"auto",
			"dawn",
			"morning",
			"day",
			"evening",
			"sunset",
			"dusk",
			"night",
			"midnight",
		])
		.default("auto"),
	/** The walk's season: the device's date, or one chosen. */
	walkSeason: z
		.enum(["auto", "spring", "summer", "autumn", "winter"])
		.default("auto"),
	/** The walk's weather, made up on the spot (auto: changing by itself); no weather service. */
	walkWeather: z.enum(sceneryWeathers).default("fine"),
	/** How the walk goes: on foot, jogging, or on a road bike. */
	walkPace: z.enum(["walk", "jog", "bike"]).default("walk"),
	/** The country walked through: any as it comes, or one kind all the way. */
	walkLand: z
		.enum(["auto", "coast", "hills", "forest", "plain", "mountain"])
		.default("auto"),
};

/** The train window's own choice in the general settings, kept while another theme is chosen. */
export const trainSettingsShape = {
	/** The train window's time of day: the device's clock, or one kept while the train runs on. */
	trainTime: z
		.enum([
			"auto",
			"dawn",
			"morning",
			"day",
			"evening",
			"sunset",
			"dusk",
			"night",
			"midnight",
		])
		.default("auto"),
	/** The train window's season: the device's date, or one chosen. */
	trainSeason: z
		.enum(["auto", "spring", "summer", "autumn", "winter"])
		.default("auto"),
	/** The train window's weather, made up on the spot (auto: changing by itself). */
	trainWeather: z.enum(sceneryWeathers).default("fine"),
	/** The train window's landscape: any in turn, or one kind all the way. */
	trainLandscape: z.enum(trainLandscapes).default("auto"),
};

/** Every theme's own choices in the general settings. */
export const themeSettingsShape = {
	...trainSettingsShape,
	...submarineSettingsShape,
	...walkSettingsShape,
};
