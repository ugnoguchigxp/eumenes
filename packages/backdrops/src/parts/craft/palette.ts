import { tone, type Rgb } from "../colour";
import type { Dice } from "./dice";

/**
 * What a part is made of. Each finish is one material of the craft, and every part of the same
 * finish is merged into one mesh: a craft is a handful of draw calls however many parts it has.
 */
export type Finish =
	| "hull"
	| "plate"
	| "dark"
	| "accent"
	| "glass"
	| "glow"
	| "solar"
	| "sail"
	| "white"
	| "mirror"
	| "green"
	| "cargoA"
	| "cargoB"
	| "cargoC";

export type Palette = Record<Finish, MaterialLook>;
export type MaterialLook = {
	colour: Rgb;
	metal: number;
	rough: number;
	/** Light of its own, each channel at most 0.65; with a picture, only where the picture is lit. */
	shine?: Rgb;
	/** How much brighter that light is than the screen can show. */
	glare?: number;
	picture?: "plates" | "windows" | "cells" | "land";
};

/**
 * A pale or grey finish, barely tinted. Grey is mixed into strong colours to calm them; a white or
 * grey hull is calm already, and the same mixing would only turn it dull.
 */
function grey(hue: number, tint: number, light: number): Rgb {
	const [r, g, b] = tone(hue, 1, 0.5).map((channel) => (channel - 0.2) / 0.6);
	return [r!, g!, b!].map((channel) =>
		Math.min(1, light * (1 - tint + tint * channel * 2)),
	) as unknown as Rgb;
}

const brightest = 0.65;
function dimmed([r, g, b]: Rgb, amount = 1): Rgb {
	const most = Math.max(r, g, b) * amount;
	const scale = most > brightest ? brightest / most : 1;
	return [r * amount * scale, g * amount * scale, b * amount * scale];
}

/** Calm colours for one craft: a pale hull, a darker plating, one accent and the lights. */
export function palette(roll: Dice): Palette {
	const hue = roll.between(0, 360);
	// Most hulls are white or pale grey; some are cream or tinted, a few gunmetal or dark.
	const pale = roll.pick([0.9, 0.88, 0.84, 0.8, 0.74, 0.6, 0.46]);
	const tint = roll.chance(0.25)
		? roll.between(0.1, 0.2)
		: roll.between(0.02, 0.08);
	const accentHue = roll.between(0, 360);
	// The accent: strong and darker, or soft and paler.
	const [accentStrength, accentLight] = roll.chance(0.5)
		? [roll.between(0.5, 0.7), roll.between(0.38, 0.48)]
		: [roll.between(0.3, 0.5), roll.between(0.5, 0.62)];
	const sail = roll.pick([
		[42, 0.7, 0.55],
		[34, 0.75, 0.5],
		[24, 0.65, 0.5],
		[48, 0.35, 0.7],
		[200, 0.12, 0.75],
	] as const);
	const warm = roll.chance(0.6);
	const engine = roll.pick([195, 205, 215, 28]);
	const cargo = roll.between(0, 360);
	return {
		hull: {
			colour: grey(hue, tint, pale),
			metal: 0.2,
			rough: 0.68,
			picture: "plates",
		},
		plate: {
			colour: grey(
				hue + 20,
				tint + 0.02,
				pale > 0.55 ? pale - 0.22 : pale + 0.2,
			),
			metal: 0.3,
			rough: 0.6,
			picture: "plates",
		},
		dark: {
			colour: grey(hue, 0.05, roll.between(0.2, 0.3)),
			metal: 0.4,
			rough: 0.5,
		},
		accent: {
			colour: tone(accentHue, accentStrength, accentLight),
			metal: 0.3,
			rough: 0.5,
			picture: "plates",
		},
		glass: {
			colour: tone(220, 0.15, 0.1),
			metal: 0.2,
			rough: 0.35,
			shine: dimmed(
				warm ? tone(roll.between(34, 46), 0.7, 0.62) : tone(195, 0.4, 0.7),
			),
			glare: 2.5,
			picture: "windows",
		},
		glow: {
			colour: tone(engine, 0.4, 0.3),
			metal: 0,
			rough: 0.8,
			shine: dimmed(tone(engine, 0.8, 0.75)),
			glare: 2.5,
		},
		// The collectors of a swarm: gold, copper or bronze foil, or bright mirror. They shine on
		// the side that faces their star; the back only glows dully with the heat.
		sail: {
			colour: tone(sail[0], sail[1], sail[2]),
			metal: 0.35,
			rough: 0.42,
			shine: dimmed(tone(sail[0], sail[1], sail[2]), 0.16),
			picture: "cells",
		},
		solar: {
			colour: tone(roll.between(215, 235), 0.45, 0.2),
			metal: 0.4,
			rough: 0.36,
			picture: "cells",
		},
		white: {
			colour: grey(hue, 0.03, 0.9),
			metal: 0.1,
			rough: 0.7,
		},
		// A colony's mirrors: they show the dark sky more than the star.
		mirror: {
			colour: grey(215, 0.08, 0.6),
			metal: 0.5,
			rough: 0.36,
			picture: "cells",
		},
		green: {
			colour: tone(110, 0.3, 0.42),
			metal: 0.1,
			rough: 0.35,
			shine: dimmed(tone(105, 0.35, 0.5), 0.55),
			picture: "land",
		},
		cargoA: {
			colour: tone(cargo, 0.45, 0.45),
			metal: 0.3,
			rough: 0.6,
			picture: "plates",
		},
		cargoB: {
			colour: tone(cargo + 40, 0.35, 0.55),
			metal: 0.3,
			rough: 0.6,
			picture: "plates",
		},
		cargoC: {
			colour: tone(cargo + 180, 0.25, 0.5),
			metal: 0.3,
			rough: 0.6,
			picture: "plates",
		},
	};
}
