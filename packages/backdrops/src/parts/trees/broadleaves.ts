import { furrowed, Kind, single, type Species } from "./kinds";

/** Japanese beech (isolated dome): thick low trunk wrapped in dense layered green foliage puffs. */
export const oak: Species = {
	kind: Kind.broad,
	seed: 23,
	habit: {
		height: 11.5,
		stems: single,
		crown: {
			base: 0.22,
			wide: 0.44,
			outline: [0.55, 0.92, 1, 0.94, 0.72, 0.28],
			skin: 0.62,
		},
		leader: { until: 0.44, forks: 4, spread: 34, wander: 0.08 },
		internode: { long: 0.4 },
		apical: 0.5,
		vigour: 2,
		shoot: 2,
		buds: { per: 1, turn: 137.5, sprout: 0.85 },
		limbs: [
			{ angle: [40, 64], rise: 0.04, level: 0, light: 0.3, wander: 0.18 },
			{ angle: [44, 52], rise: 0.03, level: 0, light: 0.38, wander: 0.2 },
			{ angle: [46, 52], rise: 0.02, level: 0, light: 0.4, wander: 0.2 },
		],
		girth: 0.019,
		tip: 0.007,
	},
	foliage: {
		long: 1.66,
		wide: 1.66,
		within: 2.8,
		per: 0.35,
		angle: 50,
		hang: 0.04,
		level: 0.35,
		droop: 0.14,
		crossed: true,
		placement: "crown",
	},
	falling: { outer: 0.7, top: 0.35, chance: 0.6 },
	year: { flush: [0.3, 0.75], turn: [2.12, 2.8], fall: [2.45, 3.1] },
	look: {
		fresh: [0.46, 0.58, 0.26],
		leaf: [0.27, 0.41, 0.18],
		turn: [
			[0.62, 0.55, 0.26],
			[0.68, 0.44, 0.2],
			[0.48, 0.32, 0.2],
		],
		through: 0.62,
		bark: {
			...furrowed,
			kind: "beech",
			dark: [0.38, 0.37, 0.34],
			pale: [0.64, 0.62, 0.58],
			foot: 0.22,
		},
	},
	spray: {
		layout: "cluster",
		twig: { sides: 5, angle: 44, reach: 0.44, bend: 0.1 },
		leaf: { shape: "ovate", long: 0.16, wide: 0.62 },
		seat: { how: "alternate", gap: 0.06, angle: 50 },
	},
};

/** Keyaki: graceful vase of sweeping limbs topped with dense small-leaf foliage puffs. */
export const keyaki: Species = {
	...oak,
	seed: 11,
	habit: {
		...oak.habit,
		height: 12.5,
		crown: {
			base: 0.26,
			wide: 0.42,
			outline: [0.18, 0.48, 0.78, 0.98, 1, 0.52],
			skin: 0.68,
		},
		leader: { until: 0.24, forks: 5, spread: 26, wander: 0.05 },
		internode: { long: 0.44 },
		limbs: [
			{ angle: [28, 34], rise: 0.055, level: 0, light: 0.18, wander: 0.1 },
			{ angle: [32, 40], rise: 0.04, level: 0, light: 0.3, wander: 0.14 },
			{ angle: [40, 48], rise: 0, level: 0, light: 0.4, wander: 0.16 },
		],
		girth: 0.0185,
		tip: 0.006,
	},
	foliage: {
		long: 1.28,
		wide: 1.24,
		within: 2.6,
		per: 0.95,
		angle: 48,
		hang: 0.04,
		level: 0.42,
		droop: 0.18,
		crossed: true,
		placement: "crown",
	},
	falling: { outer: 0.5, top: 0.6, chance: 0.6 },
	year: { flush: [0.25, 0.65], turn: [2.1, 2.7], fall: [2.4, 3.0] },
	look: {
		...oak.look,
		leaf: [0.28, 0.42, 0.2],
		turn: [
			[0.64, 0.56, 0.28],
			[0.68, 0.42, 0.24],
			[0.48, 0.33, 0.22],
		],
		bark: {
			...furrowed,
			kind: "keyaki",
			dark: [0.27, 0.255, 0.24],
			pale: [0.46, 0.43, 0.39],
			grain: [17, 7],
			bands: 0.15,
			foot: 0.12,
		},
	},
	spray: {
		layout: "cluster",
		twig: { sides: 6, angle: 42, reach: 0.42, bend: 0.1 },
		leaf: { shape: "ovate", long: 0.12, wide: 0.52 },
		seat: { how: "alternate", gap: 0.045, angle: 56 },
	},
};

