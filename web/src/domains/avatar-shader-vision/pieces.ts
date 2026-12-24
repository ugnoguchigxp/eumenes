import type { Woven } from "./weave";

/** What a surface is made of, before and after a net is laid over it (./weave.ts). */

/** Corners nearer than this are one, in metres. */
const near = 1e-5;

/** Corners in the same place are one; what is left of the triangles. */
export function weld(places: Float32Array, index: Uint32Array) {
	const known = new Map<string, number>();
	const one = new Uint32Array(places.length / 3);
	const at: number[] = [];
	for (let i = 0; i < one.length; i++) {
		const [x, y, z] = [places[3 * i]!, places[3 * i + 1]!, places[3 * i + 2]!];
		const key = `${Math.round(x / near)},${Math.round(y / near)},${Math.round(z / near)}`;
		let id = known.get(key);
		if (id === undefined) {
			known.set(key, (id = known.size));
			at.push(x, y, z);
		}
		one[i] = id;
	}
	const corners: number[] = [];
	for (let t = 0; t < index.length; t += 3) {
		const [a, b, c] = [
			one[index[t]!]!,
			one[index[t + 1]!]!,
			one[index[t + 2]!]!,
		];
		if (a !== b && b !== c && c !== a)
			corners.push(index[t]!, index[t + 1]!, index[t + 2]!);
	}
	return { one, at: Float64Array.from(at), corners };
}

/** Collects the corners the woven surface is made of. */
export function collector() {
	const known = new Map<string, number>();
	const from: number[] = [];
	const on: number[] = [];
	const index: number[] = [];
	return {
		add(corner: number, u: number, v: number, w: number) {
			const key = `${corner},${Math.round(u * 512)},${Math.round(v * 512)},${Math.round(w * 512)}`;
			let id = known.get(key);
			if (id === undefined) {
				known.set(key, (id = from.length));
				from.push(corner);
				on.push(u, v, w);
			}
			index.push(id);
		},
		done: (): Woven => ({
			from: Uint32Array.from(from),
			on: Float32Array.from(on),
			index: Uint32Array.from(index),
		}),
	};
}

/**
 * All but what is so slender that no square goes round it (a cord, a seam, a single hair); and how
 * large a triangle is, one with another.
 */
export function withoutCords(
	at: Float64Array,
	one: Uint32Array,
	corners: readonly number[],
	size: number,
) {
	const head = Uint32Array.from({ length: at.length / 3 }, (_, i) => i);
	const find = (i: number) => {
		while (head[i] !== i) i = head[i] = head[head[i]!]!;
		return i;
	};
	for (let t = 0; t < corners.length; t += 3)
		for (const k of [1, 2])
			head[find(one[corners[t + k]!]!)] = find(one[corners[t]!]!);
	const pieces = new Map<number, { area: number; long: number; end: number }>();
	const apart = (i: number, j: number) =>
		Math.hypot(
			at[3 * i]! - at[3 * j]!,
			at[3 * i + 1]! - at[3 * j + 1]!,
			at[3 * i + 2]! - at[3 * j + 2]!,
		);
	for (let i = 0; i < head.length; i++)
		if (find(i) === i) pieces.set(i, { area: 0, long: 0, end: i });
	// From one end to the other: what is farthest from anywhere is an end.
	for (let sweep = 0; sweep < 2; sweep++) {
		const starts = new Map([...pieces].map(([i, { end }]) => [i, end]));
		for (const piece of pieces.values()) piece.long = 0;
		for (let i = 0; i < head.length; i++) {
			const piece = pieces.get(find(i))!;
			const long = apart(i, starts.get(find(i))!);
			if (long > piece.long) Object.assign(piece, { long, end: i });
		}
	}
	for (let t = 0; t < corners.length; t += 3) {
		const [a, b, c] = [
			one[corners[t]!]!,
			one[corners[t + 1]!]!,
			one[corners[t + 2]!]!,
		];
		const [x, y, z] = [apart(a, b), apart(b, c), apart(c, a)];
		const half = (x + y + z) / 2;
		pieces.get(find(a))!.area += Math.sqrt(
			Math.max(0, half * (half - x) * (half - y) * (half - z)),
		);
	}
	const left = corners.filter((_, i) => {
		const { area, long } = pieces.get(find(one[corners[i - (i % 3)]!]!))!;
		return area > long * size * 0.9;
	});
	let all = 0;
	for (const { area } of pieces.values()) all += area;
	return { left, wide: all / (corners.length / 3) };
}

