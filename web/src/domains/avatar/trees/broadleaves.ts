import { furrowed, Kind, single, type Species } from "./kinds";

/** Konara oak and its like: a round, full crown on a short trunk, lit leaves turning first. */
export const oak: Species = {
	kind: Kind.broad,
	seed: 23,
	habit: {
		height: 11,
		stems: single,
		crown: {
			base: 0.24,
			wide: 0.4,
			outline: [0.45, 0.86, 1, 0.92, 0.66, 0.2],
			skin: 0.72,
		},
		leader: { until: 0.42, forks: 4, spread: 34, wander: 0.09 },
		internode: { long: 0.4 },
		apical: 0.5,
		vigour: 2,
		shoot: 2,
		buds: { per: 1, turn: 137.5, sprout: 0.85 },
		limbs: [
			{ angle: [40, 62], rise: 0.05, level: 0, light: 0.3, wander: 0.2 },
			{ angle: [44, 50], rise: 0.03, level: 0, light: 0.4, wander: 0.22 },
			{ angle: [46, 50], rise: 0.02, level: 0, light: 0.4, wander: 0.2 },
		],
		girth: 0.017,
		tip: 0.007,
	},
	foliage: {
		long: 0.88,
		wide: 0.8,
		within: 2.4,
		per: 1.15,
		angle: 52,
		hang: 0.05,
		level: 0.45,
		droop: 0.22,
	},
	falling: { outer: 0.7, top: 0.35, chance: 0.6 },
	year: { flush: [0.3, 0.75], turn: [2.12, 2.8], fall: [2.45, 3.1] },
	look: {
		fresh: [0.47, 0.54, 0.35],
		leaf: [0.31, 0.41, 0.27],
		turn: [
			[0.58, 0.54, 0.32],
			[0.62, 0.43, 0.28],
			[0.45, 0.33, 0.25],
		],
		through: 0.55,
		bark: furrowed,
	},
	spray: {
		twig: { sides: 6, angle: 46, reach: 0.46, bend: 0.12 },
		leaf: { shape: "ovate", long: 0.108, wide: 0.5 },
		seat: { how: "alternate", gap: 0.074, angle: 52 },
	},
};

/** Keyaki: a vase of straight limbs rising from a short trunk, small leaves in flat sprays. */
export const keyaki: Species = {
	...oak,
	seed: 11,
	habit: {
		...oak.habit,
		height: 12.5,
		crown: {
			base: 0.25,
			wide: 0.4,
			outline: [0.16, 0.44, 0.74, 0.97, 1, 0.5],
			skin: 0.7,
		},
		leader: { until: 0.24, forks: 5, spread: 25, wander: 0.05 },
		internode: { long: 0.44 },
		limbs: [
			{ angle: [28, 32], rise: 0.055, level: 0, light: 0.16, wander: 0.1 },
			{ angle: [32, 38], rise: 0.04, level: 0, light: 0.3, wander: 0.14 },
			{ angle: [40, 46], rise: 0, level: 0, light: 0.4, wander: 0.16 },
		],
		girth: 0.018,
		tip: 0.006,
	},
	foliage: {
		...oak.foliage,
		long: 0.94,
		wide: 0.7,
		per: 1.35,
		angle: 46,
		level: 0.5,
		droop: 0.34,
	},
	falling: { outer: 0.5, top: 0.6, chance: 0.6 },
	year: { flush: [0.25, 0.65], turn: [2.1, 2.7], fall: [2.4, 3.0] },
	look: {
		...oak.look,
		leaf: [0.32, 0.43, 0.27],
		turn: [
			[0.62, 0.56, 0.31],
			[0.66, 0.42, 0.27],
			[0.47, 0.33, 0.25],
		],
		bark: {
			...furrowed,
			dark: [0.29, 0.275, 0.26],
			pale: [0.46, 0.43, 0.39],
			grain: [17, 7],
			bands: 0.15,
			foot: 0.1,
		},
	},
	spray: {
		twig: { sides: 7, angle: 42, reach: 0.42, bend: 0.1 },
		leaf: { shape: "ovate", long: 0.078, wide: 0.44 },
		seat: { how: "alternate", gap: 0.043, angle: 56 },
	},
};

