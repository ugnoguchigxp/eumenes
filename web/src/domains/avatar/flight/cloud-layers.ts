import { SHAPE, type CloudLayer } from "../clouds/volume";
import type { FlightCountry } from "./environment";
import { clouds } from "./ground";

/** Each country's cloud (../clouds draws them all): none over the desert but high wisps. */
export const cloudLayers: Record<FlightCountry, CloudLayer | undefined> = {
	clouds: {
		base: clouds.base,
		top: clouds.top,
		towers: clouds.towers,
		// About three quarters cloud seen from straight above, broken all over along the lanes between
		// its cells (coverAt).
		cover: 0.52,
		// Thin enough to see some way into, but its billows' skins still stop the light, so they
		// are lit on their crowns and grey in the creases between them.
		density: 0.4,
		deck: 1,
		cirrus: 0.3,
		billow: SHAPE / 2,
		wear: 0.55,
	},
	ocean: {
		base: 700,
		top: 1500,
		towers: 500,
		cover: 0.26,
		density: 0.85,
		deck: 0,
		cirrus: 0.85,
		billow: SHAPE,
		wear: 0.3,
	},
	desert: undefined,
	glacier: {
		base: 2100,
		top: 2900,
		towers: 600,
		cover: 0.34,
		density: 0.8,
		deck: 0,
		cirrus: 0.4,
		billow: SHAPE,
		wear: 0.3,
	},
};

/** Over a country with no clouds of its own: thin, high wisps alone, drawn with the sky. */
export const wisps: CloudLayer = {
	base: 0,
	top: 1,
	towers: 0,
	cover: 0,
	density: 0,
	deck: 0,
	cirrus: 0.55,
	billow: SHAPE,
	wear: 0,
};
