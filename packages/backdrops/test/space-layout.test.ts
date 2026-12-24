import { expect, test } from "bun:test";
import { deckOutline, usualBridge } from "../src/themes/space/bridge";
import {
	SPACE_FOCAL,
	ahead,
	minus,
	type SpaceCamera,
} from "../src/themes/space/camera";
import { peeking } from "../src/themes/space/edge-light";
import {
	CLEARANCE,
	DAWN_DEPTH,
	ECLIPSE_GAP,
	ECLIPSE_SECONDS,
	MIDDLE,
	SHOWPIECE_CLEARANCE,
	SUN_MARGIN,
	SWARM_STAR,
	coasting,
	compose,
	covers,
	crossesRing,
	eye,
	lit,
	shown,
	swarmSun,
	type Layout,
	type Mask,
} from "../src/themes/space/layout";
import {
	WIDE,
	createSystem,
	type StarSystem,
} from "../src/themes/space/systems";
import {
	createVoyage,
	jump,
	type SpaceFrame,
} from "../src/themes/space/voyage";

const frame: SpaceFrame = { ...createVoyage().step(0, false) };
/** Half the height of an area 900 pixels high: what a half height is in pixels there. */
const pixels = 450;

const areas = [16 / 9, 1.6, 1, 420 / 820];
const flat = (aspect: number): SpaceCamera => ({
	aspect,
	focal: SPACE_FOCAL,
	pitch: 0,
});

type Case = {
	name: string;
	system: StarSystem;
	camera: SpaceCamera;
	mask: Mask;
	layout: Layout;
	main: { x: number; y: number; r: number };
};
/** Every ordinary system of some voyages, in every shape of the area, without a ship and with one. */
const cases: Case[] = [];
for (const aspect of areas)
	for (const [camera, mask] of [
		[flat(aspect), []],
		[usualBridge(aspect).camera, deckOutline(usualBridge(aspect))],
	] as const)
		for (const seed of [1, 9, 42])
			for (let index = 0; index < 100; index++) {
				const system = createSystem(seed, index, aspect >= WIDE);
				if (system.showpiece) continue;
				const layout = compose(seed, system, camera, mask);
				cases.push({
					name: `${seed}/${index} at ${aspect.toFixed(2)}, ${mask.length ? "with" : "without"} a deck`,
					system,
					camera,
					mask,
					layout,
					main: shown(camera, layout.worlds[mainAt(system)]!)!,
				});
			}
function mainAt(system: StarSystem) {
	return system.worlds.findIndex((world) => world.role === "main");
}
/** Where the viewer is after this many seconds of coasting. */
const after = (layout: Layout, age: number) =>
	eye(layout, { ...frame, age, jumps: 0 });

test("the same system in the same area stands the same each time, and another voyage's does not", () => {
	for (const { system, camera, mask, layout, name } of cases.slice(0, 40)) {
		const seed = Number(name.split("/")[0]);
		expect(compose(seed, system, camera, mask)).toEqual(layout);
		expect(compose(seed + 1, system, camera, mask)).not.toEqual(layout);
		expect(layout.worlds).toHaveLength(system.worlds.length);
		expect(layout.lighting).toBe(system.lighting);
		expect(layout.showpiece).toBeNull();
	}
});

test("the system's own world is as large as its picture asks, to one side of the figure", () => {
	const sizes = {
		crescent: [0.45, 0.85],
		"side-lit": [0.45, 0.85],
		ringed: [0.3, 0.5],
		pair: [0.4, 0.6],
		far: [0, 0.14],
	} as const;
	let left = 0;
	const ordinary = cases.filter(({ camera }) => camera.aspect > WIDE);
	for (const { name, system, camera, layout, main } of ordinary) {
		const [from, to] = sizes[system.composition];
		expect(main.r, name).toBeGreaterThanOrEqual(from - 1e-6);
		expect(main.r, name).toBeLessThanOrEqual(to + 1e-6);
		expect(Math.sign(main.x), name).toBe(layout.side);
		if (layout.side < 0) left++;
		if (system.composition === "ringed") {
			// The whole ring is in the area.
			const { ring, lean } = system.worlds[mainAt(system)]!;
			const reach = main.r * ring!.outer * Math.cos(lean);
			expect(Math.abs(main.x) + reach, name).toBeLessThan(camera.aspect * 1.02);
		} else if (system.composition !== "far")
			expect(Math.abs(main.x), name).toBeGreaterThanOrEqual(
				0.5 * camera.aspect,
			);
	}
	// Either side comes up often.
	expect(left / ordinary.length).toBeGreaterThan(0.35);
	expect(left / ordinary.length).toBeLessThan(0.65);
});

