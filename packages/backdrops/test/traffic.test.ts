import { expect, test } from "bun:test";
import { SPACE_FOCAL, type SpaceCamera } from "../src/themes/space/camera";
import {
	MIDDLE,
	SWARM_STAR,
	compose,
	eye,
	shown,
	swarmSun,
} from "../src/themes/space/layout";
import { WIDE, createSystem } from "../src/themes/space/systems";
import {
	SMALLEST,
	passage,
	spotOf,
	traffic,
	type Pose,
} from "../src/themes/space/traffic";
import {
	createVoyage,
	jump,
	type SpaceFrame,
} from "../src/themes/space/voyage";

/** A moment of coasting in the first system. */
const coasting: SpaceFrame = { ...createVoyage().step(0, false) };
/** The system of this number of a voyage, where everything stands in it, and who is about. */
function visit(seed: number, index: number, aspect = 1.5, pitch = 0) {
	const camera: SpaceCamera = { aspect, focal: SPACE_FOCAL, pitch };
	const system = createSystem(seed, index, aspect >= WIDE);
	const layout = compose(seed, system, camera, []);
	const plan = traffic(seed, system, layout, camera);
	return {
		camera,
		system,
		layout,
		plan,
		/** The facility and its ship this many seconds into the stay. */
		at: (age: number, change: Partial<SpaceFrame> = {}) =>
			passage(plan, { ...coasting, system, age, ...change }),
		/** Where a craft shows and how large, in half heights. */
		spot: (pose: Pose) => spotOf(camera, pose)!,
	};
}

test("the voyage and system numbers pick a repeatable fleet and pose, clear of the figure", () => {
	for (const seed of [0, 1, 17, 99999]) {
		const landmarks = new Set<string>();
		const ships = new Set<string>();
		for (let index = 0; index < 25; index++)
			for (const aspect of [420 / 820, 1.43, 16 / 9]) {
				const { plan, system, layout, camera, at, spot } = visit(
					seed,
					index,
					aspect,
				);
				expect(plan).toEqual(visit(seed, index, aspect).plan);
				expect(plan.phase).not.toEqual(
					visit(seed + 5, index, aspect).plan.phase,
				);
				if (!plan.landmark) {
					// Nobody is in space here: nothing passes, and nothing else is about.
					expect(["none", "grounded"]).toContain(system.life);
					expect(plan.ship).toBeNull();
					expect(plan.others).toEqual([]);
					expect(at(0)).toBeNull();
					continue;
				}
				landmarks.add(plan.landmark);
				expect(plan.ship === null).toBe(plan.landmark === "Swarm");
				if (plan.ship) ships.add(plan.ship);
				expect(plan.side).toBe(-layout.side);
				const swarm = plan.landmark === "Swarm";
				const fliesBy = !swarm && plan.landmark !== "Gate";
				for (const age of [0, 15, 20, 35, 50, 90]) {
					const now = at(age);
					if (!now) {
						// Passed and gone, or so far off that it is no more than a speck.
						expect((fliesBy && age > 35) || plan.distance > 40).toBe(true);
						continue;
					}
					for (const pose of [now.main, now.vessel]) {
						if (!pose) continue;
						const { x, y, span } = spot(pose);
						expect(span).toBeGreaterThan(SMALLEST);
						expect(Math.abs(x) - span).toBeGreaterThan(MIDDLE * aspect - 1e-9);
						// The swarm stands where its star does, the others across from the world.
						if (!swarm) expect(Math.sign(x)).toBe(plan.side);
						if (age) continue;
						expect(Math.abs(x) + span).toBeLessThan(camera.aspect);
						expect(Math.abs(y) + span).toBeLessThan(1);
					}
				}
			}
		expect(landmarks.size).toBe(5);
		expect(ships.size).toBe(4);
	}
});

