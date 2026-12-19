import type { Spec, Writer } from "./bodies";

/**
 * The large animals met on the way, one unit long along +x (tail at -0.5, head at +0.5), as the
 * others in body-specs: the sunfish, the whale shark, the manta, the sea turtle, the hammerhead
 * and the oarfish. They pass close to the window, so their fins are curved outlines and their
 * patterns (spots, seams, ridges) are drawn on the body.
 */

type P = readonly [number, number, number];
type Fin = Spec["fins"][number];
type Size = (t: number) => [number, number, number, number];

/** A fin fanned from a root inside it round its outline: the outline must be seen whole from the root. */
const blade = (root: P, outline: P[], mark = 1, mirror = false): Fin => ({
	points: [root, ...outline, outline[0]!],
	mark,
	mirror,
});

/** A long fin between two edges, both from its root to its tip, as a strip of quads. */
function ribbon(lead: P[], trail: P[], mark = 1, mirror = false): Fin[] {
	const fins: Fin[] = [];
	for (let i = 0; i + 1 < lead.length; i++)
		fins.push({
			points: [lead[i]!, lead[i + 1]!, trail[i + 1]!, trail[i]!],
			mark,
			mirror,
		});
	return fins;
}

/** A point on the body's skin at `t` along it, `a` round it (0 the right side, pi/2 the back). */
function skin(
	size: Size,
	t: number,
	a: number,
	out = 1.01,
): [number, number, number] {
	// The same cross-section as the body's own, squarer toward a whale shark's head.
	const [h, wd, c, power] = size(t);
	const s = Math.sin(a);
	const k = Math.cos(a);
	return [
		t - 0.5,
		c + Math.sign(s) * Math.abs(s) ** (2 / power) * h * out,
		Math.sign(k) * Math.abs(k) ** (2 / power) * wd * out,
	];
}

/** A thin line round the body at `t`, from `a0` to `a1`. */
function girth(
	w: Writer,
	size: Size,
	t: number,
	a0: number,
	a1: number,
	r: number,
	mark: number,
) {
	const n = 7;
	for (let i = 0; i < n; i++) {
		const a = a0 + ((a1 - a0) * i) / n;
		const b = a0 + ((a1 - a0) * (i + 1)) / n;
		w.rod(skin(size, t, a), skin(size, t, b), r, mark);
	}
}

/** A thin line along the body at `a` round it, from `t0` to `t1`. */
function seam(
	w: Writer,
	size: Size,
	t0: number,
	t1: number,
	a: number,
	r: number,
	mark: number,
) {
	const n = 8;
	for (let i = 0; i < n; i++)
		w.rod(
			skin(size, t0 + ((t1 - t0) * i) / n, a),
			skin(size, t0 + ((t1 - t0) * (i + 1)) / n, a),
			r,
			mark,
		);
}

/** Both sides of a point. */
const both = (p: [number, number, number]): [number, number, number][] => [
	p,
	[p[0], p[1], -p[2]],
];

