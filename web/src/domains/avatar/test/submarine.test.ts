import { Matrix4, Vector3 } from "three";
import { expect, test } from "vitest";
import { floorAt } from "../submarine/ground";
import {
	AFLOAT,
	createJourney,
	CRUISE,
	MIDDLE_END,
	openingAt,
	poseAt,
	SHALLOW_END,
	sightDepths,
	sightKinds,
	sightOrder,
	stageAt,
	STEP,
	type Dive,
} from "../submarine/journey";
import { mixSeed, random } from "../submarine/noise";
import { encounter } from "../submarine/encounters";
import { LIFE_STRIDE } from "../submarine/herd";
import { capacity, createLife, species } from "../submarine/life";
import { encounterKinds, roster } from "../submarine/meetings";
import type { Part } from "../submarine/parts";
import { LAND_SHARE, landAfloat } from "../submarine/scene-frame";
import { buildSight, buildTile, TILE } from "../submarine/sights";
import {
	BRIGHTEST,
	figureLight,
	opticsAt,
	searchlights,
} from "../submarine/water";
import { daylight } from "../train/sky";

/** The first `count` dives of a voyage. */
function dives(seed: number, count: number) {
	const journey = createJourney(seed);
	const list: Dive[] = [];
	let t = 0;
	for (let i = 0; i < count; i++) {
		const dive = journey.diveAt(t);
		list.push(dive);
		t = dive.end + 0.01;
	}
	return list;
}

const noon = daylight(new Date(2026, 6, 1, 12));
const night = daylight(new Date(2026, 6, 1, 23));

test("the same number makes the same voyage, and another number another", () => {
	const a = dives(42, 6);
	const b = dives(42, 6);
	expect(b.map((d) => [d.sight.kind, d.end, d.encounters.length])).toEqual(
		a.map((d) => [d.sight.kind, d.end, d.encounters.length]),
	);
	expect(Array.from(b[3]!.path.subarray(0, 60))).toEqual(
		Array.from(a[3]!.path.subarray(0, 60)),
	);
	const c = dives(43, 6);
	expect(c.map((d) => d.sight.kind)).not.toEqual(a.map((d) => d.sight.kind));
	// A dive let go is made again the same.
	const journey = createJourney(42);
	const first = journey.diveAt(10);
	const kept = {
		end: first.end,
		kind: first.sight.kind,
		at: Array.from(first.path.subarray(0, 30)),
	};
	journey.diveAt(a[5]!.start + 1);
	const again = journey.diveAt(10);
	expect({
		end: again.end,
		kind: again.sight.kind,
		at: Array.from(again.path.subarray(0, 30)),
	}).toEqual(kept);
});

test("each dive goes down by depth in two or three minutes, past its sight, up, and a minute afloat; the next follows on", () => {
	for (const seed of [1, 7, 42]) {
		const list = dives(seed, 10);
		list.forEach((dive, i) => {
			const stages = dive.legs.map((leg) => leg.stage);
			const order = [
				"submerge",
				"shallow",
				"middle",
				"deep",
				"floor",
				"ascent",
				"breach",
				"surface",
			];
			const ranks = stages.map((s) => order.indexOf(s));
			expect(ranks).toEqual(ranks.toSorted((x, y) => x - y));
			// Chosen on screen the voyage starts under the water, not afloat; later dives start afloat.
			expect(stages[0]).toBe(i === 0 ? "shallow" : "submerge");
			for (let k = 1; k < dive.legs.length; k++)
				expect(dive.legs[k]!.start).toBeCloseTo(dive.legs[k - 1]!.end, 6);
			const afloat = dive.legs.find((leg) => leg.stage === "surface")!;
			expect(afloat.end - afloat.start).toBeGreaterThanOrEqual(55 - STEP);
			expect(afloat.end - afloat.start).toBeLessThanOrEqual(65 + STEP);
			const floor = dive.legs.find((leg) => leg.stage === "floor")!;
			expect(floor.end - floor.start).toBeGreaterThan(30);
			expect(floor.end - floor.start).toBeLessThan(120);
			// Down to the deepest floor in two to three minutes, with time to watch each band.
			const down = dive.legs.filter((leg) =>
				["shallow", "middle", "deep"].includes(leg.stage),
			);
			const descent = down.at(-1)!.end - down[0]!.start;
			if (dive.sight.deep && dive.sight.floorDepth > 700) {
				expect(descent).toBeGreaterThan(140);
				expect(descent).toBeLessThan(215);
			}
			expect(descent).toBeGreaterThan(i === 0 ? 39 : 54);
			expect(dive.end - dive.start).toBeGreaterThan(3.5 * 60);
			expect(dive.end - dive.start).toBeLessThan(8 * 60);
			if (i > 0) {
				expect(dive.start).toBe(list[i - 1]!.end);
				// The view goes on from where the last dive left it.
				const before = poseAt(list[i - 1]!, list[i - 1]!.end - 0.01);
				const after = poseAt(dive, dive.start);
				expect(Math.hypot(after.x - before.x, after.z - before.z)).toBeLessThan(
					0.5,
				);
				expect(Math.abs(after.y - before.y)).toBeLessThan(0.2);
				// The window turns on smoothly from the last minute afloat.
				expect(Math.abs(after.look - before.look)).toBeLessThan(0.05);
				expect(Math.abs(after.pitch - before.pitch)).toBeLessThan(0.05);
			}
			// The first dive's bright water is short, so whoever chooses the theme soon meets something.
			if (i === 0) expect(dive.legs[0]!.end - dive.legs[0]!.start).toBe(40);
		});
	}
});

