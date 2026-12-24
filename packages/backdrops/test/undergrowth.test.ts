import { expect, test, vi } from "bun:test";
import { PlaneGeometry } from "three";
import {
	plantAt,
	plantKinds,
	plantNames,
} from "../src/parts/undergrowth/kinds";
import { plantFrom, plantShape } from "../src/parts/undergrowth/shape";
import { createSceneUndergrowth, PLANT } from "../src/parts/undergrowth/three";

vi.mock("../src/parts/undergrowth/atlas", () => ({
	plantPicture: () => ({ dispose: () => {} }),
}));

const PATCH = 14;
const plants = Array.from({ length: 900 }, (_, i) => [
	((i * 37) % 160) - 80 + 0.3,
	(i % 7) * 0.4,
	((i * 53) % 90) - 45 + 0.6,
	0.5 + (i % 5) * 0.2,
	i,
	(i % 10) / 10,
	1,
	1,
]).flat();

test("every plant stands in one patch of ground, and the patch's bounds hold it", () => {
	const undergrowth = createSceneUndergrowth({ uniforms: {}, light: "" });
	const { patches } = undergrowth.place("fern", plants);
	expect(patches.length).toBeGreaterThan(20);
	let count = 0;
	for (const { mesh, x, z } of patches) {
		const place = mesh.geometry.getAttribute("aPlace");
		const { center, radius } = mesh.geometry.boundingSphere!;
		count += place.count;
		for (let i = 0; i < place.count; i++) {
			const at = [place.getX(i), place.getY(i), place.getZ(i)] as const;
			expect(Math.abs(at[0] - x)).toBeLessThanOrEqual(PATCH / 2);
			expect(Math.abs(at[2] - z)).toBeLessThanOrEqual(PATCH / 2);
			const away = Math.hypot(
				at[0] - center.x,
				at[1] - center.y,
				at[2] - center.z,
			);
			expect(away + place.getW(i)).toBeLessThan(radius);
		}
	}
	expect(count).toBe(plants.length / PLANT);
	undergrowth.dispose();
});

test("only the patches near by are drawn, those nearest with all their blades; a scene let go frees them", () => {
	const undergrowth = createSceneUndergrowth({ uniforms: {}, light: "" });
	const group = undergrowth.place("fern", plants);
	undergrowth.season(1);
	undergrowth.show(group, "fern", 0, 0);
	const corners = (away: (d: number) => boolean) =>
		group.patches
			.filter(({ x, z }) => away(Math.hypot(x, z)))
			.map(({ mesh }) =>
				mesh.visible ? mesh.geometry.getAttribute("position").count : 0,
			);
	const { reach } = plantKinds.fern;
	const [near, far] = [
		corners((d) => d < 11),
		corners((d) => d > 20 && d < reach),
	];
	expect(near.length).toBeGreaterThan(0);
	expect(far.length).toBeGreaterThan(0);
	expect(new Set(near).size).toBe(1);
	expect(Math.max(...far)).toBeLessThan(near[0]!);
	expect(Math.min(...far)).toBeGreaterThan(0);
	expect(corners((d) => d > reach + PATCH).every((n) => n === 0)).toBe(true);
	const { geometry } = group.patches[0]!.mesh;
	undergrowth.clear(group);
	expect(group.patches).toEqual([]);
	expect(geometry.getAttribute("position")).toBeUndefined();
	// (Three.js's own kind of mesh still has its corners: nothing of its class is touched.)
	expect(new PlaneGeometry().getAttribute("position").count).toBe(4);
	undergrowth.dispose();
});

test("the blades that are only seen near by open out of the few that are seen before", () => {
	for (const name of plantNames) {
		const [near, far] = [plantShape(name), plantShape(name, true)];
		const { position: from, normal } = plantFrom(name);
		expect(normal.length).toBe(from.length);
		expect(from.length).toBe(near.position.length);
		const [least, most] = [0, 1, 2]
			.map((c) => far.position.filter((_, i) => i % 3 === c))
			.reduce<[number[], number[]]>(
				([low, high], own) => [
					[...low, Math.min(...own)],
					[...high, Math.max(...own)],
				],
				[[], []],
			);
		// None leaves the plant's bounds, and all of its blades have one that opens out of them.
		for (const [i, v] of from.entries()) {
			expect(v).toBeGreaterThanOrEqual(least[i % 3]! - 1e-9);
			expect(v).toBeLessThanOrEqual(most[i % 3]! + 1e-9);
		}
		const tips = (at: number[], parts: number) => {
			const size = (parts + 1) * 9;
			return new Set(
				Array.from({ length: at.length / size }, (_, k) =>
					at
						.slice((k + 1) * size - 6, (k + 1) * size - 3)
						.map((v) => v.toFixed(6))
						.join(),
				),
			);
		};
		const { parts } = plantKinds[name];
		expect(tips(from, parts[0])).toEqual(tips(far.position, parts[1]));
	}
});

test("each kind has its season, and one far off has fewer corners", () => {
	for (const name of plantNames) {
		const [near, far] = [plantShape(name), plantShape(name, true)];
		expect(far.index.length).toBeLessThanOrEqual(near.index.length);
		for (const shape of [near, far]) {
			expect(shape.position.every(Number.isFinite)).toBe(true);
			expect(Math.max(...shape.index)).toBeLessThan(shape.position.length / 3);
		}
		for (let season = 0; season < 4; season += 0.1) {
			const { withered, flowering, height } = plantAt(name, season);
			for (const v of [withered, flowering, height]) {
				expect(v).toBeGreaterThanOrEqual(0);
				expect(v).toBeLessThanOrEqual(1);
			}
			const next = plantAt(name, (season + 0.1) % 4);
			expect(Math.abs(next.height - height)).toBeLessThan(0.35);
		}
	}
	// (In April what is tall in summer has only just come up, and nothing of the winter's stands among it.)
	for (const name of [
		"fern",
		"silver",
		"white",
		"violet",
		"yellow",
		"reed",
	] as const) {
		const [april, july] = [plantAt(name, 0.5), plantAt(name, 1.5)];
		expect(april.height).toBeLessThan(0.55 * july.height);
		expect(april.withered).toBeLessThan(0.05);
	}
	expect(plantAt("silver", 2.5).flowering).toBeGreaterThan(0.9);
	expect(plantAt("silver", 1.2).flowering).toBe(0);
	expect(plantAt("white", 3.4).flowering).toBe(0);
});

test("leaving lets go of the plants' own shapes, which the patches share, once one has been drawn", () => {
	const undergrowth = createSceneUndergrowth({ uniforms: {}, light: "" });
	const group = undergrowth.place("fern", plants);
	const { mesh } = group.patches[0]!;
	const freed = new Set<unknown>();
	// (As the renderer does with a geometry that it has drawn: what hangs on it then goes from the graphics card.)
	mesh.geometry.addEventListener("dispose", ({ target }) => {
		for (const attribute of Object.values(target.attributes))
			freed.add(attribute);
	});
	const { geometry } = mesh;
	const shared = [
		geometry.getAttribute("position"),
		geometry.getAttribute("aFrom"),
		geometry.getIndex(),
	];
	Reflect.apply(mesh.onAfterRender, mesh, []);
	undergrowth.clear(group);
	expect(freed.size).toBe(0);
	undergrowth.dispose();
	for (const attribute of shared) expect(freed.has(attribute)).toBe(true);
});
