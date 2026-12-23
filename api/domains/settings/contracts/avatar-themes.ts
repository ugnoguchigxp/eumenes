import { z } from "zod";

/**
 * What can move behind the avatar: nothing, ribbons of light that follow the agent's feeling and
 * tone of voice, or one full scene (space, train window, snow globe, the submarine's window, an
 * endless walk along a road, the AI lab, or an endless flight over clouds, ocean, desert or ice).
 */
export const avatarThemes = [
	"none",
	"ribbons",
	"space",
	"train",
	"snow-globe",
	"submarine",
	"walk",
	"ai-lab",
	"flight",
] as const;

/**
 * How the avatar and what moves behind it are both drawn: as they are, as lines, out of falling
 * signs, or as fire.
 */
export const avatarVisions = [
	"none",
	"wireframe",
	"code",
	"flame",
	"pixel",
	"voxel",
] as const;

/** What the maid wears: her dress, or one of the outfits that come in their own file. */
export const avatarOutfits = ["maid", "knit", "duffle"] as const;

/** Hours shared by the scenery controls. */
const sceneryTimes = [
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
export const submarineTimes = sceneryTimes;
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

/** The weathers available outside; auto changes by itself, as the season has it. */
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

const time = z.enum(sceneryTimes).default("auto");
const season = z
	.enum(["auto", "spring", "summer", "autumn", "winter"])
	.default("auto");
const weather = z.enum(sceneryWeathers).default("fine");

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
	walkTime: time,
	walkSeason: season,
	walkWeather: weather,
	/** How the walk goes: on foot, jogging, or on a road bike. */
	walkPace: z.enum(["walk", "jog", "bike"]).default("walk"),
	/** The country walked through: any as it comes, or one kind all the way; or a town. */
	walkLand: z
		.enum([
			"auto",
			"coast",
			"hills",
			"forest",
			"plain",
			"mountain",
			"cyberpunk",
			"steampunk",
			"spacestation",
		])
		.default("auto"),
};

/** The flight's own choice: the time of day and the country flown over (no weather or season). */
export const flightSettingsShape = {
	flightTime: time,
	/** Any country in turn, or one all the way. */
	flightLand: z
		.enum(["auto", "clouds", "ocean", "desert", "glacier"])
		.default("auto"),
};

/** The train window's own choice in the general settings, kept while another theme is chosen. */
export const trainSettingsShape = {
	/** The train window's time of day: the device's clock, or one kept while the train runs on. */
	trainTime: time,
	trainSeason: season,
	trainWeather: weather,
	/** The train window's landscape: any in turn, or one kind all the way. */
	trainLandscape: z.enum(trainLandscapes).default("auto"),
};

/** The outfit and the vision, whichever theme is chosen, and every theme's own choices in the general settings. */
export const themeSettingsShape = {
	avatarOutfit: z.enum(avatarOutfits).default("maid"),
	avatarVision: z.enum(avatarVisions).default("none"),
	...trainSettingsShape,
	...submarineSettingsShape,
	...walkSettingsShape,
	...flightSettingsShape,
	aiLabTime: time,
	aiLabSeason: season,
	aiLabWeather: weather,
};
