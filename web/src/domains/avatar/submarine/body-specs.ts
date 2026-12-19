import { bigSpecs } from "./body-big";
import type { Spec, Writer } from "./bodies";
import type { Species } from "./life";

/**
 * The outline of each animal, one unit long along +x (tail at -0.5, head at +0.5): its height
 * and width along the body, its fins, and the small parts added to it. Marks: 1 fins, 2 glowing
 * lures, 3 dark mouths and eyes, 4 pale patches.
 */

const tail = (
	spread: number,
	back: number,
	horizontal: boolean,
): Spec["fins"] => {
	const p = (x: number, y: number) =>
		horizontal ? ([x, 0, y] as const) : ([x, y, 0] as const);
	// At the tail's end: the body narrows to its stock at -0.5.
	const x = (along: number) => -0.47 - along;
	return [
		{ points: [p(x(0), 0), p(x(back), spread), p(x(back * 0.55), 0)], mark: 1 },
		{
			points: [p(x(0), 0), p(x(back * 0.55), 0), p(x(back), -spread)],
			mark: 1,
		},
	];
};

/** A fine tentacle hanging from a point, as a thin triangle that tapers to its tip. */
function curtain(w: Writer, x: number, reach: number, lean: number) {
	const start = w.positions.length / 3;
	const tip = x - lean * 2;
	for (const [px, py] of [
		[x - 0.0025, -0.004],
		[x + 0.0025, -0.004],
		[tip, -reach],
	] as const) {
		w.positions.push(px, py, lean);
		w.along.push(px + 0.5);
		w.marks.push(4);
	}
	w.index.push(start, start + 1, start + 2);
}

/** A squid, mantle first: fins at its tip, eyes, and arms behind; the giant has long tentacles. */
function squid(arms: number, tentacles: number): Spec {
	return {
		height: [
			[0, 0.03],
			[0.27, 0.034],
			[0.32, 0.05],
			[0.45, 0.06],
			[0.8, 0.055],
			[0.95, 0.03],
			[1, 0.005],
		],
		width: [
			[0, 1],
			[1, 1],
		],
		fins: [
			{
				points: [
					[0.49, 0, 0.005],
					[0.3, 0, 0.14],
					[0.16, 0, 0.03],
				],
				mark: 1,
				mirror: true,
			},
		],
		extras: (w) => {
			w.ball([-0.2, 0.025, 0.035], 0.016, 3);
			w.ball([-0.2, 0.025, -0.035], 0.016, 3);
			for (let k = 0; k < 8; k++) {
				const a = (k / 8) * Math.PI * 2;
				w.rod(
					[-0.22, Math.cos(a) * 0.02, Math.sin(a) * 0.02],
					[-0.22 - arms, Math.cos(a) * 0.05, Math.sin(a) * 0.05],
					0.007,
					1,
				);
			}
			if (tentacles)
				for (const z of [0.012, -0.012])
					w.rod([-0.22, 0, z], [-0.22 - arms - tentacles, 0, z * 3], 0.005, 1);
		},
	};
}

