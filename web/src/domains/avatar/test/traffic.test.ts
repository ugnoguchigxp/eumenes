import { expect, test } from "vitest";
import { createSystem, standsClear } from "../space/systems";
import {
	passage,
	photosphereRadius,
	systemForView,
	traffic,
} from "../space/traffic";
import { createVoyage, jump, passing } from "../space/voyage";

test("the voyage and system numbers pick a repeatable fleet and pose, clear of the figure", () => {
	const frame = createVoyage().step(0, false);
	for (const seed of [0, 1, 17, 99999]) {
		const landmarks = new Set<string>();
		const ships = new Set<string>();
		for (let index = 0; index < 25; index++) {
			const system = createSystem(seed, index);
			const plan = traffic(seed, system);
			expect(plan).toEqual(traffic(seed, createSystem(seed, index)));
			expect(plan.phase).not.toEqual(
				traffic(seed + 5, createSystem(seed + 5, index)).phase,
			);
			if (!plan.landmark) {
				// Nobody is in space here: nothing passes, and nothing else is about.
				expect(["none", "grounded"]).toContain(system.life);
				expect(plan.ship).toBeNull();
				expect(plan.others).toEqual([]);
				expect(
					passage(plan, { ...frame, system, jumps: index }, 1.5),
				).toBeNull();
				continue;
			}
			landmarks.add(plan.landmark);
			expect(plan.ship === null).toBe(plan.landmark === "Swarm");
			if (plan.ship) ships.add(plan.ship);
			const largest = system.worlds.reduce((a, b) =>
				a.radius > b.radius ? a : b,
			);
			expect(plan.side * largest.x).toBeLessThanOrEqual(0);
			for (const aspect of [0.55, 1.43, 2.4]) {
				for (const age of [0, 15, 20, 35, 50, 90]) {
					const pose = passage(
						plan,
						{
							...frame,
							system: systemForView(plan, aspect),
							age,
							jumps: index,
						},
						aspect,
					);
					const fliesBy = plan.landmark !== "Gate" && plan.landmark !== "Swarm";
					if (!pose) {
						expect(fliesBy && age > 35).toBe(true);
						continue;
					}
					for (const model of [pose.main, pose.vessel]) {
						if (!model) continue;
						expect(model.x * plan.side - model.span).toBeGreaterThan(
							0.4 * aspect,
						);
						if (!fliesBy || age <= 15) {
							expect(model.x * plan.side + model.span).toBeLessThan(aspect);
							expect(Math.abs(model.y) + model.span).toBeLessThan(1);
						}
					}
				}
			}
		}
		expect(landmarks.size).toBe(5);
		expect(ships.size).toBe(4);
	}
});

test("the small ship passes through the centre of the gate from front to back", () => {
	// This voyage passes a nearby gate.
	const frame = createVoyage(43).step(0, false);
	const plan = traffic(43, frame.system);
	expect(plan.landmark).toBe("Gate");
	const at = (age: number) => passage(plan, { ...frame, age }, 1.5)!;
	expect(at(0).vessel!.z).toBeGreaterThan(0);
	expect(at(0).main.span).toBeCloseTo(0.18);
	expect(at(85).main.span).toBeGreaterThan(1.3 * at(0).main.span);
	for (const age of [0, 16, 45, 85]) {
		const { main, vessel } = at(age);
		expect(vessel!.span / main.span).toBeCloseTo(0.18);
	}
	const crossing = at(24 * Math.log(2));
	expect(crossing.vessel!.x).toBeCloseTo(crossing.main.x);
	expect(crossing.vessel!.y).toBeCloseTo(crossing.main.y);
	expect(crossing.vessel!.z).toBeCloseTo(0);
	expect(at(30).vessel!.z).toBeLessThan(0);
});

