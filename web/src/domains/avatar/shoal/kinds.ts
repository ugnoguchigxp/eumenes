/** What fish they are: silver ones of the open water, dark ones of the deep, bright ones of a reef; middling deep-bodied ones; the rat-tails of the deep floor. */
export const shoalFish = [
	"sardine",
	"lantern",
	"reef",
	"bream",
	"rattail",
] as const;
export type ShoalFish = (typeof shoalFish)[number];

/** How long they are, metres. */
export const usualLength: Record<ShoalFish, number> = {
	sardine: 0.2,
	lantern: 0.12,
	reef: 0.17,
	bream: 0.34,
	rattail: 0.62,
};

/** A share of the body's length at places along it, from the snout (0) to the tail's end (1). */
export type Along = readonly (readonly [number, number])[];
export type Build = {
	/** How far the back stands over the axis and the belly under it, and half the width. */
	back: Along;
	belly: Along;
	wide: Along;
	/** The tail's height, how deep it is forked, and where it starts; none on a whip of a tail. */
	tail?: { span: number; fork: number; at: number };
	/** The fins along the back and the belly: from, to, and how high. */
	dorsal: readonly (readonly [number, number, number])[];
	anal: readonly (readonly [number, number, number])[];
	/** Long low fins that run on to the end: from, to, how high at each, on the back (1) or the belly (-1). */
	hems?: readonly (readonly [number, number, number, number, 1 | -1])[];
	/** Where along it its cross-sections are cut, if not as the others' are. */
	rings?: readonly number[];
};

/** A tuna's row of small fins before its tail. */
const finlets = [0.66, 0.71, 0.76, 0.81, 0.86].map(
	(at) => [at, at + 0.022, 0.018] as const,
);
/** The fish drawn with these bodies: those of the shoals, and the tuna that hunt them. */
export const finned = [...shoalFish, "tuna"] as const;
export type Finned = (typeof finned)[number];

/**
 * The outlines: a herring's slim body, a lanternfish's blunt head and thin tail, a reef fish's deep
 * one, a sea bream's tall oval and forked tail, a rat-tail's great head running out into a whip,
 * a tuna's spindle.
 */
