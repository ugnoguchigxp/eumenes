import type { close } from "./nearness";

/** How far along a leaf from its foot (0) to its end (1), and how far aside, 1 where it is widest. */
type Corner = readonly [along: number, aside: number];

/**
 * A leaf's outline, the same for the pictures on the cards (./sprays.ts) as for the solid leaves close by
 * (./sprig-forms.ts).
 */
export type Blade = {
	/** One half of it, from the first corner after the foot to where the midrib ends, for each form. */
	half: Record<keyof typeof close.forms, readonly Corner[]>;
	/** Where on the midrib its triangles meet. */
	heart: number;
	/** How steeply its halves rise from the midrib, and how far what is out from the foot hangs. */
	fold: number;
	hang: number;
};

/** Corners given by the turn from the midrib, in degrees, and how far off the foot they are. */
function round(corners: readonly (readonly [turn: number, far: number])[]) {
	const at = corners.map(([turn, far]) => {
		const angle = (turn * Math.PI) / 180;
		return [Math.cos(angle) * far, Math.sin(angle) * far] as const;
	});
	const widest = Math.max(...at.map(([, aside]) => aside));
	return at.map(([along, aside]): Corner => [along, aside / widest]);
}

export const blades = {
	/** Beech, zelkova, cherry, birch. */
	ovate: {
		half: {
			fine: [
				[0.12, 0.6],
				[0.36, 1],
				[0.62, 0.84],
				[0.85, 0.36],
				[1, 0],
			],
			plain: [
				[0.36, 1],
				[0.62, 0.84],
				[1, 0],
			],
			coarse: [
				[0.45, 1.14],
				[1, 0],
			],
		},
		heart: 0.4,
		fold: 0.45,
		hang: 0.2,
	},
	/** A maple's hand of seven narrow fingers, cut deep. */
	palm: {
		half: {
			fine: round([
				[142, 0.2],
				[126, 0.42],
				[112, 0.21],
				[94, 0.4],
				[81, 0.76],
				[72, 0.42],
				[60, 0.26],
				[50, 0.5],
				[40, 0.93],
				[31, 0.52],
				[20, 0.31],
				[10.5, 0.56],
				[0, 1],
			]),
			plain: round([
				[126, 0.42],
				[106, 0.25],
				[81, 0.78],
				[60, 0.36],
				[40, 0.94],
				[20, 0.42],
				[0, 1],
			]),
			coarse: round([
				[84, 0.76],
				[62, 0.46],
				[40, 0.94],
				[20, 0.5],
				[0, 1],
			]),
		},
		heart: 0.06,
		fold: 0.12,
		hang: 0.26,
	},
	/** A ginkgo's fan, wavy along its edge and cut in the middle. */
	fan: {
		half: {
			fine: round([
				[64, 0.34],
				[58, 0.92],
				[46, 1.01],
				[34, 0.97],
				[22, 1.03],
				[8, 1],
				[0, 0.64],
			]),
			plain: round([
				[59, 0.93],
				[38, 1.02],
				[9, 1.02],
				[0, 0.66],
			]),
			coarse: round([
				[56, 0.95],
				[20, 1.02],
				[0, 0.9],
			]),
		},
		heart: 0.05,
		fold: 0.16,
		hang: 0.14,
	},
	/** A cedar's shoot, set all round with short needles. */
	tail: {
		half: {
			fine: [
				[0.06, 0.5],
				[0.2, 1],
				[0.22, 0.55],
				[0.38, 0.98],
				[0.4, 0.5],
				[0.56, 0.9],
				[0.58, 0.44],
				[0.74, 0.76],
				[0.76, 0.34],
				[0.9, 0.5],
				[1, 0],
			],
			plain: [
				[0.18, 0.96],
				[0.58, 0.84],
				[1, 0],
			],
			coarse: [
				[0.36, 0.98],
				[1, 0],
			],
		},
		heart: 0.42,
		fold: 0.9,
		hang: 0.24,
	},
	/** A cypress's flat spray of scaly twigs. */
	frond: {
		half: {
			fine: round([
				[62, 0.24],
				[56, 0.5],
				[46, 0.26],
				[41, 0.72],
				[32, 0.36],
				[27, 0.88],
				[19, 0.44],
				[14, 0.97],
				[7, 0.5],
				[0, 1],
			]),
			plain: round([
				[55, 0.52],
				[44, 0.32],
				[36, 0.82],
				[25, 0.44],
				[15, 0.96],
				[7, 0.52],
				[0, 1],
			]),
			coarse: round([
				[46, 0.62],
				[31, 0.42],
				[18, 0.94],
				[0, 0.66],
			]),
		},
		heart: 0.04,
		fold: 0.2,
		hang: 0.3,
	},
} as const satisfies Record<string, Blade>;
export type BladeName = keyof typeof blades;
