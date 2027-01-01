import { z } from "zod";

/**
 * What can move behind the avatar: nothing, ribbons of light that follow the agent's feeling and
 * tone of voice, or one full scene (space, train window, the submarine's window, an endless
 * walk along a road, or an endless flight over clouds, ocean, islands, desert, ice or volcanoes).
 */
export const avatarThemes = [
	"none",
	"ribbons",
	"space",
	"train",
	"submarine",
	"walk",
	"flight",
] as const;

/**
 * The looks that both the avatar and what moves behind it can be drawn in, in the order they are
 * offered: a film's cel, ink and tone, projected light, lines, falling signs, dots, cubes, rust, metal, and the
 * elements: fire, water, earth, wind, darkness, light.
 */
const sharedShaders = [
	"anime",
	"manga",
	"hologram",
	"wireframe",
	"code",
	"pixel",
	"voxel",
	"rust",
	"metal",
	"flame",
	"water",
	"earth",
	"wind",
	"thunder",
	"dark",
	"light",
] as const;

/** How what moves behind the avatar is drawn: `none` is as it is. The avatar has a choice of its own. */
export const avatarVisions = ["none", ...sharedShaders] as const;

/** How the avatar is drawn, whatever is behind it: `standard` is as it is; the last two only a model can have. */
export const avatarShaders = [
	"standard",
	...sharedShaders,
	"plush",
	"clay",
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
	"industry",
] as const;

/** The walk's own choice in the general settings (the train window's choices, kept apart from them). */
export const walkSettingsShape = {
	/** The walk's time of day: the device's clock, or one held while the walk goes on. */
	walkTime: time,
	walkSeason: season,
	walkWeather: weather,
	/** How the walk goes: on foot, jogging, or on a road bike. */
	walkPace: z.enum(["walk", "jog", "bike"]).default("walk"),
	/** Where the walk goes: through nature, a town, a temple's gardens, or a house as one as small as a thumb. */
	walkLand: z
		.enum([
			"nature",
			"cyberpunk",
			"steampunk",
			"edo",
			"spacestation",
			"hangar",
			"garden",
			"tiny",
		])
		.default("nature"),
	/** The area kept to in each of these places, or all of them by turns; kept while the walk goes elsewhere. */
	walkNatureArea: z
		.enum(["auto", "seaside", "valley", "highland", "mountain"])
		.default("auto"),
	walkCyberpunkArea: z
		.enum([
			"auto",
			"neon",
			"avenue",
			"backstreet",
			"market",
			"quay",
			"arcade",
			"station",
		])
		.default("auto"),
	walkEdoArea: z.enum(["auto", "omote", "wells"]).default("auto"),
	walkSteampunkArea: z
		.enum(["auto", "galerie", "portes", "ruelle", "place", "quai"])
		.default("auto"),
	walkSpacestationArea: z
		.enum([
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
		])
		.default("auto"),
	walkHangarArea: z
		.enum(["auto", "gantry", "floor", "guns", "command", "scrap"])
		.default("auto"),
	walkGardenArea: z
		.enum(["auto", "gate", "court", "pond", "pagoda", "bamboo", "cedars"])
		.default("auto"),
	walkTinyArea: z
		.enum([
			"auto",
			"bedroom",
			"kids",
			"study",
			"living",
			"kitchen",
			"entry",
			"garden",
		])
		.default("auto"),
};

/** The flight's own choice: the time of day and the country flown over (no weather or season). */
export const flightSettingsShape = {
	flightTime: time,
	/** Any country in turn, or one all the way. */
	flightLand: z
		.enum([
			"auto",
			"clouds",
			"ocean",
			"archipelago",
			"desert",
			"glacier",
			"volcano",
		])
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

/** The outfit and the two shaders, whichever theme is chosen, and every theme's own choices in the general settings. */
export const themeSettingsShape = {
	avatarOutfit: z.enum(avatarOutfits).default("maid"),
	avatarShader: z.enum(avatarShaders).default("standard"),
	avatarVision: z.enum(avatarVisions).default("none"),
	...trainSettingsShape,
	...submarineSettingsShape,
	...walkSettingsShape,
	...flightSettingsShape,
};
