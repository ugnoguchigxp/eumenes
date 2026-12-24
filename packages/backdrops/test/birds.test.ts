import { readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "bun:test";
import { createRandom } from "../src/parts/backdrop-gl";
import { birdKinds, birdNames, type BirdName } from "../src/parts/birds/kinds";
import { readBird } from "../src/parts/birds/load";
import {
	aboutIn,
	along,
	createPassing,
	keptOff,
	ROOM,
	wayBy,
	wintering,
	type Bird,
	type Haunt,
	type Passage,
	type Watcher,
} from "../src/parts/birds/passing";
import {
	BONES,
	ROW,
	writePoses,
	type BirdShape,
} from "../src/parts/birds/poses";
import { daylight } from "../src/parts/climate/atmosphere";
import { flightPassage } from "../src/themes/flight/birds";
import { roofAt, trainHaunt, trainPassage } from "../src/themes/train/birds";
import { buildChunk, landOf } from "../src/themes/train/city";
import { EYE } from "../src/themes/train/parts";
import { CHUNK, createRoute } from "../src/themes/train/route";
import { walkHaunt, walkPassage } from "../src/themes/walk/nature/birds";
import type { ViewName } from "../src/themes/walk/nature/kinds";
import { createLand } from "../src/themes/walk/nature/land";
import { createRoute as createPath } from "../src/themes/walk/nature/route";

const fileOf = (name: BirdName) =>
	join(import.meta.dirname, `../src/parts/birds/assets/${name}.glb`);
const read = (name: BirdName) =>
	readBird(name, new Uint8Array(readFileSync(fileOf(name))).buffer);

/** Where a shape's corners are, metres from the eye, as the shader (../src/parts/birds/glsl.ts) puts them. */
function cornersIn(shape: BirdShape, row: Float32Array) {
	return Array.from({ length: shape.corners }, (_, corner) => {
		const p = [0, 0, 0];
		for (let i = 0; i < 4; i++) {
			const share = shape.weight[corner * 4 + i]!;
			const at = shape.bone[corner * 4 + i]! * 12;
			for (let r = 0; r < 3; r++) {
				const [x, y, z, w] = row.subarray(at + r * 4, at + r * 4 + 4);
				p[r]! +=
					share *
					(x! * shape.position[corner * 3]! +
						y! * shape.position[corner * 3 + 1]! +
						z! * shape.position[corner * 3 + 2]! +
						w!);
			}
		}
		return p as [number, number, number];
	});
}
const spread = (corners: number[][], axis: number) => {
	const values = corners.map((c) => c[axis]!);
	return Math.max(...values) - Math.min(...values);
};

test("each bird's file is small, holds its real size, and beats its wings alike on both sides", async () => {
	const across = {
		kite: 1.58,
		crow: 1.02,
		sparrow: 0.225,
		gull: 1.13,
		blacktail: 1.19,
	};
	for (const name of birdNames) {
		expect(statSync(fileOf(name)).size).toBeLessThanOrEqual(30 * 1024);
		const { shape, picture } = await read(name);
		expect(picture.type).toBe("image/webp");
		expect(picture.size).toBeGreaterThan(500);
		expect(shape.bones).toBeLessThanOrEqual(BONES);
		const shapes = { [name]: shape } as Record<BirdName, BirdShape>;
		const tips: number[] = [];
		let widest = 0;
		for (let i = 0; i < 24; i++) {
			const row = new Float32Array(ROW);
			writePoses(
				[
					{
						name,
						id: 0,
						at: [100, 20, -30],
						heading: 0,
						pitch: 0,
						bank: 0,
						size: 1,
						beat: i / 24,
						glide: 0,
						flap: 1,
					},
				],
				shapes,
				[100, 20, -30],
				row,
			);
			const corners = cornersIn(shape, row);
			widest = Math.max(widest, spread(corners, 2));
			const right = corners.reduce((a, b) => (b[2] > a[2] ? b : a));
			const left = corners.reduce((a, b) => (b[2] < a[2] ? b : a));
			expect(Math.abs(right[1] - left[1])).toBeLessThan(across[name] * 0.02);
			tips.push(right[1]);
		}
		expect(widest).toBeGreaterThan(across[name] * 0.9);
		expect(widest).toBeLessThan(across[name] * 1.1);
		expect(Math.max(...tips) - Math.min(...tips)).toBeGreaterThan(
			across[name] * 0.2,
		);
	}
});

test("a bird heads, climbs, leans and shrinks as it is told, seen from the eye", async () => {
	const { shape } = await read("gull");
	const shapes = { gull: shape } as Record<BirdName, BirdShape>;
	const bird = {
		name: "gull" as const,
		id: 0,
		at: [1e6 + 50, 30, 2e6] as [number, number, number],
		heading: 0,
		pitch: 0,
		bank: 0,
		size: 1,
		beat: 0,
		glide: 0.3,
		flap: 0,
	};
	const seen = (change: Partial<typeof bird>) => {
		const row = new Float32Array(ROW);
		const rows = writePoses(
			[{ ...bird, ...change }],
			shapes,
			[1e6, 10, 2e6],
			row,
		);
		expect(rows).toEqual([{ name: "gull", from: 0, count: 1 }]);
		return cornersIn(shape, row);
	};
	const level = seen({});
	const middle = (corners: number[][], axis: number) =>
		corners.reduce((sum, c) => sum + c[axis]!, 0) / corners.length;
	expect(middle(level, 0)).toBeCloseTo(50, 0);
	expect(middle(level, 1)).toBeCloseTo(20, 0);
	expect(spread(level, 2)).toBeGreaterThan(1);
	// Heading for +z its wings lie along x.
	const turned = seen({ heading: Math.PI / 2 });
	expect(spread(turned, 0)).toBeCloseTo(spread(level, 2), 3);
	expect(middle(turned, 2)).toBeCloseTo(middle(level, 0) - 50, 3);
	// Leaning right, the right wing (+z) goes down.
	const leaning = seen({ bank: 0.5 });
	const right = leaning.reduce((a, b) => (b[2] > a[2] ? b : a));
	const left = leaning.reduce((a, b) => (b[2] < a[2] ? b : a));
	expect(right[1]).toBeLessThan(left[1] - 0.3);
	// Climbing, its head (+x) goes up.
	const climbing = seen({ pitch: 0.5 });
	const head = climbing.reduce((a, b) => (b[0] > a[0] ? b : a));
	expect(head[1]).toBeGreaterThan(middle(climbing, 1) + 0.05);
	expect(spread(seen({ size: 0.25 }), 2)).toBeCloseTo(spread(level, 2) / 4, 3);
});

test("a way runs on without a jump, straight, round and straight again", () => {
	const way = {
		from: [5, -3] as const,
		y: 0,
		heading: 0.7,
		speed: 8,
		before: 6,
		round: 20,
		turn: -0.5,
		low: 0,
	};
	let last = along(way, 0);
	expect([last.x, last.z]).toEqual([5, -3]);
	for (let t = 0.05; t < 40; t += 0.05) {
		const now = along(way, t);
		const step = Math.hypot(now.x - last.x, now.z - last.z);
		expect(step).toBeCloseTo(8 * 0.05, 2);
		last = now;
	}
	expect(last.heading).toBeCloseTo(0.7 - 0.5 * 20, 6);
});

const open: Haunt = {
	birds: { kite: 1, crow: 1, sparrow: 1, gull: 1, blacktail: 1 },
	lively: 1,
	top: () => 0,
};
/** Watches for `seconds` as the eye goes along. */
function watch(
	passage: Passage,
	haunt: (x: number, z: number) => Haunt,
	eyeAt: (t: number) => Watcher,
	seconds: number,
	seed: number,
	each: (birds: Bird[], watcher: Watcher, t: number) => void,
) {
	const passing = createPassing(passage, seed);
	for (let t = 0; t < seconds; t += 1 / 24) {
		const watcher = eyeAt(t);
		passing.update(watcher, haunt(watcher.eye[0], watcher.eye[2]), 1 / 24);
		each(passing.birds(), watcher, t);
	}
	return passing;
}

test("birds come and go, some every so often, and never near the eye, however it turns", () => {
	for (const [passage, speed] of [
		[walkPassage, 1],
		[walkPassage, 7.5],
		[trainPassage, 22],
		[flightPassage, 60],
	] as const) {
		const kinds = new Set<BirdName>();
		let some = 0;
		let pictures = 0;
		let most = 0;
		watch(
			passage,
			() => open,
			(t) => {
				// The eye turns about, sharply at times.
				const yaw = 0.8 * Math.sin(t / 13);
				const forward = [Math.cos(yaw), Math.sin(yaw)] as const;
				return {
					eye: [speed * t, 2, 40 * Math.sin(t / 30)],
					forward,
					half: 0.75,
					velocity: [speed, 0],
				};
			},
			300,
			speed * 10,
			(birds, { eye }) => {
				pictures++;
				if (birds.length) some++;
				most = Math.max(most, birds.length);
				for (const { name, at, size } of birds) {
					kinds.add(name);
					const d = Math.hypot(...at.map((v, i) => v - eye[i]!));
					expect(d).toBeGreaterThanOrEqual(
						birdKinds[name].near * passage.distance - 1e-6,
					);
					expect(size).toBeGreaterThanOrEqual(0);
					expect(size).toBeLessThanOrEqual(1);
				}
			},
		);
		expect(kinds.size).toBeGreaterThanOrEqual(3);
		expect(most).toBeLessThanOrEqual(ROOM);
		// Often some, and often none.
		expect(some / pictures).toBeGreaterThan(0.3);
		expect(some / pictures).toBeLessThan(0.98);
	}
});

/** How far aside a bird is seen, as an angle, and how far off, metres. */
function seenFrom({ eye, forward }: Watcher, { at }: Bird) {
	const [x, y, z] = at.map((v, i) => v - eye[i]!) as [number, number, number];
	const d = Math.hypot(x, y, z);
	const ahead = x * forward[0] + z * forward[1];
	const aside = z * forward[0] - x * forward[1];
	return { d, side: Math.atan2(aside, ahead) };
}

test("they come into the picture from its edge or from far off, and fly on without a jump", () => {
	const half = 0.7;
	for (const [passage, speed] of [
		[walkPassage, 1],
		[trainPassage, 22],
		[flightPassage, 60],
	] as const) {
		let last = new Map<number, Bird>();
		let checked = 0;
		watch(
			passage,
			() => ({ ...open, birds: { gull: 1 } }),
			(t) => ({
				eye: [speed * t, 2, 0],
				forward: passage === trainPassage ? [0, -1] : [1, 0],
				half,
				velocity: [speed, 0],
			}),
			400,
			3,
			(birds, watcher) => {
				for (const bird of birds) {
					const before = last.get(bird.id);
					if (before) {
						const step = Math.hypot(
							...bird.at.map((v, i) => v - before.at[i]!),
						);
						// Its own speed and its sway, and as much of the eye's as it is carried along.
						expect(step).toBeLessThan(
							(birdKinds.gull.speed * 1.5 + 4 + speed * passage.along) / 24,
						);
						continue;
					}
					const { side } = seenFrom(watcher, bird);
					expect(Math.abs(side) > half || bird.size < 0.3).toBe(true);
					checked++;
				}
				last = new Map(birds.map((bird) => [bird.id, bird]));
			},
		);
		expect(checked).toBeGreaterThan(8);
	}
});

test("where the eye bends off, they keep as far from it as they meant to: they make way, or turn with it", () => {
	for (const [passage, speed, bend] of [
		// A bicycle on hairpins, and the flight between mountains.
		[walkPassage, 7.5, 0.3],
		[flightPassage, 70, 0.09],
	] as const) {
		let watched = 0;
		let close = 0;
		for (let seed = 1; seed <= 12; seed++) {
			let yaw = 0;
			let eye: [number, number, number] = [0, 2, 0];
			let last = new Map<number, number>();
			watch(
				passage,
				() => ({ ...open, birds: { gull: 1, crow: 1 } }),
				(t) => {
					// Round one way for a while, then the other.
					yaw += (bend * Math.sign(Math.sin(t / 5))) / 24;
					const forward = [Math.cos(yaw), Math.sin(yaw)] as const;
					const velocity = [forward[0] * speed, forward[1] * speed] as const;
					eye = [eye[0] + velocity[0] / 24, 2, eye[2] + velocity[1] / 24];
					return { eye, forward, half: 0.75, velocity };
				},
				240,
				seed,
				(birds, watcher) => {
					const now = new Map<number, number>();
					for (const bird of birds) {
						const { d, side } = seenFrom(watcher, bird);
						now.set(bird.id, side);
						if (Math.abs(side) > 0.75) continue;
						watched++;
						// (One pushed off by `keptOff`, for it was within `near`, is put nearer than this.)
						if (d < birdKinds[bird.name].near * passage.distance * 1.2) close++;
						const before = last.get(bird.id);
						if (before === undefined) continue;
						const degrees = (Math.abs(side - before) * 24 * 180) / Math.PI;
						expect(degrees).toBeLessThan(45);
					}
					last = now;
				},
			);
		}
		expect(watched).toBeGreaterThan(5000);
		expect(close / watched).toBeLessThan(0.0005);
	}
});

test("a flock the eye makes for turns aside before it comes near", () => {
	let watched = 0;
	let close = 0;
	for (let seed = 1; seed <= 40; seed++) {
		let eye: [number, number, number] = [0, 2, 0];
		let to: readonly [number, number] = [0, 0];
		watch(
			walkPassage,
			() => ({ ...open, birds: { crow: 1, gull: 1 } }),
			() => {
				eye = [eye[0] + (to[0] * 7.5) / 24, 2, eye[2] + (to[1] * 7.5) / 24];
				return {
					eye,
					forward: [1, 0],
					half: 0.8,
					velocity: [to[0] * 7.5, to[1] * 7.5],
				};
			},
			60,
			seed,
			(birds) => {
				const [first] = birds;
				if (!first) return;
				// Straight for one of them, where it will be in a while.
				const x = first.at[0] + Math.cos(first.heading) * 25 - eye[0];
				const z = first.at[2] + Math.sin(first.heading) * 25 - eye[2];
				const d = Math.hypot(x, z) || 1;
				to = [x / d, z / d];
				for (const { name, at } of birds) {
					watched++;
					if (
						Math.hypot(...at.map((v, i) => v - eye[i]!)) <
						birdKinds[name].near * 1.2
					)
						close++;
				}
			},
		);
	}
	expect(watched).toBeGreaterThan(5000);
	// (Hunted like that it cannot always; not one in four pictures, as it would be otherwise.)
	expect(close / watched).toBeLessThan(0.08);
});

test("after a long wait, the page hidden, they are still where birds fly", () => {
	let stayed = 0;
	for (let seed = 1; seed <= 60; seed++) {
		const passing = createPassing(trainPassage, seed);
		const haunt = { ...open, birds: { gull: 1, kite: 1 } };
		const at = (t: number): Watcher => ({
			eye: [22 * t, 2, 0],
			forward: [0, -1],
			half: 0.7,
			velocity: [22, 0],
		});
		let t = 0;
		for (; t < 20 + seed; t += 1 / 24) passing.update(at(t), haunt, 1 / 24);
		passing.update(at(t), haunt, 600);
		for (const { at: place } of passing.birds()) {
			stayed++;
			expect(place[1]).toBeGreaterThan(0);
			expect(place[1]).toBeLessThan(120);
		}
	}
	expect(stayed).toBeGreaterThan(50);
});

test("a dusk or a shower puts off the next, and they come as before once it is over", () => {
	const watcher: Watcher = {
		eye: [0, 2, 0],
		forward: [1, 0],
		half: 0.8,
		velocity: [1, 0],
	};
	for (let seed = 1; seed <= 10; seed++) {
		const passing = createPassing(walkPassage, seed);
		for (let t = 0; t < 600; t += 0.25)
			passing.update(watcher, { ...open, lively: 0.06 }, 0.25);
		let wait = 0;
		for (; wait < 200 && !passing.birds().length; wait += 0.25)
			passing.update(watcher, open, 0.25);
		expect(wait).toBeLessThan(90);
	}
});

test("a flock rises over what it was not known to meet", () => {
	// Nothing stood there when it came; now there is a hill everywhere.
	const passing = createPassing(walkPassage, 2);
	const watcher: Watcher = {
		eye: [0, 2, 0],
		forward: [1, 0],
		half: 0.8,
		velocity: [0, 0],
	};
	const haunt = { ...open, birds: { crow: 1 } };
	for (let t = 0; t < 200 && !passing.birds().length; t += 0.25)
		passing.update(watcher, haunt, 0.25);
	const ids = new Set(passing.birds().map(({ id }) => id));
	expect(ids.size).toBeGreaterThan(0);
	for (let t = 0; t < 5; t += 1 / 24)
		passing.update(watcher, { ...haunt, top: () => 30 }, 1 / 24);
	const same = passing.birds().filter(({ id }) => ids.has(id));
	expect(same.length).toBeGreaterThan(0);
	for (const { at } of same) expect(at[1]).toBeGreaterThan(30);
});

test("a way clears whatever stands below it, and none is found where that would be too high", () => {
	const watcher: Watcher = {
		eye: [0, 2, 0],
		forward: [1, 0],
		half: 0.8,
		velocity: [1, 0],
	};
	const random = createRandom(4);
	let found = 0;
	for (let i = 0; i < 300; i++) {
		const top = (x: number) => (x > 60 ? 18 : 3);
		const way = wayBy(
			birdKinds.crow,
			10,
			watcher,
			{ top },
			walkPassage,
			random,
		);
		if (!way) continue;
		found++;
		for (let t = 0; t < 40; t += 1.5)
			expect(way.y).toBeGreaterThanOrEqual(
				top(along(way, t).x) > 3 && insideReach(way, t) ? 18 + 6 : 3 + 6,
			);
	}
	expect(found).toBeGreaterThan(20);
	for (let i = 0; i < 100; i++)
		expect(
			wayBy(
				birdKinds.crow,
				10,
				watcher,
				{ top: () => 80 },
				walkPassage,
				random,
			),
		).toBeUndefined();
	/** Whether it is still where its way was looked at: within the picture or just out of it. */
	function insideReach(way: Parameters<typeof along>[0], t: number) {
		const { x, z } = along(way, t);
		return Math.hypot(x, z) < 200 && x > 0 && Math.abs(z) < x;
	}
});

test("being pushed off runs smoothly from its place to the nearest it may be", () => {
	expect(keptOff(100, 50)).toBe(100);
	expect(keptOff(70, 50)).toBeCloseTo(70, 6);
	expect(keptOff(0, 50)).toBe(50);
	for (let d = 0; d < 100; d++)
		expect(keptOff(d + 1, 50)).toBeGreaterThanOrEqual(keptOff(d, 50));
});

test("they roost at night, sit out the rain, and the common gull only winters here", () => {
	const fine = { night: 0, rain: 0, snow: 0, fog: 0 };
	expect(aboutIn(fine)).toBe(1);
	expect(aboutIn({ ...fine, night: 1 })).toBe(0);
	expect(aboutIn({ ...fine, rain: 1 })).toBe(0);
	expect(aboutIn({ ...fine, snow: 1 })).toBe(0);
	expect(aboutIn({ ...fine, rain: 0.35 })).toBeGreaterThan(0.6);
	expect(wintering(3.5)).toBe(1);
	expect(wintering(0)).toBeGreaterThan(0.5);
	expect(wintering(1.5)).toBe(0);
	let any = 0;
	watch(
		walkPassage,
		() => ({ ...open, lively: 0 }),
		() => ({ eye: [0, 2, 0], forward: [1, 0], half: 0.8, velocity: [0, 0] }),
		120,
		1,
		(birds) => {
			any += birds.length;
		},
	);
	expect(any).toBe(0);
});

const noon = (month: number) => daylight(new Date(2026, month, 15, 12));

test("the walk's birds suit the country: gulls by the sea, none of them inland", () => {
	const summer = noon(6);
	const winter = noon(0);
	const land = createLand(createPath(3));
	/** The birds round the middle of the first scene with that far view well about it. */
	const birds = (view: ViewName, under: number, light: typeof summer) => {
		for (const visit of land.route.between(0, 20_000)) {
			const { x } = land.route.at((visit.from + visit.to) / 2);
			if (land.viewsAt(x).share(view) > 0.99)
				return walkHaunt(land, x, under, light).birds;
		}
		throw new Error(`no ${view}`);
	};
	const shore = birds("seaside", 0, summer);
	expect(shore.blacktail).toBeGreaterThan(shore.crow!);
	expect(shore.gull).toBe(0);
	expect(birds("seaside", 0, winter).gull).toBeGreaterThan(1);
	const field = birds("highland", 0, winter);
	expect(field.gull).toBe(0);
	expect(field.blacktail).toBe(0);
	expect(field.sparrow).toBeGreaterThan(1);
	expect(birds("valley", 1, winter).sparrow).toBe(0);
});

test("the train's birds keep over the roofs of the town that stands there", () => {
	const route = createRoute(42, "city");
	const land = landOf(route);
	const chunks = new Map(
		[0, 1, 2, 3, 4, 5].map((index) => [index, buildChunk(route, index)]),
	);
	const haunt = trainHaunt(land, (index) => chunks.get(index), 200, noon(4));
	expect(haunt.birds.crow).toBeGreaterThan(haunt.birds.kite!);
	expect(haunt.birds.blacktail).toBe(0);
	const chunk = chunks.get(2)!;
	let houses = 0;
	for (let i = 0; i < chunk.box.length; i += 18) {
		const [x, base, z, lean, , tall] = chunk.box.subarray(i, i + 6);
		// (A strut that leans is lower than it is long.)
		if (Math.abs(lean!) > 0.02) continue;
		if (z! > -12 || z! < -320 || x! < 0 || x! >= CHUNK) continue;
		houses++;
		expect(roofAt(chunk, x!, z!)).toBeGreaterThan(base! + tall! - 0.01);
		expect(haunt.top(2 * CHUNK + x!, z!)).toBeGreaterThan(base! + tall! - 0.01);
	}
	expect(houses).toBeGreaterThan(20);
	// Some find a way over it.
	const random = createRandom(8);
	let found = 0;
	for (let i = 0; i < 200; i++)
		if (
			wayBy(
				birdKinds.crow,
				10,
				{
					eye: [200, EYE, 0],
					forward: [0, -1],
					half: 0.68,
					velocity: [22, 0],
				},
				haunt,
				trainPassage,
				random,
			)
		)
			found++;
	expect(found).toBeGreaterThan(5);
});
