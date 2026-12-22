import { expect, test } from "vitest";
import { defaultTrainChoice } from "../train/environment";
import { atmosphere, inputsOf, weatherOn } from "../train/sky";
import {
	APRON,
	BRIDGE,
	createRoad,
	edgeOf,
	groundAt,
	HALF,
	REACH,
	STEP,
	KERB,
	surfaceAt,
} from "../walk/road";
import { buildStretch, FOLD, Grows, Part } from "../walk/roadside";
import { flowerPainters } from "../walk/flower-pictures";
import { bedsOf, FIRST_FLOWER, flowers, rota } from "../walk/flowers";
import { grassOf, meadowOf } from "../walk/meadow-season";
import { buildTile, rings, TREE_STRIDE } from "../walk/terrain";
import { createWalker, EYE } from "../walk/walker";
import { createWorld, walkLands, type WalkLand } from "../walk/world";

const LENGTH = 12000;
const roadOf = (seed: number) => {
	const road = createRoad(createWorld(seed), seed);
	road.extend(LENGTH);
	return road;
};
const pointsOf = (road: ReturnType<typeof roadOf>) => {
	const points = [];
	for (
		let n = road.first.s / STEP;
		n <= Math.min(road.last.s, LENGTH) / STEP;
		n++
	)
		points.push(road.point(n)!);
	return points;
};
const roads = [42, 7, 99].map(roadOf);

test("the same seed lays the same road; another seed another", () => {
	const again = roadOf(42);
	expect(pointsOf(again).slice(0, 2000)).toEqual(
		pointsOf(roads[0]!).slice(0, 2000),
	);
	expect(pointsOf(roads[1]!)[1500]!.z).not.toBeCloseTo(
		pointsOf(roads[0]!)[1500]!.z,
		0,
	);
});

test("the road bends nearly all the way: open straights are rare", () => {
	for (const road of roads) {
		const points = pointsOf(road);
		// A straight: 200 m with the heading kept within 2°.
		let straight = 0;
		const span = 200 / STEP;
		for (let i = 0; i + span < points.length; i += span) {
			const turn = Math.abs(points[i + span]!.heading - points[i]!.heading);
			const bend = Math.max(
				...points.slice(i, i + span).map((p) => Math.abs(p.curve)),
			);
			if (turn < 0.035 && bend < 1 / 1500) straight++;
		}
		expect(straight / Math.floor(points.length / span)).toBeLessThan(0.15);
	}
});

test("climbs go up in hairpins, and the grade stays one people can walk", () => {
	let hairpins = 0;
	for (const road of roads) {
		const points = pointsOf(road);
		for (let i = 1; i < points.length; i++) {
			if (points[i]!.hairpin && !points[i - 1]!.hairpin) hairpins++;
			const rise = Math.abs(points[i]!.y - points[i - 1]!.y) / STEP;
			expect(rise).toBeLessThan(0.13);
		}
		// It keeps going on: never doubling back along the walk's way for long.
		expect(points.at(-1)!.x).toBeGreaterThan(LENGTH * 0.4);
	}
	expect(hairpins).toBeGreaterThan(10);
	// A hairpin turns the road right round, from one leg across the slope to the next.
	const turns: number[] = [];
	for (const road of roads) {
		let from = Number.NaN;
		for (const p of pointsOf(road)) {
			if (p.hairpin && Number.isNaN(from)) from = p.heading;
			if (!p.hairpin && !Number.isNaN(from)) {
				turns.push(Math.abs(p.heading - from));
				from = Number.NaN;
			}
		}
	}
	turns.sort((a, b) => a - b);
	expect(turns[Math.floor(turns.length / 2)]!).toBeGreaterThan(Math.PI * 0.75);
});

test("the road keeps out of the sea, and goes on bridges only where the ground falls far below it", () => {
	for (const road of roads)
		for (const p of pointsOf(road)) {
			expect(p.y).toBeGreaterThan(0.5);
			if (p.bridge) expect(p.y - p.ground).toBeGreaterThan(BRIDGE * 0.5);
		}
});

