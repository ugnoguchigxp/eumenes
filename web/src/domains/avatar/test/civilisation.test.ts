import { expect, test } from "vitest";
import { createSystem, lifeStages } from "../space/systems";
import { othersInView, passage, traffic } from "../space/traffic";
import { createVoyage } from "../space/voyage";

const systems = (seed: number, count: number) =>
	Array.from({ length: count }, (_, index) => createSystem(seed, index));

test("some systems are empty, some have a people on the ground only, others are busy in space", () => {
	const seen = new Map<string, number>();
	for (const seed of [0, 3, 17, 404]) {
		for (const system of systems(seed, 60)) {
			seen.set(system.life, (seen.get(system.life) ?? 0) + 1);
			const towns = system.worlds.filter((world) => world.towns);
			// Nobody lives on the cloud worlds.
			for (const world of towns)
				expect(["gas", "haze"]).not.toContain(world.kind);
			if (system.life === "none") expect(towns).toEqual([]);
			if (system.life === "grounded") {
				expect(towns.length).toBe(1);
				expect(["terran", "desert"]).toContain(towns[0]!.kind);
			}
			if (system.life === "spacefaring" || system.life === "thriving")
				for (const world of system.worlds)
					if (world.kind === "terran") expect(world.towns).not.toBeNull();
			for (const world of towns) {
				expect(world.towns!.amount).toBeGreaterThan(0);
				expect(Math.max(...world.towns!.light)).toBeLessThanOrEqual(0.8);
			}
		}
		// The voyage opens among people in space.
		expect(["spacefaring", "thriving"]).toContain(createSystem(seed, 0).life);
	}
	// Fewer are grounded than are drawn so: a people on the ground needs a world to live on.
	for (const stage of lifeStages) expect(seen.get(stage)).toBeGreaterThan(12);
});

// That the worlds, star and clouds are the same as before life was added was checked once against
// the earlier code (200 systems, 2026-12-19). This keeps the stage repeatable and apart from them.
test("who lives in a system is the same each time, and apart from its worlds, star and clouds", () => {
	for (const system of systems(8, 30)) {
		const again = createSystem(8, system.index);
		expect(again).toEqual(system);
		// The towns come from a sequence of their own: without them the system is as it was.
		const bare = (s: typeof system) => ({
			...s,
			life: null,
			worlds: s.worlds.map((world) => ({ ...world, towns: null })),
		});
		expect(bare(again)).toEqual(bare(system));
	}
});

test("a people that has spread through its system has more about than one just in space", () => {
	const counts = { spacefaring: [] as number[], thriving: [] as number[] };
	const kinds = new Set<string>();
	for (const seed of [1, 2, 5]) {
		for (const system of systems(seed, 60)) {
			const plan = traffic(seed, system);
			if (system.life !== "spacefaring" && system.life !== "thriving") continue;
			expect(plan.landmark).not.toBeNull();
			counts[system.life].push(plan.others.length);
			for (const other of plan.others)
				kinds.add(`${other.motion}:${other.kind}`);
			const lanes = plan.others.filter((other) => other.motion === "lane");
			expect(lanes.length).toBeGreaterThanOrEqual(
				system.life === "thriving" ? 4 : 2,
			);
		}
	}
	const mean = (list: number[]) =>
		list.reduce((a, b) => a + b, 0) / list.length;
	expect(mean(counts.thriving)).toBeGreaterThan(mean(counts.spacefaring) + 2);
	// Facilities far off of every kind, stations and colonies in orbit, every kind of ship.
	for (const kind of [
		"distant:Station",
		"distant:Colony",
		"distant:Cruiser",
		"distant:Gate",
		"orbit:Station",
		"orbit:Colony",
		"lane:Shuttle",
		"lane:Freighter",
		"lane:Courier",
		"lane:Tug",
	])
		expect(kinds).toContain(kind);
});