test("a jump carries the fleet out, hides it in the tunnel and reveals the next one", () => {
	const voyage = createVoyage(1);
	const advance = () => {
		const frame = voyage.step(0.2, false);
		return passage(traffic(1, frame.system), frame, 1);
	};
	const coast = advance()!;
	// The shortest tunnel, so the steps below reach the arrival.
	voyage.depart(jump.tunnel);
	advance();
	for (let i = 0; i < 3; i++) advance();
	const leaving = advance()!;
	expect(Math.abs(leaving.main.x)).toBeGreaterThan(Math.abs(coast.main.x));
	expect(leaving.opacity).toBeLessThan(coast.opacity);
	expect(leaving.opacity).toBeGreaterThan(0);
	let hidden = 0;
	let arriving = 0;
	for (let i = 0; i < 32; i++) {
		const frame = voyage.step(0.2, false);
		const plan = traffic(1, frame.system);
		const pose = passage(plan, frame, 1);
		if (frame.tunnel || !frame.arrival) {
			expect(pose).toBeNull();
			hidden++;
		} else if (frame.arrival < 1) {
			expect(frame.system.index).toBe(1);
			expect(pose!.opacity).toBeGreaterThan(0);
			expect(pose!.opacity).toBeLessThan(coast.opacity);
			const settled = passage(plan, { ...frame, arrival: 1 }, 1)!;
			expect(pose!.main.span).toBeLessThan(settled.main.span);
			expect(pose!.main.span).toBeCloseTo(settled.main.span * frame.arrival, 8);
			arriving++;
		}
	}
	expect(hidden).toBeGreaterThan(0);
	expect(arriving).toBeGreaterThan(0);
	expect(advance()!.opacity).toBe(coast.opacity);
});

test("reduced motion holds the same models in the same pose even after a departure request", () => {
	const voyage = createVoyage(0);
	const still = () => {
		const frame = voyage.step(1, true);
		return passage(traffic(0, frame.system), frame, 1.4);
	};
	const first = still();
	expect(first?.vessel).toBeTruthy();
	voyage.depart();
	for (let i = 0; i < 100; i++) expect(still()).toEqual(first);
});

test("a voyage that opens in the swarm shows a single distant star", () => {
	for (const seed of [4, 9, 29, 64, 94]) {
		const frame = createVoyage(seed).step(0, false);
		const plan = traffic(seed, frame.system);
		expect(plan.landmark).toBe("Swarm");
		const { sun, worlds } = plan.system;
		expect(standsClear(sun, worlds)).toBe(true);
		expect(sun.size).toBe(frame.system.sun.size);
		expect(sun.colour).toEqual(frame.system.sun.colour);
		for (const aspect of [0.6, 1.5, 2.4]) {
			for (const [arrival, leaving] of [
				[1, 0],
				[1, 0.3],
				[0.94, 0],
			] as const) {
				const moment = { ...frame, system: plan.system, arrival, leaving };
				const pose = passage(plan, moment, aspect)!;
				expect(pose.vessel).toBeNull();
				expect(pose.main.x).toBeCloseTo(sun.x * aspect * passing(moment));
				expect(pose.main.y).toBeCloseTo(sun.y * passing(moment));
				expect(pose.main.span * photosphereRadius).toBeCloseTo(
					sun.size * Math.min(2, passing(moment)),
				);
				if (!leaving) expect(pose.main.span).toBeLessThan(0.103);
			}
			expect(
				passage(plan, { ...frame, system: plan.system, arrival: 0.3 }, aspect),
			).toBeNull();
		}
	}
});

test("station, cruiser and colony approach faster and pass out of view without returning", () => {
	for (const seed of [0, 1, 2]) {
		const frame = createVoyage(seed).step(0, false);
		const plan = traffic(seed, frame.system);
		const at = (age: number) => passage(plan, { ...frame, age }, 1.5);
		const start = at(0)!.main;
		let previous = start;
		let step = 0;
		for (const age of [10, 20, 30, 40]) {
			const now = at(age)!.main;
			const movement = (now.x - previous.x) * plan.side;
			expect(movement).toBeGreaterThan(step);
			expect(now.span).toBeGreaterThan(previous.span);
			expect(now.x / start.x).toBeCloseTo(now.span / start.span);
			expect(now.y).toBeCloseTo((start.y * now.span) / start.span);
			previous = now;
			step = movement;
		}
		expect(at(20)!.main.span / start.span).toBeCloseTo(1.3, 1);
		expect(Math.abs(at(40)!.main.x)).toBeGreaterThan(1.5);
		for (const age of [60, 75, 90, 120]) expect(at(age)).toBeNull();
	}
});

