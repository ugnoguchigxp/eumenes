import { expect, test } from "bun:test";
import { deckOutline, usualBridge } from "../src/themes/space/bridge";
import {
	SPACE_FOCAL,
	ahead,
	project,
	type SpaceCamera,
} from "../src/themes/space/camera";
import {
	BELT_APART,
	BELT_PACE,
	tailWay,
	type Extras,
} from "../src/themes/space/extras";
import { MIDDLE, covers, shown, type Mask } from "../src/themes/space/layout";
import { bare } from "../src/themes/space/sights";
import { arrange, type Stage } from "../src/themes/space/stage";
import {
	WIDE,
	createSystem,
	type StarSystem,
} from "../src/themes/space/systems";
import { fleetSpots } from "../src/themes/space/traffic";

type Case = {
	name: string;
	seed: number;
	system: StarSystem;
	camera: SpaceCamera;
	mask: Mask;
	stage: Stage;
};
/** Every ordinary system of some voyages in a wide area and in a tall one, without a ship and with one. */
const cases: Case[] = [];
for (const aspect of [16 / 9, 420 / 820])
	for (const [camera, mask] of [
		[{ aspect, focal: SPACE_FOCAL, pitch: 0 }, []],
		[usualBridge(aspect).camera, deckOutline(usualBridge(aspect))],
	] as const)
		for (let seed = 0; seed < 24; seed++)
			for (let index = 0; index < 40; index++) {
				const system = createSystem(seed, index, aspect >= WIDE);
				if (system.showpiece) continue;
				cases.push({
					name: `${seed}/${index} at ${aspect.toFixed(2)}, ${mask.length ? "with" : "without"} a deck`,
					seed,
					system,
					camera,
					mask,
					stage: arrange(seed, system, camera, mask),
				});
			}
const broken = ({ worlds }: StarSystem) => worlds.some((world) => world.broken);
const any = (extras: Extras, system: StarSystem) =>
	Object.values(extras).some(Boolean) || broken(system);

test("a system is set up the same each time", () => {
	for (const { seed, system, camera, mask, stage } of cases.slice(0, 60))
		expect(arrange(seed, system, camera, mask)).toEqual(stage);
});

test("belts, comets, second stars and broken moons come as often as they are meant to", () => {
	for (const [wide, meant] of [
		[true, { belt: 0.2, comet: 0.18, companion: 0.13, broken: 0.05 }],
		[false, { belt: 0.18, comet: 0.17, companion: 0.13, broken: 0.055 }],
	] as const) {
		const seen = cases.filter(
			({ camera, mask }) => camera.aspect >= WIDE === wide && mask.length,
		);
		const share = (has: (one: Case) => boolean) =>
			seen.filter(has).length / seen.length;
		for (const kind of ["belt", "comet", "companion"] as const) {
			const found = share(({ stage }) => !!stage.extras[kind]);
			expect(Math.abs(found - meant[kind]), `${kind} ${found}`).toBeLessThan(
				0.045,
			);
		}
		const struck = share(({ system }) => broken(system));
		expect(Math.abs(struck - meant.broken), `broken ${struck}`).toBeLessThan(
			0.03,
		);
	}
});

test("a system with its star behind the worlds and nobody about always has something to see", () => {
	let bares = 0;
	for (const { name, system, stage } of cases) {
		if (!bare(system)) continue;
		bares++;
		expect(any(stage.extras, system), name).toBe(true);
	}
	expect(bares).toBeGreaterThan(100);
});