test("the ground is shaped to the road: level with it under the asphalt, never over it", () => {
	const road = roads[0]!;
	for (let n = 200; n < LENGTH / STEP; n += 137) {
		const p = road.point(n)!;
		// Bridges, and their ends where the ground goes on under the deck.
		if ([-1, 0, 1].some((k) => road.point(n + k)!.bridge)) continue;
		const right = [-Math.sin(p.heading), Math.cos(p.heading)];
		for (const u of [-HALF, 0, HALF]) {
			const ground = groundAt(road, p.x + right[0]! * u, p.z + right[1]! * u);
			expect(ground).toBeLessThan(p.y + 0.05);
			expect(ground).toBeGreaterThan(p.y - 1.2);
		}
	}
});

test("tiles of every ring and stretches of road build with what they show", () => {
	const road = roads[0]!;
	const p = road.point(1000)!;
	for (const ring of rings) {
		const tile = buildTile(
			road.world,
			road,
			ring,
			Math.floor(p.x / ring.size),
			Math.floor(p.z / ring.size),
		);
		const corners = (ring.cells + 1) ** 2;
		expect(tile.position.length).toBe(corners * 3);
		expect(tile.info.length).toBe(corners * 4);
		expect(tile.index.length).toBe(ring.cells * ring.cells * 6);
		expect(tile.trees.length % TREE_STRIDE).toBe(0);
		if (!ring.trees) expect(tile.trees.length).toBe(0);
		expect(Number.isFinite(tile.low) && Number.isFinite(tile.high)).toBe(true);
	}
	const stretch = buildStretch(road, 960, 1008);
	expect(stretch.asphalt.index.length).toBeGreaterThan(0);
	expect(stretch.asphalt.position.every(Number.isFinite)).toBe(true);
	expect(stretch.fixtures.position.every(Number.isFinite)).toBe(true);
});

test("on foot and jogging one keeps to the pavement; on the bike to the asphalt, faster, leaning into bends", () => {
	const road = roadOf(7);
	const gone = (pace: "walk" | "jog" | "bike") => {
		const walker = createWalker(road, 300, pace);
		const first = walker.pose(0, true);
		for (let i = 0; i < 600; i++) walker.step(0.1);
		const later = walker.pose(0.1, false);
		const here = road.at(later.walked)!;
		return {
			metres: later.walked - first.walked,
			off: Math.hypot(later.eye[0] - here.x, later.eye[2] - here.z),
			up: later.eye[1] - here.y,
			pitch: later.pitch,
		};
	};
	const walk = gone("walk");
	// At 300 m the existing ±4% pace variation slows the next minute slightly.
	expect(walk.metres).toBeCloseTo(57.885, 2);
	expect(walk.off).toBeGreaterThan(HALF + APRON);
	expect(walk.off).toBeLessThan(edgeOf(1));
	expect(walk.up).toBeGreaterThan(EYE);
	expect(walk.up).toBeLessThan(EYE + 0.4);
	expect(Math.abs(walk.pitch)).toBeLessThan(0.4);
	const jog = gone("jog");
	expect(jog.metres).toBeCloseTo(137.055, 2);
	expect(jog.metres).toBeGreaterThan(walk.metres * 1.8);
	expect(jog.off).toBeGreaterThan(HALF + APRON);
	const bike = gone("bike");
	expect(bike.metres).toBeGreaterThan(walk.metres * 4.5);
	expect(bike.off).toBeLessThan(HALF);
	// Round a bend the bike leans in; a change of pace comes in gradually.
	const bend = pointsOf(road).find(
		(p) => Math.abs(p.curve) > 1 / 60 && !p.hairpin,
	)!;
	const rider = createWalker(road, bend.s - 30, "bike");
	for (let i = 0; i < 40; i++) {
		rider.step(0.1);
		rider.pose(0.1, false);
	}
	expect(Math.abs(rider.pose(0.1, false).roll)).toBeGreaterThan(0.05);
	const walker = createWalker(road, 300, "walk");
	walker.pace = "bike";
	const before = walker.walked;
	walker.step(0.1);
	expect(walker.walked - before).toBeLessThan(0.3);
});

