import { expect, test } from "bun:test";
import { deckOutline, usualBridge } from "../src/themes/space/bridge";
import {
	DEBRIS_COUNT,
	DEBRIS_STRIDE,
	FLOCK_COUNT,
	flock,
} from "../src/themes/space/debris";
import {
	GATE_SWELL,
	THROUGH_GATE,
	going,
	layoutAt,
	type Happening,
} from "../src/themes/space/happenings";
import { MIDDLE, covers, shown } from "../src/themes/space/layout";
import { meteorLight } from "../src/themes/space/shower";
import { arrange } from "../src/themes/space/stage";
import { WIDE, createSystem } from "../src/themes/space/systems";
import { passage } from "../src/themes/space/traffic";
import { createVoyage, type SpaceFrame } from "../src/themes/space/voyage";
import {
	BRIGHTEST_STORM,
	stormAt,
	stormLight,
} from "../src/themes/space/weather";

const first: SpaceFrame = { ...createVoyage().step(0, false) };
const visits = [16 / 9, 420 / 820].flatMap((aspect) => {
	const bridge = usualBridge(aspect);
	const mask = deckOutline(bridge);
	return Array.from({ length: 24 * 40 }, (_, i) => {
		const [seed, index] = [Math.floor(i / 40), i % 40];
		const system = createSystem(seed, index, aspect >= WIDE);
		return {
			name: `${seed}/${index} at ${aspect.toFixed(2)}`,
			system,
			camera: bridge.camera,
			mask,
			...arrange(seed, system, bridge.camera, mask),
		};
	});
});
/** The shortest stays in seconds of coasting: of the first system, and of any later one. */
const shortest = { first: 20, later: 45 };

test("something happens in every system but a showpiece, and is over before the shortest stay ends", () => {
	const kinds = new Set<string>();
	for (const { name, system, happenings } of visits) {
		if (system.showpiece) {
			expect(happenings, name).toEqual([]);
			continue;
		}
		expect(happenings.length, name).toBeGreaterThanOrEqual(1);
		expect(happenings.length, name).toBeLessThanOrEqual(2);
		let before = 0;
		for (const { kind, start, length } of happenings) {
			kinds.add(kind);
			expect(start, name).toBeGreaterThanOrEqual(before);
			before = start + length;
		}
		expect(before, name).toBeLessThan(
			system.index ? shortest.later : shortest.first,
		);
	}
	expect([...kinds].sort()).toEqual([
		"flare",
		"gate-light",
		"meteors",
		"rock-flock",
		"transit",
	]);
});

test("a shower has six meteors or more, in the night of its world, beside the figure", () => {
	let showers = 0;
	for (const { name, happenings, layout, camera, system } of visits) {
		const shower = happenings.find(({ kind }) => kind === "meteors");
		if (!shower) continue;
		showers++;
		const falls = shower.falls!;
		expect(falls.length, name).toBeGreaterThanOrEqual(6);
		const own = system.worlds.findIndex(({ role }) => role === "main");
		const body = layout.worlds[own]!;
		for (const { x, y, start, fade } of falls) {
			// The last of them is out before the shower is over.
			expect(start + 0.6 + fade, name).toBeLessThanOrEqual(shower.length);
			for (const since of [start, start + 0.6 + fade]) {
				const from = [0, 0, layout.speed * (shower.start + since)] as const;
				const disc = shown(camera, body, from)!;
				const at = [disc.x + x * disc.r, disc.y + y * disc.r] as const;
				expect(Math.abs(at[0]), name).toBeGreaterThan(
					MIDDLE * camera.aspect - 0.02,
				);
				expect(Math.abs(at[0]), name).toBeLessThan(camera.aspect * 1.02);
				expect(at[1], name).toBeGreaterThan(-1);
			}
		}
	}
	expect(showers).toBeGreaterThan(300);
});

test("a happening is there from its first second to its last, and not before or after", () => {
	const one: Happening = { kind: "flare", start: 10, length: 28, seed: 0.5 };
	expect(going([one], "flare", 9.9)).toBeNull();
	expect(going([one], "flare", 24)).toMatchObject({ since: 14, part: 0.5 });
	expect(going([one], "flare", 38.1)).toBeNull();
	expect(going([one], "meteors", 24)).toBeNull();
});