test("the depth changes smoothly and never runs through the floor or the sight", () => {
	for (const dive of dives(5, 12)) {
		let last = poseAt(dive, dive.start);
		for (let t = dive.start + 1; t < dive.end; t += 1) {
			const pose = poseAt(dive, t);
			const depth = -pose.y;
			// Even the fastest descent through the deep changes the light gradually.
			expect(Math.abs(pose.y - last.y)).toBeLessThan(depth * 0.25 + 2);
			// No jump: at most the cruising pace of ten knots.
			expect(Math.hypot(pose.x - last.x, pose.z - last.z)).toBeLessThan(
				CRUISE + 0.1,
			);
			const leg = stageAt(dive, t);
			if (leg.stage === "floor" || leg.stage === "ascent")
				expect(
					pose.y - floorAt(dive.sight.ground, pose.x, pose.z),
				).toBeGreaterThan(2);
			if (leg.stage === "surface") expect(pose.y).toBeCloseTo(AFLOAT, 5);
			last = pose;
		}
	}
});

test("every dive visits one sight: all eight in each round, never one twice in a row, at its own depth", () => {
	const order = sightOrder(9, 12);
	for (let round = 0; round < 12; round++)
		expect(new Set(order.slice(round * 8, round * 8 + 8))).toEqual(
			new Set(sightKinds),
		);
	for (let i = 1; i < order.length; i++)
		expect(order[i]).not.toBe(order[i - 1]);
	const list = dives(9, 40);
	expect(list.map((d) => d.sight.kind)).toEqual(order.slice(0, 40));
	let shallow = 0;
	const warships = new Set<string>();
	let sleeping = 0;
	let ancient = 0;
	for (const dive of list) {
		const { sight } = dive;
		expect(sightDepths[sight.kind]).toContain(sight.deep ? "deep" : "shallow");
		if (sight.deep) expect(sight.floorDepth).toBeGreaterThan(MIDDLE_END);
		else {
			shallow++;
			expect(sight.floorDepth).toBeLessThanOrEqual(MIDDLE_END);
			expect(dive.legs.some((leg) => leg.stage === "deep")).toBe(false);
		}
		if (sight.kind === "warship")
			warships.add(`${sight.variant}`).add(`pose${sight.pose}`);
		if (sight.kind === "ancient") {
			ancient++;
			if (sight.sleeping) sleeping++;
		}
		// The boat reaches its sight's depth.
		const floor = dive.legs.find((leg) => leg.stage === "floor")!;
		expect(-poseAt(dive, floor.start + 1).y).toBeGreaterThan(
			sight.floorDepth - 60,
		);
	}
	expect(shallow / list.length).toBeGreaterThan(0.15);
	// Three of the eight sights lie only in the shallows and two may: about three in eight.
	expect(shallow / list.length).toBeLessThan(0.5);
	const more = dives(3, 120);
	for (const d of more.filter((d) => d.sight.kind === "warship"))
		warships.add(`${d.sight.variant}`).add(`pose${d.sight.pose}`);
	expect(warships).toEqual(new Set(["0", "1", "2", "pose0", "pose1", "pose2"]));
	const old = more.filter((d) => d.sight.kind === "ancient");
	const glowing = old.filter((d) => d.sight.sleeping).length + sleeping;
	expect(glowing / (old.length + ancient)).toBeGreaterThan(0.12);
	expect(glowing / (old.length + ancient)).toBeLessThan(0.5);
}, 60_000);