const nearby = [0, -1, 1];
/** The other side's corner to each one, if both sides are alike and an edge runs down the middle. */
export function mirrorOf(
	at: Float64Array,
	one: Uint32Array,
	corners: readonly number[],
) {
	const step = 2e-4;
	const count = at.length / 3;
	const key = (x: number, y: number, z: number) =>
		`${Math.round(x / step)},${Math.round(y / step)},${Math.round(z / step)}`;
	const known = new Map<string, number>();
	for (let i = 0; i < count; i++)
		known.set(key(at[3 * i]!, at[3 * i + 1]!, at[3 * i + 2]!), i);
	const other = new Int32Array(count).fill(-1);
	for (let i = 0; i < count; i++) {
		const [x, y, z] = [at[3 * i]!, at[3 * i + 1]!, at[3 * i + 2]!];
		// It may have been rounded to the next step: the very place first.
		for (let k = 0; k < 27 && other[i]! < 0; k++)
			other[i] =
				known.get(
					key(
						-x + step * nearby[k % 3]!,
						y + step * nearby[Math.floor(k / 3) % 3]!,
						z + step * nearby[Math.floor(k / 9)]!,
					),
				) ?? -1;
		if (other[i]! < 0) return;
	}
	// A few triangles may lie across the middle, and stay without lines.
	let across = 0;
	for (let t = 0; t < corners.length; t += 3)
		if (straddles(at, one, corners, t)) across++;
	return across * 3 < corners.length / 200 ? other : undefined;
}
/** How far from the plane a figure is mirrored at still counts as on it, in metres. */
export const middling = 2e-4;
export function straddles(
	at: Float64Array,
	one: Uint32Array,
	corners: readonly number[],
	t: number,
) {
	let [left, right] = [false, false];
	for (let k = 0; k < 3; k++) {
		const x = at[3 * one[corners[t + k]!]!]!;
		if (x < -middling) left = true;
		else if (x > middling) right = true;
	}
	return left && right;
}

/**
 * What is built of a few large faces is told by its own edges, all but those within a flat face; there
 * is nothing for a net to run along. Each of the three numbers is nought on one side of the triangle.
 */
export function edges(
	at: Float64Array,
	one: Uint32Array,
	corners: readonly number[],
) {
	const count = at.length / 3;
	const out = collector();
	const facing = new Map<number, number[]>();
	const beside = new Map<number, number[]>();
	const keyOf = (a: number, b: number) =>
		Math.min(a, b) * count + Math.max(a, b);
	const sides = (t: number) =>
		[0, 1, 2].map((k) =>
			// The side across from the corner `k`.
			keyOf(
				one[corners[t + ((k + 1) % 3)]!]!,
				one[corners[t + ((k + 2) % 3)]!]!,
			),
		);
	for (let t = 0; t < corners.length; t += 3) {
		const [a, b, c] = [0, 1, 2].map((k) => 3 * one[corners[t + k]!]!);
		const e = (to: number, k: number) => at[to + k]! - at[a! + k]!;
		const x = e(b!, 1) * e(c!, 2) - e(b!, 2) * e(c!, 1);
		const y = e(b!, 2) * e(c!, 0) - e(b!, 0) * e(c!, 2);
		const z = e(b!, 0) * e(c!, 1) - e(b!, 1) * e(c!, 0);
		const long = Math.hypot(x, y, z) || 1;
		facing.set(t, [x / long, y / long, z / long]);
		for (const key of sides(t))
			beside.set(key, [...(beside.get(key) ?? []), t]);
	}
	for (let t = 0; t < corners.length; t += 3) {
		const own = facing.get(t)!;
		const flat = sides(t).map((key) => {
			const both = beside.get(key)!;
			const other = facing.get(both[0] === t ? both[1]! : both[0]!);
			return (
				both.length === 2 &&
				own.reduce((sum, v, k) => sum + v * other![k]!, 0) > 0.9995
			);
		});
		for (let k = 0; k < 3; k++) {
			const [u, v, w] = flat.map((hidden, side) =>
				hidden || side === k ? 0.5 : 0,
			);
			out.add(corners[t + k]!, u!, v!, w!);
		}
	}
	return out.done();
}
