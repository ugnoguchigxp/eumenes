import { BufferGeometry, Float32BufferAttribute } from "three";
import { random } from "./noise";

/**
 * The finer unit shapes of the reef and the ruins, each standing on y = 0 and about one unit
 * across, made as grids of points (a surface given by two parameters, from 0 to 1):
 *
 * - brain: a low mound of coral furrowed with winding grooves, 1 across and 0.5 high;
 * - fluted: a column's shaft, 1 across at its foot, narrowing a little upward, its 20 flutes
 *   cut down its length, 1 high;
 * - capital: the swelling cap of a column, its neck 0.88 across to sit on a shaft's top, 0.46 high;
 * - base: a column's foot of two rolls with a hollow between, 1.44 across, 0.34 high;
 * - amphora: a jar with a narrow neck and two handles, 1 high;
 * - tube: a sponge's open tube with a lip, 1 across and 1 high;
 * - glass: a glass sponge of the deep, a bent vase of lattice 1 high and about 0.9 across at
 *   its frilled top, closed by a domed sieve plate, its foot on a tuft of fine roots;
 * - lily: a stalked sea lily, about 1 high and 1 across: a jointed stalk with whorls of cirri,
 *   a small cup and ten feathered arms spread from it, their tips bending down;
 * - fan: a sea fan, a flat lattice of fine branches in the x–y plane, 1.2 across and 1 high;
 * - anemone: a short stalk under a crown of curling tentacles, 1 across;
 * - urchin: a round shell bristling with spines, 1 across;
 * - star: a five-armed starfish lying flat, 1 across;
 * - frond: a kelp blade with a rippling edge, 1 long up y and 0.3 wide;
 * - stick: a plain six-sided rod 1 across and 1 high, with no ends, for the many coral
 *   branches and kelp stalks;
 * - knob: a plain ball of few faces, 1 across and centred, for the many small round tips
 *   (a coral branch's end, a kelp float), where a fine ball would cost too much;
 * - saucer: the hull of a flying saucer, 1 across and 1 high, centred: a raised middle for its
 *   canopy, a stepped upper deck sloping to a sharp rim, a groove under the rim and a round
 *   drive housing bulging from its belly;
 * - spindle: a long ship's hull, 1 across and 1 long up y, centred: a cut-off stern, a body
 *   ribbed every tenth of its length and a long pointed nose at +y (`spindleRadius` gives its
 *   radius along it);
 * - ring: a slim band round y, 1 across and 0.08 thick, centred;
 * - rock: a boulder with broken faces, 1 across, centred.
 */
export const finerShapeNames = [
	"brain",
	"fluted",
	"capital",
	"base",
	"amphora",
	"tube",
	"glass",
	"lily",
	"fan",
	"anemone",
	"urchin",
	"star",
	"frond",
	"knob",
	"stick",
	"saucer",
	"spindle",
	"ring",
	"rock",
] as const;
export type FinerShape = (typeof finerShapeNames)[number];

type V = [number, number, number];

