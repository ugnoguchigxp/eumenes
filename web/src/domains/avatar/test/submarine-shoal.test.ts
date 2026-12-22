import { beforeAll, expect, test } from "vitest";
import { bubblesAbout, springsOf } from "../submarine/bubbles";
import type { Dive } from "../submarine/dive";
import { floorAt } from "../submarine/ground";
import { gardenHaunts, siteOf } from "../submarine/growth/site";
import { poseAt } from "../submarine/journey";
import { shoalBody } from "../submarine/shoal/body";
import {
	floorUnder,
	MOST,
	shoalsAt,
	shoalsMet,
	THERE,
	type Passing,
} from "../submarine/shoal/plan";
import { ROOM } from "../submarine/shoal/layer";
import {
	CLEAR,
	createShoal,
	FISH_STRIDE,
	shoalFish,
	type Craft,
	type ShoalPlan,
} from "../submarine/shoal/rules";
import { buildSight } from "../submarine/sights";
import { dives, raiseSea } from "./submarine-voyage";

beforeAll(raiseSea, 30_000);

const STEP = 1 / 24;
const none = new Float32Array(0);
/** A craft too far off to be minded. */
const away: Craft = { x: 1e4, y: 0, z: 0, vx: 0, vy: 0, vz: 0 };

const plan = (over: Partial<ShoalPlan>): ShoalPlan => ({
	key: "test",
	fish: "sardine",
	mood: "travel",
	count: 600,
	seed: 11,
	at: [0, -40, 0],
	when: 0,
	course: [1, 0],
	half: [6, 2.4, 2.6],
	axis: [1, 0],
	size: 0.2,
	apart: 1.4,
	...over,
});
const craftAt = (dive: Dive, time: number): Craft => {
	const a = poseAt(dive, time);
	const b = poseAt(dive, time + 0.25);
	return {
		x: a.x,
		y: a.y,
		z: a.z,
		vx: (b.x - a.x) * 4,
		vy: (b.y - a.y) * 4,
		vz: (b.z - a.z) * 4,
	};
};

test("a travelling shoal swims one way, a ball circles, and the fish of a reef go each their own", () => {
	const run = (over: Partial<ShoalPlan>) => {
		const shoal = createShoal(plan(over));
		const seen: ReturnType<typeof shoal.measure>[] = [];
		for (let k = 1; k <= 24 * 14; k++) {
			shoal.step(STEP, k * STEP, away, none);
			if (k > 24 * 6) seen.push(shoal.measure());
		}
		const middle = (list: number[]) =>
			list.toSorted((a, b) => a - b)[list.length >> 1]!;
		return {
			order: middle(seen.map((m) => m.order)),
			swirl: middle(seen.map((m) => m.swirl)),
			spread: middle(seen.map((m) => m.spread)),
		};
	};
	const travel = run({});
	expect(travel.order).toBeGreaterThan(0.8);
	const ball = run({
		mood: "ball",
		count: 1100,
		half: [2.8, 2.8, 2.8],
		apart: 1,
	});
	expect(ball.swirl).toBeGreaterThan(0.6);
	expect(ball.order).toBeLessThan(0.3);
	expect(ball.spread).toBeLessThan(3.5);
	const reef = run({ mood: "reef", fish: "reef", count: 200, half: [5, 2, 4] });
	expect(reef.order).toBeLessThan(0.5);
	expect(reef.spread).toBeLessThan(6);
});

test("a fright runs through the shoal as a wave, from fish to fish", () => {
	const shoal = createShoal(plan({ count: 1500, half: [7, 2.4, 2.4] }));
	for (let k = 1; k <= 48; k++) shoal.step(STEP, k * STEP, away, none);
	// All calm again, but for the few at one end.
	shoal.since.fill(1e6);
	const from = [
		Math.max(...Array.from(shoal.places).filter((_, i) => i % 3 === 0)),
		0,
		0,
	] as const;
	expect(shoal.startle(...from, 1.6, [-1, 0.1, 0])).toBeGreaterThan(2);
	let reached = 0;
	for (let k = 1; k <= 12; k++) {
		shoal.step(STEP, 2 + k * STEP, away, none);
		shoal.since.forEach((since, i) => {
			if (since > 40) return;
			reached = Math.max(
				reached,
				Math.hypot(
					shoal.places[i * 3]! - from[0],
					shoal.places[i * 3 + 1]!,
					shoal.places[i * 3 + 2]!,
				),
			);
		});
	}
	// Half a second on it is metres away, much farther than any of them has swum.
	expect(reached).toBeGreaterThan(3);
});