export const bigSpecs = {
	sunfish: {
		// A tall, flat disc cut off behind by the scalloped rudder of its tail, a long narrow fin
		// above and below it, a small round mouth and pale blotches on grey.
		height: [
			[0, 0.3],
			[0.08, 0.36],
			[0.35, 0.4],
			[0.65, 0.37],
			[0.85, 0.27],
			[0.95, 0.15],
			[1, 0.05],
		],
		width: [
			[0, 0.18],
			[0.5, 0.28],
			[0.9, 0.34],
			[1, 0.5],
		],
		fins: [
			...ribbon(
				[
					[-0.17, 0.34, 0],
					[-0.22, 0.6, 0],
					[-0.29, 0.83, 0],
					[-0.34, 0.97, 0],
				],
				[
					[-0.45, 0.28, 0],
					[-0.44, 0.58, 0],
					[-0.42, 0.81, 0],
					[-0.37, 0.96, 0],
				],
			),
			...ribbon(
				[
					[-0.17, -0.34, 0],
					[-0.22, -0.6, 0],
					[-0.29, -0.83, 0],
					[-0.34, -0.97, 0],
				],
				[
					[-0.45, -0.28, 0],
					[-0.44, -0.58, 0],
					[-0.42, -0.81, 0],
					[-0.37, -0.96, 0],
				],
			),
			// The clavus: a rudder of soft lobes where a tail would be.
			...ribbon(
				Array.from({ length: 9 }, (_, k): P => [-0.49, 0.3 - k * 0.075, 0]),
				Array.from({ length: 9 }, (_, k): P => [
					k % 2 ? -0.56 : -0.6,
					(0.3 - k * 0.075) * 1.08,
					0,
				]),
			),
			blade(
				[0.14, 0, 0.1],
				[
					[0.16, 0.05, 0.1],
					[0.08, 0.075, 0.14],
					[0.03, 0.03, 0.155],
					[0.05, -0.02, 0.14],
					[0.14, -0.03, 0.1],
				],
				1,
				true,
			),
		],
		extras: (w, size) => {
			for (const p of both([0.36, 0.11, 0.078])) w.ball(p, 0.026, 3);
			for (const p of both([0.21, 0.02, 0.1])) w.ball(p, 0.014, 3);
			w.ball([0.5, -0.005, 0], 0.024, 3);
			for (let i = 0; i < 26; i++) {
				// Two unrelated sequences, so the blotches lie scattered and not in a line.
				const t = 0.12 + 0.72 * ((i * 0.7548777) % 1);
				const a = -1.1 + 2.2 * ((i * 0.5698403) % 1);
				const [x, y, z] = skin(size, t, a, 0.93);
				w.ball([x, y, i % 2 ? z : -z], 0.016 + 0.01 * ((i * 0.27) % 1), 4);
			}
		},
	},
	whaleshark: {
		// A wide, flat head with its mouth across the front, ridges along the back, a tall
		// crescent tail, long pectoral fins, and pale spots in rows on the dark back.
		height: [
			[0, 0.014],
			[0.1, 0.03],
			[0.35, 0.085],
			[0.6, 0.105],
			[0.85, 0.09],
			[0.96, 0.062],
			[1, 0.032],
		],
		width: [
			[0, 0.8],
			[0.6, 1.15],
			[0.85, 1.6],
			[1, 1.9],
		],
		square: [
			[0, 2],
			[0.7, 2],
			[0.95, 3],
			[1, 3],
		],
		fins: [
			blade(
				[-0.47, 0, 0],
				[
					[-0.45, 0.02, 0],
					[-0.53, 0.12, 0],
					[-0.62, 0.24, 0],
					[-0.6, 0.16, 0],
					[-0.555, 0.05, 0],
					[-0.55, 0, 0],
					[-0.56, -0.06, 0],
					[-0.6, -0.15, 0],
					[-0.54, -0.09, 0],
					[-0.45, -0.02, 0],
				],
			),
			blade(
				[-0.06, 0.08, 0],
				[
					[0.04, 0.1, 0],
					[-0.02, 0.17, 0],
					[-0.1, 0.23, 0],
					[-0.13, 0.22, 0],
					[-0.13, 0.15, 0],
					[-0.15, 0.08, 0],
				],
			),
			blade(
				[-0.31, 0.03, 0],
				[
					[-0.27, 0.045, 0],
					[-0.32, 0.09, 0],
					[-0.355, 0.085, 0],
					[-0.36, 0.04, 0],
				],
			),
			blade(
				[-0.31, -0.03, 0],
				[
					[-0.27, -0.045, 0],
					[-0.33, -0.085, 0],
					[-0.36, -0.08, 0],
					[-0.36, -0.035, 0],
				],
			),
			...ribbon(
				[
					[0.22, -0.06, 0.1],
					[0.16, -0.09, 0.22],
					[0.06, -0.13, 0.34],
					[-0.03, -0.155, 0.41],
				],
				[
					[0.12, -0.06, 0.09],
					[0.07, -0.08, 0.2],
					[0.0, -0.11, 0.3],
					[-0.05, -0.15, 0.39],
				],
				1,
				true,
			),
			blade(
				[0.495, -0.03, 0],
				[
					[0.505, -0.015, 0.1],
					[0.51, -0.01, 0],
					[0.505, -0.015, -0.1],
					[0.49, -0.042, -0.09],
					[0.49, -0.045, 0],
					[0.49, -0.042, 0.09],
				],
				3,
			),
		],
		extras: (w, size) => {
			for (const p of both([0.43, 0.004, 0.128])) w.ball(p, 0.009, 3);
			// Three ridges a side along the back.
			for (const a of [0.75, 1.1, Math.PI / 2])
				for (const side of a === Math.PI / 2 ? [a] : [a, Math.PI - a])
					seam(w, size, 0.25, 0.86, side, 0.006, 0);
			// Rows of pale spots, the rows set off from each other, and faint bars between.
			for (let k = 0; k < 13; k++) {
				const t = 0.2 + k * 0.055;
				for (let j = 0; j < 8; j++) {
					const a = 0.25 + (j + (k % 2) * 0.5) * ((Math.PI - 0.5) / 8);
					w.ball(skin(size, t, a), 0.0075, 4);
				}
				if (k % 2 && k < 12)
					girth(w, size, t + 0.027, 0.35, Math.PI - 0.35, 0.003, 4);
			}
		},
	},
	manta: {
		// A flat body between wide swept wings, their front edges curved and their tips pointed,
		// two curled horns either side of the wide mouth, pale shoulders and a thin tail.
		height: [
			[0, 0.02],
			[0.2, 0.045],
			[0.5, 0.06],
			[0.85, 0.05],
			[1, 0.035],
		],
		width: [
			[0, 1.4],
			[0.5, 1.8],
			[1, 2],
		],
		fins: [
			blade(
				[0, 0, 0.06],
				[
					[0.32, 0, 0.07],
					[0.28, 0.005, 0.3],
					[0.18, 0.015, 0.55],
					[0.04, 0.03, 0.78],
					[-0.12, 0.04, 0.98],
					[-0.2, 0.03, 0.9],
					[-0.2, 0.02, 0.7],
					[-0.22, 0.01, 0.45],
					[-0.28, 0, 0.2],
					[-0.34, 0, 0.07],
				],
				0,
				true,
			),
			blade(
				[0.1, 0.026, 0.2],
				Array.from({ length: 12 }, (_, k): P => {
					// A soft patch on each shoulder, longer across the wing than along it.
					const u = (k / 12) * Math.PI * 2;
					return [0.1 + Math.cos(u) * 0.055, 0.026, 0.2 + Math.sin(u) * 0.1];
				}),
				4,
				true,
			),
			blade(
				[0.47, -0.01, 0.09],
				[
					[0.44, 0, 0.075],
					[0.56, -0.01, 0.07],
					[0.61, -0.035, 0.085],
					[0.58, -0.05, 0.11],
					[0.5, -0.03, 0.125],
				],
				3,
				true,
			),
			blade(
				[0.49, -0.015, 0],
				[
					[0.505, -0.005, 0.07],
					[0.505, -0.005, -0.07],
					[0.49, -0.03, -0.065],
					[0.49, -0.03, 0.065],
				],
				3,
			),
			blade(
				[-0.47, 0.02, 0],
				[
					[-0.44, 0.03, 0],
					[-0.49, 0.07, 0],
					[-0.52, 0.03, 0],
				],
			),
		],
		extras: (w) => {
			for (const p of both([0.42, 0.03, 0.1])) w.ball(p, 0.012, 3);
			w.rod([-0.48, 0, 0], [-0.88, 0.01, 0], 0.008, 1);
		},
	},
	turtle: {
		// A domed shell of plates with seams between them, a beaked head, long front flippers
		// curved back like wings, and short rear ones.
		height: [
			[0, 0.01],
			[0.1, 0.04],
			[0.3, 0.085],
			[0.6, 0.095],
			[0.78, 0.07],
			[0.84, 0.03],
			[0.9, 0.045],
			[0.96, 0.04],
			[1, 0.02],
		],
		width: [
			[0, 1.6],
			[0.3, 2.6],
			[0.72, 2.6],
			[0.84, 1.1],
			[1, 1.05],
		],
		fins: [
			...ribbon(
				[
					[0.25, 0, 0.17],
					[0.25, 0.004, 0.3],
					[0.19, 0.008, 0.45],
					[0.08, 0.004, 0.6],
					[-0.06, 0, 0.7],
				],
				[
					[0.13, 0, 0.17],
					[0.13, 0, 0.28],
					[0.09, 0, 0.4],
					[0.02, 0, 0.53],
					[-0.07, 0, 0.66],
				],
				1,
				true,
			),
			blade(
				[-0.28, 0, 0.12],
				[
					[-0.24, 0, 0.13],
					[-0.32, 0, 0.25],
					[-0.38, 0, 0.28],
					[-0.4, 0, 0.2],
					[-0.34, 0, 0.11],
				],
				1,
				true,
			),
			blade(
				[-0.47, 0, 0],
				[
					[-0.45, 0.005, 0.02],
					[-0.56, 0, 0],
					[-0.45, 0.005, -0.02],
				],
			),
		],
		extras: (w, size) => {
			for (const p of both([0.42, 0.022, 0.044])) w.ball(p, 0.009, 3);
			for (const side of [1, -1])
				w.rod(
					[0.4, -0.016, 0.04 * side],
					[0.49, -0.008, 0.01 * side],
					0.003,
					3,
				);
			// Seams between the shell's plates: a row down the middle, rows either side, and across.
			for (const a of [Math.PI / 2, Math.PI / 2 - 0.55, Math.PI / 2 + 0.55])
				seam(w, size, 0.14, 0.78, a, 0.0035, 1);
			for (const t of [0.28, 0.42, 0.56, 0.7])
				girth(w, size, t, 0.3, Math.PI - 0.3, 0.0035, 1);
			// The pale rim of the shell.
			for (const a of [0.12, Math.PI - 0.12])
				seam(w, size, 0.1, 0.8, a, 0.005, 4);
		},
	},
	hammerhead: {
		// A slim grey shark with the flat hammer of its head, eyes at its ends, a tall curved first
		// dorsal fin, and the long upper lobe of a shark's tail.
		height: [
			[0, 0.012],
			[0.1, 0.025],
			[0.4, 0.08],
			[0.7, 0.085],
			[0.9, 0.05],
			[1, 0.025],
		],
		width: [
			[0, 0.8],
			[1, 0.9],
		],
		fins: [
			blade(
				[-0.47, 0.01, 0],
				[
					[-0.45, 0.02, 0],
					[-0.52, 0.1, 0],
					[-0.6, 0.2, 0],
					[-0.64, 0.21, 0],
					[-0.6, 0.13, 0],
					[-0.56, 0.05, 0],
					[-0.57, -0.02, 0],
					[-0.6, -0.08, 0],
					[-0.55, -0.06, 0],
					[-0.47, -0.02, 0],
				],
			),
			blade(
				[0.03, 0.07, 0],
				[
					[0.13, 0.075, 0],
					[0.07, 0.16, 0],
					[-0.01, 0.25, 0],
					[-0.05, 0.25, 0],
					[-0.04, 0.17, 0],
					[-0.08, 0.07, 0],
				],
			),
			blade(
				[-0.3, 0.035, 0],
				[
					[-0.26, 0.04, 0],
					[-0.31, 0.08, 0],
					[-0.34, 0.03, 0],
				],
			),
			...ribbon(
				[
					[0.27, -0.05, 0.05],
					[0.18, -0.09, 0.14],
					[0.08, -0.13, 0.22],
				],
				[
					[0.17, -0.05, 0.05],
					[0.12, -0.08, 0.13],
					[0.06, -0.125, 0.21],
				],
				1,
				true,
			),
			blade(
				[-0.18, -0.05, 0.03],
				[
					[-0.14, -0.05, 0.03],
					[-0.21, -0.08, 0.07],
					[-0.23, -0.05, 0.03],
				],
				1,
				true,
			),
			blade(
				[0.46, 0, 0.04],
				[
					[0.5, 0.004, 0],
					[0.505, 0.002, 0.1],
					[0.49, 0, 0.175],
					[0.45, 0, 0.19],
					[0.43, 0, 0.12],
					[0.4, 0, 0.03],
				],
				0,
				true,
			),
		],
		extras: (w) => {
			for (const p of both([0.46, 0.002, 0.19])) w.ball(p, 0.011, 3);
		},
	},
	oarfish: {
		// A long silver ribbon, its fin rippling along all its back, a crest of long rays over the
		// head, and two thin streamers under it with paddles at their ends.
		height: [
			[0, 0.004],
			[0.1, 0.011],
			[0.5, 0.019],
			[0.9, 0.021],
			[0.97, 0.017],
			[1, 0.008],
		],
		width: [
			[0, 0.35],
			[1, 0.4],
		],
		fins: [
			blade(
				[0, 0.012, 0],
				[
					[0.42, 0.018, 0],
					...Array.from({ length: 23 }, (_, k): P => {
						const x = 0.4 - k * 0.04;
						return [
							x,
							0.03 + 0.012 * (k % 2) + 0.012 * Math.min(1, (x + 0.5) * 3),
							0,
						];
					}),
					[-0.49, 0.008, 0],
				],
			),
		],
		extras: (w) => {
			for (const p of both([0.47, 0.006, 0.0065])) w.ball(p, 0.005, 3);
			for (let k = 0; k < 5; k++)
				w.rod(
					[0.44 - k * 0.012, 0.018, 0],
					[0.4 - k * 0.03, 0.09 + 0.03 * (k % 2), 0],
					0.0022,
					1,
				);
			for (const side of [1, -1]) {
				const end: [number, number, number] = [0.18, -0.14, 0.02 * side];
				w.rod([0.43, -0.015, 0.004 * side], end, 0.0022, 1);
				w.ball(end, 0.008, 1);
			}
		},
	},
} satisfies Record<string, Spec>;
