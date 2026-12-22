/**
 * What eats at a thing and what settles on it, one by one: rust is always there, the rest are left
 * out of the shader altogether unless they are asked for.
 */
export const corrosionFeatures = [
	"paintPeeling",
	"streaks",
	"corrosionHoles",
	"barnacles",
	"marineSurface",
	"waterline",
	"verdigris",
] as const;
export type CorrosionFeature = (typeof corrosionFeatures)[number];
export type CorrosionFeatures = Record<CorrosionFeature, boolean>;

/** A colour as a screen shows it, each part 0 to 1. */
type Rgb = readonly [number, number, number];
export type CorrosionValues = {
	/** How far all of it has got, 0 new to 1: rust first, then what runs from it, holes last. */
	weatheringAmount: number;
	/** How large all its patterns are, 1 for a thing measured in metres. */
	globalScale: number;
	rustAmount: number;
	rustScale: number;
	/** How sharply paint breaks off: 0 worn away softly, 1 in flakes with an edge. */
	peelContrast: number;
	streakIntensity: number;
	bumpStrength: number;
	/** How thin the plate may get before it is gone: 1 never, lower sooner. */
	holeThreshold: number;
	rustColorDeep: Rgb;
	rustColorBright: Rgb;
	/** From iron's rust, 0, to the green of copper and bronze, 1. */
	verdigrisAmount: number;
	barnacleAmount: number;
	/** Metres across a grown barnacle, and across a colony of them. */
	barnacleScale: number;
	barnacleClusterScale: number;
	/** How high they stand, 1 as high as they are in life. */
	barnacleHeight: number;
	algaeAmount: number;
	wetness: number;
	saltCrustAmount: number;
	/** Where the water stands, in the world's metres. */
	waterlineHeight: number;
};
export type CorrosionValue = keyof CorrosionValues;

export const corrosionDefaults: CorrosionValues = {
	weatheringAmount: 0.7,
	globalScale: 1,
	rustAmount: 0.7,
	rustScale: 1,
	peelContrast: 0.8,
	streakIntensity: 0.6,
	bumpStrength: 1,
	holeThreshold: 0.75,
	rustColorDeep: [0.22, 0.13, 0.1],
	rustColorBright: [0.51, 0.29, 0.17],
	verdigrisAmount: 1,
	barnacleAmount: 0.5,
	barnacleScale: 0.05,
	barnacleClusterScale: 0.7,
	barnacleHeight: 1,
	algaeAmount: 0.5,
	wetness: 0.6,
	saltCrustAmount: 0.3,
	waterlineHeight: 0,
};

/** The features asked for, all others off. */
export const corrosionWith = (
	...on: readonly CorrosionFeature[]
): CorrosionFeatures =>
	Object.fromEntries(
		corrosionFeatures.map((name) => [name, on.includes(name)]),
	) as CorrosionFeatures;

export type CorrosionPreset = {
	features: CorrosionFeatures;
	values: Partial<CorrosionValues>;
};
export const corrosionPresets = {
	Clean: {
		features: corrosionWith("paintPeeling"),
		values: { weatheringAmount: 0 },
	},
	"Dry Rust": {
		features: corrosionWith("streaks"),
		values: { weatheringAmount: 0.75, rustAmount: 0.75, streakIntensity: 0.8 },
	},
	"Peeling Industrial": {
		features: corrosionWith("paintPeeling", "streaks", "corrosionHoles"),
		values: {
			weatheringAmount: 0.95,
			rustAmount: 0.62,
			streakIntensity: 0.75,
			holeThreshold: 0.73,
		},
	},
	"Ship Hull (Waterline)": {
		features: corrosionWith(
			"paintPeeling",
			"streaks",
			"barnacles",
			"marineSurface",
			"waterline",
		),
		values: {
			weatheringAmount: 0.8,
			rustAmount: 0.5,
			streakIntensity: 0.95,
			barnacleAmount: 1,
			algaeAmount: 0.6,
			wetness: 0.8,
			saltCrustAmount: 0.4,
		},
	},
	"Sunken Relic": {
		features: corrosionWith(
			"paintPeeling",
			"corrosionHoles",
			"barnacles",
			"marineSurface",
		),
		values: {
			weatheringAmount: 1,
			rustAmount: 0.9,
			holeThreshold: 0.73,
			barnacleAmount: 0.75,
			algaeAmount: 0.45,
			wetness: 0.85,
			saltCrustAmount: 0,
		},
	},
} satisfies Record<string, CorrosionPreset>;