test("the road across: asphalt, kerb and pavement on the right, the ditch on the left; the centre line varies", () => {
	const road = roadOf(42);
	const stretch = buildStretch(road, 480, 528);
	const parts = new Set<number>();
	for (let i = 0; i < stretch.asphalt.edge.length; i += 4)
		parts.add(stretch.asphalt.edge[i]!);
	for (const part of [
		Part.asphalt,
		Part.apron,
		Part.kerb,
		Part.pavement,
		Part.lip,
	])
		expect(parts.has(part)).toBe(true);
	expect(parts.has(Part.ditch)).toBe(true);
	// Covered and open ditches both come: the lids are told by the second number.
	const lids = new Set<number>();
	const lines = new Set<string>();
	for (let k = 0; k < 120; k++) {
		const { road: info, edge } = buildStretch(
			road,
			k * 48,
			k * 48 + 47,
		).asphalt;
		for (let i = 0; i < info.length; i += 4 * 40) {
			// Whole or broken, and yellow or white, as the shader reads them.
			lines.add(`${info[i + 2]}${edge[i + 3]}`);
			// Distances along the road are kept small.
			expect(info[i + 1]!).toBeLessThan(FOLD + 48 * STEP);
		}
		for (let i = 0; i < edge.length; i += 4)
			if (edge[i] === Part.ditch) lids.add(edge[i + 1]!);
	}
	expect([...lids].sort()).toEqual([0, 1]);
	// Broken white, whole white, whole yellow.
	expect([...lines].sort()).toEqual(["00", "10", "11"]);
});

test("the companion follows the nearby pavement relative to the actual view, including glances and hairpins", () => {
	for (const road of roads) {
		const points = pointsOf(road);
		const start = points.find((p) => p.hairpin)?.s ?? 100;
		const walker = createWalker(road, start - 20, "jog");
		for (let i = 0; i < 360; i++) {
			walker.step(0.1);
			const pose = walker.pose(0.1, false);
			const roadAhead = road.at(pose.walked + 2);
			const viewRelative = roadAhead.heading - pose.yaw;
			expect(pose.roadYaw).toBeCloseTo(
				Math.atan2(Math.sin(viewRelative), Math.cos(viewRelative)),
				8,
			);
		}
	}
	// On the coast the eyes may turn away from the road.
	const coast = createRoad(createWorld(1, "coast"), 1);
	const walker = createWalker(coast);
	// Compare a second camera at the same distance. Asking the first
	// walker for a still pose would reset its glance on every frame.
	const forward = createWalker(coast);
	let largestTurn = 0;
	for (let i = 0; i < 775; i++) {
		walker.step(0.1);
		forward.step(0.1);
		const moving = walker.pose(0.1, false);
		const still = forward.pose(0, true);
		largestTurn = Math.max(largestTurn, Math.abs(moving.yaw - still.yaw));
		expect(moving.roadYaw + moving.yaw).toBeCloseTo(
			still.roadYaw + still.yaw,
			6,
		);
	}
	expect(largestTurn).toBeGreaterThan(0.1);
});

test("the walk starts in any country by chance, or keeps to the one chosen; water lies only along a coast", () => {
	const starts = new Set<string>();
	for (let seed = 1; seed <= 60; seed++)
		starts.add(createWorld(seed * 7919).regionsBetween(0, 1)[0]!.kind);
	expect([...starts].sort()).toEqual([
		"coast",
		"forest",
		"hills",
		"mountain",
		"plain",
	]);
	const families: Record<Exclude<WalkLand, "auto">, string[]> = {
		coast: ["coast"],
		hills: ["hills"],
		forest: ["forest"],
		plain: ["plain"],
		mountain: ["climb", "highland", "mountain"],
	};
	for (const land of walkLands.filter((l) => l !== "auto")) {
		for (const seed of [3, 42]) {
			const world = createWorld(seed, land);
			const kinds = new Set(world.regionsBetween(0, 20000).map((r) => r.kind));
			for (const kind of kinds) expect(families[land]).toContain(kind);
			// The mountains stay up among the peaks.
			if (land === "mountain")
				for (const r of world.regionsBetween(0, 20000))
					expect(Math.min(r.from, r.to)).toBeGreaterThan(200);
			// Inland the ground never goes under the sea.
			let lowest = Number.POSITIVE_INFINITY;
			for (let x = 0; x <= 20000; x += 97)
				for (let z = -900; z <= 900; z += 61)
					lowest = Math.min(lowest, world.heightAt(x, z));
			if (land === "coast") expect(lowest).toBeLessThan(0);
			else expect(lowest).toBeGreaterThan(2.9);
		}
	}
	// A road through the chosen country is laid as any other.
	const road = createRoad(createWorld(5, "mountain"), 5);
	road.extend(4000);
	expect(road.last.s).toBeGreaterThanOrEqual(4000);
});