/** A broadleaf grown among others: a tall bare trunk with its crown up in the light. */
export const forest: Species = {
	...oak,
	seed: 37,
	habit: {
		...oak.habit,
		height: 13,
		crown: {
			base: 0.42,
			wide: 0.25,
			outline: [0.4, 0.85, 1, 0.95, 0.72, 0.25],
			skin: 0.65,
		},
		leader: { until: 0.62, forks: 3, spread: 28, wander: 0.09 },
		girth: 0.0125,
	},
	year: { flush: [0.35, 0.8], turn: [2.2, 2.85], fall: [2.5, 3.15] },
	look: {
		...oak.look,
		turn: [
			[0.63, 0.58, 0.33],
			[0.67, 0.55, 0.3],
			[0.5, 0.39, 0.27],
		],
	},
};

/** Somei-yoshino: a low, wide umbrella on a leaning trunk, in flower before its leaves. */
export const cherry: Species = {
	...oak,
	kind: Kind.cherry,
	seed: 41,
	habit: {
		...oak.habit,
		height: 8.6,
		crown: {
			base: 0.24,
			wide: 0.56,
			outline: [0.62, 0.96, 1, 0.86, 0.6, 0.18],
			skin: 0.72,
		},
		leader: { until: 0.27, forks: 4, spread: 48, wander: 0.13 },
		internode: { long: 0.43 },
		limbs: [
			{ angle: [44, 60], rise: 0.012, level: 0.02, light: 0.24, wander: 0.2 },
			{ angle: [42, 50], rise: 0, level: 0, light: 0.4, wander: 0.2 },
			{ angle: [46, 50], rise: -0.02, level: 0, light: 0.4, wander: 0.2 },
		],
		girth: 0.024,
		tip: 0.0065,
	},
	foliage: {
		...oak.foliage,
		long: 0.86,
		wide: 0.46,
		per: 1.2,
		angle: 48,
		level: 0.2,
		droop: 0.24,
		within: 2.7,
		spurs: 2,
		crossed: true,
	},
	falling: { outer: 0.5, top: 0.3, chance: 0.8 },
	year: {
		flush: [0.42, 0.75],
		turn: [1.95, 2.55],
		fall: [2.2, 2.85],
		bloom: [0.2, 0.32, 0.5, 0.62],
	},
	look: {
		fresh: [0.46, 0.48, 0.32],
		leaf: [0.32, 0.42, 0.28],
		turn: [
			[0.63, 0.49, 0.29],
			[0.64, 0.35, 0.26],
			[0.47, 0.3, 0.24],
		],
		flower: [0.8, 0.735, 0.755],
		through: 0.55,
		bark: {
			...furrowed,
			dark: [0.19, 0.155, 0.15],
			pale: [0.4, 0.33, 0.31],
			grain: [13, 11],
			bands: 0.75,
			upper: [0.33, 0.255, 0.24],
			foot: 0.35,
		},
	},
	spray: {
		twig: { sides: 7, angle: 40, reach: 0.26, bend: 0.1, fine: 1 },
		leaf: { shape: "ovate", long: 0.1, wide: 0.48 },
		seat: { how: "alternate", gap: 0.066, angle: 56 },
	},
	flowers: {
		twig: { sides: 6, angle: 38, reach: 0.27, bend: 0.1, fine: 0 },
		leaf: { shape: "blossom", long: 0.042, wide: 1 },
		seat: { how: "umbel", gap: 0.072, angle: 60 },
	},
};