/** One passing, the craft going by: how near a fish comes to it, how many come near, and how many sink into the floor. */
function pass(dive: Dive, { plan, level }: Passing) {
	const shoal = createShoal(plan, floorUnder(dive, plan));
	const out = new Float32Array(plan.count * FISH_STRIDE);
	let nearest = Infinity;
	let round = 0;
	let buried = 0;
	let dry = 0;
	for (let t = level - 8, k = 0; t < level + 4; t += STEP, k++) {
		const craft = craftAt(dive, t);
		shoal.step(STEP, t, craft, none);
		expect(shoal.write(out, 0)).toBe(plan.count);
		let near = 0;
		for (let i = 0; i < out.length; i += FISH_STRIDE) {
			const [x, y, z] = [out[i]!, out[i + 1]!, out[i + 2]!];
			const d = Math.hypot(x - craft.x, y - craft.y, z - craft.z);
			nearest = Math.min(nearest, d);
			if (d < 6) near++;
			if (y > -0.2) dry++;
			// (The floor under each one, eight times a second.)
			if (k % 3 === 0 && d < 30 && y < floorAt(dive.floor, x, z)) buried++;
		}
		round = Math.max(round, near);
	}
	expect(out.every(Number.isFinite)).toBe(true);
	return { nearest, round, buried, dry };
}

test.each([7, 3])(
	"the craft goes through the middle of a shoal: fish on every side, none against its window, none in the floor (voyage %i)",
	(seed) => {
		let met = 0;
		for (const dive of dives(seed, 3))
			for (const passing of shoalsMet(dive).filter((p) => p.through)) {
				const { nearest, round, buried, dry } = pass(dive, passing);
				met++;
				expect(nearest).toBeGreaterThan(CLEAR - 0.1);
				expect(nearest).toBeLessThan(3.2);
				expect(round).toBeGreaterThan(60);
				expect(buried).toBe(0);
				expect(dry).toBe(0);
			}
		expect(met).toBeGreaterThan(2);
	},
	30_000,
);

test("no more fish are there at once than there is room for: none has to come in late, before the eye", () => {
	let most = 0;
	for (const seed of [7, 8, 29])
		for (const dive of dives(seed, 16)) {
			const met = shoalsMet(dive).map(({ plan }) => plan);
			for (let t = dive.start; t < dive.end; t += 1) {
				const eye = poseAt(dive, t);
				const there = met
					.filter(({ at }) => Math.hypot(at[0] - eye.x, at[2] - eye.z) < THERE)
					.reduce((sum, { count }) => sum + count, 0);
				most = Math.max(most, there);
			}
		}
	expect(most).toBeGreaterThan(2000);
	expect(most).toBeLessThanOrEqual(MOST);
});

test("in a still picture too, no fish is against the window or in the floor", () => {
	for (const dive of dives(7, 4))
		for (const { plan, level } of shoalsMet(dive).filter((p) => p.through)) {
			const eye = poseAt(dive, level);
			const shoal = createShoal(plan, floorUnder(dive, plan));
			shoal.part(eye.x, eye.y, eye.z);
			const out = new Float32Array(plan.count * FISH_STRIDE);
			shoal.write(out, 0);
			for (let i = 0; i < out.length; i += FISH_STRIDE) {
				const [x, y, z] = [out[i]!, out[i + 1]!, out[i + 2]!];
				expect(Math.hypot(x - eye.x, y - eye.y, z - eye.z)).toBeGreaterThan(
					CLEAR,
				);
				expect(y).toBeGreaterThan(floorAt(dive.floor, x, z) - 0.05);
				expect(y).toBeLessThan(-0.2);
			}
		}
});