/** Forest beech: tall smooth pale-grey bole rising high into a fresh green upper canopy. */
export const forest: Species = {
	...oak,
	seed: 37,
	habit: {
		...oak.habit,
		height: 14,
		crown: {
			base: 0.46,
			wide: 0.28,
			outline: [0.48, 0.88, 1, 0.96, 0.72, 0.26],
			skin: 0.6,
		},
		leader: { until: 0.64, forks: 3, spread: 28, wander: 0.08 },
		girth: 0.013,
	},
	foliage: {
		...oak.foliage,
		long: 1.32,
		wide: 1.32,
		per: 1.0,
	},
	year: { flush: [0.35, 0.8], turn: [2.2, 2.85], fall: [2.5, 3.15] },
	look: {
		...oak.look,
		fresh: [0.52, 0.64, 0.28],
		leaf: [0.34, 0.49, 0.22],
		turn: [
			[0.64, 0.59, 0.28],
			[0.7, 0.55, 0.26],
			[0.52, 0.39, 0.24],
		],
	},
};

/** Somei-yoshino: dark gnarled sweeping limbs wrapped in billowing sakura clouds in spring and lush green puffs in summer. */
export const cherry: Species = {
	...oak,
	kind: Kind.cherry,
	seed: 41,
	habit: {
		...oak.habit,
		height: 8.8,
		crown: {
			base: 0.26,
			wide: 0.58,
			outline: [0.64, 0.96, 1, 0.88, 0.62, 0.2],
			skin: 0.68,
		},
		leader: { until: 0.29, forks: 4, spread: 50, wander: 0.14 },
		internode: { long: 0.42 },
		limbs: [
			{ angle: [46, 66], rise: 0.01, level: 0.04, light: 0.26, wander: 0.22 },
			{ angle: [42, 54], rise: 0, level: 0.02, light: 0.38, wander: 0.22 },
			{ angle: [44, 52], rise: -0.02, level: 0, light: 0.4, wander: 0.22 },
		],
		girth: 0.025,
		tip: 0.0065,
	},
	foliage: {
		long: 1.34,
		wide: 1.34,
		within: 3.0,
		per: 0.78,
		angle: 48,
		hang: 0.06,
		level: 0.28,
		droop: 0.16,
		spurs: 2,
		crossed: true,
		placement: "crown",
	},
	falling: { outer: 0.5, top: 0.3, chance: 0.8 },
	year: {
		flush: [0.42, 0.75],
		turn: [1.95, 2.55],
		fall: [2.2, 2.85],
		bloom: [0.2, 0.32, 0.5, 0.62],
	},
	look: {
		fresh: [0.44, 0.5, 0.26],
		leaf: [0.26, 0.39, 0.2],
		turn: [
			[0.64, 0.49, 0.26],
			[0.66, 0.35, 0.23],
			[0.48, 0.3, 0.22],
		],
		flower: [0.93, 0.8, 0.85],
		through: 0.58,
		glows: 25,
		bark: {
			...furrowed,
			kind: "cherry",
			dark: [0.16, 0.125, 0.12],
			pale: [0.36, 0.29, 0.27],
			grain: [13, 11],
			bands: 0.45,
			upper: [0.28, 0.21, 0.2],
			foot: 0.3,
		},
	},
	spray: {
		layout: "sprig",
		leaves: 700,
		leaf: [0.08, 0.12],
		wide: 0.52,
		far: { cover: 0.385, light: 0.62 },
	},
	flowers: {
		layout: "sprig",
		umbels: 550,
		flower: [0.034, 0.041],
		far: { cover: 0.37, light: 0.645 },
	},
};

/** The same cherry as it is kept beside a road: its lower boughs taken off, so that one walks under the others. */
export const roadsideCherry: Species = {
	...cherry,
	kind: Kind.roadsideCherry,
	seed: 73,
	habit: {
		...cherry.habit,
		height: 9.6,
		crown: { ...cherry.habit.crown, base: 0.35 },
	},
	// (One looks along under the whole row.)
	look: { ...cherry.look, glows: 2000 },
};

