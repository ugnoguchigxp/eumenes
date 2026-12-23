export type Rgb = [number, number, number];
export type Vec3 = [number, number, number];

/**
 * The air a sky is worked out for: all that makes one place's sky unlike another's. How a clear
 * sky is blue, a dusty one pale and a low sun red then follows by itself (./model.ts).
 */
export type Air = {
	/** How much the haze (dust, salt, drops) scatters at sea level, per metre, and the metres over which it thins to a third. */
	mie: number;
	mieHeight: number;
	/** How much of the light it takes, per metre: dust takes more of the blue. */
	mieAbsorb: Rgb;
	/** How far it throws the light on ahead: 0 all round, towards 1 straight on. */
	g: number;
	/** The ozone high up, as a share of the usual: it takes the orange out of a twilight sky. */
	ozone: number;
	/** The land's own colour, whose light the air throws back down. */
	ground: Rgb;
	/** The eye's height in metres. */
	eye: number;
};

/** The air over the towns, the fields and the woods: Hillaire's (2020), with twice the haze, as over a damp land. */
export const plainAir: Air = {
	mie: 8e-6,
	mieHeight: 1200,
	mieAbsorb: [4.44e-7, 4.44e-7, 4.44e-7],
	g: 0.8,
	ozone: 1,
	ground: [0.3, 0.3, 0.3],
	eye: 100,
};