test("a warp exit near a swarm keeps its one sun close until departure, even at rest", () => {
	const voyage = createVoyage(3);
	voyage.depart(jump.longest);
	for (let tick = 0; tick < 90; tick++) voyage.step(0.2, false);
	const arrived = voyage.step(0, false);
	expect(arrived.jumps).toBe(1);
	expect(arrived.arrival).toBe(1);
	const plan = traffic(3, arrived.system);
	expect(plan.landmark).toBe("Swarm");
	for (const aspect of [1.5, 0.55, 2.4]) {
		const system = systemForView(plan, aspect);
		expect(standsClear(system.sun, system.worlds)).toBe(true);
		const size = Math.min(0.26, 0.22 * aspect);
		expect(system.sun.size).toBeCloseTo(size * photosphereRadius);
		for (const age of [5, 20, 45, 85]) {
			const pose = passage(plan, { ...arrived, system, age }, aspect)!;
			expect(pose.main.span).toBeCloseTo(size);
			expect(pose.main.x).toBeCloseTo(system.sun.x * aspect);
			expect(pose.main.y).toBeCloseTo(system.sun.y);
			expect(pose.vessel).toBeNull();
		}
	}
	arrived.system = systemForView(plan, 1.5);
	const still = passage(plan, voyage.step(0, true), 1.5)!;
	expect(still.main.span).toBeCloseTo(0.26);
	expect(passage(plan, voyage.step(30, true), 1.5)).toEqual(still);
	voyage.depart();
	voyage.step(0, false);
	expect(passage(plan, voyage.step(0.2, false), 1.5)!.opacity).toBeLessThan(
		still.opacity,
	);
	const ordinary = createSystem(3, 2);
	expect(systemForView(traffic(3, ordinary), 1.5)).toBe(ordinary);
});

test("successive encounters with the same object have different bearings, heights and distances", () => {
	for (const seed of [0, 1, 2, 3, 4]) {
		const frame = createVoyage(seed).step(0, false);
		const xs = new Set<number>();
		const ys = new Set<number>();
		const sizes = new Set<number>();
		let visits = 0;
		for (let index = 0; index < 100; index += 5) {
			const plan = traffic(seed, createSystem(seed, index));
			if (!plan.landmark) continue;
			visits++;
			const view = systemForView(plan, 1.5);
			const moment = { ...frame, system: view, jumps: index, age: 5 };
			const pose = passage(plan, moment, 1.5)!;
			expect(pose).toEqual(passage(plan, moment, 1.5));
			xs.add(Math.abs(pose.main.x));
			ys.add(pose.main.y);
			sizes.add(pose.main.span);
		}
		expect(visits).toBeGreaterThan(7);
		expect(xs.size).toBe(visits);
		expect(ys.size).toBe(visits);
		// After a warp exit the swarm keeps its close-up size, co-centred with the sun.
		if (seed !== 4) expect(sizes.size).toBe(visits);
	}
});

test("no swarm gathers round a neutron star, though it still gathers round a star", () => {
	let hostile = 0;
	let swarms = 0;
	for (const seed of [3, 9, 42, 77]) {
		for (let index = 0; index < 200; index++) {
			const system = createSystem(seed, index);
			const plan = traffic(seed, system);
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
			const system = createSystem(seed, index);
			if (!system.showpiece) continue;
			showpieces++;
			const plan = traffic(seed, system);
			expect(plan.landmark).toBeNull();
			expect(plan.ship).toBeNull();
			expect(plan.others).toEqual([]);
		}
	expect(showpieces).toBeGreaterThan(0);
});

test("a distant ship stays small, moves less and can still be in sight at departure", () => {
	const track = (seed: number) => {
		const frame = createVoyage(seed).step(0, false);
		const plan = traffic(seed, frame.system);
		expect(plan.landmark).toBe("Cruiser");
		return (age: number) => passage(plan, { ...frame, age }, 1.5);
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
	const frame = createVoyage(2).step(0, false);
	const plan = traffic(2, createSystem(2, 1));
	expect(plan.landmark).toBe("Gate");
	for (const through of [jump.tunnel, jump.longest]) {
		const age = through + jump.arrive + 24 * Math.log(2);
		const pose = passage(
			plan,
			{ ...frame, jumps: 1, system: plan.system, through, age },
			1.5,
		)!;
		expect(pose.vessel!.x).toBeCloseTo(pose.main.x);
		expect(pose.vessel!.y).toBeCloseTo(pose.main.y);
	}
});

test("each system builds its own facility and ship: the numbers they are built from differ", () => {
	const designs = new Set<number>();
	const ships = new Set<number>();
	for (let index = 0; index < 40; index++) {
		const plan = traffic(7, createSystem(7, index));
		expect(Number.isInteger(plan.design)).toBe(true);
		designs.add(plan.design);
		ships.add(plan.shipDesign);
	}
	expect(designs.size).toBe(40);
	expect(ships.size).toBe(40);
});
