import { expect, test } from "bun:test";
import {
	createLabPerformance,
	type LabPose,
} from "../src/themes/ai-lab/performance";
import { steps } from "../src/parts/steps";
import { labCamera } from "../src/themes/ai-lab/camera";
import { createLabView } from "../src/themes/ai-lab/view";
import layout from "../src/themes/ai-lab/layout.json";

// Physical desk chair in the Blender scene, independent of the viewing camera.
const seat = { x: 3.54, y: 1.56 };

const distance = (a: LabPose, b: LabPose) => Math.hypot(a.x - b.x, a.y - b.y);

test("the hand withdraws before a scan and the walk stays in the aisle on both trips", () => {
	const work = createLabPerformance();
	const sequence: string[] = [];
	let last = work.step(0, false),
		scanned = false,
		traced = false,
		nearest = Infinity;
	const dt = 1 / 24;
	for (let i = 1; i < 31 * 24; i++) {
		const p = work.step(i * dt, false);
		if (p.activity !== sequence.at(-1)) sequence.push(p.activity);
		if (work.measure > 0.9) {
			scanned = true;
			expect(p.activity).toBe("bench");
			expect(p.sample).toBeGreaterThan(4.45);
		}
		if (work.trace > 0.8) {
			traced = true;
			expect(p.activity).toBe("inspect");
		}
		expect(Math.hypot(p.x - 5, p.y - 6.1)).toBeGreaterThan(1.7);
		nearest = Math.min(
			nearest,
			Math.hypot(Math.max(0, 7.35 - p.x), Math.max(0, p.y - 6.6, 5.8 - p.y)),
		);
		const travelled = distance(last, p);
		expect(travelled).toBeLessThan(
			steps.walk.stride * steps.walk.rate * dt + 0.0003,
		);
		if (p.activity === "walk" && last.activity === "walk") {
			const expected =
				((p.sample - last.sample + 1) % 1) * 2 * steps.walk.stride;
			expect(Math.abs(travelled - expected)).toBeLessThan(0.00035);
		}
		last = p;
	}
	expect(nearest).toBeGreaterThan(0.3);
	expect(scanned && traced).toBe(true);
	expect(sequence).toEqual([
		"bench",
		"turn",
		"walk",
		"turn",
		"inspect",
		"turn",
		"walk",
		"turn",
		"bench",
	]);
});

test.each([2, 5, 10, 16, 24])(
	"a call at %i s interrupts work or travel and returns via the same aisle",
	(at) => {
		const work = createLabPerformance();
		let time = 0;
		const step = (engaged = false) => {
			const pose = work.step(time++ / 24, engaged);
			const edge = Math.hypot(
				Math.max(0, pose.x - 4.4),
				Math.max(0, pose.y - 3),
			);
			expect(edge).toBeGreaterThan(pose.activity === "walk" ? 0.35 : 0.33);
			return pose;
		};
		let p = step();
		while (time < at * 24) p = step();
		const first = step(true);
		expect(first.activity).toBe("notice");
		expect(distance(first, p)).toBeCloseTo(0, 5);
		for (let i = 0; i < 24 * 10; i++) p = step(i % 24 === 0);
		expect(p.activity).toBe("desk");
		expect(p.x).toBeCloseTo(4.737, 4);
		expect(p.y).toBeCloseTo(2.335, 4);
		expect(Math.hypot(seat.x - p.x, seat.y - p.y)).toBeLessThan(1.43);
		expect(
			Math.cos(p.yaw - Math.atan2(labCamera.x - p.x, p.y - labCamera.y)),
		).toBeCloseTo(1);
		expect(p.tilt).toBeGreaterThan(0.135);
		const next = work.step(500, false);
		expect(next.activity).toBe("desk");
		time = 500 * 24 + 1;
		for (let i = 0; i < 24 * 19; i++) {
			p = step();
			if (p.activity === "bench" || p.activity === "inspect") break;
		}
		expect(p.activity).toBe(at < 8 || at >= 22 ? "bench" : "inspect");
	},
);

test("the full route stays inside the standard width and the last steps stay in the portrait crop", () => {
	const work = createLabPerformance();
	const tan = layout.sensorWidth / (2 * layout.focalLength);
	const phone = 390 / 844;
	const phoneWidth = createLabView(0, tan).resize(phone) * phone;
	let visits = 0;
	for (let i = 0; i <= 45 * 48; i++) {
		const t = i / 48;
		const pose = work.step(t, t >= 17.5 && t < 25);
		const slope = (pose.x - labCamera.x) / (pose.y - labCamera.y);
		const centre = 0.5 + slope / (2 * tan);
		expect(centre).toBeGreaterThan(0.28);
		expect(centre).toBeLessThan(0.88);
		if (pose.y <= 3) {
			const portrait = 0.5 + slope / (2 * phoneWidth);
			expect(portrait).toBeGreaterThan(0.28);
			expect(portrait).toBeLessThan(0.88);
		}
		if (pose.activity === "desk") visits++;
	}
	expect(visits).toBeGreaterThan(3.2 * 48);
});

test("another cue on the way back does not teleport the figure", () => {
	const work = createLabPerformance();
	let last = work.step(0, true);
	for (let frame = 1; frame < 24 * 19; frame++) {
		const p = work.step(frame / 24, frame === 24 * 15);
		expect(distance(last, p)).toBeLessThan(0.042);
		if (frame === 24 * 15) {
			expect(last.activity).toBe("walk");
			expect(p.activity).toBe("notice");
		}
		last = p;
	}
});