/** Iroha-momiji: graceful leaning trunk and horizontal layered tiers of palmate leaves. */
export const maple: Species = {
	...oak,
	kind: Kind.maple,
	seed: 109,
	habit: {
		...oak.habit,
		height: 8.6,
		stems: { count: 1, apart: 0, lean: 4 },
		crown: {
			base: 0.22,
			wide: 0.46,
			outline: [0.54, 0.9, 1, 0.92, 0.7, 0.3],
			skin: 0.5,
			tiers: { count: 5, thick: 0.58 },
		},
		leader: { until: 0.34, forks: 3, spread: 36, wander: 0.14 },
		internode: { long: 0.36 },
		buds: { per: 2, turn: 90, sprout: 0.65 },
		limbs: [
			{ angle: [42, 60], rise: 0.04, level: 0.05, light: 0.24, wander: 0.16 },
			{
				angle: [46, 52],
				rise: 0,
				level: 0.18,
				light: 0.34,
				wander: 0.14,
				flat: true,
			},
			{
				angle: [44, 50],
				rise: 0,
				level: 0.22,
				light: 0.34,
				wander: 0.14,
				flat: true,
			},
		],
		girth: 0.0165,
		tip: 0.0052,
	},
	foliage: {
		long: 1.02,
		wide: 1.18,
		within: 2.6,
		per: 0.72,
		angle: 48,
		hang: 0.04,
		level: 0.52,
		droop: 0.16,
		crossed: true,
		placement: "crown",
	},
	falling: { outer: 0.8, top: 0.5, chance: 0.5 },
	year: { flush: [0.35, 0.7], turn: [2.15, 2.75], fall: [2.5, 3.1] },
	look: {
		fresh: [0.48, 0.56, 0.28],
		leaf: [0.3, 0.43, 0.22],
		turn: [
			[0.72, 0.46, 0.22],
			[0.68, 0.2, 0.16],
			[0.48, 0.18, 0.15],
		],
		through: 0.82,
		bark: {
			...furrowed,
			kind: "furrowed",
			dark: [0.27, 0.255, 0.235],
			pale: [0.42, 0.4, 0.36],
			grain: [11, 1.2],
			foot: 0.15,
		},
	},
	spray: {
		layout: "tier",
		twig: { sides: 5, angle: 46, reach: 0.48, bend: 0.06 },
		leaf: { shape: "palm", long: 0.105, wide: 1 },
		seat: { how: "opposite", gap: 0.11, angle: 52 },
	},
};

/** Kaede: taller hill maple turning brilliant orange and gold. */
export const kaede: Species = {
	...maple,
	seed: 127,
	habit: {
		...maple.habit,
		height: 10.6,
		crown: {
			...maple.habit.crown,
			base: 0.26,
			wide: 0.38,
			tiers: { count: 6, thick: 0.6 },
		},
		leader: { until: 0.5, forks: 3, spread: 30, wander: 0.1 },
	},
	year: { flush: [0.35, 0.7], turn: [2.05, 2.65], fall: [2.4, 3.0] },
	look: {
		...maple.look,
		turn: [
			[0.68, 0.58, 0.28],
			[0.74, 0.42, 0.2],
			[0.54, 0.3, 0.18],
		],
	},
};

