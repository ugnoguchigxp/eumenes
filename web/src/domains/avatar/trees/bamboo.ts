import { furrowed, Kind, type Species } from "./kinds";

/**
 * Bamboo: the same growth with the crown's rules turned right down: many straight stems from one
 * root, each led to its very tip, its nodes furthest apart in the middle, two short branches at
 * each from halfway up.
 */
export const bamboo: Species = {
	kind: Kind.bamboo,
	seed: 97,
	habit: {
		height: 12.5,
		stems: { count: 8, apart: 1.1, lean: 3 },
		crown: {
			base: 0.4,
			wide: 0.19,
			outline: [0.7, 0.9, 1, 1, 1, 0.9],
			skin: 0,
		},
		leader: { until: 1, forks: 0, spread: 0, wander: 0.012 },
		internode: { long: 0.42, middle: 0.85 },
		apical: 0.7,
		vigour: 3,
		shoot: 3,
		buds: { per: 2, turn: 180, sprout: 0.8 },
		limbs: [{ angle: [42, 52], rise: -0.03, level: 0, light: 0, wander: 0.12 }],
		girth: 0.0046,
		tip: 0.0065,
	},
	foliage: {
		long: 0.74,
		wide: 0.62,
		within: 2.2,
		per: 1.7,
		angle: 46,
		hang: 0.42,
		level: 0.3,
		droop: 0.4,
	},
	falling: { outer: -0.4, top: -0.2, chance: 0.9 },
	year: { bare: 0.04 },
	look: {
		fresh: [0.46, 0.52, 0.32],
		leaf: [0.38, 0.47, 0.28],
		turn: [
			[0.58, 0.54, 0.34],
			[0.62, 0.55, 0.36],
			[0.54, 0.47, 0.35],
		],
		through: 0.6,
		bark: {
			...furrowed,
			dark: [0.33, 0.41, 0.25],
			pale: [0.44, 0.5, 0.31],
			grain: [5, 0.3],
			rings: 1,
			foot: 0,
		},
	},
	spray: {
		twig: { sides: 6, angle: 40, reach: 0.4, bend: 0.25 },
		leaf: { shape: "blade", long: 0.17, wide: 0.13 },
		seat: { how: "hand", gap: 0.08, angle: 34 },
	},
};
