import { Matrix4, Ray, Vector3 } from "three";
import { beforeAll, expect, test } from "bun:test";
import type { Dive } from "../src/themes/submarine/dive";
import { floorAt } from "../src/themes/submarine/ground";
import { growGarden } from "../src/themes/submarine/growth/garden-grow";
import { gravelAt } from "../src/themes/submarine/growth/gravel";
import {
	FAR,
	farShape,
	stoneShapeNames,
	type StoneShape,
	TILE,
} from "../src/themes/submarine/growth/kinds";
import { PEBBLE, SMALL } from "../src/themes/submarine/growth/lay-stone";
import { siteOf } from "../src/themes/submarine/growth/site";
import {
	cutStone,
	depthIn,
	facesOf,
	joined,
	spanAt,
} from "../src/themes/submarine/growth/stone-cut";
import { pileUp } from "../src/themes/submarine/growth/stone-heap";
import {
	FOOT,
	stoneGeometries,
	stoneTop,
} from "../src/themes/submarine/growth/stones";
import { buildTile } from "../src/themes/submarine/growth/tile";
import { Planting } from "../src/themes/submarine/growth/tile-kit";
import { strew } from "../src/themes/submarine/growth/tile-stones";
import { poseAt } from "../src/themes/submarine/journey";
import { random } from "../src/themes/submarine/noise";
import type { Part } from "../src/themes/submarine/parts";
import { buildSight } from "../src/themes/submarine/sights";
import { dives, raiseSea } from "./submarine-voyage";

beforeAll(raiseSea, 30_000);

/** The most corners and triangles of each kind of stone. */
const MOST = { boulder: [18, 28], pebble: [12, 16], heap: [130, 200] } as const;
const kindOf = (shape: string) => shape.slice(0, -1) as keyof typeof MOST;
const stones = stoneGeometries();
const isStone = (part: Part) => part.shape in stones;

const cornersOf = (shape: StoneShape) => {
	const position = stones[shape].getAttribute("position");
	return Array.from({ length: position.count }, (_, i) =>
		new Vector3().fromBufferAttribute(position, i),
	);
};

test("a stone spends no corner it can do without, and never the same one twice", () => {
	for (const shape of stoneShapeNames) {
		const [corners, triangles] = MOST[kindOf(shape)];
		const points = cornersOf(shape);
		const index = [...stones[shape].index!.array];
		expect(points.length, shape).toBeLessThanOrEqual(corners);
		expect(index.length / 3, shape).toBeLessThanOrEqual(triangles);
		expect(new Set(index).size, shape).toBe(points.length);
		expect(
			new Set(
				points.map((p) =>
					p
						.toArray()
						.map((v) => v.toFixed(4))
						.join(),
				),
			).size,
			shape,
		).toBe(points.length);
	}
});

test("each fills the unit box from its foot up, and tells the shader how open its corners lie", () => {
	for (const shape of stoneShapeNames) {
		const points = cornersOf(shape);
		for (const [axis, low, high] of [
			["x", -0.5, 0.5],
			["y", 0, 1],
			["z", -0.5, 0.5],
		] as const) {
			expect(Math.min(...points.map((p) => p[axis])), shape).toBeCloseTo(
				low,
				5,
			);
			expect(Math.max(...points.map((p) => p[axis])), shape).toBeCloseTo(
				high,
				5,
			);
		}
		const normal = stones[shape].getAttribute("normal");
		for (let i = 0; i < normal.count; i++)
			expect(new Vector3().fromBufferAttribute(normal, i).length()).toBeCloseTo(
				1,
				4,
			);
		const open = [...stones[shape].getAttribute("aOpen").array];
		expect(Math.min(...open), shape).toBeGreaterThan(0);
		expect(Math.max(...open), shape).toBeCloseTo(1, 1);
		// The cracks of a heap are dark.
		if (kindOf(shape) === "heap")
			expect(Math.min(...open), shape).toBeLessThan(0.45);
	}
});

test("a cut stone is closed and bulges everywhere: as many corners as its faces make, no more", () => {
	for (let seed = 1; seed < 40; seed++) {
		const planes = cutStone(random(seed), 6, false);
		const { points, faces } = joined(facesOf(planes), 0);
		const edges = faces.reduce((n, face) => n + face.length, 0) / 2;
		expect(points.length - edges + faces.length).toBe(2);
		expect(points.length).toBeLessThanOrEqual(2 * faces.length - 4);
		for (const p of points) expect(depthIn(planes, p)).toBeGreaterThan(-1e-6);
	}
});