/** Birch: slender white trunk with delicate hanging twigs; shaded inner leaves turn gold first. */
export const birch: Species = {
	...oak,
	kind: Kind.birch,
	seed: 137,
	habit: {
		...oak.habit,
		height: 12,
		crown: {
			base: 0.27,
			wide: 0.22,
			outline: [0.7, 1, 0.98, 0.82, 0.56, 0.16],
			skin: 0.4,
		},
		leader: { until: 0.97, forks: 2, spread: 20, wander: 0.045 },
		internode: { long: 0.4 },
		apical: 0.54,
		buds: { per: 1, turn: 137.5, sprout: 0.95 },
		limbs: [
			{ angle: [34, 54], rise: 0.02, level: 0, light: 0.14, wander: 0.12 },
			{ angle: [44, 50], rise: -0.09, level: 0, light: 0.2, wander: 0.14 },
			{ angle: [42, 48], rise: -0.12, level: 0, light: 0.22, wander: 0.16 },
		],
		girth: 0.0098,
		tip: 0.0055,
	},
	foliage: {
		long: 0.92,
		wide: 0.72,
		within: 2.6,
		per: 1.6,
		angle: 46,
		hang: 0.42,
		level: 0.22,
		droop: 0.36,
		placement: "branch",
	},
	falling: { outer: -0.8, top: -0.2, chance: 0.5 },
	year: { flush: [0.4, 0.8], turn: [1.95, 2.5], fall: [2.2, 2.85] },
	look: {
		fresh: [0.5, 0.58, 0.34],
		leaf: [0.36, 0.47, 0.26],
		turn: [
			[0.66, 0.61, 0.3],
			[0.76, 0.64, 0.28],
			[0.58, 0.44, 0.25],
		],
		through: 0.72,
		bark: {
			kind: "birch",
			dark: [0.52, 0.5, 0.47],
			pale: [0.78, 0.77, 0.74],
			grain: [5, 2.4],
			bands: 1,
			plates: 0,
			rings: 0,
			upper: [0.4, 0.34, 0.31],
			above: 0,
			foot: 0.7,
		},
	},
	spray: {
		layout: "spray",
		twig: { sides: 8, angle: 34, reach: 0.42, bend: 0.2 },
		leaf: { shape: "ovate", long: 0.082, wide: 0.74 },
		seat: { how: "alternate", gap: 0.056, angle: 60 },
	},
};

export const birchClump: Species = {
	...birch,
	seed: 149,
	habit: {
		...birch.habit,
		height: 11.4,
		stems: { count: 3, apart: 0.34, lean: 8 },
		crown: { ...birch.habit.crown, wide: 0.27, base: 0.3 },
		buds: { ...birch.habit.buds, sprout: 0.7 },
		girth: 0.0074,
	},
	year: { flush: [0.42, 0.82], turn: [2.0, 2.55], fall: [2.28, 2.9] },
};

/** Ginkgo: tall straight trunk clothed in dense fan-leaf clusters turning uniform gold in autumn. */
export const ginkgo: Species = {
	...oak,
	kind: Kind.ginkgo,
	seed: 163,
	habit: {
		...oak.habit,
		height: 13.5,
		crown: {
			base: 0.2,
			wide: 0.26,
			outline: [0.72, 1, 0.96, 0.8, 0.52, 0.14],
			skin: 0.45,
		},
		leader: { until: 1, forks: 0, spread: 0, wander: 0.025 },
		internode: { long: 0.42 },
		apical: 0.54,
		buds: { per: 2, turn: 137.5, sprout: 0.78 },
		limbs: [
			{ angle: [34, 58], rise: 0.035, level: 0, light: 0.08, wander: 0.09 },
			{ angle: [40, 48], rise: 0.03, level: 0, light: 0.2, wander: 0.1 },
		],
		girth: 0.016,
		tip: 0.008,
	},
	foliage: {
		long: 1.36,
		wide: 1.36,
		within: 3.0,
		per: 0.72,
		angle: 44,
		hang: 0,
		level: 0.2,
		droop: 0.1,
		spurs: 2,
		crossed: true,
		placement: "crown",
	},
	falling: { outer: 0.2, top: 0.5, chance: 0.9 },
	year: { flush: [0.4, 0.75], turn: [2.15, 2.6], fall: [2.62, 2.98] },
	look: {
		fresh: [0.46, 0.56, 0.28],
		leaf: [0.33, 0.45, 0.23],
		turn: [
			[0.68, 0.64, 0.26],
			[0.84, 0.72, 0.24],
			[0.72, 0.58, 0.22],
		],
		through: 0.66,
		bark: {
			...furrowed,
			kind: "furrowed",
			dark: [0.24, 0.225, 0.205],
			pale: [0.45, 0.42, 0.375],
			grain: [18, 1.6],
		},
	},
	spray: {
		layout: "cluster",
		twig: { sides: 4, angle: 38, reach: 0.4, bend: 0.06 },
		leaf: { shape: "fan", long: 0.115, wide: 1.28 },
		seat: { how: "spur", gap: 0.09, angle: 60 },
	},
};
