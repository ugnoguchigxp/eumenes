import { Mesh, MeshBasicMaterial, Raycaster, Vector3 } from "three";
import { describe, expect, test } from "bun:test";
import { createRandom } from "../src/parts/backdrop-gl";
import { rockKinds, type RockName } from "../src/parts/rocks/kinds";
import { scatter, type Pattern } from "../src/parts/rocks/scatter";
import {
	heaps,
	rockShape,
	singles,
	type RockShape,
} from "../src/parts/rocks/shape";
import { placed, pointsOn, topAt, type Rock } from "../src/parts/rocks/surface";
import { geometryOf } from "../src/parts/rocks/three";
import { add, cross, dot, length, unit, type V } from "../src/parts/vector";

const kinds = Object.keys(rockKinds) as RockName[];
const every = kinds.flatMap((kind) =>
	[...singles, ...heaps].map((shape) => ({ kind, shape })),
);
const ground = (x: number, z: number) =>
	0.35 * Math.sin(x * 0.7) + 0.3 * Math.cos(z * 0.9 + x * 0.3);

/** What a ray meets first of a shape: how far, and whether the face looks its way. */
function first({ points, triangles }: RockShape, from: V, way: V) {
	let near: { far: number; facing: number } | undefined;
	for (const [a, b, c] of triangles) {
		const ab = add(points[b]!, points[a]!, -1);
		const ac = add(points[c]!, points[a]!, -1);
		const across = cross(way, ac);
		const by = dot(ab, across);
		if (Math.abs(by) < 1e-12) continue;
		const to = add(from, points[a]!, -1);
		const u = dot(to, across) / by;
		const turned = cross(to, ab);
		const v = dot(way, turned) / by;
		const far = dot(ac, turned) / by;
		if (u < 0 || v < 0 || u + v > 1 || far < 1e-9) continue;
		if (!near || far < near.far) near = { far, facing: by };
	}
	return near;
}

describe.each(every)("$kind, shape $shape", ({ kind, shape: number }) => {
	const shape = rockShape(kind, number);

	test("is 1 wide, as high as its kind, and in few corners", () => {
		const xs = shape.points.map(([x]) => x);
		expect(Math.max(...xs) - Math.min(...xs)).toBeCloseTo(1, 5);
		const heap = number >= singles.length;
		const { high, worn, beds } = rockKinds[kind];
		if (!heap) {
			expect(shape.high).toBeGreaterThan(high[0] * 0.85);
			expect(shape.high).toBeLessThan(high[1] * 1.2);
		}
		expect(shape.points.length).toBeLessThanOrEqual(
			heap ? 170 : worn ? 90 : beds ? 60 : 18,
		);
		for (const normal of shape.normals) expect(length(normal)).toBeCloseTo(1);
		for (const open of shape.open) {
			expect(open).toBeGreaterThanOrEqual(0.3);
			expect(open).toBeLessThanOrEqual(1);
		}
	});

	test("has no hole and no face turned inside out, from wherever it is seen above the ground", () => {
		const random = createRandom(number + 1);
		let met = 0;
		let inside = 0;
		// Between beds a crack is narrow: it takes many looks to meet one.
		const looks = rockKinds[kind].beds && number < singles.length ? 20000 : 700;
		for (let k = 0; k < looks; k++) {
			const around = random() * Math.PI * 2;
			const eye: V = [
				Math.cos(around) * 3,
				random() * 2.5,
				Math.sin(around) * 3,
			];
			// Towards a place in the rock over the ground, so that the way there is over it too.
			const to: V = [
				random() - 0.5,
				random() * shape.high,
				(random() - 0.5) * shape.deep,
			];
			const hit = first(shape, eye, unit(add(to, eye, -1)));
			if (!hit) continue;
			met++;
			if (hit.facing <= 0) inside++;
		}
		expect(inside).toBe(0);
		expect(met).toBeGreaterThan(300);
	});
});

const patterns: Pattern[] = ["single", "heap", "outcrop", "pebbles"];
const lay = (kind: RockName, pattern: Pattern, seed: number) =>
	scatter({
		kind,
		pattern,
		at: [seed * 3, -seed * 5],
		across: pattern === "single" ? 1 : 6,
		ground,
		random: createRandom(seed * 7919),
	});

test("the same number lays the same rocks", () => {
	for (const kind of kinds)
		for (const pattern of patterns)
			expect(lay(kind, pattern, 3)).toEqual(lay(kind, pattern, 3));
	expect(lay("granite", "heap", 3)).not.toEqual(lay("granite", "heap", 4));
});

test("on uneven ground no rock leaves a gap under it", () => {
	let laid = 0;
	for (const kind of kinds)
		for (const pattern of patterns)
			for (let seed = 1; seed < 9; seed++)
				for (const rock of lay(kind, pattern, seed)) {
					const { shape, points } = placed(rock);
					expect(shape.foot.length).toBeGreaterThan(2);
					for (const k of shape.foot) {
						const [x, y, z] = points[k]!;
						expect(y).toBeLessThan(ground(x, z));
					}
					laid++;
				}
	expect(laid).toBeGreaterThan(600);
});

test("the top read off a rock is the top that is drawn, and what grows on it stands there", () => {
	const ray = new Raycaster();
	const material = new MeshBasicMaterial();
	for (const kind of kinds) {
		const rocks: Rock[] = lay(kind, "outcrop", 2);
		const mesh = new Mesh(geometryOf(rocks), material);
		const random = createRandom(11);
		let over = 0;
		for (let k = 0; k < 200; k++) {
			const x = 6 + (random() - 0.5) * 6;
			const z = -10 + (random() - 0.5) * 6;
			ray.set(new Vector3(x, 50, z), new Vector3(0, -1, 0));
			const drawn = ray.intersectObject(mesh)[0];
			const top = topAt(rocks, x, z);
			expect(!!top).toBe(!!drawn);
			if (!top || !drawn) continue;
			over++;
			expect(Math.abs(top.y - drawn.point.y)).toBeLessThan(0.001);
			expect(top.normal[1]).toBeCloseTo(drawn.face!.normal.y, 3);
		}
		expect(over).toBeGreaterThan(50);
		const spots = pointsOn(rocks[0]!, 40, ground, random);
		expect(spots.length).toBeGreaterThan(30);
		for (const { at, normal } of spots) {
			expect(normal[1]).toBeGreaterThan(0.2);
			expect(at[1]).toBeGreaterThan(ground(at[0], at[2]));
			expect(topAt(rocks[0]!, at[0], at[2])!.y).toBeCloseTo(at[1], 3);
			const from = new Vector3(...at).addScaledVector(
				new Vector3(...normal),
				0.01,
			);
			ray.set(from, new Vector3(...normal).negate());
			const own = ray.intersectObject(
				new Mesh(geometryOf([rocks[0]!]), material),
			)[0];
			expect(own!.distance).toBeCloseTo(0.01, 4);
		}
	}
});