test("every animal at its own depths, a whale at least every third dive, dolphins on most dives", () => {
	const list = [11, 23, 37, 41, 59].flatMap((seed) => dives(seed, 30));
	let dolphins = 0;
	let whaleless = 0;
	for (const dive of list) {
		const met = dive.encounters;
		for (let k = 1; k < met.length; k++)
			expect(met[k]!.start).toBeGreaterThanOrEqual(met[k - 1]!.end);
		if (met.some((e) => e.kind === "dolphins")) dolphins++;
		// Each voyage counts afresh from its first dive.
		if (dive.index === 0) whaleless = 0;
		if (met.some((e) => e.kind === "whale")) whaleless = 0;
		else whaleless++;
		expect(whaleless).toBeLessThan(3);
		const floor = dive.legs.find((leg) => leg.stage === "floor")!;
		for (const e of met) {
			const depth = (t: number) => -poseAt(dive, t).y;
			// Whales and dolphins swim in the open water, never along the floor or through the
			// sight; the small fish of the deep keep out of the sight while it is in the window.
			if (e.kind === "deepfish")
				expect(e.end < dive.round.from || e.start > dive.round.to).toBe(true);
			else expect(e.end < floor.start || e.start > floor.end).toBe(true);
			// In the middle of its time in the window at its own depths; at the ends a little
			// beyond, where the boat rises or sinks fast.
			const [shallowest, deepest] = roster[e.kind].depth;
			const middle = depth((e.start + e.end) / 2);
			// (The plan reads the depth at its half-second samples: a hair's difference.)
			expect(middle).toBeGreaterThanOrEqual(shallowest * 0.97);
			expect(middle).toBeLessThanOrEqual(deepest * 1.03);
			for (const end of [e.start, e.end]) {
				expect(depth(end)).toBeGreaterThan(shallowest / 1.5 - 0.1);
				expect(depth(end)).toBeLessThan(deepest * 1.5 * 1.03);
			}
			// A humpback in the open water; only a sperm whale (1) goes down into the deep.
			if (e.kind === "whale" && e.variant === 0)
				expect(Math.max(depth(e.start), middle, depth(e.end))).toBeLessThan(
					521,
				);
			if (e.kind === "deepfish") {
				expect(dive.sight.deep).toBe(true);
				expect(middle).toBeGreaterThan(MIDDLE_END);
			}
		}
	}
	expect(dolphins / list.length).toBeGreaterThan(0.4);
	expect(dolphins / list.length).toBeLessThan(0.8);
});

test("something new comes into the window at least every 100 seconds, as on the train", () => {
	for (const seed of [2, 8, 31]) {
		for (const dive of dives(seed, 12)) {
			const moments = [
				...dive.legs.map((leg) => leg.start),
				dive.round.from,
				...dive.encounters.map((e) => e.start),
				dive.end,
			].sort((a, b) => a - b);
			for (let k = 1; k < moments.length; k++)
				expect(moments[k]! - moments[k - 1]!).toBeLessThan(100);
			// The sight is in the window for half a minute to a minute.
			expect(dive.round.to - dive.round.from).toBeGreaterThan(15);
			expect(dive.round.to - dive.round.from).toBeLessThan(80);
		}
	}
});

test("on the way down and up one animal after another passes the window, never the same kind twice in a dive", () => {
	const seen = new Set<string>();
	for (const seed of [3, 7, 19, 44]) {
		for (const dive of dives(seed, 16)) {
			const kinds = dive.encounters.map((e) => e.kind);
			expect(new Set(kinds).size).toBe(kinds.length);
			for (const kind of kinds) seen.add(kind);
			const floor = dive.legs.find((leg) => leg.stage === "floor")!;
			const breach = dive.legs.find((leg) => leg.stage === "breach")!;
			const busy = (t: number) =>
				(t >= floor.start - 6 && t < floor.end + 6) ||
				dive.encounters.some((e) => t >= e.start && t < e.end);
			let empty = 0;
			let longest = 0;
			for (let t = dive.start; t < breach.start; t += 1) {
				empty = busy(t) ? 0 : empty + 1;
				longest = Math.max(longest, empty);
			}
			// Nothing in the window for less than about a minute, wherever the boat is.
			expect(longest).toBeLessThan(55);
			// A dive to the deep meets several kinds.
			if (dive.sight.deep) expect(kinds.length).toBeGreaterThanOrEqual(5);
		}
	}
	expect(seen).toEqual(new Set(encounterKinds));
});