test("in a heap every boulder lies on the sand or on another", () => {
	for (let seed = 1; seed < 9; seed++) {
		const heap = pileUp(random(seed), 9);
		heap.forEach(({ planes, size, centre }, k) => {
			// The least room between it and what is under it, looked for all over it.
			let gap = Infinity;
			for (let i = 0; i <= 60; i++)
				for (let j = 0; j <= 60; j++) {
					const x = centre.x + (i / 30 - 1) * size;
					const z = centre.z + (j / 30 - 1) * size;
					const own = spanAt(planes, x, z);
					if (!own) continue;
					gap = Math.min(gap, own[0]);
					for (const other of heap.slice(0, k)) {
						const under = spanAt(other.planes, x, z);
						if (under && under[0] < own[0])
							gap = Math.min(gap, own[0] - under[1]);
					}
				}
			expect(gap, `${seed}/${k}`).toBeLessThan(0.02);
		});
	}
});

/** The tiles about the eye at places along the way of some dives. */
function* views(list: readonly Dive[], step: number) {
	for (const dive of list) {
		const site = siteOf(dive, buildSight(dive.sight).parts);
		const made = new Map<string, readonly Part[]>();
		for (let t = dive.start; t < dive.end; t += step) {
			const eye = poseAt(dive, t);
			if (eye.y > -3 || eye.y - floorAt(dive.floor, eye.x, eye.z) > 45)
				continue;
			const [ix, iz] = [Math.floor(eye.x / TILE), Math.floor(eye.z / TILE)];
			const fresh: Part[] = [];
			const about: Part[] = [];
			for (let i = ix - 2; i <= ix + 2; i++)
				for (let k = iz - 2; k <= iz + 2; k++) {
					const key = `${i},${k}`;
					let parts = made.get(key);
					if (!parts) {
						parts = buildTile(site, i, k).parts.filter(isStone);
						made.set(key, parts);
						fresh.push(...parts);
					}
					about.push(...parts);
				}
			yield { dive, eye, fresh, about };
		}
	}
}

test("no light shows under a stone on the floor, and all in view cost few triangles", () => {
	/** Of each kind, how many lie there, and those whose foot stands over the floor. */
	const laid = { boulder: 0, pebble: 0, heap: 0 };
	const showing = { boulder: 0, pebble: 0, heap: 0 };
	let worst = 0;
	const p = new Vector3();
	const costs: number[] = [];
	for (const { dive, eye, fresh, about } of views(
		[...dives(7, 5), ...dives(23, 3)],
		40,
	)) {
		for (const part of fresh) {
			const shape = part.shape as StoneShape;
			const m = new Matrix4().fromArray(part.matrix);
			const width = new Vector3().setFromMatrixColumn(m, 0).length();
			// What is narrower is drawn on the floor itself; kept out of the way, one may be made smaller.
			expect(width).toBeGreaterThan(SMALL * 0.45);
			if (kindOf(shape) === "pebble") expect(width).toBeLessThan(PEBBLE);
			laid[kindOf(shape)]++;
			const over = Math.max(
				...cornersOf(shape)
					.filter(({ y }) => y < 0.01)
					.map((corner) => {
						p.copy(corner).applyMatrix4(m);
						return p.y - floorAt(dive.floor, p.x, p.z);
					}),
			);
			if (over > 0.05) showing[kindOf(shape)]++;
			if (kindOf(shape) !== "pebble") worst = Math.max(worst, over);
		}
		costs.push(
			about.reduce((sum, { shape, matrix: m }) => {
				const off = Math.hypot(m[12]! - eye.x, m[13]! - eye.y, m[14]! - eye.z);
				const drawn = off <= FAR || farShape[shape] !== null;
				return sum + (drawn ? stones[shape as StoneShape].index!.count / 3 : 0);
			}, 0),
		);
	}
	expect(laid.boulder).toBeGreaterThan(5000);
	expect(laid.heap).toBeGreaterThan(300);
	expect(showing.heap).toBe(0);
	expect(showing.boulder / laid.boulder).toBeLessThan(0.0005);
	expect(showing.pebble / laid.pebble).toBeLessThan(0.002);
	expect(worst).toBeLessThan(0.15);
	expect(costs.reduce((a, b) => a + b, 0) / costs.length).toBeLessThan(30_000);
}, 60_000);

test("no heap is thrown over the rocks and corals of a garden", () => {
	let heaps = 0;
	const over: string[] = [];
	for (const dive of [...dives(7, 6), ...dives(23, 6)]) {
		const site = siteOf(dive, buildSight(dive.sight).parts);
		for (const garden of site.gardens) {
			const [x, z] = garden.centre;
			const grown = growGarden(site, garden).parts;
			const own = new Set(grown.map(({ matrix: m }) => `${m[12]},${m[14]}`));
			const rocks = grown.filter(({ shape }) => /^(mound|stack)$/.test(shape));
			const { parts } = buildTile(
				site,
				Math.floor(x / TILE),
				Math.floor(z / TILE),
			);
			for (const { shape, matrix: m } of parts) {
				if (!shape.startsWith("heap") || own.has(`${m[12]},${m[14]}`)) continue;
				heaps++;
				const wide = Math.hypot(m[0]!, m[1]!, m[2]!);
				for (const { matrix: r } of rocks)
					if (Math.hypot(m[12]! - r[12]!, m[14]! - r[14]!) < wide * 0.4)
						over.push(`${dive.index} ${garden.kind} ${wide.toFixed(1)}`);
			}
		}
	}
	expect(heaps).toBeGreaterThan(30);
	expect(over).toEqual([]);
});

