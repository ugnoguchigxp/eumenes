import { readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "bun:test";
import {
	blocksOf,
	nextEra,
	pastOf,
	stillKnown,
} from "../src/parts/vision/blocks";
import { broughtBack, fireSteps, metreIn } from "../src/parts/vision/fire";
import type { Vision } from "../src/parts/vision/kinds";
import { sketchFollows } from "../src/parts/vision/manga";
import { eyeParts } from "../src/parts/vision/picture";
import { parseLabRoom } from "../src/themes/ai-lab/model";
import { labCamera } from "../src/themes/ai-lab/camera";
import { deckFrom } from "../src/themes/flight/finishing";

test("the eye's place is split so that both parts stay exact, on either side of nought", () => {
	for (const eye of [
		[0, 1.6, 0],
		[131_072.25, 1500, -98_304.5],
		[-3.5, 0, 511.75],
		[99.99, 611.99, -0.01],
	]) {
		const { low, high } = eyeParts(eye, [0, 0, -1]);
		low.forEach((part, i) => {
			expect(part).toBeGreaterThanOrEqual(0);
			expect(part).toBeLessThan(512);
			// To the last digit: a hair less, and the net far off jumps by a square.
			expect(Number.isInteger(high[i]! / 512)).toBe(true);
			expect(part + high[i]!).toBeCloseTo(eye[i]!, 9);
		});
	}
});

test("the ground's columns run away from the eye: they turn with it, gradually", () => {
	const turn = (degrees: number) => {
		const a = (degrees * Math.PI) / 180;
		return eyeParts([0, 0, 0], [Math.sin(a), 0, -Math.cos(a)]).turn;
	};
	expect([turn(0), turn(30), turn(180)]).toEqual([0, 0, 0]);
	expect([turn(90), turn(-70)]).toEqual([1, 1]);
	expect(turn(46)).toBeGreaterThan(0);
	expect(turn(46)).toBeLessThan(1);
	// Straight down there is no way ahead: the columns stay as they are.
	expect(eyeParts([0, 0, 0], [0, -1, 0]).turn).toBe(0);
});

/** An eye that looks along `heading` and up by `pitch`, both in radians, a little off its middle. */
function sightOf(eye: number[], heading: number, pitch: number, angle = 0.9) {
	const [s, c, u, v] = [heading, pitch].flatMap((a) => [
		Math.sin(a),
		Math.cos(a),
	]) as [number, number, number, number];
	const right = [c, 0, s];
	const up = [-s * u, v, c * u];
	const ahead = [s * v, u, -c * v];
	const high = Math.tan(angle / 2);
	const across = [
		...right.map((r) => r * high * 1.7),
		...up.map((r) => r * high),
	];
	return {
		sight: {
			out: [...across, ...ahead.map((a, i) => a + 0.1 * right[i]!)],
			eye,
		},
		/** Where a place is seen, -1 to 1 each way, and one over how far ahead it lies. */
		seen(place: number[]) {
			const to = place.map((p, i) => p - eye[i]!);
			const along = (way: number[]) =>
				way.reduce((sum, w, i) => sum + w * to[i]!, 0);
			const far = along(ahead);
			return [
				(along(right) / far - 0.1) / (high * 1.7),
				along(up) / far / high,
				1 / far,
			] as const;
		},
	};
}

test("a flame stays over what burns as the eye walks on and turns", () => {
	const before = sightOf([120.4, 1.6, -40], 0.4, -0.05);
	const now = sightOf([120.9, 1.7, -40.6], 0.52, 0.02, 0.8);
	const { back, shift } = broughtBack(now.sight, before.sight);
	for (const place of [
		[124, 0, -52],
		[121.5, 2.5, -44],
		[160, 30, -140],
	]) {
		const [x, y, near] = now.seen(place);
		const [a, b, w] = [0, 1, 2].map(
			(i) => back[i]! * x + back[i + 3]! * y + back[i + 6]! + shift[i]! * near,
		) as [number, number, number];
		const [wasX, wasY] = before.seen(place);
		expect(a / w).toBeCloseTo(wasX, 9);
		expect(b / w).toBeCloseTo(wasY, 9);
	}
	// 0.9 radians of view hold a metre, one metre off, about once.
	expect(metreIn(before.sight)).toBeCloseTo(0.5 / Math.tan(0.45), 9);
});

test("the fire is lit anew where the clock stands, and burns on with it otherwise", () => {
	const sum = (steps: { seconds: number }[]) =>
		steps.reduce((all, { seconds }) => all + seconds, 0);
	for (const [clock, before] of [
		[7, undefined],
		[7, 7],
		[2, 7],
	] as const) {
		const { anew, steps } = fireSteps(clock, before);
		expect(anew).toBe(true);
		// Long enough for the flames to have grown to their height.
		expect(sum(steps)).toBeGreaterThan(1);
		expect(steps.at(-1)!.moment).toBe(clock);
	}
	expect(fireSteps(7)).toEqual(fireSteps(7, 7));
	for (const rate of [24, 30, 60]) {
		const { anew, steps } = fireSteps(5 + 1 / rate, 5);
		expect(anew).toBe(false);
		expect(sum(steps)).toBeCloseTo(1 / rate, 9);
		for (const { seconds } of steps) expect(seconds).toBeLessThan(1 / 28);
	}
	// After the page has slept it goes on slowly, and does not leap.
	expect(sum(fireSteps(65, 5).steps)).toBeCloseTo(1 / 12, 9);
});

test("dots are whole pixels of the screen, about as many whatever its size, and blocks cover all of it", () => {
	for (const [width, height, pixels, dot] of [
		[1920, 1080, 1, 5],
		// Twice as fine a screen shows the same dots.
		[3840, 2160, 2, 10],
		[960, 540, 1, 2],
		[333, 200, 1, 2],
	] as const) {
		const { block, size } = blocksOf("pixel", width, height, pixels);
		expect(block[0] * width).toBeCloseTo(dot, 9);
		expect(block[1] * height).toBeCloseTo(dot, 9);
		expect(size[0] * dot).toBeGreaterThanOrEqual(width);
		expect(size[1] * dot).toBeGreaterThanOrEqual(height);
	}
	const near = blocksOf("voxel", 1920, 1080, 1);
	const fine = blocksOf("voxel", 3840, 2160, 2);
	expect(fine.size).toEqual(near.size);
	expect(fine.cube).toBe(near.cube * 2);
});

test("the lab's room is there as a shape, floor and all, in under 160 KB", async () => {
	const file = join(
		import.meta.dirname,
		"../src/themes/ai-lab/assets/room.glb",
	);
	expect(statSync(file).size).toBeLessThan(160_000);
	const shape = await parseLabRoom(new Uint8Array(readFileSync(file)).buffer);
	expect(shape.index!.count / 3).toBeGreaterThan(30_000);
	const place = shape.getAttribute("position");
	const lowest = Math.min(
		...Array.from({ length: place.count }, (_, i) => place.getY(i)),
	);
	// It stands in the frame of the eye: the floor lies the eye's height below it.
	expect(lowest).toBeCloseTo(-labCamera.height, 1);
	expect(shape.boundingSphere!.radius).toBeLessThan(40);
});

test("cubes are remembered from one picture to the next, but not where it stands still or after a while", () => {
	expect(stillKnown(12.016, 12)).toBe(true);
	expect(stillKnown(12, 12)).toBe(false);
	// Not even where the page was held up for some seconds.
	expect(stillKnown(15, 12)).toBe(true);
	expect(stillKnown(18, 12)).toBe(false);
	expect(stillKnown(2, 12)).toBe(false);
	expect(stillKnown(12, undefined)).toBe(false);
	// What was known before is told apart by a number, which is never that of an empty place.
	expect(nextEra(1)).toBe(2);
	expect(nextEra(255)).toBe(1);
});

test("the clouds' side keeps its height in the world for the cubes, and goes with the eye for the others", () => {
	const heights = (vision: Vision, above: boolean) =>
		Array.from({ length: 400 }, (_, i) => {
			const eye = (above ? 760 : 100) - i;
			const level = deckFrom(eye, above ? 640 : 120, above, vision);
			expect(Math.sign(level)).toBe(above ? -1 : 1);
			expect(Math.abs(level)).toBeGreaterThanOrEqual(
				vision === "voxel" ? 24 : 80,
			);
			return Math.round(eye + level);
		});
	expect(new Set(heights("code", true)).size).toBeGreaterThan(300);
	for (const above of [true, false]) {
		const kept = heights("voxel", above);
		// While the eye goes 400 metres down it moves by whole steps only.
		expect(new Set(kept).size).toBeLessThan(8);
		expect(kept[0]).toBe(above ? 640 : 128);
	}
});

test("the eye's pace is the same however long a picture took, so the seams keep their strength", () => {
	const pace = [65, 0, -20];
	for (const seconds of [1 / 60, 1 / 24, 0.31]) {
		const eye = [5000, 640, 12].map((part, i) => part + pace[i]! * seconds);
		pastOf(eye, [5000, 640, 12], seconds).forEach((part, i) =>
			expect(part).toBeCloseTo(pace[i]! / 24, 6),
		);
	}
});

test("a manga page goes on from the frame before only while time runs: a still one is always made alone", () => {
	expect(sketchFollows(10 + 1 / 60, 10)).toBe(true);
	// The first; the same moment again, as with reduced motion; another way begun anew; after a rest.
	for (const last of [undefined, 10, 11, 9])
		expect(sketchFollows(10, last), String(last)).toBe(false);
});