test("the rest of the activity keeps out of the figure's way, and is the same for the same moment", () => {
	const frame = createVoyage().step(0, false);
	let shown = 0;
	let together = 0;
	for (const seed of [0, 1, 17]) {
		for (const system of systems(seed, 30)) {
			const plan = traffic(seed, system);
			for (const aspect of [0.55, 1.43, 2.4]) {
				for (const age of [0, 12, 30, 55, 80]) {
					const moment = { ...frame, system: plan.system, age, jumps: 0 };
					const poses = othersInView(plan, moment, aspect);
					expect(poses).toEqual(othersInView(plan, moment, aspect));
					expect(poses.length).toBe(plan.others.length);
					const visible = poses.filter((pose) => pose);
					if (visible.length >= 3) together++;
					for (const pose of visible) {
						shown++;
						expect(Math.abs(pose!.x) - pose!.span).toBeGreaterThan(
							0.4 * aspect,
						);
						expect(pose!.opacity).toBeGreaterThan(0);
						expect(pose!.opacity).toBeLessThanOrEqual(1);
						expect(Number.isFinite(pose!.yaw + pose!.pitch + pose!.roll)).toBe(
							true,
						);
						// Behind the facility the viewer passes, and in front of the worlds.
						expect(pose!.z).toBeGreaterThan(-7);
						expect(pose!.z).toBeLessThan(4.9);
					}
				}
			}
		}
	}
	expect(shown).toBeGreaterThan(500);
	expect(together).toBeGreaterThan(50);
});

test("a ship on its lane runs from the edge into the distance, or out of it, and comes again", () => {
	const frame = createVoyage().step(0, false);
	let checked = 0;
	for (const system of systems(5, 40)) {
		const plan = traffic(5, system);
		for (const [i, other] of plan.others.entries()) {
			if (other.motion !== "lane") continue;
			const at = (age: number) =>
				othersInView(
					plan,
					{ ...frame, system: plan.system, age, jumps: 0 },
					1.5,
				)[i];
			const cycle = other.duration + other.pause;
			// The same moment of a run, in the first run that begins after the stay began.
			const run = (part: number) => {
				const age = other.start + part;
				return age < 0 ? age + cycle * Math.ceil(-age / cycle) : age;
			};
			const begin = run(other.duration * 0.3);
			const first = at(begin);
			const later = at(begin + other.duration * 0.2);
			if (!first || !later) continue;
			checked++;
			// Going off it grows smaller and nears the middle; coming in, larger and nearer the edge.
			if (other.inbound) {
				expect(later.span).toBeLessThan(first.span);
				expect(Math.abs(later.x)).toBeLessThan(Math.abs(first.x));
			} else {
				expect(later.span).toBeGreaterThan(first.span);
				expect(Math.abs(later.x)).toBeGreaterThan(Math.abs(first.x));
			}
			expect(Math.sign(first.x)).toBe(other.side);
			// Between two runs it is out of sight, and the next run takes another route.
			expect(at(run(other.duration + other.pause / 2))).toBeFalsy();
			const next = at(begin + cycle);
			if (next) expect(next).not.toEqual(first);
		}
	}
	expect(checked).toBeGreaterThan(20);
});

test("a station in orbit goes behind its world, and nothing shows in the tunnel or before arrival", () => {
	const frame = createVoyage().step(0, false);
	let hidden = 0;
	let orbits = 0;
	for (const system of systems(2, 60)) {
		const plan = traffic(2, system);
		const i = plan.others.findIndex((other) => other.motion === "orbit");
		if (i < 0) continue;
		orbits++;
		const orbit = plan.others[i]!;
		if (orbit.motion !== "orbit") continue;
		for (let age = 0; age < 600; age += 7) {
			const turn = orbit.angle + orbit.rate * age;
			const pose = othersInView(
				plan,
				{ ...frame, system: plan.system, age },
				1.5,
			)[i];
			// On the far half, across the face of the world, it is hidden.
			const out = Math.hypot(
				Math.cos(turn) * orbit.reach,
				Math.sin(turn) * orbit.reach * orbit.flat,
			);
			if (Math.sin(turn) > 0.2 && out < 0.95) {
				expect(pose).toBeNull();
				hidden++;
			}
		}
		for (const moment of [
			{ ...frame, tunnel: 0.5 },
			{ ...frame, arrival: 0 },
			{ ...frame, leaving: 1 },
		])
			expect(othersInView(plan, moment, 1.5).every((pose) => !pose)).toBe(true);
	}
	expect(orbits).toBeGreaterThan(5);
	expect(hidden).toBeGreaterThan(10);
});

test("reduced motion holds the rest of the activity still", () => {
	const voyage = createVoyage(0);
	const still = () => {
		const frame = voyage.step(1, true);
		const plan = traffic(0, frame.system);
		return [passage(plan, frame, 1.4), othersInView(plan, frame, 1.4)];
	};
	const first = still();
	for (let i = 0; i < 20; i++) expect(still()).toEqual(first);
});