/** Momiji: slim leaning stems and level tiers of opposite twigs with small hands of leaves. */
export const maple: Species = {
	...oak,
	kind: Kind.maple,
	seed: 109,
	habit: {
		...oak.habit,
		height: 8.4,
		stems: { count: 1, apart: 0, lean: 8 },
		crown: {
			base: 0.2,
			wide: 0.48,
			outline: [0.5, 0.88, 1, 0.92, 0.7, 0.28],
			skin: 0.55,
			tiers: { count: 5, thick: 0.55 },
		},
		leader: { until: 0.32, forks: 3, spread: 34, wander: 0.14 },
		internode: { long: 0.36 },
		buds: { per: 2, turn: 90, sprout: 0.62 },
		limbs: [
			{ angle: [40, 58], rise: 0.05, level: 0.03, light: 0.24, wander: 0.16 },
			{
				angle: [46, 50],
				rise: 0,
				level: 0.16,
				light: 0.34,
				wander: 0.14,
				flat: true,
			},
			{
				angle: [44, 48],
				rise: 0,
				level: 0.2,
				light: 0.34,
				wander: 0.14,
				flat: true,
			},
		],
		girth: 0.0165,
		tip: 0.0052,
	},
	foliage: {
		long: 0.7,
		wide: 0.66,
		within: 2.5,
		per: 1.15,
		angle: 50,
		hang: 0.04,
		level: 0.6,
		droop: 0.26,
	},
	falling: { outer: 0.8, top: 0.5, chance: 0.5 },
	year: { flush: [0.35, 0.7], turn: [2.15, 2.75], fall: [2.5, 3.1] },
	look: {
		fresh: [0.5, 0.56, 0.34],
		leaf: [0.35, 0.45, 0.27],
		turn: [
			[0.66, 0.49, 0.28],
			[0.6, 0.27, 0.215],
			[0.46, 0.25, 0.21],
		],
		through: 0.8,
		bark: {
			...furrowed,
			dark: [0.29, 0.27, 0.245],
			pale: [0.43, 0.41, 0.36],
			grain: [11, 1.2],
			foot: 0.15,
		},
	},
	spray: {
		twig: { sides: 4, angle: 46, reach: 0.46, bend: 0.06 },
		leaf: { shape: "palm", long: 0.09, wide: 1 },
		seat: { how: "opposite", gap: 0.125, angle: 52 },
	},
};

/** A kaede of the hills: taller, turning gold and orange. */
export const kaede: Species = {
	...maple,
	seed: 127,
	habit: {
		...maple.habit,
		height: 10.4,
		crown: {
			...maple.habit.crown,
			base: 0.26,
			wide: 0.36,
			tiers: { count: 6, thick: 0.6 },
		},
		leader: { until: 0.5, forks: 3, spread: 30, wander: 0.1 },
	},
	year: { flush: [0.35, 0.7], turn: [2.05, 2.65], fall: [2.4, 3.0] },
	look: {
		...maple.look,
		turn: [
			[0.66, 0.58, 0.32],
			[0.7, 0.44, 0.25],
			[0.52, 0.32, 0.22],
		],
	},
};