export const specs: Record<Exclude<Species, "jelly">, Spec> = {
	fish: {
		height: [
			[0, 0.015],
			[0.12, 0.03],
			[0.4, 0.11],
			[0.7, 0.12],
			[0.9, 0.08],
			[1, 0.02],
		],
		width: [
			[0, 0.4],
			[1, 0.42],
		],
		fins: [
			...tail(0.13, 0.1, false),
			{
				points: [
					[0.12, 0.1, 0],
					[0.05, 0.16, 0],
					[-0.04, 0.09, 0],
				],
				mark: 1,
			},
		],
	},
	tuna: {
		height: [
			[0, 0.012],
			[0.1, 0.025],
			[0.35, 0.12],
			[0.65, 0.135],
			[0.88, 0.09],
			[1, 0.03],
		],
		width: [
			[0, 0.6],
			[1, 0.65],
		],
		fins: [
			...tail(0.2, 0.08, false),
			{
				points: [
					[0.16, 0.12, 0],
					[0.06, 0.2, 0],
					[0.02, 0.11, 0],
				],
				mark: 1,
			},
			{
				points: [
					[0.2, -0.06, 0.06],
					[0.05, -0.12, 0.16],
					[0.14, -0.07, 0.05],
				],
				mark: 1,
				mirror: true,
			},
		],
	},
	dolphin: {
		// A long beak under the round melon of the forehead, a body that thickens behind the
		// head and narrows to a deep, flattened tail stock, a hooked dorsal fin, curved
		// flippers, and flukes swept back like a crescent with a notch between them.
		height: [
			[0, 0.01],
			[0.06, 0.02],
			[0.2, 0.042],
			[0.4, 0.082],
			[0.58, 0.104],
			[0.72, 0.1],
			[0.82, 0.086],
			[0.88, 0.07],
			[0.915, 0.045],
			[0.935, 0.024],
			[0.97, 0.018],
			[1, 0.01],
		],
		width: [
			[0, 0.45],
			[0.25, 0.6],
			[0.5, 0.9],
			[0.85, 0.95],
			[1, 0.85],
		],
		centre: [
			[0, 0.012],
			[0.25, 0.014],
			[0.5, 0.006],
			[0.8, 0],
			[0.9, -0.012],
			[0.935, -0.026],
			[1, -0.03],
		],
		fins: [
			{
				points: [
					[0.07, 0.098, 0],
					[0.01, 0.15, 0],
					[-0.05, 0.19, 0],
					[-0.1, 0.205, 0],
					[-0.08, 0.16, 0],
					[-0.08, 0.1, 0],
				],
				mark: 1,
			},
			{
				points: [
					[0.27, -0.055, 0.06],
					[0.22, -0.09, 0.12],
					[0.13, -0.12, 0.18],
					[0.15, -0.09, 0.12],
					[0.2, -0.06, 0.05],
				],
				mark: 1,
				mirror: true,
			},
			{
				points: [
					[-0.47, 0.012, 0],
					[-0.5, 0.012, 0.06],
					[-0.56, 0.012, 0.13],
					[-0.61, 0.012, 0.15],
					[-0.585, 0.012, 0.08],
					[-0.555, 0.012, 0.012],
				],
				mark: 1,
				mirror: true,
			},
		],
		extras: (w, size) => {
			const [h, wd, c] = size(0.885);
			for (const side of [1, -1])
				w.ball([0.385, c - h * 0.15, side * wd * 0.92], 0.007, 3);
			// The line of the mouth, from the beak's tip back under the eye.
			for (const side of [1, -1])
				w.rod(
					[0.38, c - h * 0.5, side * wd * 0.6],
					[0.49, -0.033, side * 0.008],
					0.002,
					3,
				);
		},
	},
	humpback: {
		// A broad flat head with knobs on its top and a lower jaw that juts a little, pale
		// grooves down the throat, a small hump of a dorsal fin, very long pale flippers, and
		// broad flukes with a ragged trailing edge.
		height: [
			[0, 0.012],
			[0.08, 0.025],
			[0.25, 0.058],
			[0.45, 0.092],
			[0.6, 0.104],
			[0.75, 0.1],
			[0.88, 0.08],
			[0.96, 0.055],
			[1, 0.022],
		],
		width: [
			[0, 0.7],
			[0.3, 0.95],
			[0.6, 1.05],
			[0.85, 1.15],
			[1, 1.1],
		],
		centre: [
			[0, 0.012],
			[0.3, 0.012],
			[0.6, 0],
			[0.85, -0.01],
			[1, -0.016],
		],
		fins: [
			{
				points: [
					[-0.47, 0.012, 0],
					[-0.52, 0.012, 0.09],
					[-0.59, 0.014, 0.18],
					[-0.635, 0.012, 0.19],
					[-0.605, 0.012, 0.13],
					[-0.62, 0.012, 0.09],
					[-0.59, 0.012, 0.05],
					[-0.565, 0.012, 0.01],
				],
				mark: 1,
				mirror: true,
			},
			{
				points: [
					[-0.15, 0.083, 0],
					[-0.19, 0.11, 0],
					[-0.235, 0.112, 0],
					[-0.26, 0.078, 0],
				],
				mark: 1,
			},
			{
				points: [
					[0.22, -0.06, 0.08],
					[0.17, -0.08, 0.19],
					[0.06, -0.11, 0.31],
					[-0.07, -0.135, 0.4],
					[-0.05, -0.12, 0.35],
					[0.07, -0.09, 0.21],
					[0.14, -0.065, 0.075],
				],
				mark: 4,
				mirror: true,
			},
		],
		extras: (w, size) => {
			for (let i = 0; i < 9; i++) {
				const t = 0.8 + (i % 5) * 0.042;
				const [h, wd, c] = size(t);
				const across = i < 5 ? 0 : ((i - 5) % 2 ? 1 : -1) * wd * 0.35;
				w.ball([t - 0.5, c + h * 0.97, across], 0.009, 1);
			}
			for (let k = -3; k <= 3; k++) {
				const [h, wd, c] = size(0.75);
				w.rod(
					[0.16, c - h * 0.96, k * wd * 0.09],
					[0.47, -0.05, k * wd * 0.07],
					0.004,
					4,
				);
			}
			const [h, wd, c] = size(0.86);
			for (const side of [1, -1])
				w.ball([0.36, c - h * 0.35, side * wd * 0.95], 0.008, 3);
		},
	},
	sperm: {
		// The great square head, the narrow lower jaw beneath it, a low hump and a row of
		// knuckles down the back to the tail, small flippers and wide triangular flukes.
		height: [
			[0, 0.012],
			[0.1, 0.028],
			[0.3, 0.065],
			[0.5, 0.09],
			[0.62, 0.1],
			[0.7, 0.11],
			[0.95, 0.115],
			[0.99, 0.105],
			[1, 0.03],
		],
		width: [
			[0, 0.7],
			[0.5, 0.9],
			[0.65, 0.75],
			[1, 0.62],
		],
		square: [
			[0, 2],
			[0.6, 2],
			[0.75, 3.6],
			[1, 3.6],
		],
		centre: [
			[0, 0.01],
			[0.6, 0],
			[0.75, 0.01],
			[1, 0.015],
		],
		fins: [
			{
				points: [
					[-0.47, 0.012, 0],
					[-0.54, 0.012, 0.1],
					[-0.62, 0.012, 0.17],
					[-0.6, 0.012, 0.11],
					[-0.575, 0.012, 0.01],
				],
				mark: 1,
				mirror: true,
			},
			{
				points: [
					[-0.1, 0.075, 0],
					[-0.15, 0.1, 0],
					[-0.21, 0.075, 0],
				],
				mark: 1,
			},
			{
				points: [
					[0.2, -0.07, 0.07],
					[0.1, -0.1, 0.12],
					[0.14, -0.07, 0.06],
				],
				mark: 1,
				mirror: true,
			},
		],
		extras: (w, size) => {
			w.rod([0.1, -0.1, 0], [0.42, -0.1, 0], 0.012, 4);
			for (let i = 0; i < 5; i++) {
				const t = 0.24 - i * 0.04;
				const [h, , c] = size(t);
				w.ball([t - 0.5, c + h * 0.95, 0], 0.01, 1);
			}
			for (const side of [1, -1]) w.ball([0.16, -0.06, side * 0.07], 0.008, 3);
		},
	},
	angler: {
		height: [
			[0, 0.02],
			[0.15, 0.08],
			[0.5, 0.2],
			[0.75, 0.24],
			[0.95, 0.18],
			[1, 0.05],
		],
		width: [
			[0, 0.85],
			[1, 0.95],
		],
		fins: [
			...tail(0.1, 0.08, false),
			{
				points: [
					[0.46, -0.04, 0.2],
					[0.5, -0.18, 0.21],
					[0.5, 0.06, 0.2],
				],
				mark: 3,
				mirror: true,
			},
		],
		extras: (w) => {
			w.rod([0.25, 0.22, 0], [0.12, 0.4, 0], 0.008, 1);
			w.ball([0.12, 0.42, 0], 0.035, 2);
		},
	},
	gulper: {
		height: [
			[0, 0.01],
			[0.3, 0.03],
			[0.7, 0.04],
			[0.85, 0.06],
			[1, 0.12],
		],
		width: [
			[0, 0.8],
			[0.8, 1],
			[1, 1.4],
		],
		fins: [
			{
				points: [
					[0.5, 0, 0],
					[0.42, 0.09, 0],
					[0.42, -0.09, 0],
				],
				mark: 3,
			},
		],
		extras: (w) => w.ball([-0.49, 0, 0], 0.02, 2),
	},
	squid: squid(0.45, 0),
	giantsquid: squid(0.7, 0.85),
	siphonophore: {
		// A colony strung on one stem: a lit float at its head, a cluster of clear swimming
		// bells behind it, then the stem, and from it at every step a little lit knot with a
		// curtain of fine tentacles hanging under it, longer towards the middle.
		height: [
			[0, 0.003],
			[1, 0.003],
		],
		width: [
			[0, 1],
			[1, 1],
		],
		fins: [],
		extras: (w) => {
			w.ball([0.485, 0.004, 0], 0.012, 2);
			for (let i = 0; i < 7; i++)
				w.ball([0.455 - i * 0.022, 0.011 * (i % 2 ? 1 : -1), 0], 0.017, 4);
			for (let k = 0; k < 16; k++) {
				const x = 0.27 - k * 0.048;
				w.ball([x, 0, 0], 0.006, k % 2 ? 4 : 2);
				const reach = 0.07 + 0.12 * Math.sin(((k + 1) / 17) * Math.PI);
				for (const lean of [-0.012, 0, 0.012]) curtain(w, x, reach, lean);
			}
		},
	},
	...bigSpecs,
};
