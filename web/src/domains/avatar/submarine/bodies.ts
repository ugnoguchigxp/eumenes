import { BufferGeometry, Float32BufferAttribute } from "three";
import { specs } from "./body-specs";
import type { Species } from "./life";

/**
 * The animals' bodies, one unit long along +x (tail at -0.5, head at +0.5), made from a profile:
 * a tube of rings whose height and width follow the animal's outline, and flat fins. `aAlong`
 * runs from 0 at the tail to 1 at the head, so the shader can bend the body as it swims;
 * `aMark` picks out fins (1), glowing lures (2), dark mouths (3) and pale patches (4).
 */

type Table = readonly (readonly [number, number])[];
type Fin = readonly (readonly [number, number, number])[];
export type Spec = {
	height: Table;
	/** Width as a share of height, by place along the body. */
	width: Table;
	/** How square the cross-section is: 2 an ellipse, more a rounded box. */
	square?: Table;
	/** How far the middle of the cross-section is raised (or lowered) from the body's axis. */
	centre?: Table;
	fins: { points: Fin; mark: number; mirror?: boolean }[];
	/**
	 * More parts; `size(t)` gives the body's height, width, middle and how square its
	 * cross-section is (2 an ellipse) at a place along it.
	 */
	extras?: (
		writer: Writer,
		size: (t: number) => [number, number, number, number],
	) => void;
};

function read(table: Table, t: number) {
	if (t <= table[0]![0]) return table[0]![1];
	for (let i = 1; i < table.length; i++) {
		const [a, va] = table[i - 1]!;
		const [b, vb] = table[i]!;
		if (t <= b) {
			const u = (t - a) / (b - a);
			const s = u * u * (3 - 2 * u);
			return va + (vb - va) * s;
		}
	}
	return table.at(-1)![1];
}

export type Writer = {
	positions: number[];
	along: number[];
	marks: number[];
	index: number[];
	ball(at: [number, number, number], radius: number, mark: number): void;
	rod(
		a: [number, number, number],
		b: [number, number, number],
		radius: number,
		mark: number,
	): void;
};

function writer(): Writer {
	const positions: number[] = [];
	const along: number[] = [];
	const marks: number[] = [];
	const index: number[] = [];
	const w: Writer = {
		positions,
		along,
		marks,
		index,
		ball(at, radius, mark) {
			const start = positions.length / 3;
			const rings = 6;
			const around = 8;
			for (let i = 0; i <= rings; i++) {
				const v = (i / rings) * Math.PI;
				for (let j = 0; j <= around; j++) {
					const u = (j / around) * Math.PI * 2;
					positions.push(
						at[0] + radius * Math.sin(v) * Math.cos(u),
						at[1] + radius * Math.cos(v),
						at[2] + radius * Math.sin(v) * Math.sin(u),
					);
					along.push(at[0] + 0.5);
					marks.push(mark);
				}
			}
			for (let i = 0; i < rings; i++)
				for (let j = 0; j < around; j++) {
					const a = start + i * (around + 1) + j;
					const b = a + around + 1;
					index.push(a, b, a + 1, b, b + 1, a + 1);
				}
		},
		rod(a, b, radius, mark) {
			const start = positions.length / 3;
			const around = 5;
			for (const p of [a, b])
				for (let j = 0; j <= around; j++) {
					const u = (j / around) * Math.PI * 2;
					positions.push(
						p[0],
						p[1] + Math.cos(u) * radius,
						p[2] + Math.sin(u) * radius,
					);
					along.push(p[0] + 0.5);
					marks.push(mark);
				}
			for (let j = 0; j < around; j++) {
				const i0 = start + j;
				const i1 = start + around + 1 + j;
				index.push(i0, i1, i0 + 1, i1, i1 + 1, i0 + 1);
			}
		},
	};
	return w;
}