test("a chosen sight is where every dive goes from the next one; the dive under way goes on as it was", () => {
	const journey = createJourney(17);
	const first = journey.diveAt(10);
	const second = journey.diveAt(first.end + 1);
	const keep = { kind: second.sight.kind, end: second.end };
	const chosen = sightKinds.find((kind) => kind !== keep.kind)!;
	journey.choose(chosen, second.start + 5);
	// The dive under way is the same one.
	const again = journey.diveAt(second.start + 5);
	expect(again.sight.kind).toBe(keep.kind);
	expect(again.end).toBe(keep.end);
	let t = again.end + 1;
	for (let i = 0; i < 3; i++) {
		const dive = journey.diveAt(t);
		expect(dive.sight.kind).toBe(chosen);
		t = dive.end + 1;
	}
	// Back to each in turn: the dives after the one under way come from the round again.
	journey.choose(null, t);
	const now = journey.diveAt(t);
	expect(now.sight.kind).toBe(chosen);
	const later = new Set<string>();
	t = now.end + 1;
	for (let i = 0; i < 8; i++) {
		const dive = journey.diveAt(t);
		later.add(dive.sight.kind);
		t = dive.end + 1;
	}
	expect(later.size).toBeGreaterThan(4);
});

test("a sight chosen before anything is shown is the dive under way too", () => {
	const journey = createJourney(17);
	const auto = journey.diveAt(400).sight.kind;
	const chosen = sightKinds.find((kind) => kind !== auto)!;
	journey.choose(chosen, 400, true);
	expect(journey.diveAt(400).sight.kind).toBe(chosen);
	expect(journey.diveAt(journey.diveAt(400).end + 1).sight.kind).toBe(chosen);
});

test("back to each in turn after a held sight, no sight comes twice running", () => {
	for (const seed of [3, 17, 29, 44]) {
		for (const held of sightKinds) {
			const journey = createJourney(seed);
			journey.choose(held, 10);
			let t = journey.diveAt(10).end + 1;
			for (let i = 0; i < 3; i++) t = journey.diveAt(t).end + 1;
			journey.choose(null, t);
			let last = journey.diveAt(t).sight.kind;
			t = journey.diveAt(t).end + 1;
			for (let i = 0; i < 10; i++) {
				const dive = journey.diveAt(t);
				expect(dive.sight.kind).not.toBe(last);
				last = dive.sight.kind;
				t = dive.end + 1;
			}
		}
	}
});

test("clear water shows farther and murky water nearer, with more drifting in it", () => {
	const normal = opticsAt(30, noon);
	const clear = opticsAt(30, noon, 1.45);
	const murky = opticsAt(30, noon, 0.7);
	expect(clear.visibility).toBeGreaterThan(normal.visibility * 1.3);
	expect(murky.visibility).toBeLessThan(normal.visibility * 0.75);
	expect(murky.snow).toBeGreaterThan(normal.snow);
	expect(murky.snow).toBeLessThanOrEqual(1);
});

test("two searchlights sweep from side to side, the one against the other, a little down on the floor", () => {
	const forward = [0, 0, 1] as const;
	const right = [1, 0, 0] as const;
	const samples = 900;
	const side = [new Set<number>(), new Set<number>()];
	let crossed = 0;
	let apart = 0;
	for (let k = 0; k < samples; k++) {
		const t = k * 0.5;
		const spots = searchlights(t, forward, right);
		spots.forEach((s, i) => {
			expect(Math.hypot(...s)).toBeCloseTo(1, 5);
			// Out of the window, and below level by 10 to 25 degrees.
			expect(s[2]).toBeGreaterThan(0.6);
			expect(s[1]).toBeLessThan(-0.15);
			expect(s[1]).toBeGreaterThan(-0.43);
			if (s[0] > 0.45) side[i]!.add(Math.floor(t / 30));
			if (s[0] < -0.45) side[i]!.add(-1 - Math.floor(t / 30));
		});
		const [a, b] = spots;
		if (a[0] * b[0] + a[1] * b[1] + a[2] * b[2] < 0.97) apart++;
		const [later] = searchlights(t + 0.5, forward, right);
		if (Math.sign(later[0]) !== Math.sign(a[0])) crossed++;
	}
	// Each reaches far to both sides again and again, in 450 seconds about seven sweeps over.
	for (const reached of side) {
		expect([...reached].filter((n) => n >= 0).length).toBeGreaterThan(8);
		expect([...reached].filter((n) => n < 0).length).toBeGreaterThan(8);
	}
	expect(crossed).toBeGreaterThan(20);
	expect(apart / samples).toBeGreaterThan(0.8);
});

