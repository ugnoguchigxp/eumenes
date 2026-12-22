import { furrowed, Kind, single, type Species } from "./kinds";

/** Cedar: a spire on one straight trunk, its boughs drooping, then lifting at their tips. */
export const cedar: Species = {
	kind: Kind.cedar,
	seed: 53,
	habit: {
		height: 16,
		stems: single,
		crown: {
			base: 0.24,
			wide: 0.15,
			outline: [0.7, 1, 0.94, 0.76, 0.5, 0.06],
			skin: 0.3,
		},
		leader: { until: 1, forks: 0, spread: 0, wander: 0.012 },
		internode: { long: 0.42 },
		apical: 0.56,
		vigour: 2.2,
		shoot: 3,
		buds: { per: 5, turn: 52, sprout: 0.94 },
		limbs: [
			{ angle: [48, 104], rise: 0.05, level: 0, light: 0.05, wander: 0.09 },
		],
		girth: 0.0125,
		tip: 0.009,
	},
	foliage: {
		long: 1.08,
		wide: 0.72,
		within: 3.6,
		per: 1.9,
		angle: 48,
		hang: 0.28,
		level: 0.35,
		droop: 0.12,
	},
	falling: { outer: -0.8, top: -0.3, chance: 0.5 },
	year: { bronze: 0.3 },
	look: {
		fresh: [0.29, 0.38, 0.27],
		leaf: [0.235, 0.325, 0.235],
		turn: [
			[0.36, 0.31, 0.23],
			[0.42, 0.32, 0.23],
			[0.38, 0.29, 0.23],
		],
		through: 0.12,
		bark: {
			...furrowed,
			dark: [0.25, 0.17, 0.135],
			pale: [0.47, 0.35, 0.28],
			grain: [34, 0.8],
			foot: 0.15,
		},
	},
	spray: {
		twig: { sides: 9, angle: 38, reach: 0.4, bend: 0.3 },
		leaf: { shape: "needle", long: 0.034, wide: 0.14 },
		seat: { how: "brush", gap: 0.0075, angle: 34 },
	},
};

/** Hinoki: softer than cedar, its foliage in flat level fans. */
export const hinoki: Species = {
	...cedar,
	seed: 67,
	habit: {
		...cedar.habit,
		height: 14.5,
		crown: {
			base: 0.2,
			wide: 0.19,
			outline: [0.75, 1, 0.96, 0.82, 0.58, 0.12],
			skin: 0.35,
		},
		buds: { per: 4, turn: 70, sprout: 0.95 },
		limbs: [
			{ angle: [52, 94], rise: 0.01, level: 0.12, light: 0.08, wander: 0.1 },
		],
	},
	foliage: {
		...cedar.foliage,
		long: 0.94,
		wide: 0.8,
		per: 2.1,
		hang: 0.18,
		level: 0.68,
		droop: 0.34,
	},
	look: {
		...cedar.look,
		fresh: [0.33, 0.42, 0.28],
		leaf: [0.265, 0.365, 0.24],
	},
	spray: {
		twig: { sides: 6, angle: 40, reach: 0.44, bend: 0.12 },
		leaf: { shape: "needle", long: 0.034, wide: 0.24 },
		seat: { how: "pinnate", gap: 0.016, angle: 38 },
	},
};

