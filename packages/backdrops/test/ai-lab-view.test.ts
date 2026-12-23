import { Vector3 } from "three";
import { expect, test, vi } from "bun:test";
import { createAiLab } from "../src/themes/ai-lab";
import { labCamera } from "../src/themes/ai-lab/camera";
import { createLabView } from "../src/themes/ai-lab/view";
import { roomWidth, roomHeight, focus } from "../src/themes/ai-lab/layout.json";

const draw = vi.fn();
vi.mock("../src/themes/ai-lab/scene", () => ({
	loadLab: async () => ({ draw, resize: vi.fn(), dispose: vi.fn() }),
}));

test("the lab draws whenever the stage asks, a resized canvas included: the stage keeps the pace", async () => {
	const ready = vi.fn();
	const lab = createAiLab(document.createElement("div"), ready);
	try {
		await vi.waitFor(() => expect(ready).toHaveBeenCalledOnce());
		lab.render(1, false);
		lab.render(1.005, false);
		expect(draw).toHaveBeenCalledTimes(2);
		lab.resize();
		lab.render(1.01, false);
		expect(draw).toHaveBeenCalledTimes(3);
	} finally {
		lab.dispose();
	}
});

const pitch = Math.atan2(
	focus.height - labCamera.height,
	focus.y - labCamera.y,
);

test("the 40 mm room covers either axis at one scale with the hologram fixed at the centre", () => {
	const view = createLabView(pitch, 0.45, 1920 / 1036);
	const { room } = view;
	room.updateMatrixWorld();
	const target = new Vector3(
		focus.x - labCamera.x,
		focus.height - labCamera.height,
		labCamera.y - focus.y,
	);
	for (const [w, h] of [
		[390, 844],
		[420, 820],
		[915, 915],
		[1036, 915],
		[1280, 720],
		[roomWidth, roomHeight],
		[1590, 684],
		[2560, 1080],
	] as const) {
		const tan = view.resize(w / h);
		const scale = Math.max(w / 10, h / 5.38941);
		expect(view.crop.x).toBeCloseTo(w / (10 * scale), 8);
		expect(view.crop.y).toBeCloseTo((h * 1920) / (10 * scale * 1036), 8);
		expect(Math.max(view.crop.x, view.crop.y)).toBeLessThanOrEqual(1 + 1e-10);
		const centre = target.clone().project(room);
		expect(centre.x).toBeCloseTo(0, 8);
		expect(centre.y).toBeCloseTo(0, 8);
		const right = target
			.clone()
			.add(new Vector3(1, 0, 0))
			.project(room);
		const up = target
			.clone()
			.add(new Vector3(0, 1, 0).applyQuaternion(room.quaternion))
			.project(room);
		expect((right.x * w) / 2).toBeCloseTo(scale, 7);
		expect((up.y * h) / 2).toBeCloseTo(scale, 7);
		expect((tan * w) / h).toBeCloseTo((0.45 * w) / (scale * roomWidth), 8);
	}
});

test("the lab clips weather beyond the wall and dome without clipping indoor objects", () => {
	const view = createLabView(pitch, 0.45);
	const { room, exterior } = view;
	room.updateMatrixWorld();
	exterior.updateMatrixWorld();
	for (const aspect of [390 / 844, 420 / 820, 1, 4 / 3, 16 / 9, 21 / 9]) {
		view.resize(aspect);
		// Measured depths along the camera axis for the wall and dome.
		for (const [height, depth] of [
			[0, 1],
			[1, 14.0391],
			[4, 14.0334],
		] as const) {
			const point = new Vector3(0, height, -depth).applyMatrix4(
				room.matrixWorld,
			);
			expect(point.clone().project(room).z).toBeGreaterThan(-1);
			expect(point.clone().project(exterior).z).toBeLessThan(-1);
		}
		for (const depth of [14.3, 25.5, 120]) {
			const point = new Vector3(1.8, 0.8, -depth);
			const sky = point.clone().project(exterior);
			const seat = point.clone().project(room);
			expect(sky.z).toBeGreaterThan(-1);
			expect(sky.z).toBeLessThan(1);
			expect(sky.x).toBeCloseTo(seat.x, 10);
			expect(sky.y).toBeCloseTo(seat.y, 10);
			expect(sky.unproject(exterior).distanceTo(point)).toBeLessThan(1e-8);
		}
	}
});