test("the viewer flies into nothing: the way ahead misses every world, every ring and every showpiece", () => {
	let rings = 0;
	let showpieces = 0;
	for (const aspect of [16 / 9, 1.6, 1.33, 1.2, 1, 420 / 820])
		for (const [camera, mask] of [
			[flat(aspect), []],
			[usualBridge(aspect).camera, deckOutline(usualBridge(aspect))],
		] as const)
			for (let seed = 1; seed <= 12; seed++)
				for (let index = 0; index < 40; index++) {
					const name = `${seed}/${index} at ${aspect.toFixed(2)}, ${mask.length ? "with" : "without"} a deck`;
					const system = createSystem(seed, index, aspect >= WIDE);
					const layout = compose(seed, system, camera, mask);
					if (layout.showpiece) {
						showpieces++;
						const { x, y } = shown(camera, layout.showpiece)!;
						const [aheadX, aheadY] = ahead(camera);
						expect(
							Math.hypot(x - aheadX, y - aheadY) / layout.showpiece.half,
							name,
						).toBeGreaterThanOrEqual(SHOWPIECE_CLEARANCE);
					}
					system.worlds.forEach((world, i) => {
						const body = layout.worlds[i]!;
						expect(
							Math.hypot(body.at[0], body.at[1]) / body.radius,
							name,
						).toBeGreaterThanOrEqual(CLEARANCE);
						if (world.role !== "main" || !world.ring) return;
						rings++;
						expect(crossesRing(body, body.radius, world), name).toBe(false);
					});
				}
	expect(rings).toBeGreaterThan(500);
	expect(showpieces).toBeGreaterThan(400);
});

test("nothing small stands behind the figure, over the edge of the area or behind the viewer's own ship", () => {
	let small = 0;
	for (const { name, system, camera, mask, layout } of cases)
		system.worlds.forEach((world, i) => {
			if (world.role === "main") return;
			small++;
			const { x, y, r } = shown(camera, layout.worlds[i]!)!;
			// The large moon of a pair may reach towards the figure, but not behind its middle.
			const large = system.composition === "pair" && world.role === "moon";
			if (large)
				expect(Math.abs(x), name).toBeGreaterThanOrEqual(0.3 * camera.aspect);
			else
				expect(Math.abs(x) - r, name).toBeGreaterThan(MIDDLE * camera.aspect);
			expect(Math.abs(x), name).toBeLessThan(camera.aspect);
			expect(Math.abs(y) + r, name).toBeLessThan(1);
			expect(covers(mask, x, y), name).toBe(false);
		});
	expect(small).toBeGreaterThan(1000);
});

test("no more than three tenths of a world's edge lie behind the viewer's own ship", () => {
	for (const { name, camera, mask, main } of cases) {
		if (!mask.length) continue;
		const edge = Array.from({ length: 24 }, (_, i) => (i / 24) * Math.PI * 2)
			.map(
				(turn) =>
					[
						main.x + main.r * Math.cos(turn),
						main.y + main.r * Math.sin(turn),
					] as const,
			)
			.filter(([x, y]) => Math.abs(x) < camera.aspect && Math.abs(y) < 1);
		const under = edge.filter(([x, y]) => covers(mask, x, y)).length;
		expect(under / edge.length, name).toBeLessThanOrEqual(0.3);
	}
});