test("the light fades red first, then green, then blue; it stays muted and the lamps come on in the dark", () => {
	const top = opticsAt(5, noon);
	const middle = opticsAt(150, noon);
	const deep = opticsAt(1500, noon);
	expect(top.water[2]).toBeGreaterThan(top.water[0]);
	expect(middle.water[2] / Math.max(middle.water[0], 1e-3)).toBeGreaterThan(
		top.water[2] / top.water[0],
	);
	const bright = (c: number[]) => c[0]! + c[1]! + c[2]!;
	expect(bright(middle.water)).toBeLessThan(bright(top.water));
	expect(bright(deep.water)).toBeLessThan(bright(middle.water));
	expect(top.lamps).toBeLessThan(0.05);
	expect(deep.lamps).toBeGreaterThan(0.95);
	expect(top.caustics).toBeGreaterThan(0.3);
	expect(deep.caustics).toBe(0);
	expect(deep.glow).toBeGreaterThan(0.9);
	expect(opticsAt(5, night).plankton).toBeGreaterThan(0.5);
	expect(opticsAt(5, night).lamps).toBeGreaterThan(0.2);
	for (const depth of [0, 2, 10, 30, 60, 120, 300, 800, 3000])
		for (const sky of [noon, night]) {
			const o = opticsAt(depth, sky);
			for (const colour of [o.water, o.up, o.below]) {
				expect(Math.max(...colour)).toBeLessThanOrEqual(BRIGHTEST);
				// Grey mixed in: no channel falls away to nothing, as in a pure primary.
				expect(Math.min(...colour)).toBeGreaterThanOrEqual(
					Math.max(...colour) * 0.05,
				);
			}
		}
	expect(opticsAt(-0.5, noon).air).toBe(true);
	// The figure takes the sun's light afloat, the water's below, the lamps' in the deep.
	const light = new Float32Array(4);
	figureLight(opticsAt(-1, noon), light);
	expect(Array.from(light.subarray(0, 3))).toEqual(
		noon.sunColour.map((c) => Math.fround(c)),
	);
	figureLight(opticsAt(10, noon), light);
	expect(light[2]!).toBeGreaterThan(light[0]!);
	figureLight(opticsAt(2000, noon), light);
	expect(light[0]!).toBeGreaterThan(0.85);
	expect(light[3]!).toBeLessThan(0.2);
});

test("every sight builds from its number: the same one again, a different one for another", () => {
	const list = dives(21, 24);
	const seen = new Set<string>();
	for (const dive of list) {
		const build = buildSight(dive.sight);
		const again = buildSight(dive.sight);
		expect(again.parts.length).toBe(build.parts.length);
		expect(again.parts[3]!.matrix).toEqual(build.parts[3]!.matrix);
		expect(build.parts.length).toBeGreaterThan(30);
		expect(build.parts.length).toBeLessThan(6000);
		expect(build.lamps.length).toBeLessThanOrEqual(4);
		expect(build.sources.length).toBeLessThanOrEqual(4);
		for (const part of build.parts) {
			expect(part.matrix.every(Number.isFinite)).toBe(true);
			expect(part.glow).toBeLessThanOrEqual(1);
			expect(Math.max(...part.colour)).toBeLessThanOrEqual(BRIGHTEST);
		}
		seen.add(dive.sight.kind);
		const { kind } = dive.sight;
		const glowing = build.parts.filter((p) => p.glow > 0).length;
		if (kind === "city") {
			expect(build.parts.some((p) => p.glass)).toBe(true);
			// A living city: lights everywhere and always some on the move.
			expect(build.movers.length).toBeGreaterThan(15);
			expect(glowing).toBeGreaterThan(100);
		}
		if (kind === "ancient") expect(glowing > 0).toBe(dive.sight.sleeping);
		if (kind === "volcano") {
			expect(build.sources.some((s) => s.kind === "smoke")).toBe(true);
			expect(build.sources.some((s) => s.kind === "bubbles")).toBe(true);
		}
		if (kind === "alien") {
			// Long sunk: some light still on, but only faint.
			expect(glowing).toBeGreaterThan(0);
			expect(Math.max(...build.parts.map((p) => p.glow))).toBeLessThanOrEqual(
				0.7,
			);
		}
		if (kind === "reef")
			expect(build.haunts.reduce((n, h) => n + h.count, 0)).toBeGreaterThan(
				200,
			);
		if (kind === "galleon")
			expect(build.parts.some((p) => p.shape === "hull")).toBe(true);
		if (kind === "warship")
			expect(build.parts.filter((p) => p.shape.startsWith("hull")).length).toBe(
				dive.sight.pose === 2 ? 2 : 1,
			);
	}
	expect(seen).toEqual(new Set(sightKinds));
	const [a, b] = list.filter((d) => d.sight.kind === "galleon");
	expect(buildSight(a!.sight).parts.length).not.toBe(
		buildSight(b!.sight).parts.length,
	);
});