test("what is built, and from which number, does not depend on the shape of the area", () => {
	for (let index = 0; index < 40; index++) {
		const built = [420 / 820, 1, 16 / 9].map((aspect) => {
			const { landmark, ship, design, shipDesign } = visit(
				7,
				index,
				aspect,
			).plan;
			return { landmark, ship, design, shipDesign };
		});
		expect(built[1]).toEqual(built[0]);
		expect(built[2]).toEqual(built[0]);
	}
	// The farther ones too: there may be no room for one of them, but none turns into another.
	let several = 0;
	for (let index = 0; index < 200; index++) {
		/** What each number builds. */
		const known = new Map<number, string>();
		const distant = new Set<number>();
		const lanes = [420 / 820, 1, 1.3, 1.76, 16 / 9].map((aspect) => {
			const { others } = visit(7, index, aspect).plan;
			for (const { motion, kind, design } of others) {
				if (motion === "lane") continue;
				const now = `${motion} ${kind}`;
				expect(known.get(design) ?? now).toBe(now);
				if (known.has(design)) several++;
				known.set(design, now);
				if (motion === "distant") distant.add(design);
			}
			return others
				.filter(({ motion }) => motion === "lane")
				.map(({ kind, design }) => ({ kind, design }));
		});
		for (const list of lanes) expect(list).toEqual<unknown>(lanes[0]);
		// In no shape of the area is there another facility than in the others: at most these in all.
		const { landmark } = visit(7, index).plan;
		expect(distant.size).toBeLessThanOrEqual(landmark === "Swarm" ? 6 : 2);
		expect(known.size - distant.size).toBeLessThanOrEqual(1);
	}
	expect(several).toBeGreaterThan(100);
});

test("a facility near the viewer's way is a large thing in the area: 220 to 420 pixels of 900", () => {
	let near = 0;
	for (const aspect of [1.6, 16 / 9])
		for (const seed of [0, 1, 2, 3, 6, 9, 43])
			for (let index = 0; index < 60; index++) {
				const { plan, at, spot } = visit(seed, index, aspect);
				if (!plan.landmark || plan.landmark === "Swarm" || plan.distance > 1.05)
					continue;
				near++;
				const long = 2 * spot(at(0)!.main!).span * 450;
				expect(long).toBeGreaterThanOrEqual(220);
				expect(long).toBeLessThanOrEqual(420);
			}
	expect(near).toBeGreaterThan(30);
});

test("the small ship passes through the centre of the gate from front to back", () => {
	// This voyage passes a nearby gate.
	const { plan, at, spot } = visit(43, 0);
	expect(plan.landmark).toBe("Gate");
	expect(plan.distance).toBeLessThan(1.05);
	const depths = (age: number) => {
		const { main, vessel } = at(age)!;
		return spot(vessel!).depth - spot(main!).depth;
	};
	expect(depths(0)).toBeLessThan(0);
	expect(spot(at(85)!.main!).span).toBeGreaterThan(
		1.25 * spot(at(0)!.main!).span,
	);
	for (const age of [0, 16, 45, 85]) {
		const { main, vessel } = at(age)!;
		expect(vessel!.half / main!.half).toBeCloseTo(0.2);
		expect(depths(age + 5)).toBeGreaterThan(depths(age));
	}
	const crossing = at(24 * Math.log(2))!;
	for (const axis of [0, 1, 2] as const)
		expect(crossing.vessel!.at[axis]).toBeCloseTo(crossing.main!.at[axis], 6);
	expect(depths(30)).toBeGreaterThan(0);
});

