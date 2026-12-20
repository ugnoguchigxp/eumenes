import { Vector3 } from "three";
import { expect, test } from "vitest";
import { createLabView } from "../ai-lab/view";

test("the lab clips weather beyond the wall and dome without clipping indoor objects", () => {
	const view = createLabView(0.02849);
	const { room, exterior } = view;
	room.updateMatrixWorld();
	exterior.updateMatrixWorld();
	for (const [aspect, shift] of [
		[16 / 9, 0],
		[420 / 820, 1.19],
	] as const) {
		view.resize(aspect, 0.6855, shift);
		// Measured along the seated camera axis, including the upper dome
		// above the height of a station canopy.
		for (const [height, depth] of [
			[0, 1],
			[1, 7.859],
			[4, 7.875],
		] as const) {
			const point = new Vector3(0, height, -depth).applyMatrix4(
				room.matrixWorld,
			);
			expect(point.clone().project(room).z).toBeGreaterThan(-1);
			expect(point.clone().project(exterior).z).toBeLessThan(-1);
		}
		for (const depth of [8.1, 25.5, 120]) {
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
