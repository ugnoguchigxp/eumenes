import { test, expect } from "bun:test";
import { createFormaCliExecutor } from "..";
import { measureBox, specimens, tolerance } from "./reliability.fixture";

test.skipIf(!createFormaCliExecutor().available())(
	"calibrate the independent OBJ oracle on known signed rotations",
	async () => {
		for (const angle of [-10, 0, 15, 20, 25]) {
			const observed = await measureBox(
				specimens.joint.script + " | rot(" + -angle + ",0,0)",
			);
			expect(Math.abs(observed.angle - angle)).toBeLessThan(tolerance);
			if (angle === 0) expect(observed.contact).toBe(true);
		}
	},
	30000,
);