test("a jump carries the fleet past the viewer, hides it in the tunnel and brings the next one from afar", () => {
	const aspect = 1;
	// Someone is in space in this voyage's first system and in its second.
	const voyage = createVoyage(2, false);
	const advance = () => {
		const frame = { ...voyage.step(0.1, false) };
		const { plan, spot } = visit(2, frame.system.index, aspect);
		expect(plan.system).toEqual(frame.system);
		const main = passage(plan, frame)?.main;
		return { frame, plan, spot, now: main ? spot(main) : null };
	};
	const coast = advance().now!;
	// The shortest tunnel, so the steps below reach the arrival.
	voyage.depart(jump.tunnel);
	advance();
	let last = coast;
	let passed = false;
	for (let moment = advance(); moment.frame.tunnel === 0; moment = advance()) {
		if (moment.frame.jumps) break;
		// It grows and moves outwards until it is out of the area, and does not come back.
		if (!moment.now) passed = true;
		else {
			expect(passed).toBe(false);
			expect(moment.now.span).toBeGreaterThan(last.span);
			expect(Math.abs(moment.now.x)).toBeGreaterThan(Math.abs(last.x));
			last = moment.now;
		}
	}
	expect(passed).toBe(true);
	expect(last.span).toBeGreaterThan(coast.span * 1.2);
	let hidden = 0;
	let arriving = 0;
	let size = 0;
	for (let i = 0; i < 52; i++) {
		const { frame, now } = advance();
		if (frame.tunnel || !frame.arrival) {
			expect(now).toBeNull();
			hidden++;
		} else if (frame.arrival < 1 && now) {
			expect(frame.system.index).toBe(1);
			// It comes from far ahead: a speck first, then larger and farther to its side.
			if (!arriving) expect(now.span).toBeLessThan(0.02);
			expect(now.span).toBeGreaterThan(size);
			size = now.span;
			arriving++;
		}
	}
	expect(hidden).toBeGreaterThan(20);
	expect(arriving).toBeGreaterThan(8);
	const settled = advance();
	expect(settled.frame.arrival).toBe(1);
	expect(settled.now!.span / size).toBeCloseTo(1, 1);
});

test("a craft is drawn whole while it is there: nothing about its pose is out of order", () => {
	for (const seed of [0, 1, 2, 3, 4])
		for (let index = 0; index < 20; index++)
			for (const age of [0, 30, 70]) {
				const { at, spot } = visit(seed, index);
				const now = at(age);
				for (const pose of [now?.main, now?.vessel]) {
					if (!pose) continue;
					expect(pose.at.every(Number.isFinite)).toBe(true);
					expect(pose.facing.every(Number.isFinite)).toBe(true);
					expect(Number.isFinite(pose.pitch + pose.yaw + pose.roll)).toBe(true);
					expect(pose.behind).toBeNull();
					// In front of the viewer, with room for its own length.
					expect(spot(pose).depth).toBeGreaterThan(pose.half);
				}
			}
});

test("a craft shows its other sides as it passes: it keeps the way it was turned at first", () => {
	const { plan, at } = visit(0, 0);
	expect(plan.landmark).toBe("Station");
	const first = at(0)!.main!;
	const later = at(35)!.main!;
	expect(later.facing).toEqual(first.facing);
	expect(later.at[2]).toBeLessThan(first.at[2]);
	expect(later.at[0]).toBeCloseTo(first.at[0]);
	expect(later.at[1]).toBeCloseTo(first.at[1]);
});

test("reduced motion holds the same models in the same pose even after a departure request", () => {
	const voyage = createVoyage(0);
	const { plan } = visit(0, 0, 1.4);
	const still = () => passage(plan, voyage.step(1, true));
	const first = still();
	expect(first?.vessel).toBeTruthy();
	voyage.depart();
	for (let i = 0; i < 100; i++) expect(still()).toEqual(first);
});

test("the first system has no swarm, as its star is out of sight: a station passes with its ship", () => {
	for (const seed of [4, 9, 29, 64, 94])
		for (const aspect of [0.6, 1.5, 2.4]) {
			const { system, layout, plan, at } = visit(seed, 0, aspect);
			expect(system.swarm).toBe(false);
			expect(layout.sun.inFrame).toBe(false);
			expect(plan.landmark).toBe("Station");
			expect(plan.ship).not.toBeNull();
			expect(at(0)!.main).not.toBeNull();
		}
});