test("a star in sight stands beside the figure, clear of the edge of every world", () => {
	let inSight = 0;
	for (const { name, system, camera, mask, layout } of cases) {
		expect(layout.sun.inFrame, name).toBe(system.lighting === "back");
		if (!layout.sun.inFrame) continue;
		inSight++;
		const { x, y, r } = shown(camera, layout.sun)!;
		// A swarm needs the room of its farthest collector.
		const whole = system.swarm ? r / SWARM_STAR : r;
		expect(Math.abs(x) - whole, name).toBeGreaterThanOrEqual(
			MIDDLE * camera.aspect - 1e-9,
		);
		expect(Math.abs(x) + whole, name).toBeLessThan(camera.aspect);
		expect(y + whole, name).toBeLessThan(1);
		expect(covers(mask, x, y), name).toBe(false);
		for (const body of layout.worlds) {
			const world = shown(camera, body)!;
			const gap = Math.hypot(world.x - x, world.y - y) - world.r - whole;
			// Only where it is to go behind its world or to come out does it stand at the edge of that one.
			if (layout.edge && body === layout.worlds[mainAt(system)])
				expect(gap, name).toBeCloseTo(
					layout.edge === "sets" ? ECLIPSE_GAP : -(1 + DAWN_DEPTH) * r,
					6,
				);
			else expect(gap, name).toBeGreaterThanOrEqual(SUN_MARGIN - 1e-9);
		}
		// Seen from near by where collectors gather, and as large as the system says elsewhere.
		if (system.swarm) expect(r, name).toBeCloseTo(swarmSun(camera.aspect));
		else expect(r / system.sun.size, name).toBeLessThanOrEqual(1 + 1e-9);
	}
	expect(inSight).toBeGreaterThan(500);
});

test("now and then the star goes behind its world: seen at first, its middle gone after three quarters of a minute", () => {
	let eclipses = 0;
	for (const { name, system, camera, layout } of cases) {
		if (layout.edge !== "sets") continue;
		eclipses++;
		expect(system.edge, name).toBe("sets");
		const world = layout.worlds[mainAt(system)]!;
		const from = after(layout, ECLIPSE_SECONDS);
		const star = shown(camera, layout.sun, from)!;
		const face = shown(camera, world, from)!;
		expect(Math.hypot(star.x - face.x, star.y - face.y), name).toBeLessThan(
			face.r,
		);
	}
	expect(eclipses).toBeGreaterThan(5);
});

test("now and then the star looks over the edge of its world, beside the figure, and comes out slowly", () => {
	let dawns = 0;
	for (const { name, system, camera, layout } of cases) {
		if (layout.edge !== "rises") continue;
		dawns++;
		expect(system.edge, name).toBe("rises");
		const world = layout.worlds[mainAt(system)]!;
		let before = -DAWN_DEPTH;
		for (const seconds of [15, 30, 45]) {
			const from = after(layout, seconds);
			const star = shown(camera, layout.sun, from)!;
			const { gap, bare, rays } = peeking(star, shown(camera, world, from)!);
			expect(gap, name).toBeGreaterThan(before);
			// It is never out all at once, and its rays are seen for all of the shortest stay.
			expect(gap - before, name).toBeLessThan(1.5);
			expect(rays, name).toBeGreaterThan(0.3);
			expect(bare, name).toBeGreaterThan(0.1);
			before = gap;
		}
		expect(before, name).toBeGreaterThan(0);
	}
	expect(dawns).toBeGreaterThan(20);
});

