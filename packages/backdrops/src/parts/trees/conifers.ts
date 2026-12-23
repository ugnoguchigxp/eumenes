import { furrowed, Kind, single, type Species } from "./kinds";

/** Great Japanese cedar (O-sugi): massive grey-brown trunk topped by thick, rounded deep-green puffs. */
export const cedar: Species = {
	kind: Kind.cedar,
	seed: 53,
	habit: {
		height: 17,
		stems: single,
		crown: {
			base: 0.28,
			wide: 0.22,
			outline: [0.68, 0.96, 1, 0.88, 0.66, 0.26],
			skin: 0.32,
		},
		leader: { until: 1, forks: 0, spread: 0, wander: 0.015 },
		internode: { long: 0.44 },
		apical: 0.56,
		vigour: 2.2,
		shoot: 3,
		// Golden-angle spiral removes horizontal ladder shelves and slits completely.
		buds: { per: 2, turn: 137.5, sprout: 0.92 },
		limbs: [
			{ angle: [46, 86], rise: 0.04, level: 0.04, light: 0.08, wander: 0.1 },
			{ angle: [38, 56], rise: 0.03, level: 0.08, light: 0.12, wander: 0.12 },
		],
		girth: 0.0155,
		tip: 0.009,
	},
	foliage: {
		long: 1.78,
		wide: 1.78,
		within: 4.0,
		per: 0.65,
		angle: 48,
		hang: 0.12,
		level: 0.25,
		droop: 0.1,
		crossed: true,
		placement: "crown",
	},
	falling: { outer: -0.8, top: -0.3, chance: 0.5 },
	year: { bronze: 0.25 },
	look: {
		fresh: [0.24, 0.34, 0.2],
		leaf: [0.165, 0.255, 0.155],
		turn: [
			[0.32, 0.27, 0.2],
			[0.38, 0.28, 0.2],
			[0.34, 0.26, 0.2],
		],
		through: 0.16,
		glows: 25,
		bark: {
			...furrowed,
			kind: "cedar",
			dark: [0.24, 0.21, 0.185],
			pale: [0.46, 0.42, 0.38],
			grain: [34, 0.8],
			foot: 0.2,
		},
	},
	spray: {
		leaves: 1450,
		leaf: [0.11, 0.19],
		wide: 0.21,
		shape: "tail",
		stalk: [0, 0.012],
		together: 4,
		far: { cover: 0.397, light: 0.725 },
	},
};

/** Solitary Hinoki cypress: dark grey-brown lower bole hidden above by a lush, solid conical crown. */
export const hinoki: Species = {
	...cedar,
	seed: 67,
	habit: {
		...cedar.habit,
		height: 15,
		crown: {
			base: 0.22,
			wide: 0.25,
			outline: [0.84, 1, 0.94, 0.78, 0.52, 0.18],
			skin: 0.36,
		},
		buds: { per: 2, turn: 137.5, sprout: 0.95 },
		limbs: [
			{ angle: [50, 84], rise: 0.025, level: 0.08, light: 0.08, wander: 0.1 },
			{ angle: [42, 56], rise: 0.02, level: 0.12, light: 0.12, wander: 0.1 },
		],
		girth: 0.0145,
	},
	foliage: {
		long: 1.62,
		wide: 1.62,
		within: 4.0,
		per: 0.9,
		angle: 46,
		hang: 0.08,
		level: 0.28,
		droop: 0.12,
		crossed: true,
		placement: "crown",
	},
	look: {
		...cedar.look,
		fresh: [0.27, 0.38, 0.21],
		leaf: [0.19, 0.295, 0.165],
		bark: {
			...cedar.look.bark,
			dark: [0.2, 0.175, 0.155],
			pale: [0.38, 0.34, 0.3],
		},
	},
	spray: {
		leaves: 1150,
		leaf: [0.09, 0.14],
		wide: 0.94,
		shape: "frond",
		stalk: [0, 0.014],
		together: 2,
		far: { cover: 0.439, light: 0.727 },
	},
};

/** Plantation forest Hinoki: tall straight branch-free bole (lower 58%) topped by a dense dark crown. */
export const hinokiForest: Species = {
	...hinoki,
	seed: 79,
	habit: {
		...hinoki.habit,
		height: 17.5,
		crown: {
			base: 0.56,
			wide: 0.18,
			outline: [0.78, 1, 0.96, 0.82, 0.56, 0.2],
			skin: 0.38,
		},
		girth: 0.0115,
	},
	foliage: {
		...hinoki.foliage,
		long: 1.56,
		wide: 1.56,
		per: 0.95,
	},
};