test("a swarm lies round its star, however near or far it is, and stays the same size until departure", () => {
	let swarms = 0;
	for (const seed of [3, 9, 42])
		for (let index = 1; index < 40; index++)
			for (const aspect of [0.55, 1.5, 2.4]) {
				const { system, layout, plan, camera, at, spot } = visit(
					seed,
					index,
					aspect,
				);
				expect(plan.landmark === "Swarm").toBe(system.swarm);
				if (!system.swarm) continue;
				swarms++;
				const size = swarmSun(aspect) / SWARM_STAR;
				expect(size).toBeCloseTo(Math.min(0.26, 0.22 * aspect));
				for (const change of [
					{ age: 5 },
					{ age: 85 },
					{ age: 5, leaving: 0.3 },
					{ age: 5, arrival: 0.94 },
					{ age: 5, arrival: 0.3 },
				] as Partial<SpaceFrame>[]) {
					const moment = { ...coasting, system, ...change };
					const now = at(moment.age, change)!;
					expect(now.vessel).toBeNull();
					const { x, y, span } = spot(now.main!);
					const star = shown(camera, layout.sun, eye(layout, moment))!;
					expect(x).toBeCloseTo(star.x);
					expect(y).toBeCloseTo(star.y);
					// The star lies inside it, clear of the nearest collectors.
					expect(span * SWARM_STAR).toBeCloseTo(star.r, 3);
					if (!change.leaving && !change.arrival)
						expect(Math.abs(span / size - 1)).toBeLessThan(0.02);
				}
			}
	expect(swarms).toBeGreaterThan(10);
});

test("a swarm reached by a jump rests with reduced motion", () => {
	const voyage = createVoyage(3);
	voyage.depart(jump.longest);
	for (let tick = 0; tick < 90; tick++) voyage.step(0.2, false);
	const arrived = { ...voyage.step(0, false) };
	expect(arrived.jumps).toBe(1);
	expect(arrived.arrival).toBe(1);
	const { plan, spot } = visit(3, 1);
	expect(plan.landmark).toBe("Swarm");
	expect(plan.system).toEqual(arrived.system);
	const still = passage(plan, voyage.step(0, true))!;
	expect(spot(still.main!).span).toBeCloseTo(0.26, 2);
	expect(passage(plan, voyage.step(30, true))).toEqual(still);
});

test("station, cruiser and colony approach faster and pass out of view without returning", () => {
	for (const seed of [0, 1, 2]) {
		const { at, plan, camera, spot } = visit(seed, 0);
		const start = spot(at(0)!.main!);
		let previous = start;
		let step = 0;
		for (const age of [10, 20, 30, 40]) {
			const now = spot(at(age)!.main!);
			const movement = (now.x - previous.x) * plan.side;
			expect(movement).toBeGreaterThan(step);
			expect(now.span).toBeGreaterThan(previous.span);
			// Straight away from the point ahead, as fast as it grows.
			expect(now.x / start.x).toBeCloseTo(now.span / start.span);
			expect(now.y).toBeCloseTo((start.y * now.span) / start.span);
			previous = now;
			step = movement;
		}
		expect(spot(at(20)!.main!).span / start.span).toBeCloseTo(1.3, 0);
		expect(Math.abs(spot(at(40)!.main!).x)).toBeGreaterThan(
			camera.aspect * 0.8,
		);
		for (const age of [75, 90, 120, 600]) expect(at(age)).toBeNull();
	}
});