test("at least 35 percent of a world's face is lit where its star is out of sight, and never where it is in sight", () => {
	for (const { name, system, camera, layout } of cases) {
		const world = layout.worlds[mainAt(system)]!;
		const share = lit(world.at, layout.sun.at, [0, 0, 0]);
		if (layout.lighting === "side") {
			expect(share, name).toBeGreaterThanOrEqual(0.35);
			expect(share, name).toBeLessThanOrEqual(0.75);
			// Not even its rim shows at the edge of the area.
			const star = shown(camera, layout.sun);
			if (star)
				expect(
					Math.abs(star.x) - star.r > camera.aspect ||
						Math.abs(star.y) - star.r > 1,
					name,
				).toBe(true);
		} else expect(share, name).toBeLessThan(0.35);
	}
	// The share follows from the angle: full face on, half from beside, nothing from behind.
	expect(lit([0, 0, 10], [0, 0, 0], [0, 0, 0])).toBeCloseTo(1);
	expect(lit([0, 0, 10], [1e9, 0, 10], [0, 0, 0])).toBeCloseTo(0.5);
	expect(lit([0, 0, 10], [0, 0, 1e9], [0, 0, 0])).toBeCloseTo(0);
});

test("the star is much farther than the worlds, and no moon touches its world", () => {
	for (const { name, system, layout } of cases) {
		const at = mainAt(system);
		const own = layout.worlds[at]!;
		expect(Math.hypot(...own.at), name).toBeCloseTo(layout.reach);
		expect(
			Math.hypot(...layout.sun.at) / layout.reach,
			name,
		).toBeGreaterThanOrEqual(40);
		system.worlds.forEach((world, i) => {
			const body = layout.worlds[i]!;
			if (world.role === "far") {
				const far = Math.hypot(...body.at) / layout.reach;
				expect(far, name).toBeGreaterThanOrEqual(4 - 1e-9);
				expect(far, name).toBeLessThanOrEqual(12 + 1e-9);
			}
			if (world.role === "moon") {
				expect(body.radius, name).toBeLessThan(own.radius);
				expect(Math.hypot(...minus(body.at, own.at)), name).toBeGreaterThan(
					own.radius + body.radius,
				);
			}
		});
	}
});

test("in a minute of coasting a near world grows by about a tenth and the star stays where it is", () => {
	for (const { name, system, camera, layout, main } of cases) {
		const from = after(layout, 60);
		const world = shown(camera, layout.worlds[mainAt(system)]!, from)!;
		const growth = world.r / main.r - 1;
		const [least, most] =
			system.composition === "far" ? [0.02, 0.03] : [0.09, 0.13];
		expect(growth, name).toBeGreaterThan(least! - 0.001);
		expect(growth, name).toBeLessThan(most! + 0.001);
		if (!layout.sun.inFrame) continue;
		const before = shown(camera, layout.sun)!;
		const later = shown(camera, layout.sun, from)!;
		expect(
			Math.hypot(later.x - before.x, later.y - before.y) * pixels,
			name,
		).toBeLessThanOrEqual(2);
	}
});

test("a moon near by is seen to move against its world, which is what shows the depth", () => {
	let moons = 0;
	for (const { name, system, camera, layout, main } of cases) {
		if (system.composition === "far") continue;
		const from = after(layout, 60);
		const world = shown(camera, layout.worlds[mainAt(system)]!, from)!;
		system.worlds.forEach(({ role }, i) => {
			if (role !== "moon") return;
			moons++;
			const before = shown(camera, layout.worlds[i]!)!;
			const later = shown(camera, layout.worlds[i]!, from)!;
			const moved = Math.hypot(
				later.x - before.x - world.x + main.x,
				later.y - before.y - world.y + main.y,
			);
			expect(moved * pixels, name).toBeGreaterThan(4);
		});
	}
	expect(moons).toBeGreaterThan(300);
});

