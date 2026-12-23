import { afterEach, expect, test, vi } from "bun:test";
import { spaceRatio } from "../src/themes/space";
import {
	SPACE_FOCAL,
	SPACE_FOV,
	add,
	ahead,
	along,
	axisOf,
	ballAxes,
	cross,
	dot,
	fromView,
	minus,
	outOf,
	project,
	ray,
	shownRadius,
	times,
	toView,
	trueRadius,
	unit,
	type SpaceCamera,
	type Vec3,
} from "../src/themes/space/camera";

const level: SpaceCamera = { aspect: 16 / 9, focal: SPACE_FOCAL, pitch: 0 };
/** As with a cockpit: the line of sight points a little above the way ahead. */
const raised: SpaceCamera = { ...level, pitch: 0.0643 };
const cameras = [level, raised, { aspect: 420 / 820, focal: 3, pitch: -0.2 }];
const places: Vec3[] = [
	[0, 0, 1],
	[3, -2, 10],
	[-40, 25, 900],
	[0.2, 0.1, 0.5],
	[-1, -1, -4],
];
function near(one: Vec3, other: Vec3, digits = 9) {
	one.forEach((value, i) => expect(value).toBeCloseTo(other[i]!, digits));
}

test("the camera sees 30 degrees from top to bottom: the edge of the area is one half height away", () => {
	expect((SPACE_FOV * 180) / Math.PI).toBeCloseTo(30);
	const top = ray(level, 0, 1);
	expect((Math.atan2(top[1], top[2]) * 180) / Math.PI).toBeCloseTo(15);
	expect(project(level, top)!.y).toBeCloseTo(1);
});

test("a place keeps its length between the viewer's way and the line of sight, and comes back the same", () => {
	for (const camera of cameras)
		for (const at of places) {
			const seen = toView(camera, at);
			expect(Math.hypot(...seen)).toBeCloseTo(Math.hypot(...at));
			near(fromView(camera, seen), at);
			near(toView(camera, fromView(camera, at)), at);
		}
	// Without a cockpit both are the same axes; with one the line of sight points upwards.
	near(toView(level, [1, 2, 3]), [1, 2, 3]);
	const sight = fromView(raised, [0, 0, 1]);
	expect(sight[1]).toBeCloseTo(Math.sin(raised.pitch));
	expect(sight[2]).toBeCloseTo(Math.cos(raised.pitch));
});

test("a ray through a place on the screen shows at that place however far along it one goes", () => {
	for (const camera of cameras)
		for (const [x, y] of [
			[0, 0],
			[0.8, -0.4],
			[-1.6, 0.95],
		] as const) {
			const way = ray(camera, x, y);
			expect(Math.hypot(...way)).toBeCloseTo(1);
			for (const far of [0.5, 40, 1e9]) {
				const spot = project(camera, times(way, far))!;
				expect(spot.x).toBeCloseTo(x, 9);
				expect(spot.y).toBeCloseTo(y, 9);
				expect(spot.depth).toBeGreaterThan(0);
				expect(spot.depth).toBeLessThanOrEqual(far * (1 + 1e-12));
			}
		}
	// What is farther is drawn nearer the middle, and nothing behind the eye shows at all.
	expect(project(level, [1, 0, 20])!.x).toBeLessThan(
		project(level, [1, 0, 10])!.x,
	);
	expect(project(level, [0, 0, -5])).toBeNull();
	expect(project(level, [3, 1, 0])).toBeNull();
});

test("everything comes from the point of the way ahead: the middle, or below it where one looks up", () => {
	expect(ahead(level)[0]).toBe(0);
	expect(ahead(level)[1]).toBeCloseTo(0);
	for (const camera of cameras) {
		const spot = project(camera, [0, 0, 1000])!;
		expect(spot.x).toBeCloseTo(ahead(camera)[0]);
		expect(spot.y).toBeCloseTo(ahead(camera)[1]);
	}
	expect(ahead(raised)[1]).toBeLessThan(-0.2);
	// Flying on, a place beside the way moves straight away from that point.
	const [, middle] = ahead(raised);
	const before = project(raised, [40, 25, 900])!;
	const after = project(raised, [40, 25, 500])!;
	expect((after.y - middle) / after.x).toBeCloseTo(
		(before.y - middle) / before.x,
	);
	expect(after.x).toBeGreaterThan(before.x);
});

