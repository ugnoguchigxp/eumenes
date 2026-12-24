/** How a thing's finer shape turns into its plainer one: where each corner goes, so that nothing jumps as one comes near. */
import { BufferAttribute, type BufferGeometry } from "three";

/** What a corner is, and the same of the place on the plainer shape that it goes to. */
export const corners = ["position", "normal", "aPaint", "aLook"] as const;
export const targets = [
	"aPositionTo",
	"aNormalTo",
	"aPaintTo",
	"aLookTo",
] as const;
/** Triangles in a leaf of the tree, and numbers to a triangle: its corners and the ways along two of its sides. */
const LEAF = 4;
const SIDES = 9;
/** What it costs to face another way, and to be of other stuff: a share of the thing's size, in metres. */
const [ASTRAY, OTHER] = [0.06, 0.12];

/** Boxes in boxes round the triangles, so that few of them need to be looked at: the halves of box `i` are `2 i + 1` and `2 i + 2`. */
function treeOf(place: Float32Array, index: ArrayLike<number>) {
	const count = index.length / 3;
	let deep = 0;
	while (LEAF << deep < count) deep++;
	const boxes = new Float64Array(6 * ((2 << deep) - 1));
	const order = Uint32Array.from({ length: count }, (_, i) => i);
	const along = [0, 1, 2].map((k) =>
		Float64Array.from(
			{ length: count },
			(_, i) =>
				place[index[i * 3]! * 3 + k]! +
				place[index[i * 3 + 1]! * 3 + k]! +
				place[index[i * 3 + 2]! * 3 + k]!,
		),
	);
	const grow = (box: number, from: number, to: number, left: number) => {
		const at = box * 6;
		boxes.fill(Infinity, at, at + 3);
		boxes.fill(-Infinity, at + 3, at + 6);
		for (let i = from; i < to; i++)
			for (let c = 0; c < 3; c++)
				for (let k = 0; k < 3; k++) {
					const v = place[index[order[i]! * 3 + c]! * 3 + k]!;
					boxes[at + k] = Math.min(boxes[at + k]!, v);
					boxes[at + 3 + k] = Math.max(boxes[at + 3 + k]!, v);
				}
		if (!left) return;
		const wide = [0, 1, 2].map((k) => boxes[at + 3 + k]! - boxes[at + k]!);
		const by = along[wide.indexOf(Math.max(...wide))]!;
		order.subarray(from, to).sort((a, b) => by[a]! - by[b]!);
		const half = halfOf(from, to);
		grow(box * 2 + 1, from, half, left - 1);
		grow(box * 2 + 2, half, to, left - 1);
	};
	grow(0, 0, count, deep);
	const sides = new Float64Array(count * SIDES);
	order.forEach((triangle, i) => {
		const [a, b, c] = [0, 1, 2].map((k) => index[triangle * 3 + k]! * 3);
		for (let k = 0; k < 3; k++) {
			const v = place[a! + k]!;
			sides[i * SIDES + k] = v;
			sides[i * SIDES + 3 + k] = place[b! + k]! - v;
			sides[i * SIDES + 6 + k] = place[c! + k]! - v;
		}
	});
	return { order, boxes, sides, deep };
}
const halfOf = (from: number, to: number) => (from + to) >> 1;