/** Birch: a white slender trunk with fine limbs hanging at their ends; the shaded leaves turn first. */
export const birch: Species = {
	...oak,
	kind: Kind.birch,
	seed: 137,
	habit: {
		...oak.habit,
		height: 12,
		crown: {
			base: 0.27,
			wide: 0.21,
			outline: [0.7, 1, 0.98, 0.82, 0.56, 0.14],
			skin: 0.4,
		},
		leader: { until: 0.97, forks: 2, spread: 20, wander: 0.045 },
		internode: { long: 0.4 },
		apical: 0.54,
		buds: { per: 1, turn: 137.5, sprout: 0.95 },
		limbs: [
			{ angle: [34, 54], rise: 0.02, level: 0, light: 0.14, wander: 0.12 },
			{ angle: [44, 50], rise: -0.09, level: 0, light: 0.2, wander: 0.14 },
		],
		girth: 0.0098,
		tip: 0.0055,
	},
	foliage: {
		long: 0.84,
		wide: 0.6,
		within: 2.6,
		per: 1.75,
		angle: 46,
		hang: 0.42,
		level: 0.2,
		droop: 0.36,
	},
	falling: { outer: -0.8, top: -0.2, chance: 0.5 },
	year: { flush: [0.4, 0.8], turn: [1.95, 2.5], fall: [2.2, 2.85] },
	look: {
		fresh: [0.5, 0.57, 0.36],
		leaf: [0.38, 0.47, 0.29],
		turn: [
			[0.64, 0.6, 0.33],
			[0.72, 0.62, 0.31],
			[0.56, 0.44, 0.28],
		],
		through: 0.7,
		bark: {
			dark: [0.52, 0.5, 0.47],
			pale: [0.76, 0.75, 0.72],
			grain: [5, 2.4],
			bands: 1,
			plates: 0,
			rings: 0,
			upper: [0.4, 0.34, 0.31],
			above: 0,
			foot: 0.75,
		},
	},
	spray: {
		twig: { sides: 8, angle: 34, reach: 0.4, bend: 0.2 },
		leaf: { shape: "ovate", long: 0.072, wide: 0.74 },
		seat: { how: "alternate", gap: 0.062, angle: 60 },
	},
};

/** The same in a clump of three. */
export const birchClump: Species = {
	...birch,
	seed: 149,
	habit: {
		...birch.habit,
		height: 11.4,
		stems: { count: 3, apart: 0.34, lean: 8 },
		crown: { ...birch.habit.crown, wide: 0.27, base: 0.3 },
		buds: { ...birch.habit.buds, sprout: 0.7 },
		girth: 0.0088,
	},
	year: { flush: [0.42, 0.82], turn: [2.0, 2.55], fall: [2.28, 2.9] },
};

/** Ginkgo: a tall pointed crown of stiff rising limbs, their fans of leaves on short spurs; all gold, then all down at once. */
export const ginkgo: Species = {
	...oak,
	kind: Kind.ginkgo,
	seed: 163,
	habit: {
		...oak.habit,
		height: 13,
		crown: {
			base: 0.2,
			wide: 0.24,
			outline: [0.72, 1, 0.96, 0.78, 0.5, 0.1],
			skin: 0.45,
		},
		leader: { until: 1, forks: 0, spread: 0, wander: 0.025 },
		internode: { long: 0.42 },
		apical: 0.54,
		buds: { per: 2, turn: 68, sprout: 0.72 },
		limbs: [
			{ angle: [34, 58], rise: 0.035, level: 0, light: 0.08, wander: 0.09 },
			{ angle: [40, 48], rise: 0.03, level: 0, light: 0.2, wander: 0.1 },
		],
		girth: 0.0155,
		tip: 0.008,
	},
	foliage: {
		long: 0.86,
		wide: 0.56,
		within: 2.7,
		per: 1.7,
		angle: 44,
		hang: 0,
		level: 0.2,
		droop: 0.1,
		spurs: 2,
	},
	falling: { outer: 0.2, top: 0.5, chance: 0.9 },
	year: { flush: [0.4, 0.75], turn: [2.15, 2.6], fall: [2.62, 2.98] },
	look: {
		fresh: [0.46, 0.54, 0.32],
		leaf: [0.35, 0.44, 0.27],
		turn: [
			[0.62, 0.61, 0.32],
			[0.77, 0.67, 0.31],
			[0.66, 0.55, 0.3],
		],
		through: 0.65,
		bark: {
			...furrowed,
			dark: [0.24, 0.225, 0.205],
			pale: [0.45, 0.42, 0.375],
			grain: [18, 1.6],
		},
	},
	spray: {
		twig: { sides: 4, angle: 38, reach: 0.4, bend: 0.06 },
		leaf: { shape: "fan", long: 0.072, wide: 1.25 },
		seat: { how: "spur", gap: 0.1, angle: 60 },
	},
};
