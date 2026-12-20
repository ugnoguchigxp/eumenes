import { expect, test } from "vitest";
import {
	createLabPerformance,
	seat,
	type LabPose,
} from "../ai-lab/performance";
import { gaits } from "../walk/walker";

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
		expect(travelled).toBeLessThan(gaits.walk.speed * dt + 0.0003);
		if (p.activity === "walk" && last.activity === "walk") {
			const expected =
				((p.sample - last.sample + 1) % 1) * 2 * gaits.walk.stride;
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
			expect(edge).toBeGreaterThan(0.35);
			return pose;
		};
		let p = step();
		while (time < at * 24) p = step();
		const first = step(true);
		expect(first.activity).toBe("notice");
		expect(distance(first, p)).toBeCloseTo(0, 5);
		for (let i = 0; i < 24 * 10; i++) p = step(i % 24 === 0);
		expect(p.activity).toBe("desk");
		expect(p.x).toBeCloseTo(4.76, 4);
		expect(p.y).toBeCloseTo(2.58, 4);
		expect(Math.hypot(seat.x - p.x, seat.y - p.y)).toBeLessThan(1.6);
		expect(
			Math.cos(p.yaw - Math.atan2(seat.x - p.x, p.y - seat.y)),
		).toBeCloseTo(1);
		expect(p.tilt).toBeGreaterThan(0.1);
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
