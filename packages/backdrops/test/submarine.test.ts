import { beforeAll, expect, test } from "bun:test";
import { CRUISE } from "../src/themes/submarine/course";
import { AFLOAT, STEP } from "../src/themes/submarine/dive";
import { floorAt } from "../src/themes/submarine/ground";
import {
	createJourney,
	openingAt,
	poseAt,
	stageAt,
} from "../src/themes/submarine/journey";
import {
	MIDDLE_END,
	ROUND,
	sightDepths,
	sightKinds,
	sightOrder,
} from "../src/themes/submarine/order";
import { dives, raiseSea } from "./submarine-voyage";

beforeAll(raiseSea, 30_000);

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

test("the boat stays under from sight to sight, and comes up once in a round, for a minute", () => {
	for (const seed of [1, 7, 42]) {
		const list = dives(seed, 2 * ROUND + 1);
		const up = list.flatMap((dive, i) => (dive.surfaces ? [i] : []));
		expect(up.length).toBeGreaterThanOrEqual(2);
		expect(up[1]! - up[0]!).toBe(ROUND);
		list.forEach((dive, i) => {
			const stages = dive.legs.map((leg) => leg.stage);
			for (let k = 1; k < dive.legs.length; k++)
				expect(dive.legs[k]!.start).toBeCloseTo(dive.legs[k - 1]!.end, 6);
			expect(stages).toContain("floor");
			// Chosen on screen the voyage starts under the water, not afloat.
			expect(stages[0] === "submerge").toBe(i > 0 && list[i - 1]!.surfaces);
			expect(stages.includes("surface")).toBe(dive.surfaces);
			if (dive.surfaces) {
				const afloat = dive.legs.at(-1)!;
				expect(afloat.stage).toBe("surface");
				expect(afloat.end - afloat.start).toBeGreaterThanOrEqual(55 - STEP);
				expect(afloat.end - afloat.start).toBeLessThanOrEqual(65 + STEP);
			}
			const floor = dive.legs.find((leg) => leg.stage === "floor")!;
			expect(floor.end - floor.start).toBeGreaterThan(30);
			expect(floor.end - floor.start).toBeLessThan(140);
			// From one sight to the next at the same depth it goes along the floor.
			const before = list[i - 1];
			if (before && !before.surfaces && before.sight.deep === dive.sight.deep)
				expect(stages).toEqual(
					dive.surfaces
						? ["cruise", "floor", "ascent", "breach", "surface"]
						: ["cruise", "floor"],
				);
			expect(dive.end - dive.start).toBeGreaterThan(80);
			expect(dive.end - dive.start).toBeLessThan(8 * 60);
		});
	}
});

test("one dive joins the next: the boat, the way it looks and the floor under it go on as they were", () => {
	for (const seed of [1, 7, 42]) {
		const list = dives(seed, 12);
		for (let i = 1; i < list.length; i++) {
			const [last, dive] = [list[i - 1]!, list[i]!];
			expect(dive.start).toBe(last.end);
			const before = poseAt(last, last.end - 0.01);
			const after = poseAt(dive, dive.start);
			expect(Math.hypot(after.x - before.x, after.z - before.z)).toBeLessThan(
				0.5,
			);
			expect(Math.abs(after.y - before.y)).toBeLessThan(0.2);
			expect(Math.abs(after.look - before.look)).toBeLessThan(0.05);
			expect(Math.abs(after.pitch - before.pitch)).toBeLessThan(0.05);
			if (last.surfaces) continue;
			// As far as it is seen, all round where the one hands over to the other.
			for (let k = 0; k < 24; k++)
				for (const out of [0, 15, 40, 70]) {
					const x = after.x + Math.cos(k * 0.262) * out;
					const z = after.z + Math.sin(k * 0.262) * out;
					expect(
						Math.abs(floorAt(dive.floor, x, z) - floorAt(last.floor, x, z)),
					).toBeLessThan(0.05);
				}
		}
	}
});

test("the depth changes smoothly, and the boat keeps clear of the hills all the way", () => {
	for (const seed of [5, 7])
		for (const dive of dives(seed, 12)) {
			let last = poseAt(dive, dive.start);
			for (let t = dive.start + 1; t < dive.end; t += 1) {
				const pose = poseAt(dive, t);
				// Even the fastest descent through the deep changes the light gradually.
				expect(Math.abs(pose.y - last.y)).toBeLessThan(-pose.y * 0.25 + 3.5);
				// No jump: at most the cruising pace of ten knots.
				expect(Math.hypot(pose.x - last.x, pose.z - last.z)).toBeLessThan(
					CRUISE + 0.15,
				);
				const { stage } = stageAt(dive, t);
				if (stage === "surface") expect(pose.y).toBeCloseTo(AFLOAT, 5);
				else
					for (const [x, z] of [
						[0, 0],
						[1.5, 0],
						[-1.5, 0],
						[0, 1.5],
						[0, -1.5],
					] as const)
						expect(
							pose.y - floorAt(dive.floor, pose.x + x, pose.z + z),
						).toBeGreaterThan(2);
				last = pose;
			}
		}
});