test("growth on the wrecks rests on them: upright, with the wreck or the floor just under its foot", () => {
	const growth = new Set(["glass", "lily", "anemone"]);
	const centred = ["ball", "disc", "saucer", "spindle", "ring", "knob"];
	const local = new Vector3();
	const up = new Vector3();
	const floating: string[] = [];
	let checked = 0;
	for (const seed of [21, 5, 33]) {
		for (const dive of dives(seed, 24)) {
			const { sight } = dive;
			if (!["galleon", "warship", "alien"].includes(sight.kind)) continue;
			const parts = buildSight(sight).parts;
			const solids = parts
				.filter((part) => !growth.has(part.shape) && part.sway === 0)
				.map((part) => ({
					part,
					inverse: new Matrix4().fromArray(part.matrix).invert(),
				}));
			for (const part of parts.filter((p) => growth.has(p.shape))) {
				const m = new Matrix4().fromArray(part.matrix);
				up.set(0, 1, 0).transformDirection(m);
				expect(up.y).toBeGreaterThan(0.999);
				const foot = new Vector3().setFromMatrixPosition(m);
				foot.y -= 0.15;
				const within = (solid: Part, inverse: Matrix4, point: Vector3) => {
					local.copy(point).applyMatrix4(inverse);
					const low = centred.includes(solid.shape) ? -0.5 : 0;
					return (
						Math.max(Math.abs(local.x), Math.abs(local.z)) < 0.5 &&
						local.y > low &&
						local.y < low + 1
					);
				};
				const ground = floorAt(sight.ground, foot.x, foot.z);
				// Just under its foot is the floor or a part. On the floor and on a flat-topped block
				// (seen here as a box), not far under either: it is not buried. Curved hulls fill
				// only part of their box, so for them the foot alone is looked at.
				const above = foot.clone().setY(foot.y + 0.6);
				const held =
					(foot.y < ground && foot.y > ground - 0.6) ||
					solids.some(
						({ part: solid, inverse }) =>
							within(solid, inverse, foot) &&
							(solid.shape !== "box" || !within(solid, inverse, above)),
					);
				checked++;
				if (!held)
					floating.push(
						`${sight.kind} v${sight.variant}p${sight.pose} ${part.shape} at ${foot.toArray().map(Math.round)}`,
					);
			}
		}
	}
	expect(checked).toBeGreaterThan(60);
	expect(floating.slice(0, 6)).toEqual([]);
});

test("a voyage with no set start opens somewhere on the first dive's way down or past its sight", () => {
	const stages = new Set<string>();
	for (const seed of [1, 2, 3, 42, 777]) {
		const dive = createJourney(seed).diveAt(0);
		for (const share of [0, 0.3, 0.6, 0.99, 1]) {
			const t = openingAt(dive, share);
			expect(t).toBeGreaterThanOrEqual(dive.start);
			const stage = stageAt(dive, t).stage;
			expect(["ascent", "breach", "surface"]).not.toContain(stage);
			stages.add(stage);
		}
	}
	// Not always the same opening: the shallows, the deeper water and the floor all come up.
	expect(stages).toContain("shallow");
	expect(stages).toContain("floor");
	expect(stages.size).toBeGreaterThanOrEqual(3);
});

test("afloat it is the open ocean: land in sight on few surfacings, and then over part of the horizon only", () => {
	let seen = 0;
	const surfacings = 4000;
	for (let i = 0; i < surfacings; i++) {
		const land = landAfloat(random(mixSeed(31, i)));
		if (!land.reach) {
			expect(land.lighthouse).toBe(false);
			continue;
		}
		seen++;
		// At most about 46 degrees of the 360 round the boat.
		expect(land.reach).toBeGreaterThanOrEqual(0.15);
		expect(land.reach).toBeLessThanOrEqual(0.4);
	}
	expect(seen / surfacings).toBeGreaterThan(LAND_SHARE - 0.03);
	expect(seen / surfacings).toBeLessThan(LAND_SHARE + 0.03);
});

test("at ten knots the boat overtakes everything it meets but the dolphins, and leaves it behind", () => {
	const herds = Object.fromEntries(
		species.map((kind) => [
			kind,
			{ data: new Float32Array(LIFE_STRIDE * 64), count: 0 },
		]),
	) as Parameters<typeof encounter>[0];
	const herdOf = (e: Dive["encounters"][number]) =>
		({
			jellies: "jelly",
			hammerheads: "hammerhead",
			whale: e.variant === 0 ? "humpback" : "sperm",
			deepfish: e.variant === 0 ? "angler" : "gulper",
		})[e.kind as string] ?? e.kind;
	const kinds = new Set<string>();
	for (const dive of dives(5, 12))
		for (const e of dive.encounters) {
			if (e.kind === "dolphins") continue;
			const herd = herds[herdOf(e) as keyof typeof herds];
			const at = (time: number) => {
				const pose = poseAt(dive, time);
				for (const h of Object.values(herds)) h.count = 0;
				encounter(
					herds,
					e,
					{
						...pose,
						yaw: pose.heading + pose.look,
						depth: -pose.y,
						visibility: 30,
						time,
					},
					dive,
				);
				return { pose, x: herd.data[0]!, z: herd.data[2]! };
			};
			const a = at(e.start + 2);
			const b = at(e.end - 2);
			const bx = b.pose.x - a.pose.x;
			const bz = b.pose.z - a.pose.z;
			const way = Math.hypot(bx, bz);
			// Along the boat's way it goes at most half as far as the boat: never past it.
			const along = ((b.x - a.x) * bx + (b.z - a.z) * bz) / way;
			expect(herd.count).toBeGreaterThan(0);
			expect(way / (e.end - e.start - 4)).toBeGreaterThan(CRUISE * 0.5);
			expect(Math.abs(along)).toBeLessThan(way * 0.5);
			kinds.add(e.kind);
		}
	expect(kinds.size).toBeGreaterThanOrEqual(10);
});