test("the viewer coasts, leaves by four fifths of the way to the world, and drops in from sixty times as far", () => {
	const { layout } = cases[0]!;
	expect(after(layout, 0)).toEqual([0, 0, 0]);
	expect(after(layout, 10)[2]).toBeCloseTo(layout.speed * 10);
	expect(after(layout, 60)[2]).toBeLessThan(layout.reach * 0.15);
	const at = (moment: Partial<SpaceFrame>) =>
		eye(layout, { ...frame, age: 0, ...moment })[2] / layout.reach;
	expect(at({ leaving: 1 })).toBeCloseTo(0.8);
	expect(at({ leaving: 0.5 })).toBeCloseTo(0.4);
	expect(at({ arrival: 0 })).toBeCloseTo(-60);
	expect(at({ arrival: 1 })).toBeCloseTo(0);
	// The stay is counted from the arrival: the tunnel and the braking do not bring it nearer.
	for (const through of [jump.tunnel, jump.longest]) {
		const settled = through + jump.arrive;
		expect(coasting({ age: settled - 1, jumps: 1, through })).toBe(0);
		expect(coasting({ age: settled + 7, jumps: 1, through })).toBeCloseTo(7);
	}
	expect(coasting({ age: 7, jumps: 0, through: jump.tunnel })).toBe(7);
});

test("a world rises from a point ahead on arrival, and swells past the figure on leaving", () => {
	for (const { name, system, camera, layout, main } of cases) {
		if (camera.pitch) continue;
		const body = layout.worlds[mainAt(system)]!;
		const moment = (change: Partial<SpaceFrame>) =>
			shown(camera, body, eye(layout, { ...frame, age: 0, ...change }));
		const first = moment({ arrival: 0 })!;
		expect(first.r, name).toBeLessThan(0.05);
		expect(Math.hypot(first.x, first.y), name).toBeLessThan(0.05);
		let size = first.r;
		for (const arrival of [0.5, 0.9, 0.99, 1]) {
			const now = moment({ arrival })!;
			expect(now.r, name).toBeGreaterThan(size);
			size = now.r;
		}
		expect(size, name).toBeCloseTo(main.r);
		const going = moment({ leaving: 0.5 });
		expect(going!.r, name).toBeGreaterThan(main.r * 1.4);
		expect(Math.abs(going!.x), name).toBeGreaterThanOrEqual(Math.abs(main.x));
	}
});

test("a showpiece stands alone, large and to one side in the upper part of the area", () => {
	let showpieces = 0;
	for (const aspect of areas)
		for (const seed of [9, 77])
			for (let index = 0; index < 150; index++) {
				const system = createSystem(seed, index, aspect >= WIDE);
				if (!system.showpiece) continue;
				showpieces++;
				const camera = flat(aspect);
				const layout = compose(seed, system, camera, []);
				expect(layout.worlds).toEqual([]);
				// Its light comes from where it stands.
				expect(layout.sun.at).toEqual(layout.showpiece!.at);
				const spot = shown(camera, layout.showpiece!)!;
				expect(Math.sign(spot.x)).toBe(layout.side);
				expect(spot.r).toBeCloseTo(layout.showpiece!.half);
				expect(spot.y).toBeGreaterThan(0.1);
				expect(spot.y).toBeLessThan(aspect < 1.45 ? 0.55 : 0.4);
				if (aspect < WIDE) continue;
				expect(Math.abs(spot.x) / aspect).toBeGreaterThanOrEqual(0.4);
				expect(Math.abs(spot.x) / aspect).toBeLessThanOrEqual(0.6);
				// The star cluster is the smallest of them, a galaxy the largest.
				expect(spot.r).toBeGreaterThanOrEqual(0.49);
				expect(spot.r).toBeLessThanOrEqual(0.86);
				// It hardly grows, whichever of them it is.
				const later = shown(camera, layout.showpiece!, after(layout, 60))!;
				expect(later.r / spot.r).toBeGreaterThan(1);
				expect(later.r / spot.r).toBeLessThan(1.03);
			}
	expect(showpieces).toBeGreaterThan(50);
});

test("a mask hides what lies inside its corners and nothing else", () => {
	const mask: Mask = [
		[0, -0.33],
		[-1.2, -1],
		[1.2, -1],
	];
	expect(covers(mask, 0, -0.9)).toBe(true);
	expect(covers(mask, 0.9, -0.95)).toBe(true);
	expect(covers(mask, 0, -0.2)).toBe(false);
	expect(covers(mask, 1.1, -0.5)).toBe(false);
	expect(covers([], 0, 0)).toBe(false);
});
