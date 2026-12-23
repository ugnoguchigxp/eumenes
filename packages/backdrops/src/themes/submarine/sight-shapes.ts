import type { SightKind } from "./order";

/**
 * How the boat passes each kind of sight: how long the sight is and how far off the boat goes
 * by, how high above the floor it keeps and looks, the ground the sight stands on, and at what
 * depths it lies.
 */

export type Shape = {
	half: (variant: number, pose: number) => number;
	distance: (variant: number, pose: number) => number;
	clearance: number;
	focus: number;
	flat: number;
	mode: number;
	/** Metres past its middle that all of it lies behind the boat, where that is further than the pass goes. */
	behind?: number;
	depth: {
		shallow?: readonly [number, number];
		deep?: readonly [number, number];
	};
};
const warshipLength = [150, 100, 120];
const warshipBeam = [26, 11, 17];
export const shapes: Record<SightKind, Shape> = {
	city: {
		// A wide city looked down on: the boat glides high over its edge, above every roof.
		half: () => 0,
		distance: () => 40,
		clearance: 31,
		focus: 2,
		flat: 90,
		mode: 0,
		behind: 96,
		depth: { shallow: [70, 120] },
	},
	ancient: {
		half: () => 26,
		distance: () => 22,
		clearance: 9,
		focus: 5,
		flat: 48,
		mode: 0,
		depth: { shallow: [30, 340], deep: [800, 2000] },
	},
	abyss: {
		half: () => 0,
		distance: () => 22,
		clearance: 6,
		focus: 1,
		flat: 20,
		mode: 2,
		depth: { deep: [1500, 3200] },
	},
	galleon: {
		half: () => 10,
		distance: () => 18,
		clearance: 7,
		focus: 4,
		flat: 30,
		mode: 0,
		depth: { shallow: [25, 420], deep: [900, 2600] },
	},
	warship: {
		// Broken in two, the bow lies a gap apart and swung aside: go round wider.
		half: (variant, pose) =>
			warshipLength[variant]! / 2 - 10 + (pose === 2 ? 14 : 0),
		distance: (variant, pose) =>
			(pose === 1 ? 30 : warshipBeam[variant]! / 2) + (pose === 2 ? 30 : 13),
		clearance: 10,
		focus: 6,
		flat: 90,
		mode: 0,
		depth: { deep: [700, 2400] },
	},
	alien: {
		half: (variant) => (variant === 0 ? 0 : 10),
		distance: (variant) => (variant === 0 ? 30 : 24),
		clearance: 8,
		focus: 4,
		flat: 40,
		mode: 3,
		depth: { deep: [1500, 3000] },
	},
	volcano: {
		half: () => 0,
		distance: () => 44,
		clearance: 7,
		focus: 20,
		flat: 0,
		mode: 1,
		behind: 78,
		depth: { deep: [1000, 2600] },
	},
	reef: {
		half: () => 12,
		distance: () => 14,
		clearance: 4,
		focus: 1,
		flat: 30,
		mode: 0,
		depth: { shallow: [16, 32] },
	},
};
