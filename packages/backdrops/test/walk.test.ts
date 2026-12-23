import { expect, test } from "bun:test";
import { defaultTrainChoice } from "../src/themes/train/environment";
import {
	atmosphere,
	inputsOf,
	weatherOn,
} from "../src/parts/climate/atmosphere";
import { createLand } from "../src/themes/walk/nature/land";
import { createRoute } from "../src/themes/walk/nature/route";
import { putUp } from "../src/themes/walk/nature/sets";
import { natureWay } from "../src/themes/walk/nature/way";
import { createWalker, EYE } from "../src/themes/walk/walker";

const landOf = (seed: number) => createLand(createRoute(seed));

test("one goes along the middle of the path: jogging faster, and on the bike faster still, leaning into bends", () => {
	const land = landOf(7);
	const way = natureWay(land);
	const gone = (pace: "walk" | "jog" | "bike") => {
		const walker = createWalker(way, 300, pace);
		const first = walker.pose(0, true);
		for (let i = 0; i < 600; i++) walker.step(0.1);
		const later = walker.pose(0.1, false);
		const here = land.route.at(later.walked);
		return {
			metres: later.walked - first.walked,
			off: Math.hypot(later.eye[0] - here.x, later.eye[2] - here.z),
			up: later.eye[1] - here.y,
			pitch: later.pitch,
		};
	};
	const walk = gone("walk");
	// At 300 m the ±4% pace variation slows the next minute slightly.
	expect(walk.metres).toBeCloseTo(57.885, 2);
	expect(walk.off).toBeLessThan(0.1);
	expect(walk.up).toBeGreaterThanOrEqual(EYE);
	expect(walk.up).toBeLessThan(EYE + 0.1);
	expect(Math.abs(walk.pitch)).toBeLessThan(0.4);
	const jog = gone("jog");
	expect(jog.metres).toBeCloseTo(137.055, 2);
	expect(jog.metres).toBeGreaterThan(walk.metres * 1.8);
	expect(gone("bike").metres).toBeGreaterThan(walk.metres * 4.5);
	// Round a bend the bike leans in; a change of pace comes in gradually.
	let bend = 100;
	while (Math.abs(land.route.at(bend).curve) < 1 / 40) bend++;
	const rider = createWalker(way, bend - 6, "bike");
	let most = 0;
	for (let i = 0; i < 40; i++) {
		rider.step(0.05);
		most = Math.max(most, Math.abs(rider.pose(0.05, false).roll));
	}
	expect(most).toBeGreaterThan(0.05);
	const walker = createWalker(way, 300, "walk");
	walker.pace = "bike";
	const before = walker.walked;
	walker.step(0.1);
	expect(walker.walked - before).toBeLessThan(0.3);
});

test("the companion keeps to the way ahead, whichever way the eyes look round", () => {
	for (const seed of [42, 7, 99]) {
		const land = landOf(seed);
		const walker = createWalker(natureWay(land), 100, "jog");
		// Compare a second camera at the same distance. Asking the first
		// walker for a still pose would reset its glance on every frame.
		const forward = createWalker(natureWay(land), 100, "jog");
		let turned = 0;
		for (let i = 0; i < 3000; i++) {
			walker.step(0.1);
			forward.step(0.1);
			const pose = walker.pose(0.1, false);
			const still = forward.pose(0, true);
			const ahead = land.route.at(pose.walked + 2).heading - pose.yaw;
			expect(pose.roadYaw).toBeCloseTo(
				Math.atan2(Math.sin(ahead), Math.cos(ahead)),
				8,
			);
			turned = Math.max(turned, Math.abs(pose.yaw - still.yaw));
		}
		expect(turned).toBeGreaterThan(0.15);
	}
});

test("the eyes go to what there is only one of, and back to the way once it is passed", () => {
	const land = landOf(5);
	const visit = land.route
		.between(0, 6000)
		.find((v) => v.unique === "giantTree" || v.unique === "lighthouse")!;
	const { stage, steps } = putUp(land, visit);
	while (!steps.next().done);
	const sight = stage.sight!;
	/** How far off it one looks at `s` metres along, coming from 30 m before it is in sight. */
	const off = (s: number, seen: boolean) => {
		land.sights.clear();
		if (seen) land.sights.set(visit.index, sight);
		const walker = createWalker(natureWay(land), sight.from - 30);
		let pose = walker.pose(0, true);
		while (pose.walked < s) {
			walker.step(0.1);
			pose = walker.pose(0.1, false);
		}
		const [dx, dz] = [sight.at[0] - pose.eye[0], sight.at[2] - pose.eye[2]];
		const turn = Math.atan2(dz, dx) - pose.yaw;
		return {
			away: Math.abs(Math.atan2(Math.sin(turn), Math.cos(turn))),
			yaw: pose.yaw,
		};
	};
	const there = sight.from + 0.6 * (sight.to - sight.from);
	expect(off(there, true).away).toBeLessThan(off(there, false).away);
	const after = sight.to + 25;
	expect(off(after, true).yaw).toBeCloseTo(off(after, false).yaw, 1);
});

test("automatic weather changes by itself, slowly, and snows only in winter", () => {
	const kinds = (month: number) => {
		const seen = new Set<string>();
		for (let h = 0; h < 24 * 20; h += 0.5) {
			const date = new Date(2026, month, 1, 0, h * 60);
			const w = atmosphere(
				inputsOf(date, { ...defaultTrainChoice, weather: "auto" }),
			);
			seen.add(
				w.snow > 0.5
					? "snow"
					: w.rain > 0.5
						? "rain"
						: w.cloud > 0.7
							? "cloud"
							: "fair",
			);
		}
		return seen;
	};
	expect(kinds(0).has("snow")).toBe(true);
	expect(kinds(7).has("snow")).toBe(false);
	expect(kinds(7).size).toBeGreaterThan(2);
	// A minute later the weather has hardly moved.
	const at = new Date(2026, 6, 1, 12, 0);
	const a = atmosphere(
		inputsOf(at, { ...defaultTrainChoice, weather: "auto" }),
	);
	const b = atmosphere(
		inputsOf(new Date(at.getTime() + 60000), {
			...defaultTrainChoice,
			weather: "auto",
		}),
	);
	expect(Math.abs(a.cloud - b.cloud)).toBeLessThan(0.1);
	// Snow lying on the ground comes and goes over minutes, never at once (a minute at a time,
	// 3 days: the quickest turn moves it about 0.14 a minute).
	let before: number | undefined;
	let biggest = 0;
	for (let m = 0; m < 60 * 24 * 3; m++) {
		const { cover } = weatherOn(new Date(2026, 0, 10, 0, m), 3.4);
		if (before !== undefined)
			biggest = Math.max(biggest, Math.abs(cover - before));
		before = cover;
	}
	expect(biggest).toBeLessThan(0.2);
});