test("the ground shaped to the road gives way to the land's own slope, with no wall where the road's reach ends", () => {
	const road = createRoad(createWorld(12, "mountain"), 12);
	road.extend(4000);
	let worst = 0;
	for (let n = 20; n < 1900; n += 15) {
		const p = road.point(n)!;
		const side = [-Math.sin(p.heading), Math.cos(p.heading)] as const;
		for (const u of [-1, 1]) {
			const at = (d: number) =>
				groundAt(road, p.x + side[0] * u * d, p.z + side[1] * u * d);
			worst = Math.max(worst, Math.abs(at(REACH + 1.5) - at(REACH - 1.5)));
		}
	}
	// Before, the cutting stopped short and the hillside stood up beside it, up to 35 m sheer.
	expect(worst).toBeLessThan(6);
});

test("weeds grow in the road's cracks and on the gravel beside it, never on a bridge", () => {
	const road = roads[0]!;
	let count = 0;
	const kinds = new Set<number>();
	for (let k = 0; k < 60; k++) {
		const from = k * 48;
		const stretch = buildStretch(road, from, from + 48);
		const { place, where } = stretch.weeds;
		expect(place.length).toBe(where.length * 4);
		for (let w = 0; w < where.length; w++) {
			kinds.add(where[w]!);
			const x = place[w * 4]! + stretch.x;
			const y = place[w * 4 + 1]!;
			const z = place[w * 4 + 2]!;
			// Near the road's edge, at the paving's height, not out in the field nor up in the air.
			let nearest = road.point(from)!;
			for (let n = from; n <= from + 48; n++) {
				const p = road.point(n)!;
				if (
					Math.hypot(p.x - x, p.z - (z + stretch.z)) <
					Math.hypot(nearest.x - x, nearest.z - (z + stretch.z))
				)
					nearest = p;
			}
			const off = Math.hypot(nearest.x - x, nearest.z - (z + stretch.z));
			expect(off).toBeGreaterThan(HALF - 0.5);
			expect(off).toBeLessThan(HALF + 2.6);
			// Between the paving's height at that edge and the verge's, the road's slope followed.
			const dx = x - nearest.x;
			const dz = z + stretch.z - nearest.z;
			const [c, n] = [Math.cos(nearest.heading), Math.sin(nearest.heading)];
			const edge = surfaceAt(nearest, Math.sign(dz * c - dx * n) * HALF);
			const lift = y - nearest.y - nearest.grade * (dx * c + dz * n);
			expect(lift).toBeLessThan(Math.max(edge, -0.2) + KERB + 0.06);
			expect(lift).toBeGreaterThan(Math.min(edge - 0.14, -0.2) - 0.03);
			expect(nearest.bridge).toBe(0);
			expect(place[w * 4 + 3]!).toBeGreaterThanOrEqual(0);
			expect(place[w * 4 + 3]!).toBeLessThan(1);
		}
		count += where.length;
	}
	// About one a metre along, in cracks and on gravel both.
	expect(count / (60 * 48 * STEP)).toBeGreaterThan(0.6);
	expect([...kinds].sort()).toEqual([Grows.crack, Grows.gravel]);
	// The tiles know which side of the road a place is, so grass can grow up to the ditch's lip.
	const p = road.point(1000)!;
	const ring = rings[0]!;
	const tile = buildTile(
		road.world,
		road,
		ring,
		Math.floor(p.x / ring.size),
		Math.floor(p.z / ring.size),
	);
	expect(tile.side.length).toBe((ring.cells + 1) ** 2);
	expect(new Set(tile.side)).toEqual(new Set([-1, 1]));
});

test("grass: short in spring, full in summer, drying in autumn, all but gone in winter", () => {
	const spring = grassOf(0.5);
	const summer = grassOf(1.6);
	const autumn = grassOf(2.6);
	const winter = grassOf(3.5);
	expect(spring.height).toBeLessThan(summer.height / 2);
	expect(autumn.height).toBeGreaterThan(spring.height);
	expect(autumn.dry).toBeGreaterThan(0.5);
	expect(summer.dry).toBeLessThan(0.1);
	expect(winter.height).toBeLessThan(0.1);
	// Round the year without a jump.
	expect(grassOf(3.999).height).toBeCloseTo(grassOf(0).height, 2);
});

