import {
	BoxGeometry,
	CylinderGeometry,
	SphereGeometry,
	type BufferGeometry,
} from "three";
import { expect, test } from "bun:test";
import { weave, type Woven } from "../weave";

const size = 0.02;
const clothOf = (geometry: BufferGeometry, of = size) => ({
	places: Float32Array.from(geometry.getAttribute("position").array),
	index: Uint32Array.from(geometry.index!.array),
	size: of,
});
/** Each edge a triangle has, with how far apart its ends lie on the grid and in space. */
function edgesOf(places: Float32Array, { from, on, index }: Woven) {
	return Array.from(index, (a, i) => {
		const b = index[i % 3 === 2 ? i - 2 : i + 1]!;
		const [p, q] = [from[a]!, from[b]!];
		return {
			way: [0, 1, 2].map((k) => places[3 * q + k]! - places[3 * p + k]!),
			squares: Math.hypot(
				on[3 * b]! - on[3 * a]!,
				on[3 * b + 1]! - on[3 * a + 1]!,
			),
			alongOne: Math.min(
				Math.abs(on[3 * b]! - on[3 * a]!),
				Math.abs(on[3 * b + 1]! - on[3 * a + 1]!),
			),
		};
	});
}

test("on a sleeve the lines run round it and along it, a square's width apart", () => {
	const sleeve = new CylinderGeometry(0.06, 0.06, 0.4, 48, 60, true);
	// Lying askew it is no different: the lines follow the shape, not the axes.
	sleeve.rotateZ(0.6).rotateX(0.4);
	const cloth = clothOf(sleeve);
	const axis = [-Math.sin(0.6), Math.cos(0.6) * Math.cos(0.4), 0];
	axis[2] = Math.cos(0.6) * Math.sin(0.4);
	const woven = weave(cloth);
	expect(woven.index).toHaveLength(cloth.index.length);
	const along = edgesOf(cloth.places, woven).filter(({ way }) => {
		const long = Math.hypot(...way);
		const share = way.reduce((sum, w, k) => sum + w * axis[k]!, 0) / long;
		return Math.abs(share) > 0.999;
	});
	expect(along.length).toBeGreaterThan(1000);
	const good = along.filter(({ way, squares, alongOne }) => {
		const wide = Math.hypot(...way) / size;
		return Math.abs(squares / wide - 1) < 0.15 && alongOne < 0.12 * wide;
	});
	expect(good.length / along.length).toBeGreaterThan(0.95);
});

test("the lines go on from one triangle to the next, but for a few places where a net on a ball has to end", () => {
	const cloth = clothOf(new SphereGeometry(0.12, 64, 48));
	const { from, on, index } = weave(cloth);
	/** What of the grid an edge has, from the triangle on either side: whichever way it lies there. */
	const seen = new Map<string, number[][]>();
	const at = (i: number) =>
		[0, 1, 2]
			.map((k) => Math.round(cloth.places[3 * from[i]! + k]! * 1e5))
			.join();
	index.forEach((a, i) => {
		const b = index[i % 3 === 2 ? i - 2 : i + 1]!;
		const [p, q] = at(a) < at(b) ? [a, b] : [b, a];
		const key = `${at(p)} ${at(q)}`;
		const off = (n: number) => Math.abs(on[n]! - Math.round(on[n]!));
		const crossed = [off(3 * p), off(3 * p + 1)].sort((x, y) => x - y);
		seen.set(key, [...(seen.get(key) ?? []), crossed]);
	});
	const shared = [...seen.values()].filter((sides) => sides.length === 2);
	const same = shared.filter(([one, other]) =>
		one!.every((off, k) => Math.abs(off - other![k]!) < 0.02),
	);
	expect(same.length / shared.length).toBeGreaterThan(0.97);
});

test("what is alike on both sides has the same lines on both, one of them down the middle", () => {
	const face = new SphereGeometry(0.1, 48, 40);
	const cloth = clothOf(face);
	const { from, on, index } = weave(cloth);
	const lines = new Map<string, number[]>();
	const key = (x: number, y: number, z: number) =>
		[x, y, z].map((v) => Math.round(v * 2e3) + 0).join();
	const off = (n: number) => Math.abs(on[n]! - Math.round(on[n]!));
	for (const i of index) {
		const [x, y, z] = cloth.places.subarray(3 * from[i]!, 3 * from[i]! + 3);
		if (Math.abs(y!) > 0.09) continue;
		const own = [off(3 * i), off(3 * i + 1)].sort((a, b) => a - b);
		if (Math.abs(x!) < 1e-5) expect(own[0]!).toBeLessThan(0.02);
		lines.set(key(x!, y!, z!), own);
	}
	let alike = 0;
	let both = 0;
	for (const [place, own] of lines) {
		const [x, y, z] = place.split(",").map(Number);
		const other = lines.get([-x! + 0, y, z].join());
		if (!other || !x) continue;
		both++;
		if (own.every((v, k) => Math.abs(v - other[k]!) < 0.02)) alike++;
	}
	expect(both).toBeGreaterThan(500);
	expect(alike / both).toBeGreaterThan(0.95);
});

test("a cord too slender for a square has none, and what is of a few large faces keeps their edges", () => {
	const cord = clothOf(new CylinderGeometry(0.002, 0.002, 0.3, 12, 40));
	expect(weave(cord).index).toHaveLength(0);
	const box = clothOf(new BoxGeometry(0.6, 0.4, 0.5));
	const { on, index } = weave(box);
	expect(index).toHaveLength(box.index.length);
	// Two sides of each triangle are the box's own edges; the third lies within a face, and is not drawn.
	for (let t = 0; t < index.length; t += 3) {
		const sides = [0, 1, 2].filter((side) =>
			[0, 1, 2].some((k) => on[3 * index[t + k]! + side] === 0),
		);
		expect(sides).toHaveLength(2);
	}
});
