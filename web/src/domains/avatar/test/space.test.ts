import { expect, test } from "vitest";
import { WORLD_COUNT, createSystem, worldKinds } from "../space/systems";
import {
	STAR_DEPTH,
	coast,
	createVoyage,
	jump,
	place,
	type SpaceFrame,
} from "../space/voyage";

const tick = 1 / 60;
/** Steps the voyage until `done`, and returns the seconds that took. */
function until(
	voyage: ReturnType<typeof createVoyage>,
	done: (frame: SpaceFrame) => boolean,
	limit = 200,
) {
	let seconds = 0;
	while (!done(voyage.step(tick, false))) {
		seconds += tick;
		if (seconds > limit) throw new Error("The voyage never got there");
	}
	return seconds;
}

test("a star system is the same for the same voyage and number, and differs from the next", () => {
	expect(createSystem(4, 2)).toEqual(createSystem(4, 2));
	expect(createSystem(4, 2)).not.toEqual(createSystem(4, 3));
	expect(createSystem(4, 2)).not.toEqual(createSystem(5, 2));
});

test("every system has one to three worlds in calm colours, the largest beside the figure or as a horizon below", () => {
	const kinds = new Set<string>();
	let horizons = 0;
	let ringed = 0;
	for (let index = 0; index < 300; index++) {
		const system = createSystem(9, index);
		expect(system.index).toBe(index);
		expect(system.worlds.length).toBeGreaterThanOrEqual(1);
		expect(system.worlds.length).toBeLessThanOrEqual(WORLD_COUNT);
		const largest = system.worlds.reduce((a, b) =>
			b.radius > a.radius ? b : a,
		);
		kinds.add(largest.kind);
		if (largest.y < -1) {
			horizons++;
			// Only its upper edge shows, in the lower half of the area.
			expect(largest.y + largest.radius).toBeLessThan(-0.1);
			expect(largest.y + largest.radius).toBeGreaterThan(-0.5);
		} else {
			// Its centre is to one side, clear of the middle where the figure stands.
			expect(Math.abs(largest.x)).toBeGreaterThanOrEqual(0.5);
		}
		for (const world of system.worlds) {
			expect(worldKinds).toContain(world.kind);
			if (world.ring) {
				ringed++;
				expect(world.ring.inner).toBeGreaterThan(1.2);
				expect(world.ring.outer).toBeGreaterThan(world.ring.inner + 0.4);
			}
			// Pure colour mixed with grey: no channel is fully on or off.
			for (const colour of [...world.paint, world.air])
				for (const channel of colour) {
					expect(channel).toBeGreaterThanOrEqual(0.2);
					expect(channel).toBeLessThanOrEqual(0.8);
				}
		}
		for (const channel of [...system.sun.colour, ...system.haze.near])
			expect(channel).toBeLessThanOrEqual(0.8);
	}
	expect([...kinds].sort()).toEqual([...worldKinds].sort());
	// Both kinds of view come up often, and rings are neither rare nor everywhere.
	expect(horizons).toBeGreaterThan(60);
	expect(horizons).toBeLessThan(160);
	expect(ringed).toBeGreaterThan(60);
});

test("a voyage coasts, then jumps: the stars stretch, a tunnel hides the sky, and the next system rises from ahead", () => {
	const voyage = createVoyage(3);
	const start = voyage.step(0, false);
	expect(start).toMatchObject({
		warp: 0,
		tunnel: 0,
		arrival: 1,
		leaving: 0,
		streak: 0,
		jumps: 0,
		moving: true,
	});
	const first = start.system;
	// The first jump comes by itself, soon enough for a new viewer to see one.
	const waited = until(voyage, (frame) => frame.warp > 0);
	expect(waited).toBeGreaterThanOrEqual(coast.first[0] - 0.1);
	expect(waited).toBeLessThanOrEqual(coast.first[1] + 0.1);

	// The stars stretch more and more while the worlds slide past and fade.
	let warp = 0;
	let leaving = 0;
	const charged = until(voyage, (frame) => {
		if (frame.jumps === 0) {
			expect(frame.system).toBe(first);
			expect(frame.warp).toBeGreaterThanOrEqual(warp);
			expect(frame.leaving).toBeGreaterThanOrEqual(leaving);
			expect(frame.tunnel).toBe(0);
			warp = frame.warp;
			leaving = frame.leaving;
		}
		return frame.jumps === 1;
	});
	expect(charged).toBeCloseTo(jump.charge, 1);
	expect(warp).toBeGreaterThan(0.9);
	expect(leaving).toBeGreaterThan(0.95);

	// The next system takes its place unseen: nothing of it shows inside the tunnel.
	const inside = voyage.step(0, false);
	expect(inside.system).toEqual(createSystem(3, 1));
	expect(inside.system).not.toEqual(first);
	expect(inside.age).toBeLessThan(0.1);
	let deepest = 0;
	const through = until(voyage, (frame) => {
		if (frame.arrival === 0) {
			expect(frame.warp).toBe(1);
			deepest = Math.max(deepest, frame.tunnel);
		}
		return frame.arrival > 0;
	});
	expect(through).toBeCloseTo(jump.tunnel, 1);
	expect(deepest).toBe(1);

	// Arriving, the stars shorten to points again and the worlds grow into their places.
	let arrival = 0;
	const arrived = until(voyage, (frame) => {
		expect(frame.tunnel).toBe(0);
		expect(frame.arrival).toBeGreaterThanOrEqual(arrival);
		arrival = frame.arrival;
		return frame.warp === 0;
	});
	expect(arrived).toBeCloseTo(jump.arrive, 1);
	const rest = voyage.step(tick, false);
	expect(rest).toMatchObject({ warp: 0, tunnel: 0, arrival: 1, leaving: 0 });
	expect(rest.jumps).toBe(1);

	// Then a long coast before the next jump.
	const coasted = until(voyage, (frame) => frame.warp > 0);
	expect(coasted).toBeGreaterThanOrEqual(coast.later[0] - 0.1);
	expect(coasted).toBeLessThanOrEqual(coast.later[1] + 0.1);
});