test("a shoal is the same for the same dive, and lies clear of the ends where one dive hands over to the next", () => {
	for (const dive of dives(7, 8)) {
		const met = shoalsMet(dive);
		expect(shoalsMet(dive)).toEqual(met);
		const homes = shoalsAt(dive, buildSight(dive.sight).haunts);
		const keys = [...met.map(({ plan }) => plan), ...homes].map((p) => p.key);
		expect(new Set(keys).size).toBe(keys.length);
		for (const { level, plan } of met) {
			expect(level).toBeGreaterThan(dive.start + 14);
			expect(level).toBeLessThan(dive.end - 14);
			// Those of the deep are not the silver ones of the light.
			expect(plan.fish).toBe(
				-poseAt(dive, level).y > 180 ? "lantern" : "sardine",
			);
		}
	}
});

test("a fish's body is whole: unit length, normals of length one, no corner missing", () => {
	for (const fish of shoalFish) {
		const body = shoalBody(fish);
		const at = body.getAttribute("position");
		const normal = body.getAttribute("normal");
		const xs = Array.from({ length: at.count }, (_, i) => at.getX(i));
		expect(Math.max(...xs)).toBeCloseTo(0.5, 5);
		expect(Math.min(...xs)).toBeCloseTo(-0.5, 5);
		for (let i = 0; i < at.count; i++)
			expect(
				Math.hypot(normal.getX(i), normal.getY(i), normal.getZ(i)),
			).toBeCloseTo(1, 5);
		const index = Array.from(body.getIndex()!.array);
		expect(Math.max(...index)).toBeLessThan(at.count);
		expect(index.length % 3).toBe(0);
		// Few enough that thousands of them are drawn at once; those that live by the way fewer.
		expect(index.length / 3).toBeLessThanOrEqual(
			fish === "bream" || fish === "rattail" ? 160 : 260,
		);
	}
});

/** Those that hang over the floor, at a place beside a dive's way. */
function hovering(dive: Dive, over: Partial<ShoalPlan>, above = 1.5) {
	const here = poseAt(dive, dive.round.from);
	const at: [number, number, number] = [
		here.x + 12,
		floorAt(dive.floor, here.x + 12, here.z) + above,
		here.z,
	];
	const made = plan({
		fish: "rattail",
		mood: "hover",
		count: 30,
		size: 0.62,
		half: [9, 3.6, 6.3],
		at,
		...over,
	});
	return {
		made,
		shoal: createShoal(made, floorUnder(dive, made)),
		out: new Float32Array(made.count * FISH_STRIDE),
	};
}

test.each([
	["rattail", 0.62],
	["bream", 0.34],
] as const)(
	"%s hanging over the floor stay close over it, head to the current, and hardly advance",
	(fish, size) => {
		for (const dive of dives(7, 6)) {
			const { made, shoal, out } = hovering(dive, { fish, size });
			shoal.write(out, 0);
			let before = out.slice();
			let fastest = 0;
			let lowest = Infinity;
			let highest = -Infinity;
			let along = 0;
			for (let k = 1; k <= 24 * 60; k++) {
				shoal.step(STEP, k * STEP, away, none);
				if (k % 24) continue;
				shoal.write(out, 0);
				for (let i = 0; i < out.length; i += FISH_STRIDE) {
					const [x, y, z, long] = out.subarray(i, i + 4);
					const up = y! - floorAt(dive.floor, x!, z!);
					lowest = Math.min(lowest, up);
					highest = Math.max(highest, up);
					fastest = Math.max(
						fastest,
						Math.hypot(
							x! - before[i]!,
							y! - before[i + 1]!,
							z! - before[i + 2]!,
						) / long!,
					);
					along +=
						out[i + 4]! * made.course[0] + out[i + 6]! * made.course[1] > 0.6
							? 1
							: 0;
				}
				before = out.slice();
			}
			expect(lowest).toBeGreaterThan(0.5);
			expect(highest).toBeLessThan(2.5);
			expect(fastest).toBeLessThan(0.3);
			expect(along).toBe(60 * made.count);
		}
	},
	30_000,
);