test("a ball's size on the screen gives back its true radius, from a speck to one that fills the view", () => {
	for (const size of [0.0003, 0.05, 0.6, 2.4])
		for (const distance of [12, 6000, 5e7]) {
			const radius = trueRadius(SPACE_FOCAL, size, distance);
			expect(radius).toBeLessThan(distance);
			expect(shownRadius(SPACE_FOCAL, radius, distance) / size).toBeCloseTo(1);
		}
	// Nearer it grows, and from inside it is large but still a number.
	expect(shownRadius(SPACE_FOCAL, 1, 2)).toBeGreaterThan(
		shownRadius(SPACE_FOCAL, 1, 3),
	);
	for (const distance of [1, 0.5, 0]) {
		const size = shownRadius(SPACE_FOCAL, 1, distance);
		expect(Number.isFinite(size)).toBe(true);
		expect(size).toBeGreaterThan(20);
	}
});

test("a ball's own axes stand square on each other, right-handed, with the last back to the eye", () => {
	for (const way of [
		...places,
		[900, 300, 1200],
		[-500, -800, 700],
	] as Vec3[]) {
		const axes = ballAxes(way);
		const { right, up, back } = axes;
		for (const axis of [right, up, back])
			expect(Math.hypot(...axis)).toBeCloseTo(1);
		expect(dot(right, up)).toBeCloseTo(0);
		expect(dot(up, back)).toBeCloseTo(0);
		expect(dot(back, right)).toBeCloseTo(0);
		// Right, up and towards the eye are a right-handed set. Across, up and ahead, in which they are
		// written, are a left-handed one: there the same product has the other sign.
		near(cross(right, up), times(back, -1));
		expect(right[0]).toBeGreaterThan(0);
		near(back, times(unit(way), -1));
		// From the ball the eye lies straight along its last axis.
		near(along(axes, times(way, -1)), [0, 0, Math.hypot(...way)], 6);
		for (const at of places) {
			near(outOf(axes, along(axes, at)), at);
			expect(Math.hypot(...along(axes, at))).toBeCloseTo(Math.hypot(...at));
		}
	}
	const straight = ballAxes([0, 0, 10]);
	near(straight.right, [1, 0, 0]);
	near(straight.up, [0, 1, 0]);
	near(straight.back, [0, 0, -1]);
});

test("a world's axis leans in the picture and opens towards the eye", () => {
	near(axisOf(0, 0), [0, 1, 0]);
	for (const lean of [-0.5, 0.3])
		for (const open of [0.1, 0.4]) {
			const axis = axisOf(lean, open);
			expect(Math.hypot(...axis)).toBeCloseTo(1);
			// Leaned to the left it points up and to the left; opened, its pole turns to the eye.
			expect(Math.sign(axis[0])).toBe(-Math.sign(lean));
			expect(Math.atan2(-axis[0], axis[1])).toBeCloseTo(lean);
			expect(Math.asin(axis[2])).toBeCloseTo(open);
		}
});

test("the small sums of places are what they say", () => {
	near(add([1, 2, 3], [4, 5, 6]), [5, 7, 9]);
	near(minus([1, 2, 3], [4, 5, 7]), [-3, -3, -4]);
	near(times([1, -2, 3], 2), [2, -4, 6]);
	near(cross([1, 0, 0], [0, 1, 0]), [0, 0, 1]);
	expect(dot([1, 2, 3], [4, 5, 6])).toBe(32);
	near(unit([0, 3, 4]), [0, 0.6, 0.8]);
	// Nowhere has no direction, but it is still a number.
	near(unit([0, 0, 0]), [0, 0, 0]);
});

afterEach(() => vi.unstubAllGlobals());
test("the voyage draws no more pixels than full HD has, and no more than one and a half per CSS pixel", () => {
	for (const density of [1, 1.25, 2, 3]) {
		vi.stubGlobal("devicePixelRatio", density);
		for (const [width, height] of [
			[320, 640],
			[420, 820],
			[1440, 900],
			[1920, 1080],
			[2560, 1440],
			[5120, 2880],
		] as const) {
			const ratio = spaceRatio(width, height);
			expect(width * height * ratio ** 2).toBeLessThanOrEqual(1920 * 1080 + 1);
			expect(ratio).toBeLessThanOrEqual(Math.min(1.5, density));
			// Where there is room for them, a small area gets all the pixels it may have.
			if (width === 320) expect(ratio).toBeCloseTo(Math.min(1.5, density));
		}
	}
});