class Builder {
	readonly positions: number[] = [];
	readonly index: number[] = [];
	/** A surface of `rows` × `cols` quads; `at(u, v)` places each point. */
	grid(rows: number, cols: number, at: (u: number, v: number) => V) {
		const start = this.positions.length / 3;
		for (let i = 0; i <= rows; i++)
			for (let j = 0; j <= cols; j++)
				this.positions.push(...at(j / cols, i / rows));
		for (let i = 0; i < rows; i++)
			for (let j = 0; j < cols; j++) {
				const a = start + i * (cols + 1) + j;
				const b = a + cols + 1;
				this.index.push(a, b, a + 1, b, b + 1, a + 1);
			}
	}
	/** A surface of revolution round y: `profile(v)` gives the radius and height. */
	lathe(
		rows: number,
		around: number,
		profile: (v: number) => [number, number],
		radius = (_u: number, _v: number) => 1,
	) {
		this.grid(rows, around, (u, v) => {
			const [r, y] = profile(v);
			const a = u * Math.PI * 2;
			const k = r * radius(u, v);
			return [Math.cos(a) * k, y, Math.sin(a) * k];
		});
	}
	/** A thin tube along a path, `width(v)` across. */
	tube(
		path: (v: number) => V,
		width: (v: number) => number,
		rows = 6,
		around = 5,
	) {
		this.grid(rows, around, (u, v) => {
			const p = path(v);
			const q = path(Math.min(1, v + 0.02));
			const back = path(Math.max(0, v - 0.02));
			const d: V = [q[0] - back[0], q[1] - back[1], q[2] - back[2]];
			const m = Math.hypot(...d) || 1;
			const t: V = [d[0] / m, d[1] / m, d[2] / m];
			// Any direction across the path, then a second across both.
			const side: V = Math.abs(t[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
			const n1 = cross(t, side);
			const n2 = cross(t, n1);
			const a = u * Math.PI * 2;
			const r = width(v) / 2;
			return [
				p[0] + (n1[0] * Math.cos(a) + n2[0] * Math.sin(a)) * r,
				p[1] + (n1[1] * Math.cos(a) + n2[1] * Math.sin(a)) * r,
				p[2] + (n1[2] * Math.cos(a) + n2[2] * Math.sin(a)) * r,
			];
		});
	}
	/** A flat strip in the x–y plane from `a` to `b`, `width` across. */
	strip(a: [number, number], b: [number, number], width: number) {
		const dx = b[0] - a[0];
		const dy = b[1] - a[1];
		const m = Math.hypot(dx, dy) || 1;
		const nx = (-dy / m) * (width / 2);
		const ny = (dx / m) * (width / 2);
		this.grid(1, 1, (u, v) => {
			const p = v ? b : a;
			const s = u * 2 - 1;
			return [p[0] + nx * s, p[1] + ny * s, 0];
		});
	}
	geometry() {
		const g = new BufferGeometry();
		g.setAttribute("position", new Float32BufferAttribute(this.positions, 3));
		g.setIndex(this.index);
		g.computeVertexNormals();
		return g;
	}
}

function cross(a: V, b: V): V {
	const c: V = [
		a[1] * b[2] - a[2] * b[1],
		a[2] * b[0] - a[0] * b[2],
		a[0] * b[1] - a[1] * b[0],
	];
	const m = Math.hypot(...c) || 1;
	return [c[0] / m, c[1] / m, c[2] / m];
}

/** Steady pseudo-random numbers, so every reef is built the same. */
function steady(seed: number) {
	let s = seed;
	return () => {
		s = (s * 16807) % 2147483647;
		return s / 2147483647;
	};
}

function brain() {
	const b = new Builder();
	b.grid(22, 56, (u, v) => {
		const a = u * Math.PI * 2;
		const up = v * (Math.PI / 2);
		const x = Math.cos(a) * Math.cos(up);
		const z = Math.sin(a) * Math.cos(up);
		const y = Math.sin(up);
		// Winding ridges, the grooves between them cut in.
		const wind =
			Math.sin(19 * x + 4 * Math.sin(13 * z + 2 * y)) *
			Math.cos(19 * z + 4 * Math.sin(11 * x));
		const r =
			0.5 *
			(1 +
				0.045 * Math.sign(wind) * Math.abs(wind) ** 0.5 * Math.min(1, v * 6));
		return [x * r, y * r, z * r];
	});
	return b.geometry();
}

function fluted() {
	const b = new Builder();
	// It narrows evenly, so one row of faces up its length is enough.
	b.lathe(
		1,
		120,
		(v) => [0.5 * (1 - 0.12 * v), v],
		(u) => 0.95 + 0.05 * Math.abs(Math.sin(u * Math.PI * 20)) ** 0.4,
	);
	// The top, a little hollow in from the flutes.
	b.lathe(1, 40, (v) => [0.44 * (1 - v), 1]);
	return b.geometry();
}

function capital() {
	const b = new Builder();
	const profile: [number, number][] = [
		[0.44, 0],
		[0.46, 0.04],
		[0.43, 0.08],
		[0.47, 0.14],
		[0.58, 0.3],
		[0.68, 0.42],
		[0.68, 0.46],
		[0, 0.46],
	];
	b.lathe(profile.length - 1, 32, (v) => {
		const i = Math.min(
			profile.length - 2,
			Math.floor(v * (profile.length - 1)),
		);
		const s = v * (profile.length - 1) - i;
		const [r0, y0] = profile[i]!;
		const [r1, y1] = profile[i + 1]!;
		return [r0 + (r1 - r0) * s, y0 + (y1 - y0) * s];
	});
	return b.geometry();
}

function base() {
	const b = new Builder();
	b.lathe(16, 28, (v) => {
		const y = v * 0.34;
		// A wide roll at the foot, a hollow, a smaller roll, then the shaft's seat.
		const roll = (c: number, w: number, h: number) =>
			h * Math.max(0, 1 - ((y - c) / w) ** 2) ** 0.5;
		const r =
			v >= 1
				? 0
				: 0.56 +
					roll(0.06, 0.07, 0.16) +
					roll(0.22, 0.05, 0.08) -
					0.04 * Math.exp(-(((y - 0.15) / 0.03) ** 2));
		return [r, y];
	});
	return b.geometry();
}

function amphora() {
	const b = new Builder();
	b.lathe(14, 16, (v) => {
		const y = v;
		const body = 0.32 * Math.sin(Math.min(1, y / 0.78) * Math.PI) ** 0.7;
		const neck = y > 0.7 ? 0.09 + (y > 0.95 ? 0.04 : 0) : 0;
		return [v >= 1 ? 0 : Math.max(body, neck, y < 0.08 ? 0.04 + y : 0), y];
	});
	for (const side of [1, -1])
		b.tube(
			(v) => {
				const a = v * Math.PI;
				return [
					side * (0.1 + Math.sin(a) * 0.14),
					0.92 - v * 0.26 + Math.sin(a) * 0.04,
					0,
				];
			},
			() => 0.04,
			8,
			5,
		);
	return b.geometry();
}

function tube() {
	const b = new Builder();
	b.lathe(10, 20, (v) => {
		// Up the outside, over the lip and down the inside.
		if (v < 0.6) return [0.42 + 0.08 * (v / 0.6), (v / 0.6) * 0.98];
		if (v < 0.7)
			return [
				0.5 - ((v - 0.6) / 0.1) * 0.12,
				0.98 + 0.02 * Math.sin(((v - 0.6) / 0.1) * Math.PI),
			];
		return [0.38 - (v - 0.7) * 0.2, 0.98 - ((v - 0.7) / 0.3) * 0.7];
	});
	return b.geometry();
}

function glass() {
	const b = new Builder();
	const rows = 18;
	const around = 24;
	/** The body bends a little to one side as it rises. */
	const lean = (v: number) => 0.12 * v * v;
	const radius = (v: number) => {
		// A narrow foot swelling to the body, a waist under the frill, and the frill flaring out.
		const body =
			0.1 + 0.24 * Math.sin((Math.min(1, v / 0.8) * Math.PI) / 2) ** 1.3;
		const waist = 0.035 * Math.exp(-(((v - 0.86) / 0.04) ** 2));
		const frill = v > 0.9 ? 0.1 * ((v - 0.9) / 0.1) ** 1.5 : 0;
		return body - waist + frill;
	};
	// The lattice: ribs up the wall and rings round it stand out of the thin skin between them.
	b.grid(rows, around, (u, v) => {
		const j = Math.round(u * around);
		const i = Math.round(v * rows);
		const a = u * Math.PI * 2;
		const rib = j % 2 === 0 ? 0.045 : 0;
		const ring = i % 3 === 0 ? 0.04 : 0;
		const frilled = v > 0.9 ? Math.sin(a * 9) * 0.04 * ((v - 0.9) / 0.1) : 0;
		const r = radius(v) * (1 + rib + ring);
		return [lean(v) + Math.cos(a) * r, v * 0.96 + frilled, Math.sin(a) * r];
	});
	// The sieve plate across the top, a little domed, inside the frill.
	const top = radius(0.88);
	b.grid(2, 12, (u, v) => {
		const a = u * Math.PI * 2;
		const r = top * (1 - v);
		return [
			lean(0.88) + Math.cos(a) * r,
			0.86 + 0.04 * Math.sin((v * Math.PI) / 2),
			Math.sin(a) * r,
		];
	});
	// The tuft of glassy roots that holds it in the ooze.
	for (let k = 0; k < 8; k++) {
		const a = (k / 8) * Math.PI * 2 + (k % 2) * 0.2;
		const reach = 0.16 + (k % 3) * 0.06;
		b.tube(
			(v) => [
				Math.cos(a) * (0.05 + reach * v),
				0.1 - 0.13 * v + 0.03 * Math.sin(v * Math.PI),
				Math.sin(a) * (0.05 + reach * v),
			],
			(v) => 0.014 * (1 - v * 0.6),
			4,
			3,
		);
	}
	return b.geometry();
}

function lily() {
	const b = new Builder();
	const top = 0.56;
	/** The stalk, bowed a little by the current. */
	const stalk = (v: number): V => [0.035 * Math.sin(v * Math.PI), v * top, 0];
	b.tube(stalk, () => 0.026, 12, 6);
	// Whorls of five cirri at the joints, curling down.
	for (let n = 1; n <= 6; n++) {
		const [sx, sy] = stalk(n / 7);
		for (let k = 0; k < 5; k++) {
			const a = (k / 5) * Math.PI * 2 + n * 0.6;
			b.tube(
				(w) => [
					sx + Math.cos(a) * 0.075 * w,
					sy + 0.01 * w - 0.05 * w * w,
					Math.sin(a) * 0.075 * w,
				],
				() => 0.009,
				2,
				3,
			);
		}
	}
	// The cup the arms rise from.
	b.lathe(3, 12, (v) => [
		0.018 + 0.03 * Math.sin((v * Math.PI) / 2),
		top + v * 0.06,
	]);
	// Ten arms in five pairs, spread out and up and bending down at their tips, each feathered
	// with pinnules along both sides.
	const crown = top + 0.06;
	const arm =
		(a: number) =>
		(v: number): V => {
			const r = 0.04 + 0.4 * v;
			const y = crown + 0.36 * Math.sin(v * Math.PI * 0.62) - 0.14 * v * v * v;
			return [Math.cos(a) * r, y, Math.sin(a) * r];
		};
	for (let k = 0; k < 10; k++) {
		const a = (Math.floor(k / 2) / 5) * Math.PI * 2 + (k % 2 ? 0.2 : -0.2);
		const path = arm(a);
		b.tube(path, (v) => 0.02 * (1 - v * 0.6), 6, 4);
		const side: V = [-Math.sin(a), 0, Math.cos(a)];
		for (let p = 1; p <= 8; p++) {
			const v = p / 9;
			const at = path(v);
			const reach = 0.075 * (1 - v * 0.5);
			for (const s of [-1, 1])
				b.tube(
					(w) => [
						at[0] + side[0] * s * reach * w,
						at[1] + 0.025 * w,
						at[2] + side[2] * s * reach * w,
					],
					() => 0.007,
					1,
					3,
				);
		}
	}
	return b.geometry();
}

function fan() {
	const b = new Builder();
	const next = steady(9);
	// A short stem, then branches spread wide at once and fork again and again; fine twigs join
	// the forks and the tips across, so it reads as a net and not a tree.
	const levels: [number, number][][] = [[], [], [], [], []];
	const grow = (
		from: [number, number],
		angle: number,
		length: number,
		left: number,
	) => {
		const to: [number, number] = [
			from[0] + Math.sin(angle) * length,
			from[1] + Math.cos(angle) * length,
		];
		b.strip(from, to, 0.008 + left * 0.005);
		levels[left]!.push(to);
		if (left === 0) return;
		for (const turn of [-1, 1])
			grow(to, angle + turn * (0.14 + next() * 0.14), length * 0.8, left - 1);
	};
	b.strip([0, 0], [0, 0.07], 0.05);
	for (let k = 0; k < 5; k++)
		grow([0, 0.07], -0.95 + (k / 4) * 1.9 + (next() - 0.5) * 0.15, 0.22, 4);
	for (const level of levels.slice(0, 3)) {
		level.sort(
			(p, q) => Math.atan2(p[0], p[1] - 0.07) - Math.atan2(q[0], q[1] - 0.07),
		);
		for (let i = 0; i + 1 < level.length; i++)
			b.strip(level[i]!, level[i + 1]!, 0.006);
	}
	return b.geometry();
}

function anemone() {
	const b = new Builder();
	b.lathe(4, 16, (v) => [0.2 + 0.08 * v * v, v * 0.3]);
	b.lathe(1, 16, (v) => [0.28 * (1 - v), 0.3]);
	const ring = 26;
	for (let k = 0; k < ring; k++) {
		const a = (k / ring) * Math.PI * 2;
		const inner = k % 2 ? 0.16 : 0.25;
		const reach = 0.3 + (k % 3) * 0.05;
		b.tube(
			(v) => {
				const out = inner + v * reach * 0.8;
				const y = 0.3 + Math.sin(v * Math.PI * 0.7) * reach * 0.7;
				return [Math.cos(a) * out, y, Math.sin(a) * out];
			},
			(v) => 0.05 * (1 - v * 0.7),
			5,
			4,
		);
	}
	return b.geometry();
}

function urchin() {
	const b = new Builder();
	b.grid(8, 16, (u, v) => {
		const a = u * Math.PI * 2;
		const up = (v - 0.15) * Math.PI * 0.62;
		return [
			Math.cos(a) * Math.cos(up) * 0.24,
			0.1 + Math.sin(up) * 0.2,
			Math.sin(a) * Math.cos(up) * 0.24,
		];
	});
	const next = steady(5);
	for (let k = 0; k < 46; k++) {
		const a = next() * Math.PI * 2;
		const up = 0.05 + next() * 1.4;
		const d: V = [
			Math.cos(a) * Math.cos(up),
			Math.sin(up),
			Math.sin(a) * Math.cos(up),
		];
		const length = 0.26 + next() * 0.12;
		b.tube(
			(v) => [
				d[0] * (0.2 + v * length),
				0.12 + d[1] * (0.17 + v * length),
				d[2] * (0.2 + v * length),
			],
			(v) => 0.022 * (1 - v),
			1,
			3,
		);
	}
	return b.geometry();
}

function star() {
	const b = new Builder();
	b.grid(3, 50, (u, v) => {
		const a = u * Math.PI * 2;
		const reach = 0.13 + 0.37 * (0.5 + 0.5 * Math.cos(a * 5)) ** 1.8;
		const s = v;
		return [
			Math.cos(a) * reach * s,
			0.006 + 0.07 * (1 - s * s) * (0.5 + reach),
			Math.sin(a) * reach * s,
		];
	});
	return b.geometry();
}

function frond() {
	const b = new Builder();
	b.grid(16, 2, (u, v) => {
		const width = 0.15 * Math.sin(Math.min(1, v * 1.1) * Math.PI) ** 0.6 + 0.01;
		const across = (u * 2 - 1) * width;
		const ripple = 0.035 * Math.sin(v * 38) * Math.abs(u * 2 - 1) ** 2;
		return [across, v, ripple + 0.04 * Math.sin(v * 3)];
	});
	return b.geometry();
}

function knob() {
	const b = new Builder();
	b.grid(4, 6, (u, v) => {
		const a = u * Math.PI * 2;
		const up = (v - 0.5) * Math.PI;
		return [
			Math.cos(a) * Math.cos(up) * 0.5,
			Math.sin(up) * 0.5,
			Math.sin(a) * Math.cos(up) * 0.5,
		];
	});
	return b.geometry();
}

/** A ball that flat faces have been struck off, pitted a little. */
function rock() {
	const next = random(40);
	const faces = Array.from({ length: 15 }, (_, i) => {
		// Spread evenly round it, each a little off.
		const y = 1 - (2 * (i + 0.5)) / 15 + (next() - 0.5) * 0.16;
		const a = i * 2.4 + (next() - 0.5) * 0.7;
		const r = Math.sqrt(Math.max(0, 1 - y * y));
		return [r * Math.cos(a), y, r * Math.sin(a), 0.33 + next() * 0.13];
	});
	const b = new Builder();
	b.grid(11, 18, (u, v) => {
		const a = u * Math.PI * 2;
		const up = (v - 0.5) * Math.PI;
		const way: V = [
			Math.cos(a) * Math.cos(up),
			Math.sin(up),
			Math.sin(a) * Math.cos(up),
		];
		let far = 0.5;
		for (const [x, y, z, off] of faces) {
			const facing = way[0] * x! + way[1] * y! + way[2] * z!;
			if (facing > 0.1) far = Math.min(far, off! / facing);
		}
		return way.map((c) => c * far) as V;
	});
	return b.geometry();
}

function stick() {
	const b = new Builder();
	b.lathe(1, 6, (v) => [0.5, v]);
	return b.geometry();
}

/** Points (radius, height) joined in turn round y. */
function turned(b: Builder, profile: [number, number][], around: number) {
	b.lathe(profile.length - 1, around, (v) => {
		const i = Math.min(
			profile.length - 2,
			Math.floor(v * (profile.length - 1)),
		);
		const s = v * (profile.length - 1) - i;
		const [r0, y0] = profile[i]!;
		const [r1, y1] = profile[i + 1]!;
		return [r0 + (r1 - r0) * s, y0 + (y1 - y0) * s];
	});
}

function saucer() {
	const b = new Builder();
	// From the middle of its belly out to the rim, then in over the deck to the canopy's seat.
	turned(
		b,
		[
			[0, -0.4],
			[0.1, -0.385],
			[0.16, -0.34],
			[0.18, -0.26],
			[0.2, -0.235],
			[0.3, -0.2],
			[0.32, -0.16],
			[0.345, -0.16],
			[0.36, -0.2],
			[0.38, -0.155],
			[0.44, -0.1],
			[0.49, -0.04],
			[0.5, -0.015],
			[0.5, 0.015],
			[0.47, 0.06],
			[0.41, 0.13],
			[0.36, 0.19],
			[0.35, 0.225],
			[0.33, 0.235],
			[0.26, 0.3],
			[0.2, 0.345],
			[0.185, 0.4],
			[0.17, 0.44],
			[0, 0.45],
		],
		56,
	);
	return b.geometry();
}

/** The spindle's radius at `t` along it, from its stern (0) to its nose (1). */
export function spindleRadius(t: number) {
	const body =
		t < 0.42
			? 0.66 + 0.34 * Math.sin((t / 0.42) * (Math.PI / 2))
			: Math.sqrt(Math.max(0, 1 - ((t - 0.42) / 0.58) ** 2)) ** 0.85;
	// A shallow groove between each tenth of its length.
	const f = (t * 10) % 1;
	const groove = t > 0.05 && t < 0.8 ? Math.exp(-((f - 0.5) ** 2) / 0.003) : 0;
	return 0.5 * body * (1 - 0.035 * groove);
}

function spindle() {
	const b = new Builder();
	const profile: [number, number][] = [[0, -0.5]];
	const steps = 90;
	for (let i = 0; i <= steps; i++)
		profile.push([spindleRadius(i / steps), -0.5 + i / steps]);
	turned(b, profile, 40);
	return b.geometry();
}

function ring() {
	const b = new Builder();
	b.grid(48, 8, (u, v) => {
		const a = v * Math.PI * 2;
		const w = u * Math.PI * 2;
		const r = 0.46 + Math.cos(w) * 0.04;
		return [Math.cos(a) * r, Math.sin(w) * 0.04, Math.sin(a) * r];
	});
	return b.geometry();
}

/** Every finer shape, made once for the scene. */
export function finerGeometries(): Record<FinerShape, BufferGeometry> {
	return {
		brain: brain(),
		fluted: fluted(),
		capital: capital(),
		base: base(),
		amphora: amphora(),
		tube: tube(),
		glass: glass(),
		lily: lily(),
		fan: fan(),
		anemone: anemone(),
		urchin: urchin(),
		star: star(),
		frond: frond(),
		knob: knob(),
		stick: stick(),
		saucer: saucer(),
		spindle: spindle(),
		ring: ring(),
		rock: rock(),
	};
}