test("tiles along the way hold small things, and none on a sight's own ground", () => {
	const dive = dives(4, 3)[1]!;
	const { sight } = dive;
	const at = Math.floor(sight.centre[0] / TILE);
	const az = Math.floor(sight.centre[1] / TILE);
	expect(buildTile(sight, at, az)).toEqual([]);
	let items = 0;
	for (let k = 6; k < 12; k++) items += buildTile(sight, at + k, az + k).length;
	expect(items).toBeGreaterThan(30);
	expect(buildTile(sight, at + 7, az + 7)).toEqual(
		buildTile(sight, at + 7, az + 7),
	);
});

test("schools keep together round the boat, swerve from it, and go when the water is too deep", () => {
	const journey = createJourney(3);
	const dive = journey.diveAt(30);
	const life = createLife(3);
	let herds = life.update(
		0,
		{ x: 0, y: -20, z: 0, yaw: 0, depth: 20, visibility: 50, time: 0 },
		dive,
		[],
		false,
	);
	expect(life.fish).toBeGreaterThan(300);
	expect(life.fish).toBeLessThanOrEqual(capacity.fish);
	for (let i = 0; i < 400; i++)
		herds = life.update(
			1 / 30,
			{
				x: i * 0.04,
				y: -20,
				z: 0,
				yaw: 0,
				depth: 20,
				visibility: 50,
				time: i / 30,
			},
			dive,
			[],
			false,
		);
	const data = herds.fish.data;
	let near = 0;
	for (let i = 0; i < herds.fish.count; i++) {
		const x = data[i * 12]!;
		const y = data[i * 12 + 1]!;
		const z = data[i * 12 + 2]!;
		expect(Number.isFinite(x + y + z)).toBe(true);
		expect(y).toBeLessThan(0);
		if (Math.hypot(x - 16, y + 20, z) < 1.5) near++;
	}
	// Few fish swim into the boat itself.
	expect(near).toBeLessThan(herds.fish.count * 0.02);
	// Down in the deep the schools leave.
	for (let i = 0; i < 900; i++)
		life.update(
			1 / 10,
			{
				x: 16,
				y: -1500,
				z: 0,
				yaw: 0,
				depth: 1500,
				visibility: 32,
				time: 14 + i / 10,
			},
			dive,
			[],
			false,
		);
	expect(life.fish).toBe(0);
	// Only a few jellyfish drift by on their own in the twilight; most come as a bloom.
	const twilight = life.update(
		0.1,
		{ x: 0, y: -400, z: 0, yaw: 0, depth: 400, visibility: 34, time: 200 },
		dive,
		[],
		false,
	);
	expect(twilight.jelly.count).toBeGreaterThan(0);
	expect(twilight.jelly.count).toBeLessThan(6);
	// They drift slowly by the window as the boat dives eight metres in a second: none rushes past.
	const before = Array.from(
		twilight.jelly.data.slice(0, twilight.jelly.count * 12),
	);
	const after = life.update(
		1,
		{ x: 0, y: -408, z: 0, yaw: 0, depth: 408, visibility: 34, time: 201 },
		dive,
		[],
		false,
	);
	expect(after.jelly.count).toBe(before.length / 12);
	for (let i = 0; i < after.jelly.count; i++) {
		const rise =
			after.jelly.data[i * 12 + 1]! + 408 - (before[i * 12 + 1]! + 400);
		expect(Math.abs(rise)).toBeLessThan(0.2);
	}
	expect(SHALLOW_END).toBe(60);
});