test("those that hang there draw off slowly from the craft, keep clear of its window, and come back", () => {
	const dive = dives(7, 1)[0]!;
	const { made, shoal, out } = hovering(dive, { count: 16 });
	shoal.write(out, 0);
	const first = out.slice();
	/** Straight through them at the pace of a pass, at the height they hang at. */
	const craft = (t: number): Craft => ({
		x: made.at[0] - 16 + 2 * t,
		y: made.at[1],
		z: made.at[2],
		vx: 2,
		vy: 0,
		vz: 0,
	});
	let nearest = Infinity;
	let fastest = 0;
	const far = (i: number) =>
		Math.hypot(out[i]! - first[i]!, out[i + 2]! - first[i + 2]!);
	let moved = 0;
	let before = out.slice();
	for (let k = 1; k <= 24 * 90; k++) {
		const t = k * STEP;
		shoal.step(STEP, t, t < 16 ? craft(t) : away, none);
		if (k % 6) continue;
		shoal.write(out, 0);
		for (let i = 0; i < out.length; i += FISH_STRIDE) {
			if (t < 16) {
				const at = craft(t);
				nearest = Math.min(
					nearest,
					Math.hypot(out[i]! - at.x, out[i + 1]! - at.y, out[i + 2]! - at.z),
				);
			}
			moved = Math.max(moved, far(i));
			fastest = Math.max(
				fastest,
				Math.hypot(out[i]! - before[i]!, out[i + 2]! - before[i + 2]!) * 4,
			);
		}
		before = out.slice();
	}
	expect(nearest).toBeGreaterThan(CLEAR - 0.1);
	expect(moved).toBeGreaterThan(1);
	// Slower than the shoals dart, though some are thrust out of the craft's very way.
	expect(fastest).toBeLessThan(4);
	for (let i = 0; i < out.length; i += FISH_STRIDE)
		expect(far(i)).toBeLessThan(1);
});

test("put well over the floor, they hang about that height: over a deck, not under it", () => {
	const dive = dives(7, 1)[0]!;
	const { made, shoal, out } = hovering(dive, {}, 9);
	for (let k = 1; k <= 24 * 20; k++) shoal.step(STEP, k * STEP, away, none);
	shoal.write(out, 0);
	for (let i = 0; i < out.length; i += FISH_STRIDE) {
		expect(out[i + 1]!).toBeGreaterThan(made.at[1] - 0.7);
		expect(out[i + 1]!).toBeLessThan(made.at[1] + 1.2);
	}
});

test("those that live at the sights and in the gardens fit in the room beside the open water's", () => {
	const most: Record<string, number> = {};
	for (const seed of [7, 8, 29])
		for (const dive of dives(seed, 16)) {
			const { parts, haunts } = buildSight(dive.sight);
			const living = [
				...shoalsMet(dive).map(({ plan }) => plan),
				...shoalsAt(dive, [...haunts, ...gardenHaunts(siteOf(dive, parts))]),
			];
			for (let t = dive.start; t < dive.end; t += 1) {
				const eye = poseAt(dive, t);
				const there: Record<string, number> = {};
				for (const { at, fish, count } of living)
					if (Math.hypot(at[0] - eye.x, at[2] - eye.z) < THERE)
						there[fish] = (there[fish] ?? 0) + count;
				for (const [fish, count] of Object.entries(there))
					most[fish] = Math.max(most[fish] ?? 0, count);
			}
		}
	for (const fish of shoalFish)
		expect(most[fish] ?? 0, fish).toBeLessThanOrEqual(ROOM[fish]);
}, 60_000);

test("bubbles rise from the floor all along the way, and more are about on the way under and up", () => {
	let springs = 0;
	let metres = 0;
	for (const dive of dives(7, 8)) {
		const found = springsOf(dive);
		springs += found.length;
		if (dive.legs[0]!.stage === "cruise") metres += dive.path.length / 6;
		for (const { at, strong } of found) {
			expect(at[1]).toBeCloseTo(floorAt(dive.floor, at[0], at[2]), 3);
			expect(strong).toBeGreaterThan(0.4);
		}
	}
	expect(metres).toBeGreaterThan(0);
	expect(springs).toBeGreaterThan(20);
	const cruise = { stage: "cruise", start: 0, end: 100 } as const;
	const always = bubblesAbout(800, cruise, 50, 0);
	expect(always).toBeGreaterThan(0.3);
	expect(bubblesAbout(3, cruise, 50, 0)).toBeGreaterThan(always);
	expect(bubblesAbout(800, cruise, 50, 1)).toBe(1);
	expect(bubblesAbout(3, { stage: "submerge", start: 0, end: 6 }, 2, 0)).toBe(
		1,
	);
});