test("the way from sight to sight leads through hills and valleys, not over a plain", () => {
	let steep = 0;
	let hilly = 0;
	let ways = 0;
	for (const seed of [5, 7, 11])
		for (const dive of dives(seed, 10)) {
			const cruise = dive.legs.find(({ stage }) => stage === "cruise");
			if (!cruise || !dive.sight.deep) continue;
			ways++;
			let highest = 0;
			for (let t = cruise.start; t < cruise.end; t += 2) {
				const { x, y, z, heading } = poseAt(dive, t);
				for (const out of [-60, -40, -25, 25, 40, 60])
					highest = Math.max(
						highest,
						floorAt(
							dive.floor,
							x - Math.sin(heading) * out,
							z + Math.cos(heading) * out,
						) - y,
					);
			}
			// Ground beside the way that stands higher than the passenger.
			if (highest > 4) hilly++;
			if (highest > 12) steep++;
		}
	expect(ways).toBeGreaterThan(8);
	expect(hilly / ways).toBeGreaterThan(0.8);
	expect(steep / ways).toBeGreaterThan(0.4);
});

test("the boat swings, nods and leans gently, straight on past the sight and level when it goes straight", () => {
	const degrees = Math.PI / 180;
	const sides = new Set<number>();
	for (const dive of dives(5, 12)) {
		let last = poseAt(dive, dive.start);
		let swung = 0;
		for (let t = dive.start + 0.5; t < dive.end; t += 0.5) {
			const pose = poseAt(dive, t);
			const { stage } = stageAt(dive, t);
			const turn = (pose.heading - last.heading) / 0.5;
			expect(Math.abs(turn)).toBeLessThan(2.7 * degrees);
			expect(Math.abs(pose.pitch - last.pitch) / 0.5).toBeLessThan(
				3.1 * degrees,
			);
			expect(Math.abs(pose.look - last.look) / 0.5).toBeLessThan(6.2 * degrees);
			expect(Math.abs(pose.roll)).toBeLessThanOrEqual(8.1 * degrees);
			// The eye looks the way the boat goes, or a little to the sight beside it; farther to
			// an animal that swims there, and back again in the seconds after.
			const met = dive.encounters.some((e) => t >= e.start && t < e.end + 8);
			expect(Math.abs(pose.look)).toBeLessThan((met ? 40.5 : 26) * degrees);
			if (stage === "floor" || stage === "surface") {
				expect(Math.abs(turn)).toBeLessThan(1e-6);
				if (t > stageAt(dive, t).start + 2)
					expect(Math.abs(pose.roll)).toBeLessThan(1e-6);
			} else swung = Math.max(swung, Math.abs(turn));
			last = pose;
		}
		expect(swung).toBeGreaterThan(0.8 * degrees);
		const mid = poseAt(dive, (dive.round.from + dive.round.to) / 2);
		sides.add(
			Math.sign(
				-Math.sin(mid.heading) * -mid.x + Math.cos(mid.heading) * -mid.z,
			),
		);
	}
	// The sights go by on the one side and on the other.
	expect(sides.size).toBe(2);
});

test("each round goes to all eight sights, the shallow ones first, never one twice in a row", () => {
	const order = sightOrder(9, 40);
	for (let round = 0; round < 40; round++) {
		const calls = order.slice(round * ROUND, (round + 1) * ROUND);
		expect(new Set(calls.map(({ kind }) => kind))).toEqual(new Set(sightKinds));
		// Down over the edge of the shelf once in a round.
		const deep = calls.map((call) => call.deep);
		expect(deep).toEqual(deep.toSorted((a, b) => Number(a) - Number(b)));
		expect(deep[0]).toBe(false);
		expect(deep.at(-1)).toBe(true);
		for (const { kind, deep } of calls)
			expect(sightDepths[kind]).toContain(deep ? "deep" : "shallow");
	}
	for (let i = 1; i < order.length; i++)
		expect(order[i]!.kind).not.toBe(order[i - 1]!.kind);
});

test("each sight lies at its own depth, and near the depth of the one before it along the floor", () => {
	const list = dives(9, 24);
	const warships = new Set<string>();
	list.forEach((dive, i) => {
		const { sight } = dive;
		expect(sight.floorDepth > MIDDLE_END).toBe(sight.deep);
		const before = list[i - 1];
		if (before && !before.surfaces && before.sight.deep === sight.deep)
			expect(
				Math.abs(sight.floorDepth - before.sight.floorDepth),
			).toBeLessThanOrEqual(121);
		if (sight.kind === "warship")
			warships.add(`${sight.variant}`).add(`pose${sight.pose}`);
		// The boat reaches its sight's depth.
		const { from, to } = dive.round;
		expect(-poseAt(dive, (from + to) / 2).y).toBeGreaterThan(
			sight.floorDepth - 60,
		);
	});
	for (const seed of [3, 4, 6, 8])
		for (const { sight } of dives(seed, 24))
			if (sight.kind === "warship")
				warships.add(`${sight.variant}`).add(`pose${sight.pose}`);
	expect(warships).toEqual(new Set(["0", "1", "2", "pose0", "pose1", "pose2"]));
}, 60_000);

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

test.each([3, 17, 29, 44])(
	"back to each in turn after a held sight, no sight comes twice running, and the round goes on in its order (voyage %i)",
	(seed) => {
		const never = createJourney(seed);
		for (const held of sightKinds) {
			const journey = createJourney(seed);
			journey.choose(held, 10);
			let t = journey.diveAt(10).end + 1;
			for (let i = 0; i < 3; i++) t = journey.diveAt(t).end + 1;
			journey.choose(null, t);
			const from = journey.diveAt(t).index + 1;
			let last = journey.diveAt(t).sight.kind;
			t = journey.diveAt(t).end + 1;
			for (let i = 0; i < 10; i++) {
				const dive = journey.diveAt(t);
				expect(dive.sight.kind).not.toBe(last);
				// (The first may be another, in place of the one just held.)
				if (dive.index > from)
					expect(dive.sight.kind).toBe(never.kindOf(dive.index));
				last = dive.sight.kind;
				t = dive.end + 1;
			}
		}
	},
);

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