export const builds: Record<Finned, Build> = {
	sardine: {
		back: [
			[0, 0.006],
			[0.05, 0.036],
			[0.14, 0.064],
			[0.36, 0.088],
			[0.6, 0.072],
			[0.8, 0.034],
			[0.88, 0.02],
			[0.93, 0.024],
		],
		belly: [
			[0, 0.008],
			[0.05, 0.038],
			[0.14, 0.072],
			[0.36, 0.104],
			[0.6, 0.08],
			[0.8, 0.034],
			[0.88, 0.02],
			[0.93, 0.024],
		],
		wide: [
			[0, 0.006],
			[0.05, 0.026],
			[0.16, 0.046],
			[0.36, 0.052],
			[0.6, 0.04],
			[0.8, 0.018],
			[0.93, 0.004],
		],
		tail: { span: 0.115, fork: 0.105, at: 0.87 },
		dorsal: [[0.4, 0.54, 0.075]],
		anal: [[0.68, 0.79, 0.03]],
	},
	lantern: {
		back: [
			[0, 0.03],
			[0.04, 0.07],
			[0.14, 0.095],
			[0.32, 0.1],
			[0.55, 0.07],
			[0.8, 0.034],
			[0.9, 0.03],
			[0.93, 0.03],
		],
		belly: [
			[0, 0.03],
			[0.04, 0.066],
			[0.14, 0.095],
			[0.32, 0.105],
			[0.55, 0.068],
			[0.8, 0.032],
			[0.9, 0.03],
			[0.93, 0.03],
		],
		wide: [
			[0, 0.018],
			[0.06, 0.05],
			[0.16, 0.058],
			[0.36, 0.05],
			[0.6, 0.032],
			[0.8, 0.016],
			[0.93, 0.004],
		],
		tail: { span: 0.12, fork: 0.07, at: 0.88 },
		dorsal: [
			[0.42, 0.58, 0.09],
			[0.74, 0.78, 0.025],
		],
		anal: [[0.55, 0.74, 0.06]],
	},
	reef: {
		back: [
			[0, 0.012],
			[0.05, 0.062],
			[0.15, 0.13],
			[0.36, 0.175],
			[0.6, 0.14],
			[0.78, 0.06],
			[0.86, 0.046],
			[0.92, 0.05],
		],
		belly: [
			[0, 0.014],
			[0.05, 0.055],
			[0.15, 0.115],
			[0.36, 0.165],
			[0.6, 0.13],
			[0.78, 0.058],
			[0.86, 0.045],
			[0.92, 0.05],
		],
		wide: [
			[0, 0.01],
			[0.05, 0.036],
			[0.16, 0.062],
			[0.36, 0.068],
			[0.6, 0.048],
			[0.8, 0.02],
			[0.92, 0.004],
		],
		tail: { span: 0.15, fork: 0.07, at: 0.86 },
		dorsal: [[0.26, 0.76, 0.075]],
		anal: [[0.56, 0.77, 0.075]],
	},
	bream: {
		back: [
			[0, 0.012],
			[0.04, 0.068],
			[0.12, 0.146],
			[0.29, 0.21],
			[0.46, 0.196],
			[0.64, 0.128],
			[0.8, 0.05],
			[0.86, 0.04],
			[0.93, 0.046],
		],
		belly: [
			[0, 0.01],
			[0.04, 0.046],
			[0.12, 0.106],
			[0.29, 0.164],
			[0.46, 0.17],
			[0.64, 0.112],
			[0.8, 0.046],
			[0.86, 0.04],
			[0.93, 0.046],
		],
		wide: [
			[0, 0.008],
			[0.05, 0.032],
			[0.13, 0.054],
			[0.3, 0.064],
			[0.55, 0.048],
			[0.8, 0.017],
			[0.93, 0.004],
		],
		tail: { span: 0.175, fork: 0.115, at: 0.87 },
		dorsal: [[0.27, 0.76, 0.062]],
		anal: [[0.57, 0.77, 0.06]],
		rings: [0, 0.04, 0.11, 0.2, 0.31, 0.46, 0.61, 0.75, 0.85, 0.93],
	},
	rattail: {
		back: [
			[0, 0.008],
			[0.05, 0.058],
			[0.11, 0.092],
			[0.2, 0.112],
			[0.31, 0.098],
			[0.45, 0.055],
			[0.63, 0.029],
			[0.82, 0.013],
			[1, 0.003],
		],
		belly: [
			[0, 0.004],
			[0.05, 0.03],
			[0.11, 0.068],
			[0.2, 0.098],
			[0.31, 0.09],
			[0.45, 0.048],
			[0.63, 0.024],
			[0.82, 0.011],
			[1, 0.003],
		],
		wide: [
			[0, 0.004],
			[0.05, 0.044],
			[0.11, 0.066],
			[0.2, 0.07],
			[0.31, 0.052],
			[0.45, 0.028],
			[0.63, 0.014],
			[1, 0.002],
		],
		dorsal: [[0.27, 0.39, 0.12]],
		anal: [],
		hems: [
			[0.44, 0.7, 0.012, 0.028, 1],
			[0.7, 1, 0.028, 0.012, 1],
			[0.38, 0.68, 0.016, 0.042, -1],
			[0.68, 1, 0.042, 0.012, -1],
		],
		rings: [0, 0.05, 0.11, 0.2, 0.31, 0.45, 0.6, 0.74, 0.87, 1],
	},
	tuna: {
		back: [
			[0, 0.006],
			[0.05, 0.042],
			[0.16, 0.096],
			[0.38, 0.132],
			[0.6, 0.096],
			[0.8, 0.034],
			[0.9, 0.011],
			[0.95, 0.012],
		],
		belly: [
			[0, 0.008],
			[0.05, 0.042],
			[0.16, 0.096],
			[0.38, 0.136],
			[0.6, 0.1],
			[0.8, 0.036],
			[0.9, 0.011],
			[0.95, 0.012],
		],
		wide: [
			[0, 0.006],
			[0.05, 0.032],
			[0.16, 0.074],
			[0.38, 0.098],
			[0.6, 0.07],
			[0.8, 0.026],
			[0.9, 0.016],
			[0.95, 0.004],
		],
		tail: { span: 0.17, fork: 0.115, at: 0.9 },
		dorsal: [[0.3, 0.46, 0.05], [0.53, 0.6, 0.085], ...finlets],
		anal: [[0.56, 0.63, 0.085], ...finlets],
	},
};
