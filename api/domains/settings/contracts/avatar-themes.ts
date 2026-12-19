import { z } from "zod";

/**
 * What can move behind the avatar: nothing, ribbons of light that follow the agent's feeling and
 * tone of voice, or one full scene (space, train window, snow globe or the submarine's window).
 */
export const avatarThemes = [
	"none",
	"ribbons",
	"space",
	"train",
	"snow-globe",
	"submarine",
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
