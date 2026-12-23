import { expect, test } from "bun:test";
import { SPACE_FOCAL, type SpaceCamera } from "../src/themes/space/camera";
import { MIDDLE, compose, eye, shown } from "../src/themes/space/layout";
import {
	WIDE,
	createSystem,
	lifeStages,
	type StarSystem,
} from "../src/themes/space/systems";
import {
	SMALLEST,
	othersInView,
	passage,
	spotOf,
	traffic,
	type Pose,
} from "../src/themes/space/traffic";
import {
	coast,
	createVoyage,
	type SpaceFrame,
} from "../src/themes/space/voyage";

const systems = (seed: number, count: number) =>
	Array.from({ length: count }, (_, index) => createSystem(seed, index));
/** Everybody who is about in a system, and where they show in an area of this shape. */
function about(seed: number, system: StarSystem, aspect = 1.5) {
	const camera: SpaceCamera = { aspect, focal: SPACE_FOCAL, pitch: 0 };
	const layout = compose(seed, system, camera, []);
	return {
		camera,
		layout,
		plan: traffic(seed, system, layout, camera),
		spot: (pose: Pose) => spotOf(camera, pose)!,
	};
}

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
			const { plan } = about(seed, system);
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
	let seen = 0;
	let together = 0;
	for (const seed of [0, 1, 17])
		for (const aspect of [420 / 820, 1.43, 2.4])
			for (let index = 0; index < 30; index++) {
				const system = createSystem(seed, index, aspect >= WIDE);
				const { plan, spot } = about(seed, system, aspect);
				for (const age of [0, 12, 30, 55, 80]) {
					const moment = { ...frame, system, age, jumps: 0 };
					const poses = othersInView(plan, moment);
					expect(poses).toEqual(othersInView(plan, moment));
					expect(poses.length).toBe(plan.others.length);
					const visible = poses.filter((pose) => pose !== null);
					if (visible.length >= 3) together++;
					for (const pose of visible) {
						seen++;
						const { x, y, span, depth } = spot(pose);
						expect(Math.abs(x) - span).toBeGreaterThan(MIDDLE * aspect);
						// Some of it is in the area, ahead of the viewer and more than a speck.
						expect(Math.abs(x) - 1.4 * span).toBeLessThan(aspect);
						expect(Math.abs(y) - 1.4 * span).toBeLessThan(1);
						expect(depth).toBeGreaterThan(pose.half);
						expect(span).toBeGreaterThan(SMALLEST);
						expect(Number.isFinite(pose.yaw + pose.pitch + pose.roll)).toBe(
							true,
						);
						expect(pose.facing.every(Number.isFinite)).toBe(true);
					}
				}
			}
	expect(seen).toBeGreaterThan(500);
	expect(together).toBeGreaterThan(50);
});

test("a facility far off is smaller than one near by, and comes nearer as slowly as its distance says", () => {
	const frame = createVoyage().step(0, false);
	let checked = 0;
	for (const seed of [0, 1, 17])
		for (const system of systems(seed, 40)) {
			const { plan, spot } = about(seed, system);
			for (const [i, other] of plan.others.entries()) {
				if (other.motion !== "distant") continue;
				expect(other.distance).toBeGreaterThan(2.4);
				const at = (age: number) =>
					spot(othersInView(plan, { ...frame, system, age, jumps: 0 })[i]!);
				const [first, later] = [at(0), at(60)];
				checked++;
				expect(first.span).toBeLessThan(0.2);
				expect(later.span).toBeGreaterThan(first.span);
				expect(later.span / first.span).toBeLessThan(1.45);
			}
		}
	expect(checked).toBeGreaterThan(20);
});

test("a ship on its lane runs from the edge into the distance, or out of it, and comes again", () => {
	const frame = createVoyage().step(0, false);
	let checked = 0;
	for (const system of systems(5, 40)) {
		const { plan, spot } = about(5, system);
		for (const [i, other] of plan.others.entries()) {
			if (other.motion !== "lane") continue;
			const at = (age: number) => {
				const pose = othersInView(plan, { ...frame, system, age, jumps: 0 })[i];
				return pose ? spot(pose) : null;
			};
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
			expect(at(run(other.duration + other.pause / 2))).toBeNull();
			const next = at(begin + cycle);
			if (next) expect(next).not.toEqual(first);
		}
	}
	expect(checked).toBeGreaterThan(20);
});