test("a crossing moon goes over the face of its world, gently from rest to rest, and stays there", () => {
	let crossings = 0;
	for (const { name, layout, happenings, camera, mask, system } of visits) {
		const transit = happenings.find(({ kind }) => kind === "transit");
		expect(!!transit, name).toBe(!!layout.crossing);
		if (!transit) continue;
		crossings++;
		const own = system.worlds.findIndex(({ role }) => role === "main");
		const slot = layout.crossing!.world;
		const spots = Array.from({ length: 46 }, (_, seconds) => {
			const now = layoutAt(layout, happenings, seconds);
			const from = [0, 0, layout.speed * seconds] as const;
			const moon = shown(camera, now.worlds[slot]!, from)!;
			const world = shown(camera, now.worlds[own]!, from)!;
			expect(
				Math.hypot(moon.x - world.x, moon.y - world.y) + moon.r,
				name,
			).toBeLessThan(world.r + 0.01);
			expect(Math.abs(moon.x) - moon.r, name).toBeGreaterThan(
				MIDDLE * camera.aspect - 0.01,
			);
			expect(covers(mask, moon.x, moon.y), name).toBe(false);
			return { x: moon.x - world.x, y: moon.y - world.y };
		});
		// It is seen to move against its world, but never jumps.
		const step = (a: number, b: number) =>
			Math.hypot(spots[a]!.x - spots[b]!.x, spots[a]!.y - spots[b]!.y);
		expect(step(0, 45), name).toBeGreaterThan(0.1);
		for (let i = 1; i < spots.length; i++)
			expect(step(i, i - 1), name).toBeLessThan(0.02);
	}
	expect(crossings).toBeGreaterThan(60);
});

test("a gate's light is at its height as the ship goes through it", () => {
	let gates = 0;
	for (const { name, plan, happenings, system } of visits) {
		const light = happenings.find(({ kind }) => kind === "gate-light");
		if (!light) continue;
		gates++;
		expect(plan.landmark, name).toBe("Gate");
		expect(light.start + GATE_SWELL, name).toBeCloseTo(THROUGH_GATE);
		const { main, vessel } = passage(plan, {
			...first,
			system,
			age: THROUGH_GATE,
		})!;
		for (const axis of [0, 1, 2] as const)
			expect(vessel!.at[axis], name).toBeCloseTo(main!.at[axis], 6);
	}
	expect(gates).toBeGreaterThan(40);
});

/** The largest change between two frames, at 24 frames a second, of a light that is 1 at its height: of 255. */
function steepest(light: (seconds: number) => number, seconds: number) {
	let most = 0;
	for (let i = 1; i < seconds * 24; i++)
		most = Math.max(most, Math.abs(light(i / 24) - light((i - 1) / 24)));
	return most * 255;
}

test("nothing flashes: a storm's light and a meteor change by at most 6 of 255 from frame to frame", () => {
	expect(steepest(stormLight, 6) * BRIGHTEST_STORM).toBeLessThanOrEqual(6);
	expect(stormLight(1.4)).toBeCloseTo(1);
	expect(stormLight(4.3)).toBe(0);
	for (const fade of [0.6, 0.8, 1])
		// Its light is at most 55 of 255.
		expect(
			steepest((since) => meteorLight(since, fade), 3) * (55 / 255),
		).toBeLessThanOrEqual(6);
});

test("storms light up only the night of a world, each in another place", () => {
	const light = [0.8, 0.2, 0.566] as const;
	const places = new Set<string>();
	for (let i = 0; i < 4000; i++) {
		const [x, y, z, glow] = stormAt(7.3, (i % 2) as 0 | 1, 1, light, i * 0.05);
		if (!glow) continue;
		expect(glow).toBeLessThanOrEqual(BRIGHTEST_STORM);
		expect(Math.hypot(x, y, z)).toBeCloseTo(1);
		expect(x * light[0] + y * light[1] + z * light[2]).toBeLessThan(-0.2);
		places.add(`${x.toFixed(3)} ${y.toFixed(3)}`);
	}
	expect(places.size).toBeGreaterThan(20);
	expect(stormAt(7.3, 0, 0, light, 3)[3]).toBe(0);
});

test("a flock of rocks passes on one side and is gone in time", () => {
	const pieces = new Float32Array((DEBRIS_COUNT + FLOCK_COUNT) * DEBRIS_STRIDE);
	for (const seed of [0.1, 0.42, 0.77, 0.95]) {
		let most = 0;
		const sides = new Set<number>();
		for (let since = 0; since <= 6; since += 0.05) {
			const count = flock(seed, since, pieces, 3) - 3;
			most = Math.max(most, count);
			for (let i = 3; i < 3 + count; i++) {
				const [x, , ahead] = pieces.subarray(i * DEBRIS_STRIDE);
				expect(Math.abs(x!)).toBeGreaterThanOrEqual(1.8);
				expect(ahead).toBeGreaterThan(0);
				sides.add(Math.sign(x!));
			}
		}
		expect(most).toBeGreaterThan(4);
		expect(most).toBeLessThanOrEqual(FLOCK_COUNT);
		expect(sides.size).toBe(1);
		expect(flock(seed, 6, pieces, 3)).toBe(3);
	}
});