test("the meadow's flowers and plumes keep their seasons, and no look of it jumps", () => {
	const spring = meadowOf(0.6);
	const summer = meadowOf(1.6);
	const autumn = meadowOf(2.6);
	const winter = meadowOf(3.9);
	expect(spring.dandelions).toBe(1);
	expect(summer.dandelions).toBe(0);
	expect(summer.fleabane).toBe(1);
	expect(summer.foxtails).toBe(1);
	expect([spring, summer, winter].map((m) => m.plumes)).toEqual([0, 0, 0]);
	expect(autumn.plumes).toBe(1);
	expect(autumn.reed).toBeGreaterThan(2 * spring.reed);
	// Dead blades show less while the grass grows.
	expect(summer.deadShare).toBeLessThan(autumn.deadShare);
	// All that shows of it: the plumes' colour only as far as they are out.
	const shown = (s: number) => {
		const { plume, ...rest } = meadowOf(s);
		return [
			...Object.values(rest).flat(),
			...plume.map((c) => c * rest.plumes),
		];
	};
	// From one day to the next, the turn of the year (the 1st of March) included.
	const day = 4 / 365;
	for (let s = 0; s < 4; s += day) {
		const next = shown(s + day);
		shown(s).forEach((v, i) =>
			expect(Math.abs(next[i]! - v)).toBeLessThan(0.09),
		);
	}
	const end = shown(3.9999);
	shown(0).forEach((v, i) => expect(v).toBeCloseTo(end[i]!, 2));
});

test("some flower of the season is out in every month, one at a time in each kind of bed", () => {
	const names = Object.keys(flowers);
	const out = (season: number) =>
		bedsOf(season).flatMap((bed) =>
			bed && bed.share > 0.8 && bed.open > 0.8
				? [names[bed.picture - FIRST_FLOWER]!]
				: [],
		);
	// The middle of each month, from March on.
	const year = Array.from({ length: 12 }, (_, m) => out((m + 0.5) / 3));
	for (const month of year) expect(month.length).toBeGreaterThan(0);
	// The seasons one can choose for good: mid April, July, October and January.
	expect(out(0.5)).toEqual(["rape", "nemophila"]);
	expect(out(1.5)).toEqual(["sunflower", "hydrangea"]);
	expect(out(2.5)).toEqual(["cosmos", "cosmos"]);
	expect(out(3.5)).toEqual(["narcissus"]);
	expect(out(2.27)).toContain("spiderLily");
	expect(flowerPainters.length).toBe(names.length);
	// Two flowers of one kind of bed never stand there at once.
	for (const turns of rota) {
		const spans = turns
			.map(({ grows }) => [grows[0], grows[3]] as const)
			.sort((a, b) => a[0] - b[0]);
		spans.forEach(([, end], i) => {
			const next = spans[(i + 1) % spans.length]![0];
			expect(end).toBeLessThanOrEqual(i + 1 < spans.length ? next : next + 4);
		});
	}
});

test("the beds of flowers change little by little, over the turn of the year too", () => {
	const day = 4 / 365;
	for (let s = 0; s < 4; s += day) {
		const today = bedsOf(s);
		bedsOf(s + day).forEach((next, i) => {
			const now = today[i];
			// What comes up or goes does so from nothing.
			const step = Math.abs((next?.share ?? 0) - (now?.share ?? 0));
			expect(step).toBeLessThan(0.1);
			if (!now || !next || now.picture !== next.picture) return;
			expect(Math.abs(next.open - now.open)).toBeLessThan(0.13);
			expect(Math.abs(next.tall - now.tall)).toBeLessThan(0.05);
			next.far.forEach((c, k) =>
				expect(Math.abs(c - now.far[k]!)).toBeLessThan(0.04),
			);
		});
	}
});

test("the field turns to winter stubble clump by clump, and back in spring", () => {
	expect(grassOf(2.9).stubble).toBe(0);
	expect(grassOf(3.5).stubble).toBe(1);
	expect(grassOf(0.3).stubble).toBe(0);
	const day = 4 / 365;
	let least = 1;
	let changing = 0;
	for (let s = 0; s < 4; s += day) {
		const share = grassOf(s).stubble;
		const step = Math.abs(grassOf(s + day).stubble - share);
		expect(step).toBeLessThan(0.08);
		if (step > 0.001) changing++;
		if (s > 3.31 || s < 0.02) least = Math.min(least, share);
	}
	// All winter through, over the turn of the season's count too.
	expect(least).toBeGreaterThan(0.9);
	// About three weeks each way.
	expect(changing).toBeGreaterThan(35);
	expect(changing).toBeLessThan(55);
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