test("a station in orbit goes behind its world, and nothing shows in the tunnel or before arrival", () => {
	const frame = createVoyage().step(0, false);
	let hidden = 0;
	let inFront = 0;
	let partly = 0;
	let orbits = 0;
	for (const system of systems(2, 300)) {
		const { plan, layout, camera, spot } = about(2, system);
		const i = plan.others.findIndex((other) => other.motion === "orbit");
		if (i < 0) continue;
		orbits++;
		const orbit = plan.others[i]!;
		if (orbit.motion !== "orbit") continue;
		// As long as the longest stay in a system.
		for (let age = 0; age <= coast.later[1]; age += 5) {
			const moment: SpaceFrame = { ...frame, system, age };
			const pose = othersInView(plan, moment)[i];
			const turn = orbit.angle + orbit.rate * age;
			// Across the face of the world, about as far from its middle as this: a world beside the
			// figure is seen a little aslant, and its far side is shifted inwards.
			const out = Math.hypot(
				Math.cos(turn) * orbit.reach,
				Math.sin(turn) * orbit.reach * orbit.flat,
			);
			if (Math.sin(turn) > 0.2 && out < 0.5) {
				expect(pose).toBeNull();
				hidden++;
			}
			if (Math.sin(turn) < -0.2) {
				// On the near half nothing hides it, unless its world has carried it out of the area.
				if (pose) {
					expect(pose.behind).toBeNull();
					inFront++;
				}
			}
			if (!pose?.behind) continue;
			// On the far half it is told which disc to hide behind: that of its own world.
			partly++;
			const disc = shown(
				camera,
				layout.worlds[orbit.world]!,
				eye(layout, moment),
			)!;
			expect(pose.behind).toEqual(disc);
			const { x, y, span } = spot(pose);
			expect(Math.hypot(x - disc.x, y - disc.y) + span).toBeGreaterThanOrEqual(
				disc.r,
			);
		}
		for (const change of [{ tunnel: 0.5 }, { arrival: 0 }, { leaving: 1 }])
			expect(
				othersInView(plan, { ...frame, system, ...change }).every(
					(pose) => !pose,
				),
			).toBe(true);
	}
	expect(orbits).toBeGreaterThan(25);
	expect(hidden).toBeGreaterThan(10);
	expect(inFront).toBeGreaterThan(10);
	expect(partly).toBeGreaterThan(10);
});

test("setting off, the facilities far off and the ships rush past sooner than the worlds do", () => {
	const frame = createVoyage().step(0, false);
	let facilities = 0;
	let ships = 0;
	for (const system of systems(1, 40)) {
		const { plan, spot } = about(1, system);
		const at = (leaving: number) =>
			othersInView(plan, { ...frame, system, age: 20, leaving });
		const [resting, soon, later] = [at(0), at(0.01), at(0.4)];
		plan.others.forEach(({ motion }, i) => {
			const before = resting[i];
			if (!before || motion === "orbit") return;
			const next = soon[i];
			if (next) expect(spot(next).span).toBeGreaterThan(spot(before).span);
			const last = later[i];
			if (motion === "distant") {
				// The worlds still fill the view when these are gone.
				facilities++;
				expect(last).toBeNull();
			} else {
				ships++;
				if (last) expect(spot(last).depth).toBeLessThan(spot(before).depth);
			}
		});
	}
	expect(facilities).toBeGreaterThan(8);
	expect(ships).toBeGreaterThan(15);
});

test("reduced motion holds the rest of the activity still", () => {
	const voyage = createVoyage(0);
	const { plan } = about(0, createSystem(0, 0), 1.4);
	const still = () => {
		const frame = voyage.step(1, true);
		return [passage(plan, frame), othersInView(plan, frame)];
	};
	const first = still();
	for (let i = 0; i < 20; i++) expect(still()).toEqual(first);
});
