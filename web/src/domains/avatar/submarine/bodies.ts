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

/** A jellyfish: a bell over trailing tentacles and frilled arms, centred on its bell. */
function jelly() {
	const positions: number[] = [];
	const along: number[] = [];
	const marks: number[] = [];
	const index: number[] = [];
	const rings = 7;
	const around = 16;
	for (let i = 0; i <= rings; i++) {
		const v = (i / rings) * (Math.PI / 2) * 1.05;
		for (let j = 0; j <= around; j++) {
			const u = (j / around) * Math.PI * 2;
			const r = 0.5 * Math.sin(v) * (1 + 0.04 * Math.sin(u * 8));
			positions.push(r * Math.cos(u), 0.32 * Math.cos(v), r * Math.sin(u));
			along.push(1);
			marks.push(0);
		}
	}
	for (let i = 0; i < rings; i++)
		for (let j = 0; j < around; j++) {
			const a = i * (around + 1) + j;
			const b = a + around + 1;
			index.push(a, b, a + 1, b, b + 1, a + 1);
		}
	const strip = (
		angle: number,
		radius: number,
		length: number,
		width: number,
		mark: number,
	) => {
		const start = positions.length / 3;
		const levels = 12;
		const x = Math.cos(angle) * radius;
		const z = Math.sin(angle) * radius;
		const nx = -Math.sin(angle) * width;
		const nz = Math.cos(angle) * width;
		for (let k = 0; k <= levels; k++) {
			const y = -0.03 - (k / levels) * length;
			positions.push(x - nx, y, z - nz, x + nx, y, z + nz);
			along.push(0, 0);
			marks.push(mark, mark);
		}
		for (let k = 0; k < levels; k++) {
			const a = start + k * 2;
			index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
		}
	};
	for (let k = 0; k < 10; k++)
		strip((k / 10) * Math.PI * 2, 0.42, 1.6 + (k % 3) * 0.4, 0.012, 1);
	for (let k = 0; k < 4; k++)
		strip((k / 4) * Math.PI * 2 + 0.4, 0.08, 0.8, 0.07, 4);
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