/** Japanese black pine (Kuromatsu): gnarled grey-plated trunk, bare spreading limbs, cloud pads ONLY at branch tips. */
export const pine: Species = {
	kind: Kind.pine,
	seed: 71,
	habit: {
		height: 9.8,
		stems: { count: 1, apart: 0, lean: 7 },
		crown: {
			base: 0.3,
			wide: 0.48,
			outline: [0.78, 1, 0.98, 0.86, 0.68, 0.4],
			skin: 0.5,
			tiers: { count: 4, thick: 0.48 },
		},
		leader: { until: 0.88, forks: 3, spread: 56, wander: 0.18 },
		internode: { long: 0.42 },
		apical: 0.52,
		vigour: 2,
		shoot: 2,
		buds: { per: 2, turn: 137.5, sprout: 0.72 },
		limbs: [
			{ angle: [64, 88], rise: 0.01, level: 0.16, light: 0.28, wander: 0.24 },
			{
				angle: [50, 58],
				rise: 0.06,
				level: 0.1,
				light: 0.36,
				wander: 0.22,
				flat: true,
			},
			{ angle: [44, 52], rise: 0.08, level: 0, light: 0.38, wander: 0.18 },
		],
		girth: 0.021,
		tip: 0.01,
	},
	foliage: {
		long: 0.92,
		wide: 1.62,
		within: 3.0,
		per: 1.6,
		angle: 45,
		hang: -0.2,
		level: 0.4,
		droop: -0.05,
		placement: "tips",
	},
	falling: { outer: -0.9, top: -0.4, chance: 0.4 },
	year: { bronze: 0.1, bare: 0.04 },
	look: {
		fresh: [0.27, 0.38, 0.22],
		leaf: [0.18, 0.28, 0.175],
		turn: [
			[0.36, 0.32, 0.21],
			[0.44, 0.32, 0.21],
			[0.4, 0.28, 0.21],
		],
		through: 0.14,
		glows: 25,
		bark: {
			...furrowed,
			kind: "pine",
			dark: [0.14, 0.13, 0.12],
			pale: [0.36, 0.34, 0.31],
			grain: [10, 4.5],
			plates: 0.95,
			foot: 0.22,
		},
	},
	spray: {
		tufts: 64,
		needle: [0.11, 0.17],
		thick: 0.0042,
		many: 40,
		shoot: 0.08,
		spread: [16, 78],
		pad: true,
		// (As its lying card: ./cards.ts.)
		deep: 2.1,
		far: { cover: 0.334, light: 0.515 },
	},
};

/** Japanese red pine (Akamatsu): taller, russet upper bark, flat cloud layers along spreading tip limbs. */
export const redPine: Species = {
	...pine,
	seed: 83,
	habit: {
		...pine.habit,
		height: 12.8,
		stems: { count: 1, apart: 0, lean: 4 },
		crown: {
			base: 0.48,
			wide: 0.32,
			outline: [0.68, 0.96, 1, 0.92, 0.72, 0.36],
			skin: 0.45,
			tiers: { count: 4, thick: 0.54 },
		},
		leader: { until: 0.92, forks: 3, spread: 50, wander: 0.13 },
		girth: 0.015,
	},
	foliage: {
		...pine.foliage,
		// (Of the shape of the black pine's, whose picture and sprigs these are.)
		long: 0.886,
		wide: 1.56,
		per: 1.5,
	},
	look: {
		...pine.look,
		leaf: [0.2, 0.31, 0.18],
		bark: {
			...pine.look.bark,
			upper: [0.54, 0.33, 0.22],
			above: 4.2,
		},
	},
};

/** Japanese larch (Karamatsu): golden-angle soft deciduous needle puffs turning gold in autumn. */
export const larch: Species = {
	...cedar,
	kind: Kind.larch,
	seed: 191,
	habit: {
		...cedar.habit,
		height: 15,
		crown: {
			base: 0.27,
			wide: 0.22,
			outline: [0.8, 1, 0.92, 0.72, 0.46, 0.1],
			skin: 0.24,
		},
		leader: { until: 1, forks: 0, spread: 0, wander: 0.02 },
		buds: { per: 2, turn: 137.5, sprout: 0.88 },
		limbs: [
			{
				angle: [54, 90],
				rise: 0.03,
				level: 0.08,
				light: 0.08,
				wander: 0.09,
				flat: true,
			},
			{
				angle: [42, 54],
				rise: -0.02,
				level: 0.12,
				light: 0.12,
				wander: 0.09,
			},
		],
		girth: 0.012,
		tip: 0.008,
	},
	foliage: {
		long: 1.24,
		wide: 1.24,
		within: 3.6,
		per: 1.0,
		angle: 50,
		hang: 0.18,
		level: 0.3,
		droop: 0.16,
		spurs: 2,
		crossed: true,
		placement: "crown",
	},
	falling: { outer: -0.4, top: 0.4, chance: 0.7 },
	year: { flush: [0.4, 0.8], turn: [2.1, 2.6], fall: [2.55, 3.05] },
	look: {
		fresh: [0.46, 0.56, 0.28],
		leaf: [0.3, 0.43, 0.22],
		turn: [
			[0.64, 0.58, 0.26],
			[0.76, 0.56, 0.24],
			[0.62, 0.42, 0.22],
		],
		through: 0.44,
		glows: 25,
		bark: {
			...furrowed,
			kind: "pine",
			dark: [0.26, 0.22, 0.19],
			pale: [0.46, 0.39, 0.33],
			grain: [16, 2.6],
			plates: 0.35,
		},
	},
	spray: {
		tufts: 620,
		needle: [0.024, 0.038],
		thick: 0.0026,
		many: 22,
		shoot: 0.006,
		spread: [28, 82],
		far: { cover: 0.214, light: 0.425 },
	},
};