/** Black pine: a bent, thick trunk and foliage in flat clouds, one over another. */
export const pine: Species = {
	kind: Kind.pine,
	seed: 71,
	habit: {
		height: 9.6,
		stems: { count: 1, apart: 0, lean: 7 },
		crown: {
			base: 0.32,
			wide: 0.44,
			outline: [0.8, 1, 0.96, 0.84, 0.66, 0.42],
			skin: 0.45,
			tiers: { count: 4, thick: 0.42 },
		},
		leader: { until: 0.9, forks: 3, spread: 55, wander: 0.2 },
		internode: { long: 0.42 },
		apical: 0.52,
		vigour: 2,
		shoot: 2,
		buds: { per: 2, turn: 100, sprout: 0.7 },
		limbs: [
			{ angle: [62, 86], rise: 0.01, level: 0.16, light: 0.3, wander: 0.26 },
			{
				angle: [50, 56],
				rise: 0.05,
				level: 0.1,
				light: 0.4,
				wander: 0.24,
				flat: true,
			},
			{ angle: [46, 50], rise: 0.07, level: 0, light: 0.4, wander: 0.2 },
		],
		girth: 0.021,
		tip: 0.011,
	},
	foliage: {
		long: 0.66,
		wide: 0.68,
		within: 2.5,
		per: 1.9,
		angle: 55,
		hang: -0.35,
		level: 0.35,
		droop: -0.12,
	},
	falling: { outer: -0.9, top: -0.4, chance: 0.4 },
	year: { bronze: 0.1, bare: 0.06 },
	look: {
		fresh: [0.31, 0.4, 0.28],
		leaf: [0.23, 0.315, 0.235],
		turn: [
			[0.4, 0.36, 0.24],
			[0.5, 0.36, 0.24],
			[0.45, 0.32, 0.24],
		],
		through: 0.1,
		bark: {
			...furrowed,
			dark: [0.15, 0.135, 0.125],
			pale: [0.37, 0.33, 0.295],
			grain: [10, 4.5],
			plates: 0.9,
			foot: 0.2,
		},
	},
	spray: {
		twig: { sides: 5, angle: 42, reach: 0.42, bend: 0.2 },
		leaf: { shape: "needle", long: 0.12, wide: 0.022 },
		seat: { how: "tuft", gap: 0.011, angle: 34 },
	},
};

/** Red pine: taller and slimmer, bare and russet below a crown held high. */
export const redPine: Species = {
	...pine,
	seed: 83,
	habit: {
		...pine.habit,
		height: 12.5,
		stems: { count: 1, apart: 0, lean: 4 },
		crown: {
			base: 0.52,
			wide: 0.27,
			outline: [0.62, 0.95, 1, 0.9, 0.7, 0.36],
			skin: 0.45,
			tiers: { count: 3, thick: 0.5 },
		},
		leader: { until: 0.92, forks: 3, spread: 48, wander: 0.13 },
		girth: 0.0145,
	},
	look: {
		...pine.look,
		leaf: [0.23, 0.32, 0.22],
		bark: {
			...pine.look.bark,
			upper: [0.55, 0.37, 0.27],
			above: 4.5,
		},
	},
};

/** Larch: a conifer that turns gold and goes bare, needle by needle. */
export const larch: Species = {
	...cedar,
	kind: Kind.larch,
	seed: 191,
	habit: {
		...cedar.habit,
		height: 15,
		crown: {
			base: 0.27,
			wide: 0.17,
			outline: [0.8, 1, 0.9, 0.7, 0.44, 0.05],
			skin: 0.2,
		},
		leader: { until: 1, forks: 0, spread: 0, wander: 0.02 },
		buds: { per: 4, turn: 64, sprout: 0.85 },
		limbs: [
			{ angle: [56, 96], rise: 0.035, level: 0.02, light: 0.05, wander: 0.1 },
		],
		girth: 0.0115,
		tip: 0.008,
	},
	foliage: {
		long: 1.05,
		wide: 0.66,
		within: 3.6,
		per: 1.9,
		angle: 50,
		hang: 0.24,
		level: 0.3,
		droop: 0.2,
		spurs: 2,
	},
	falling: { outer: -0.4, top: 0.4, chance: 0.7 },
	year: { flush: [0.4, 0.8], turn: [2.1, 2.6], fall: [2.55, 3.05] },
	look: {
		fresh: [0.46, 0.55, 0.34],
		leaf: [0.32, 0.43, 0.28],
		turn: [
			[0.58, 0.55, 0.3],
			[0.7, 0.54, 0.28],
			[0.6, 0.42, 0.25],
		],
		through: 0.4,
		bark: {
			...furrowed,
			dark: [0.3, 0.245, 0.21],
			pale: [0.53, 0.44, 0.37],
			grain: [16, 2.6],
			plates: 0.35,
		},
	},
	spray: {
		twig: { sides: 8, angle: 48, reach: 0.4, bend: 0.2 },
		leaf: { shape: "needle", long: 0.036, wide: 0.07 },
		seat: { how: "rosette", gap: 0.07, angle: 70 },
	},
};