test("the boulders of a volcano's side and under a cliff lie as the ground slopes", () => {
	const p = new Vector3();
	const seen = new Set<string>();
	for (const dive of [...dives(7, 20), ...dives(23, 12)]) {
		const { sight } = dive;
		if (sight.kind !== "volcano" && sight.kind !== "abyss") continue;
		seen.add(sight.kind);
		const showing: string[] = [];
		const lain = buildSight(sight).parts.filter(isStone);
		for (const part of lain) {
			const m = new Matrix4().fromArray(part.matrix);
			for (const corner of cornersOf(part.shape as StoneShape)) {
				if (corner.y > 0.01) continue;
				p.copy(corner).applyMatrix4(m);
				const over = p.y - floorAt(dive.floor, p.x, p.z);
				if (over > 0.12) showing.push(`${sight.kind} ${over.toFixed(2)}`);
			}
		}
		expect(lain.length).toBeGreaterThan(10);
		expect(
			showing.length / lain.length,
			showing.slice(0, 6).join("; "),
		).toBeLessThan(0.1);
	}
	expect([...seen].sort()).toEqual(["abyss", "volcano"]);
});

test("what grows on a stone is set by the very faces that are drawn", () => {
	for (const shape of stoneShapeNames) {
		const points = cornersOf(shape);
		const index = stones[shape].index!.array;
		let top = 0;
		let open = 0;
		for (let t = 0; t < index.length; t += 3) {
			const middle = [0, 1, 2]
				.reduce((sum, k) => sum.add(points[index[t + k]!]!), new Vector3())
				.divideScalar(3);
			const high = stoneTop(shape, middle.x, middle.z);
			// This face, or another that lies over it.
			expect(high, shape).toBeGreaterThan(middle.y - 1e-4);
			if (Math.abs(high - middle.y) < 1e-4) open++;
			top = Math.max(top, high);
		}
		expect(open, shape).toBeGreaterThan(3);
		expect(top, shape).toBeLessThanOrEqual(1);
		expect(stoneTop(shape, 0, 0), shape).toBeGreaterThan(FOOT);
		expect(stoneTop(shape, 0.7, 0.7), shape).toBe(0);
	}
});

test("the stones of a tile lie where the floor's shader strews its small ones", () => {
	let [here, all, fields] = [0, 0, 0];
	for (const dive of dives(7, 6)) {
		const { seed } = dive.floor.to;
		const site = siteOf(dive, buildSight(dive.sight).parts);
		for (let k = 0; k < 12; k++) {
			const [west, north] = [k * TILE, -k * TILE];
			const laid = strew(
				new Planting(site, random(k)),
				west,
				north,
				TILE,
				() => true,
			);
			for (const [x, z] of laid.fields) {
				here += gravelAt(x, z, seed);
				fields++;
			}
			for (let i = 0; i < 25; i++)
				all +=
					gravelAt(
						west + ((i % 5) + 0.5) * (TILE / 5),
						north + (Math.floor(i / 5) + 0.5) * (TILE / 5),
						seed,
					) / 25;
		}
	}
	expect(here / fields).toBeGreaterThan((all / 72) * 1.4);
});

test("no eye over the sand looks into a heap past a face left out", () => {
	const ray = new Ray();
	const hit = new Vector3();
	const next = random(5);
	for (const shape of stoneShapeNames) {
		const points = cornersOf(shape);
		const index = stones[shape].index!.array;
		let struck = 0;
		let inside = 0;
		for (let r = 0; r < 2500; r++) {
			const up = ((3 + 60 * next() ** 2) * Math.PI) / 180;
			const a = next() * Math.PI * 2;
			const way = new Vector3(
				Math.cos(up) * Math.cos(a),
				-Math.sin(up),
				Math.cos(up) * Math.sin(a),
			);
			const to = new Vector3(
				next() - 0.5,
				FOOT + next() * (1 - FOOT),
				next() - 0.5,
			);
			ray.set(to.addScaledVector(way, -4), way);
			let nearest = Infinity;
			let back = false;
			for (let t = 0; t < index.length; t += 3) {
				const [a, b, c] = [0, 1, 2].map((k) => points[index[t + k]!]!) as [
					Vector3,
					Vector3,
					Vector3,
				];
				if (!ray.intersectTriangle(a, b, c, false, hit)) continue;
				const far = hit.distanceTo(ray.origin);
				if (far >= nearest || hit.y < FOOT) continue;
				nearest = far;
				back = b.clone().sub(a).cross(c.clone().sub(a)).dot(way) > 0;
			}
			if (nearest === Infinity) continue;
			struck++;
			if (back) inside++;
		}
		expect(struck, shape).toBeGreaterThan(500);
		expect(inside / struck, shape).toBeLessThan(0.002);
	}
});