test("successive encounters with the same object have different bearings, heights and distances", () => {
	for (const seed of [0, 1, 2, 3, 4]) {
		const xs = new Set<number>();
		const ys = new Set<number>();
		const sizes = new Set<number>();
		let visits = 0;
		for (let index = 0; index < 100; index += 5) {
			const { plan, at, spot } = visit(seed, index);
			if (!plan.landmark || plan.distance > 40) continue;
			visits++;
			const now = at(5)!;
			expect(now).toEqual<unknown>(at(5));
			const { x, y, span } = spot(now.main!);
			xs.add(Math.abs(x));
			ys.add(y);
			sizes.add(span);
		}
		expect(visits).toBeGreaterThan(7);
		expect(xs.size).toBe(visits);
		expect(ys.size).toBe(visits);
		// The swarm keeps its close-up size round its star.
		if (seed !== 4) expect(sizes.size).toBe(visits);
	}
});

test("no swarm gathers round a neutron star, though it still gathers round a star", () => {
	let hostile = 0;
	let swarms = 0;
	for (const seed of [3, 9, 42, 77]) {
		for (let index = 0; index < 200; index++) {
			const { system, plan } = visit(seed, index);
			if (!plan.landmark) continue;
			if (system.sun.kind === "neutron-star") {
				hostile++;
				expect(plan.landmark).not.toBe("Swarm");
				// It gets a passing facility with its ship instead.
				expect(plan.ship).not.toBeNull();
			}
			if (plan.landmark === "Swarm") {
				swarms++;
				expect(system.sun.kind).not.toBe("neutron-star");
			}
		}
	}
	expect(hostile).toBeGreaterThan(0);
	expect(swarms).toBeGreaterThan(0);
});

test("nothing is in space in a showpiece system: no facility, no ship, no traffic", () => {
	let showpieces = 0;
	for (const seed of [3, 9, 42, 77])
		for (let index = 1; index < 200; index++) {
			if (!createSystem(seed, index).showpiece) continue;
			showpieces++;
			const { plan, at } = visit(seed, index);
			expect(plan.landmark).toBeNull();
			expect(plan.ship).toBeNull();
			expect(plan.others).toEqual([]);
			expect(at(5)).toBeNull();
		}
	expect(showpieces).toBeGreaterThan(0);
});

test("a distant ship stays small, moves less and can still be in sight at departure", () => {
	const track = (seed: number) => {
		const { plan, at, spot } = visit(seed, 0);
		expect(plan.landmark).toBe("Cruiser");
		return (age: number) => {
			const now = at(age);
			return (
				now && {
					main: spot(now.main!),
					vessel: now.vessel && spot(now.vessel),
				}
			);
		};
	};
	const near = track(6);
	const far = track(16);
	expect(far(0)!.main.span).toBeLessThan(near(0)!.main.span / 20);
	expect(far(0)!.vessel!.span).toBeLessThan(near(0)!.vessel!.span / 20);
	const displacement = (at: ReturnType<typeof track>) =>
		Math.abs(at(20)!.main.x - at(0)!.main.x);
	expect(displacement(far)).toBeGreaterThan(0);
	expect(displacement(far)).toBeLessThan(displacement(near) / 10);
	expect(near(85)).toBeNull();
	expect(far(85)!.main.span).toBeGreaterThan(far(0)!.main.span);
});

test("tunnel duration does not advance the gate crossing", () => {
	const { plan, at } = visit(2, 1);
	expect(plan.landmark).toBe("Gate");
	for (const through of [jump.tunnel, jump.longest]) {
		const age = through + jump.arrive + 24 * Math.log(2);
		const { main, vessel } = at(age, { jumps: 1, through })!;
		for (const axis of [0, 1, 2] as const)
			expect(vessel!.at[axis]).toBeCloseTo(main!.at[axis], 6);
	}
});

test("each system builds its own facility and ship: the numbers they are built from differ", () => {
	const designs = new Set<number>();
	const ships = new Set<number>();
	for (let index = 0; index < 40; index++) {
		const { plan } = visit(7, index);
		expect(Number.isInteger(plan.design)).toBe(true);
		designs.add(plan.design);
		ships.add(plan.shipDesign);
	}
	expect(designs.size).toBe(40);
	expect(ships.size).toBe(40);
});