test("at ten knots the boat passes the small fish, another school comes up ahead, and only the tuna keep up", () => {
	const dive = createJourney(4).diveAt(0);
	expect(dive.index % 2).toBe(0);
	const life = createLife(9);
	const eyeAt = (t: number) => ({
		x: t * CRUISE,
		y: -20,
		z: 0,
		yaw: Math.PI / 2,
		depth: 20,
		visibility: 40,
		time: t,
	});
	const near: number[] = [];
	let herds = life.update(0, eyeAt(0), dive, [], false);
	const fishX = () => {
		let sum = 0;
		for (let i = 0; i < herds.fish.count; i++) sum += herds.fish.data[i * 12]!;
		return sum / herds.fish.count;
	};
	const tunaX = () => {
		let sum = 0;
		for (let i = 0; i < herds.tuna.count; i++) sum += herds.tuna.data[i * 12]!;
		return sum / herds.tuna.count;
	};
	const fish0 = fishX();
	for (let k = 1; k <= 1800; k++) {
		const eye = eyeAt(k / 30);
		herds = life.update(1 / 30, eye, dive, [], false);
		if (k === 150) {
			// In five seconds the boat goes 25 m; the fish milling in their place much less.
			expect(Math.abs(fishX() - fish0)).toBeLessThan(8);
		}
		if (k % 150 === 0) {
			let seen = 0;
			for (let i = 0; i < herds.fish.count; i++) {
				const x = herds.fish.data[i * 12]! - eye.x;
				const z = herds.fish.data[i * 12 + 2]!;
				if (Math.hypot(x, z) < eye.visibility) seen++;
			}
			near.push(seen);
		}
	}
	// A minute on, 300 m away from where it began, there are still fish in sight now and then.
	expect(near.filter((n) => n > 50).length).toBeGreaterThan(near.length / 3);
	// The tuna keep up with the boat the whole way.
	expect(herds.tuna.count).toBeGreaterThan(0);
	expect(Math.abs(tunaX() - eyeAt(60).x)).toBeLessThan(45);
});

test("going round its sight the boat never runs into any part of it, nor of what lies on the way", () => {
	const hits: string[] = [];
	const local = new Vector3();
	// The boat as seven points: its middle and 0.8 m out each way.
	const reach = [
		[0, 0, 0],
		[0.8, 0, 0],
		[-0.8, 0, 0],
		[0, 0.8, 0],
		[0, -0.8, 0],
		[0, 0, 0.8],
		[0, 0, -0.8],
	];
	const inside = (
		part: Part,
		inverse: Matrix4,
		x: number,
		y: number,
		z: number,
	) => {
		local.set(x, y, z).applyMatrix4(inverse);
		const centred = ["ball", "disc", "saucer", "spindle", "ring", "knob"];
		const low = centred.includes(part.shape) ? -0.5 : 0;
		return (
			Math.max(Math.abs(local.x), Math.abs(local.z)) < 0.5 &&
			local.y > low &&
			local.y < low + 1
		);
	};
	for (const dive of dives(13, 32)) {
		const solid = (parts: Part[]) =>
			parts
				.filter((part) => part.sway === 0)
				.map((part) => ({
					part,
					inverse: new Matrix4().fromArray(part.matrix).invert(),
				}));
		const sight = solid(buildSight(dive.sight).parts);
		const tiles = new Map<string, ReturnType<typeof solid>>();
		const floor = dive.legs.find((leg) => leg.stage === "floor")!;
		for (let t = floor.start; t < floor.end + 60; t += 0.5) {
			const pose = poseAt(dive, t);
			const ix = Math.floor(pose.x / TILE);
			const iz = Math.floor(pose.z / TILE);
			const key = `${ix},${iz}`;
			if (!tiles.has(key)) tiles.set(key, solid(buildTile(dive.sight, ix, iz)));
			for (const { part, inverse } of [...sight, ...tiles.get(key)!])
				for (const [dx, dy, dz] of reach)
					if (inside(part, inverse, pose.x + dx!, pose.y + dy!, pose.z + dz!)) {
						hits.push(
							`${dive.sight.kind} ${part.shape} at ${Math.round(t)} v${dive.sight.variant}p${dive.sight.pose}`,
						);
						break;
					}
		}
	}
	expect(hits.slice(0, 6)).toEqual([]);
}, 60_000);

test("finding the dive for each moment works out only the dives not yet made", () => {
	const journey = createJourney(17);
	let t = 0;
	for (let i = 0; i < 20; i++) t = journey.diveAt(t).end + 0.01;
	journey.diveAt(t);
	const made = journey.made;
	// A long while on screen: thousands of frames into the twenty-first dive.
	for (let k = 0; k < 2000; k++) journey.diveAt(t + k / 60);
	expect(journey.made).toBe(made);
	// Going back to a dive let go makes that one again, and only it.
	journey.diveAt(5);
	expect(journey.made).toBe(made + 1);
	expect(journey.diveAt(Number.NaN).index).toBe(0);
});