/** Finds for one place after another the nearest on a shape. What it found stays in `found`. */
function finder(shape: BufferGeometry) {
	const read = (name: string) => shape.getAttribute(name).array as Float32Array;
	const [normal, look] = [read("normal"), read("aLook")];
	const index = shape.getIndex()!.array;
	const { order, boxes, sides, deep } = treeOf(read("position"), index);
	const wide = Math.hypot(...[0, 1, 2].map((k) => boxes[3 + k]! - boxes[k]!));
	const [astray, other] = [ASTRAY * wide, OTHER * wide];
	/** Which of its corners, and the shares of the second and the third in the place. */
	const found = { a: 0, b: 0, c: 0, second: 0, third: 0 };
	let cost = Infinity;
	/** The triangle found last: the next corner is seldom far from it. */
	let last = 0;
	let [px, py, pz, nx, ny, nz, stuff] = [0, 0, 0, 0, 0, 0, 0];
	const away = (box: number) => {
		const at = box * 6;
		const x = Math.max(boxes[at]! - px, px - boxes[at + 3]!, 0);
		const y = Math.max(boxes[at + 1]! - py, py - boxes[at + 4]!, 0);
		const z = Math.max(boxes[at + 2]! - pz, pz - boxes[at + 5]!, 0);
		return x * x + y * y + z * z;
	};
	const measure = (i: number) => {
		const at = i * SIDES;
		const [qx, qy, qz] = [
			px - sides[at]!,
			py - sides[at + 1]!,
			pz - sides[at + 2]!,
		];
		const [bx, by, bz] = [sides[at + 3]!, sides[at + 4]!, sides[at + 5]!];
		const [cx, cy, cz] = [sides[at + 6]!, sides[at + 7]!, sides[at + 8]!];
		// The nearest place in a triangle: at a corner, on a side or within (Ericson, Real-Time Collision Detection, 5.1.5).
		const bb = bx * bx + by * by + bz * bz;
		const bc = bx * cx + by * cy + bz * cz;
		const cc = cx * cx + cy * cy + cz * cz;
		const d1 = bx * qx + by * qy + bz * qz;
		const d2 = cx * qx + cy * qy + cz * qz;
		const [d3, d4, d5, d6] = [d1 - bb, d2 - bc, d1 - bc, d2 - cc];
		const [va, vb, vc] = [
			d3 * d6 - d5 * d4,
			d5 * d2 - d1 * d6,
			d1 * d4 - d3 * d2,
		];
		let [v, w] = [0, 0];
		if (d1 <= 0 && d2 <= 0) v = 0;
		else if (d3 >= 0 && d4 <= d3) v = 1;
		else if (vc <= 0 && d1 >= 0 && d3 <= 0) v = d1 / (d1 - d3 || 1);
		else if (d6 >= 0 && d5 <= d6) w = 1;
		else if (vb <= 0 && d2 >= 0 && d6 <= 0) w = d2 / (d2 - d6 || 1);
		else if (va <= 0 && d4 >= d3 && d5 >= d6) {
			w = (d4 - d3) / (d4 - d3 + d5 - d6 || 1);
			v = 1 - w;
		} else {
			const sum = va + vb + vc || 1;
			v = vb / sum;
			w = vc / sum;
		}
		const off =
			(qx - v * bx - w * cx) ** 2 +
			(qy - v * by - w * cy) ** 2 +
			(qz - v * bz - w * cz) ** 2;
		if (off >= cost) return;
		const from = order[i]! * 3;
		const [a, b, c] = [index[from]!, index[from + 1]!, index[from + 2]!];
		const u = 1 - v - w;
		const mx = u * normal[a * 3]! + v * normal[b * 3]! + w * normal[c * 3]!;
		const my =
			u * normal[a * 3 + 1]! + v * normal[b * 3 + 1]! + w * normal[c * 3 + 1]!;
		const mz =
			u * normal[a * 3 + 2]! + v * normal[b * 3 + 2]! + w * normal[c * 3 + 2]!;
		const long = Math.sqrt(mx * mx + my * my + mz * mz) || 1;
		const turned = astray * (1 - (mx * nx + my * ny + mz * nz) / long);
		const all =
			off +
			turned * turned +
			(Math.floor(look[a * 4]! + 0.01) === stuff ? 0 : other * other);
		if (all >= cost) return;
		cost = all;
		last = i;
		found.a = a;
		found.b = b;
		found.c = c;
		found.second = v;
		found.third = w;
	};
	const search = (box: number, from: number, to: number, left: number) => {
		if (!left) {
			for (let i = from; i < to; i++) measure(i);
			return;
		}
		const half = halfOf(from, to);
		const [first, second] = [box * 2 + 1, box * 2 + 2];
		const [a, b] = [away(first), away(second)];
		if (a <= b) {
			if (a < cost) search(first, from, half, left - 1);
			if (b < cost) search(second, half, to, left - 1);
		} else {
			if (b < cost) search(second, half, to, left - 1);
			if (a < cost) search(first, from, half, left - 1);
		}
	};
	return {
		found,
		find(place: Float32Array, facing: Float32Array, of: number, i: number) {
			[px, py, pz] = [place[i * 3]!, place[i * 3 + 1]!, place[i * 3 + 2]!];
			[nx, ny, nz] = [facing[i * 3]!, facing[i * 3 + 1]!, facing[i * 3 + 2]!];
			stuff = Math.floor(of + 0.01);
			cost = Infinity;
			measure(last);
			search(0, 0, order.length, deep);
		},
	};
}

/**
 * Tells each corner of `from` its place on `to`, as attributes of their own (`targets`): the nearest
 * one that faces about the same way and is of the same stuff. Onto itself nothing moves.
 */
export function drawnOnto(from: BufferGeometry, to: BufferGeometry) {
	if (from === to) {
		corners.forEach((name, i) => {
			from.setAttribute(targets[i]!, from.getAttribute(name));
		});
		return;
	}
	const read = (shape: BufferGeometry) =>
		corners.map((name) => shape.getAttribute(name).array as Float32Array);
	const [mine, theirs] = [read(from), read(to)];
	const out = mine.map(({ length }) => new Float32Array(length));
	const count = mine[0]!.length / 3;
	const { found, find } = finder(to);
	for (let i = 0; i < count; i++) {
		find(mine[0]!, mine[1]!, mine[3]![i * 4]!, i);
		const { a, b, c, second, third } = found;
		for (let which = 0; which < out.length; which++) {
			const [values, all] = [out[which]!, theirs[which]!];
			const size = which < 2 ? 3 : 4;
			for (let k = 0; k < size; k++)
				values[i * size + k] =
					(1 - second - third) * all[a * size + k]! +
					second * all[b * size + k]! +
					third * all[c * size + k]!;
		}
		// (What it is of is a number with its shine after the point: that of the triangle's last corner, as it is drawn, never between two.)
		out[3]![i * 4] = theirs[3]![c * 4]!;
	}
	out.forEach((values, which) => {
		from.setAttribute(
			targets[which]!,
			new BufferAttribute(values, which < 2 ? 3 : 4),
		);
	});
}
