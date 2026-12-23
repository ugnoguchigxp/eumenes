import { readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { LineSegments, Mesh, Points } from "three";
import { expect, test } from "bun:test";
import { parseLabModel } from "../src/themes/ai-lab/model";
import { labCamera } from "../src/themes/ai-lab/camera";
import { createLabView } from "../src/themes/ai-lab/view";
import { focus } from "../src/themes/ai-lab/layout.json";

const directory = join(import.meta.dirname, "../src/themes/ai-lab/assets");

test("both exposures and the complete lab model fit in 650 KB", () => {
	const total = ["day.avif", "night.avif", "outlook.glb"].reduce(
		(sum, name) => sum + statSync(`${directory}/${name}`).size,
		0,
	);
	expect(total).toBeLessThanOrEqual(650_000);
});

test("the shipped lab restores indexed geometry, local pivots and point sizes", async () => {
	const bytes = readFileSync(`${directory}/outlook.glb`);
	const scene = await parseLabModel(new Uint8Array(bytes).buffer);
	const { pitch, tanHalfWidth } = scene.userData;
	expect(tanHalfWidth).toBeCloseTo(36 / (2 * 40), 8);
	const sphere = scene.getObjectByName("sphere")!.position;
	expect(sphere.x).toBeCloseTo(focus.x - labCamera.x, 5);
	expect(sphere.y).toBeCloseTo(focus.height - labCamera.height, 5);
	expect(sphere.z).toBeCloseTo(labCamera.y - focus.y, 5);
	const view = createLabView(pitch, tanHalfWidth);
	view.room.updateMatrixWorld();
	for (const aspect of [390 / 844, 16 / 9, 21 / 9]) {
		view.resize(aspect);
		const centre = sphere.clone().project(view.room);
		expect(Math.hypot(centre.x, centre.y)).toBeLessThan(1e-6);
	}
	let vertices = 0;
	let drawn = 0;
	for (const name of [
		"servo",
		"cable",
		"bars",
		"links",
		"nodes",
		"city",
		"windows",
		"stars",
	]) {
		const part = scene.getObjectByName(name);
		if (!(
			part instanceof Mesh ||
			part instanceof Points ||
			part instanceof LineSegments
		))
			throw new Error(`Missing lab layer: ${name}`);
		const g = part.geometry;
		const positions = g.getAttribute("position");
		const colors = g.getAttribute("color");
		expect(g.hasAttribute("_data")).toBe(false);
		expect(part.scale.toArray()).toEqual([1, 1, 1]);
		expect(part.position.toArray()).toEqual([0, 0, 0]);
		expect(positions.array.every(Number.isFinite)).toBe(true);
		expect(colors.count).toBe(positions.count);
		expect(colors.array.every(Number.isFinite)).toBe(true);
		vertices += positions.count;
		drawn += g.index?.count ?? positions.count;
		if (part instanceof Points) {
			const radii = g.getAttribute("_radius");
			expect(radii.count).toBe(positions.count);
			expect(radii.array.every((r: number) => r > 0 && r < 1)).toBe(true);
		} else {
			expect(g.index).not.toBeNull();
		}
		// The city shader hashes these exact coordinates to switch on lights.
		if (name === "windows") {
			expect(positions.count).toBe(3478);
			expect(positions.getX(0)).toBe(62.55015182495117);
			expect(colors.getX(0)).toBeCloseTo(2 / 3);
		}
		if (name === "servo") {
			expect(part.parent?.name).toBe("arm");
			expect(g.boundingBox?.max.y).toBeCloseTo(0.36, 3);
		}
		if (name === "nodes") {
			expect(part.parent?.name).toBe("sphere");
			expect(g.boundingBox?.max.x).toBeCloseTo(1.154, 3);
		}
	}
	expect(vertices).toBe(12_720);
	expect(drawn).toBe(23_921);
});
