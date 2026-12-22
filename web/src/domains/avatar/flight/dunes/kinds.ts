import type { DuneKind } from "./sand";

/** The dunes that lie in the sand sea (./sand.ts lays them). Lengths in metres. */
const great = { size: 8192, cells: 1024, lean: 0.3 } as const;

export const greatDunes = {
	/** Long, high waves, their crests swinging to and fro. */
	waves: {
		...great,
		swells: [
			{
				length: 1250,
				high: 150,
				uneven: 0.75,
				horns: 0.75,
				wander: 1.3,
			},
		],
	},
	/** Broad backs, the highest there are, with waves of their own on them. */
	backs: {
		...great,
		swells: [
			{
				length: 1800,
				high: 125,
				uneven: 0.7,
				horns: 0.55,
				wander: 1.1,
			},
			{
				length: 640,
				high: 34,
				uneven: 0.9,
				horns: 0.6,
				wander: 1.4,
			},
		],
	},
	/** Shorter waves broken up into crescents. */
	crescents: {
		...great,
		swells: [
			{
				length: 900,
				high: 105,
				uneven: 0.85,
				horns: 1,
				wander: 1.1,
			},
		],
	},
} as const satisfies Record<string, DuneKind>;
export type GreatDune = keyof typeof greatDunes;

/** The low dunes that lie over the great ones and between them. */
export const smallDunes: DuneKind = {
	size: 2048,
	cells: 512,
	lean: 0.3,
	swells: [
		{
			length: 230,
			high: 28,
			uneven: 0.85,
			horns: 0.9,
			wander: 1.3,
		},
	],
};