function body(spec: Spec) {
	const w = writer();
	const segments = 28;
	const around = 14;
	for (let i = 0; i <= segments; i++) {
		const t = i / segments;
		const h = read(spec.height, t);
		const wd = h * read(spec.width, t);
		const power = spec.square ? read(spec.square, t) : 2;
		const lift = spec.centre ? read(spec.centre, t) : 0;
		for (let j = 0; j <= around; j++) {
			const a = (j / around) * Math.PI * 2;
			const s = Math.sin(a);
			const c = Math.cos(a);
			const y = Math.sign(s) * Math.abs(s) ** (2 / power) * h;
			const z = Math.sign(c) * Math.abs(c) ** (2 / power) * wd;
			w.positions.push(t - 0.5, y + lift, z);
			w.along.push(t);
			w.marks.push(0);
		}
	}
	for (let i = 0; i < segments; i++)
		for (let j = 0; j < around; j++) {
			const a = i * (around + 1) + j;
			const b = a + around + 1;
			w.index.push(a, a + 1, b, b, a + 1, b + 1);
		}
	// Close both ends.
	for (const end of [0, segments]) {
		const centre = w.positions.length / 3;
		const t = end / segments;
		w.positions.push(
			t - 0.5 + (end ? 0.004 : -0.004),
			spec.centre ? read(spec.centre, t) : 0,
			0,
		);
		w.along.push(t);
		w.marks.push(0);
		for (let j = 0; j < around; j++) {
			const a = end * (around + 1) + j;
			if (end) w.index.push(centre, a, a + 1);
			else w.index.push(centre, a + 1, a);
		}
	}
	for (const fin of spec.fins) {
		const sides = fin.mirror ? [1, -1] : [1];
		for (const side of sides) {
			const start = w.positions.length / 3;
			for (const [x, y, z] of fin.points) {
				w.positions.push(x, y, z * side);
				w.along.push(x + 0.5);
				w.marks.push(fin.mark);
			}
			for (let k = 1; k < fin.points.length - 1; k++)
				w.index.push(start, start + k, start + k + 1);
		}
	}
	spec.extras?.(w, (t) => {
		const h = read(spec.height, t);
		return [
			h,
			h * read(spec.width, t),
			spec.centre ? read(spec.centre, t) : 0,
			spec.square ? read(spec.square, t) : 2,
		];
	});
	const geometry = new BufferGeometry();
	geometry.setAttribute("position", new Float32BufferAttribute(w.positions, 3));
	geometry.setAttribute(
		"aAlong",
		new Float32BufferAttribute(
			w.along.map((a) => Math.min(1, Math.max(0, a))),
			1,
		),
	);
	geometry.setAttribute("aMark", new Float32BufferAttribute(w.marks, 1));
	geometry.setIndex(w.index);
	geometry.computeVertexNormals();
	return geometry;
}

type V = readonly [number, number, number];
const minus = (a: V, b: V): V => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: V, b: V): V => [
	a[1] * b[2] - a[2] * b[1],
	a[2] * b[0] - a[0] * b[2],
	a[0] * b[1] - a[1] * b[0],
];
const unit = (a: V): V => {
	const m = Math.hypot(a[0], a[1], a[2]) || 1;
	return [a[0] / m, a[1] / m, a[2] / m];
};

/**
 * A jellyfish, centred on its bell. The bell is a dome that curls in at its rim, scalloped into
 * sixteen lobes, with a thinner inner wall under it; four pale horseshoe gonads show through
 * its top; four frilled oral arms hang from its middle and sixteen fine tentacles from its
 * rim. `aAlong` runs from the top of the bell (0) to its rim (1) on the bell, and from the root
 * (0) to the tip (1) on what hangs, so the shader can squeeze the rim and send the beat down the
 * tentacles. `aMark`: 0 the bell, 5 its inner wall, 6 the gonads, 4 the oral arms, 1 the
 * tentacles.
 */
