import { beforeAll, expect, test } from "bun:test";
import type { ShoalPlan } from "../src/parts/shoal/flock";
import { shoalFish } from "../src/parts/shoal/kinds";
import { createShoal, FISH_STRIDE } from "../src/parts/shoal/rules";
import { CLEAR } from "../src/parts/shoal/steer";
import type { Dive } from "../src/themes/submarine/dive";
import { floorAt } from "../src/themes/submarine/ground";
import { gardenHaunts, siteOf } from "../src/themes/submarine/growth/site";
import { goesOn, poseAt } from "../src/themes/submarine/journey";
import {
	companiesOf,
	EMPTY,
	inPicture,
	pictureFrom,
} from "../src/themes/submarine/shoal/company";
import { ROOM } from "../src/themes/submarine/shoal/layer";
import {
	floorUnder,
	shoalsAt,
	shoalsMet,
	isThere,
} from "../src/themes/submarine/shoal/plan";
import { buildSight } from "../src/themes/submarine/sights";
import { none, STEP } from "./shoals";
import { dives, raiseSea } from "./submarine-voyage";

beforeAll(raiseSea, 30_000);

/** Every fish of a dive: the great shoals, those that live there, and the small companies. */
function fishOf(dive: Dive) {
	const { parts, haunts } = buildSight(dive.sight);
	const homes = shoalsAt(dive, [
		...haunts,
		...gardenHaunts(siteOf(dive, parts)),
	]);
	const met = shoalsMet(dive).map(({ plan }) => plan);
	const few = [...companiesOf(dive, [...met, ...homes], parts)];
	return { homes, met, few };
}

test("under water there is never ten seconds without a fish in the picture, whatever animals come", () => {
	for (const seed of [4, 7, 14]) {
		let empty = 0;
		let where = "";
		const end = () => {
			expect(empty, `voyage ${seed}, ${where}`).toBeLessThanOrEqual(EMPTY);
			empty = 0;
		};
		for (const dive of dives(seed, 10)) {
			const { homes, met, few } = fishOf(dive);
			const all = [...met, ...homes, ...few];
			// (Looked at once a second: what only flits through is no fish seen.)
			for (let t = Math.ceil(dive.start); t < dive.end; t += 1) {
				const eye = poseAt(dive, t);
				if (eye.y > -0.8 || all.some((plan) => inPicture(plan, eye, t))) end();
				else {
					empty += 1;
					where = `dive ${dive.index} at ${t.toFixed(0)} s`;
				}
			}
		}
	}
}, 60_000);

/** Lets a company swim as the craft goes by: how long some are truly seen, how near they come, how many sink. */
function goBy(dive: Dive, plan: ShoalPlan) {
	const shoal = createShoal(plan, floorUnder(dive, plan));
	const out = new Float32Array(plan.count * FISH_STRIDE);
	let shown = 0;
	let nearest = Infinity;
	let astray = 0;
	const until = Math.min(plan.when + 4, dive.end);
	for (let t = Math.max(dive.start, plan.when - 9); t < until; t += STEP) {
		const eye = poseAt(dive, t);
		const soon = poseAt(dive, t + 0.25);
		const craft = {
			x: eye.x,
			y: eye.y,
			z: eye.z,
			vx: (soon.x - eye.x) * 4,
			vy: (soon.y - eye.y) * 4,
			vz: (soon.z - eye.z) * 4,
		};
		shoal.step(STEP, t, craft, none);
		shoal.write(out, 0);
		const sees = pictureFrom(eye);
		let many = 0;
		for (let i = 0; i < out.length; i += FISH_STRIDE) {
			const [x, y, z] = [out[i]!, out[i + 1]!, out[i + 2]!];
			nearest = Math.min(nearest, Math.hypot(x - eye.x, y - eye.y, z - eye.z));
			if (sees(x, y, z, 24)) many++;
			if (y > -0.2 || y < floorAt(dive.floor, x, z)) astray++;
		}
		if (many >= 2) shown += STEP;
	}
	return { shown, nearest, astray };
}

test("the fish of a small company truly swim through the picture, none against the window or in the floor", () => {
	const shown: number[] = [];
	const kinds = new Set<string>();
	for (const dive of dives(7, 6))
		for (const plan of fishOf(dive).few) {
			const seen = goBy(dive, plan);
			shown.push(seen.shown);
			kinds.add(plan.fish);
			expect(seen.nearest, plan.key).toBeGreaterThan(CLEAR - 0.1);
			expect(seen.astray, plan.key).toBe(0);
		}
	shown.sort((a, b) => a - b);
	expect(shown.length).toBeGreaterThan(60);
	expect(shown[Math.floor(shown.length * 0.05)]!).toBeGreaterThan(0.4);
	expect(shown[Math.floor(shown.length / 2)]!).toBeGreaterThan(2.5);
	expect(kinds).toEqual(new Set(["bream", "reef", "lantern", "rattail"]));
}, 60_000);

test("a dive's companies are the same each time, and none goes out before the eye where the next dive begins", () => {
	for (const dive of dives(11, 7)) {
		const { few } = fishOf(dive);
		expect(fishOf(dive).few).toEqual(few);
		expect(new Set(few.map(({ key }) => key)).size).toBe(few.length);
		if (dive.breach < dive.end) continue;
		const eye = poseAt(dive, dive.end);
		for (const plan of few)
			expect(inPicture(plan, eye, dive.end), plan.key).toBe(false);
	}
});

test("all the fish there at once have room: the shoals, the companies and those of the dive before", () => {
	const most: Record<string, number> = {};
	for (const seed of [7, 8, 29]) {
		let before: { dive: Dive; homes: ShoalPlan[] } | undefined;
		for (const dive of dives(seed, 16)) {
			const { homes, met, few } = fishOf(dive);
			const left = before && goesOn(before.dive, dive) ? before.homes : [];
			const living = [...met, ...homes, ...few, ...left];
			for (let t = dive.start; t < dive.end; t += 1) {
				const eye = poseAt(dive, t);
				const there: Record<string, number> = {};
				for (const plan of living)
					if (isThere(plan, eye))
						there[plan.fish] = (there[plan.fish] ?? 0) + plan.count;
				for (const [fish, count] of Object.entries(there))
					most[fish] = Math.max(most[fish] ?? 0, count);
			}
			before = { dive, homes };
		}
	}
	for (const fish of shoalFish)
		expect(
			most[fish] ?? 0,
			`${fish} of ${JSON.stringify(most)}`,
		).toBeLessThanOrEqual(ROOM[fish]);
}, 60_000);