test("the stars drift slowly while coasting and rush by during a jump", () => {
	const voyage = createVoyage(3);
	const before = voyage.step(0, false).travel;
	const coasting = voyage.step(tick, false).travel - before;
	expect(coasting).toBeGreaterThan(0);
	expect(coasting).toBeLessThan(1);
	voyage.depart();
	until(voyage, (frame) => frame.tunnel === 1);
	const here = voyage.step(0, false).travel;
	const there = voyage.step(tick, false).travel;
	const rushed = (there - here + STAR_DEPTH) % STAR_DEPTH;
	expect(rushed).toBeGreaterThan(coasting * 100);
	expect(voyage.step(0, false).streak).toBeGreaterThan(100);
	// The stars come round again: the distance stays inside the box.
	for (let i = 0; i < 600; i++) {
		const { travel } = voyage.step(tick, false);
		expect(travel).toBeGreaterThanOrEqual(0);
		expect(travel).toBeLessThan(STAR_DEPTH);
	}
});

test("a jump can be asked for at once, but only while coasting", () => {
	const voyage = createVoyage(3);
	voyage.step(tick, false);
	voyage.depart();
	// The next step sets off, and the one after shows it.
	voyage.step(tick, false);
	expect(voyage.step(tick, false).warp).toBeGreaterThan(0);
	// Asking again during the jump does not start another when it is over.
	voyage.depart();
	until(voyage, (frame) => frame.jumps === 1 && frame.warp === 0);
	for (let i = 0; i < 300; i++) {
		const frame = voyage.step(tick, false);
		expect(frame.jumps).toBe(1);
		expect(frame.warp).toBe(0);
	}
});

test("with reduced motion nothing moves and no jump is made; one under way is not shown half done", () => {
	const voyage = createVoyage(3);
	const still = { ...voyage.step(0, true) };
	expect(still.moving).toBe(false);
	for (let i = 0; i < 100; i++) voyage.step(10, true);
	expect(voyage.step(0, true)).toEqual(still);

	voyage.depart();
	until(voyage, (frame) => frame.tunnel === 1);
	const settled = voyage.step(tick, true);
	expect(settled).toMatchObject({
		warp: 0,
		tunnel: 0,
		arrival: 1,
		leaving: 0,
		streak: 0,
		jumps: 1,
		moving: false,
	});
	// Motion comes back to a coast, not to the middle of that jump.
	expect(voyage.step(tick, false)).toMatchObject({ warp: 0, arrival: 1 });
});

test("a long gap or a broken clock does not leap through a jump", () => {
	const voyage = createVoyage(3);
	voyage.depart();
	voyage.step(tick, false);
	const frame = voyage.step(3600, false);
	expect(frame.jumps).toBe(0);
	expect(frame.warp).toBeLessThan(0.1);
	for (const seconds of [Number.NaN, Number.POSITIVE_INFINITY, -5]) {
		const clock = voyage.step(0, false).clock;
		expect(voyage.step(seconds, false).clock - clock).toBeLessThanOrEqual(0.25);
		expect(Number.isFinite(voyage.step(0, false).travel)).toBe(true);
	}
});

test("a world grows out of the middle on arrival, swells past and fades on leaving, and is smaller in a narrow area", () => {
	const voyage = createVoyage(3);
	const frame = { ...voyage.step(0, false) };
	const world = {
		...frame.system.worlds[0]!,
		x: 0.6,
		y: 0.2,
		radius: 0.5,
	};
	expect(place(world, frame, 2)).toEqual([1.2, 0.2, 0.5, 1]);
	// Coasting, it slides a little and stays whole.
	const later = place(world, { ...frame, age: 60 }, 2);
	expect(Math.abs(later[0]! - 1.2)).toBeGreaterThan(0.01);
	expect(Math.abs(later[0]! - 1.2)).toBeLessThan(0.2);
	expect(later[3]).toBe(1);

	expect(place(world, { ...frame, arrival: 0 }, 2)).toEqual([0, 0, 0, 0]);
	const coming = place(world, { ...frame, arrival: 0.5 }, 2);
	expect(coming).toEqual([0.6, 0.1, 0.25, 1]);

	const going = place(world, { ...frame, leaving: 0.6 }, 2);
	expect(going[0]).toBeGreaterThan(1.2);
	expect(going[2]).toBeGreaterThan(0.5);
	expect(going[3]).toBeLessThan(1);
	expect(place(world, { ...frame, leaving: 1 }, 2)[3]).toBe(0);

	// A narrow area: smaller worlds, and a horizon keeps its edge where it was.
	expect(place(world, frame, 0.5)[2]).toBeCloseTo(0.3);
	const horizon = { ...world, x: 0, y: -2, radius: 1.7 };
	const wide = place(horizon, frame, 2);
	const narrow = place(horizon, frame, 0.5);
	expect(narrow[2]).toBeLessThan(wide[2]!);
	expect(narrow[1]! + narrow[2]!).toBeCloseTo(wide[1]! + wide[2]!);
});