test("a comet and a second star stand beside the figure, clear of worlds, facilities and the ship", () => {
	let seen = 0;
	for (const { name, camera, mask, stage } of cases) {
		const { layout, plan, extras } = stage;
		const facilities = fleetSpots(plan, 0);
		for (const one of [extras.comet, extras.companion]) {
			if (!one) continue;
			seen++;
			const { x, y, r } = shown(camera, { at: one.at, radius: one.size })!;
			expect(Math.abs(x) - r, name).toBeGreaterThanOrEqual(
				MIDDLE * camera.aspect - 1e-6,
			);
			expect(Math.abs(x) + r, name).toBeLessThan(camera.aspect);
			expect(Math.abs(y) + r, name).toBeLessThan(1);
			expect(covers(mask, x, y), name).toBe(false);
			for (const body of layout.worlds) {
				const world = shown(camera, body)!;
				expect(
					Math.hypot(world.x - x, world.y - y) - world.r - r,
					name,
				).toBeGreaterThan(0);
			}
			for (const spot of facilities)
				expect(
					Math.hypot(spot.x - x, spot.y - y) - spot.radius - r,
					name,
				).toBeGreaterThan(0);
		}
	}
	expect(seen).toBeGreaterThan(500);
});

test("the tails of a comet point straight away from the star", () => {
	let comets = 0;
	for (const { name, camera, stage } of cases) {
		const { comet } = stage.extras;
		const { sun } = stage.layout;
		// Only a star in sight can be compared on the screen.
		if (!comet || !sun.inFrame) continue;
		comets++;
		const head = project(camera, comet.at)!;
		const star = project(camera, sun.at)!;
		const [dx, dy] = tailWay(camera, comet.at, sun.at);
		const away = [head.x - star.x, head.y - star.y] as const;
		const cosine = (dx * away[0] + dy * away[1]) / Math.hypot(...away);
		expect(cosine, name).toBeGreaterThan(Math.cos((10 * Math.PI) / 180));
	}
	expect(comets).toBeGreaterThan(40);
});

test("the rocks of a belt pass beside the figure and never before a comet, a second star or a facility at first", () => {
	let rocks = 0;
	let belts = 0;
	let few = 0;
	for (const { name, camera, stage } of cases) {
		const { belt, comet, companion } = stage.extras;
		if (!belt) continue;
		belts++;
		const lights = [comet, companion].flatMap((one) => {
			const spot = one && shown(camera, { at: one.at, radius: one.size });
			return spot ? [{ ...spot, radius: spot.r }] : [];
		});
		const facilities = fleetSpots(stage.plan, 0);
		const middle = project(camera, belt.at)!;
		const [aheadX, aheadY] = ahead(camera);
		expect(
			Math.hypot(middle.x - aheadX, middle.y - aheadY),
			name,
		).toBeGreaterThan(BELT_APART);
		if (belt.rocks.length < 20) few++;
		for (const { at, half, near } of belt.rocks) {
			rocks++;
			const { x, y, depth } = project(camera, at)!;
			const r = (half / depth) * camera.focal;
			expect(Math.abs(x) - r, name).toBeGreaterThanOrEqual(
				MIDDLE * camera.aspect - 1e-6,
			);
			// Coasting only moves them outwards: they reach the viewer beside the area.
			expect(depth / BELT_PACE, name).toBeGreaterThan(40);
			if (near) expect(r, name).toBeGreaterThan(0.03);
			for (const spot of [...facilities, ...lights])
				expect(
					Math.hypot(spot.x - x, spot.y - y) - spot.radius - r,
					name,
				).toBeGreaterThan(0);
		}
	}
	expect(belts).toBeGreaterThan(400);
	expect(rocks / belts).toBeGreaterThan(28);
	// Where facilities leave no room a belt is thin; that is rare.
	expect(few / belts).toBeLessThan(0.05);
});

test("what lies among the stars is in the area, and where no gas is seen there is always some of it", () => {
	let things = 0;
	for (const { name, system, camera, stage } of cases) {
		if (!system.sky.clouds.length)
			expect(system.things.length, name).toBeGreaterThan(0);
		expect(stage.layout.things, name).toHaveLength(system.things.length);
		for (const [i, towards] of stage.layout.things.entries()) {
			things++;
			const { x, y } = project(camera, towards)!;
			expect(Math.abs(x), name).toBeLessThan(camera.aspect);
			expect(Math.abs(y), name).toBeLessThan(1);
			// Small ones never stand behind the figure.
			if (system.things[i]!.kind !== "dark-cloud")
				expect(Math.abs(x), name).toBeGreaterThan(MIDDLE * camera.aspect);
		}
	}
	expect(things).toBeGreaterThan(1000);
});