function jelly() {
	const positions: number[] = [];
	const along: number[] = [];
	const marks: number[] = [];
	const index: number[] = [];
	const lobes = 16;
	const point = (x: number, y: number, z: number, a: number, mark: number) => {
		positions.push(x, y, z);
		along.push(a);
		marks.push(mark);
	};
	/** Joins a grid of `rows` + 1 by `columns` + 1 points, from `start`, into quads. */
	const grid = (start: number, rows: number, columns: number) => {
		for (let i = 0; i < rows; i++)
			for (let j = 0; j < columns; j++) {
				const a = start + i * (columns + 1) + j;
				const b = a + columns + 1;
				index.push(a, b, a + 1, b, b + 1, a + 1);
			}
	};
	// The bell's outline, from its top (s 0) to its rim (s 1): past a quarter turn, so the rim
	// curls in under it.
	const bellAt = (s: number, u: number, scale: number, drop: number) => {
		const theta = s * 1.78;
		// The lobes stand out and hang lower towards the rim.
		const lobe = 0.5 + 0.5 * Math.cos(u * lobes);
		const edge = s ** 4;
		const r = scale * 0.5 * Math.sin(theta) * (1 + 0.045 * edge * lobe);
		const y = scale * 0.34 * Math.cos(theta) * (1 - 0.12 * s * s) - drop;
		return [r * Math.cos(u), y - 0.035 * edge * lobe, r * Math.sin(u)] as const;
	};
	const around = 64;
	for (const [scale, drop, mark, from] of [
		[1, 0, 0, 0],
		[0.9, 0.035, 5, 0.12],
	] as const) {
		const start = positions.length / 3;
		const rings = 14;
		for (let i = 0; i <= rings; i++) {
			const s = from + (i / rings) * (1 - from);
			for (let j = 0; j <= around; j++) {
				const u = (j / around) * Math.PI * 2;
				const [x, y, z] = bellAt(s, u, scale, drop);
				point(x, y, z, s, mark);
			}
		}
		grid(start, rings, around);
	}
	// The rim's edge joins the bell to its inner wall.
	const rim = positions.length / 3;
	for (const [scale, drop] of [
		[1, 0],
		[0.9, 0.035],
	] as const)
		for (let j = 0; j <= around; j++) {
			const u = (j / around) * Math.PI * 2;
			const [x, y, z] = bellAt(1, u, scale, drop);
			point(x, y, z, 1, 0);
		}
	grid(rim, 1, around);

	/** A tube along a path, its radius by place along it. */
	const tube = (
		path: (k: number) => readonly [number, number, number],
		radius: (k: number) => number,
		levels: number,
		sides: number,
		mark: number,
		alongOf: (k: number) => number,
	) => {
		const start = positions.length / 3;
		for (let i = 0; i <= levels; i++) {
			const k = i / levels;
			const c = path(k);
			const t = unit(
				minus(path(Math.min(1, k + 0.01)), path(Math.max(0, k - 0.01))),
			);
			// Any direction not along the path, then two across it.
			const e1 = unit(cross(t, Math.abs(t[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0]));
			const e2 = cross(t, e1);
			const r = radius(k);
			for (let j = 0; j <= sides; j++) {
				const w = (j / sides) * Math.PI * 2;
				const cw = Math.cos(w) * r;
				const sw = Math.sin(w) * r;
				point(
					c[0] + e1[0] * cw + e2[0] * sw,
					c[1] + e1[1] * cw + e2[1] * sw,
					c[2] + e1[2] * cw + e2[2] * sw,
					alongOf(k),
					mark,
				);
			}
		}
		grid(start, levels, sides);
	};

	// Four horseshoe gonads round the middle, under the top of the bell.
	for (let g = 0; g < 4; g++) {
		const centre = (g / 4) * Math.PI * 2 + Math.PI / 4;
		const cx = Math.cos(centre) * 0.13;
		const cz = Math.sin(centre) * 0.13;
		tube(
			(k) => {
				// Open towards the middle of the bell.
				const w = centre + Math.PI + 0.55 + k * (Math.PI * 2 - 1.1);
				return [cx + Math.cos(w) * 0.075, 0.25, cz + Math.sin(w) * 0.075];
			},
			(k) => 0.016 * (0.6 + 0.4 * Math.sin(k * Math.PI)),
			14,
			5,
			6,
			() => 0.15,
		);
	}

	// Four oral arms from the middle: long frilled curtains that twist slowly as they hang.
	for (let a = 0; a < 4; a++) {
		const start = positions.length / 3;
		const angle = (a / 4) * Math.PI * 2;
		const length = 0.95 + (a % 2) * 0.25;
		const levels = 30;
		const across = 4;
		for (let i = 0; i <= levels; i++) {
			const k = i / levels;
			const y = 0.16 - k * length;
			const twist = angle + k * 1.4;
			const out = 0.03 + 0.05 * k;
			const cx = Math.cos(twist) * out;
			const cz = Math.sin(twist) * out;
			// The curtain is broad at its root, then narrows; its edge ruffles in and out.
			const half = 0.1 * (1 - 0.65 * k) + 0.012;
			const dx = Math.cos(twist);
			const dz = Math.sin(twist);
			for (let j = 0; j <= across; j++) {
				const w = j / across - 0.5;
				const edge = Math.abs(w) * 2;
				const ruffle =
					Math.sin(k * 46 + w * 9) * 0.03 * edge * edge * (0.4 + k);
				point(
					cx + dx * w * half * 2 - dz * ruffle,
					y + edge * edge * 0.015,
					cz + dz * w * half * 2 + dx * ruffle,
					k,
					4,
				);
			}
		}
		grid(start, levels, across);
	}

	// Sixteen fine tentacles from the rim, between the lobes, of uneven lengths, each falling
	// in a loose curl of its own.
	for (let t = 0; t < 16; t++) {
		const u = ((t + 0.5) / 16) * Math.PI * 2;
		const [rx, ry, rz] = bellAt(0.985, u, 1, 0);
		const length = 1.2 + ((t * 7) % 5) * 0.25;
		const turns = 1.5 + ((t * 3) % 4) * 0.5;
		const lean = t * 2.4;
		tube(
			(k) => {
				const spread = 1 + 0.1 * k;
				const curl = 0.05 * k * Math.sin(k * turns * Math.PI * 2 + lean);
				const sway = 0.05 * k * Math.cos(k * turns * Math.PI * 2 + lean);
				return [rx * spread + curl, ry - k * length, rz * spread + sway];
			},
			(k) => 0.01 * (1 - k) + 0.004,
			20,
			3,
			1,
			(k) => k,
		);
	}
	const geometry = new BufferGeometry();
	geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
	geometry.setAttribute("aAlong", new Float32BufferAttribute(along, 1));
	geometry.setAttribute("aMark", new Float32BufferAttribute(marks, 1));
	geometry.setIndex(index);
	geometry.computeVertexNormals();
	return geometry;
}

export function createBodies() {
	const geometries = {} as Record<Species, BufferGeometry>;
	for (const [kind, spec] of Object.entries(specs))
		geometries[kind as Species] = body(spec);
	geometries.jelly = jelly();
	return geometries;
}
