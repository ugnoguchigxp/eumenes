import { beforeAll, expect, test } from "bun:test";
import { MASSIF, erode, type Massif } from "../src/parts/mountains/erosion";
import { mountainKinds, type MountainName } from "../src/parts/mountains/kinds";
import { everywhere, siteIn } from "../src/parts/mountains/layout";
import { HEIGHTS, mapsOf } from "../src/parts/mountains/maps";
import { rangeHeight } from "../src/parts/mountains/height";
import { plans } from "../src/themes/flight/ground";
import {
	cinderAt,
	craterGlsl,
	craterOf,
	lavaGlsl,
	stages,
	ventsNear,
} from "../src/parts/volcano";
import { FILLED } from "../src/parts/volcano/crater";
import { LAVA, LOST, lavaOf } from "../src/parts/volcano/lava";
import {
	firstCell,
	ownAt,
	stageAt,
	stageGlsl,
} from "../src/parts/volcano/stages";

/** The volcanoes the flight has in stock (../src/themes/flight/ground.ts), as fine as there. */
const kinds = [
	["volcano", 92],
	["gullied", 31],
	["breached", 17],
	["caldera", 203],
] as const satisfies [MountainName, number][];
const seeds = kinds.map(([, seed]) => seed);
const made = new Map<number, { massif: Massif; height: Float32Array }>();
beforeAll(() => {
	for (const [kind, seed] of kinds) {
		const massif = erode(mountainKinds[kind], seed, 1024);
		made.set(seed, { massif, height: mapsOf(massif).height });
	}
}, 120_000);

test("no volcano is at the same stage as any of its neighbours, and every stage is met equally often", () => {
	const met = new Map<string, number>();
	for (let i = -10; i < 10; i++)
		for (let j = -10; j < 10; j++) {
			const own = stageAt(i, j);
			met.set(own, (met.get(own) ?? 0) + 1);
			for (let a = -1; a <= 1; a++)
				for (let b = -1; b <= 1; b++)
					if (a || b) expect(stageAt(i + a, j + b)).not.toBe(own);
		}
	expect([...met.keys()].sort()).toEqual([...stages].sort());
	expect(new Set(met.values()).size).toBe(1);
});

test("the shaders, which count the cells from the first handed over, find the same stage and number, wherever the eye is", () => {
	// (As the GLSL has them.)
	const order = /int\[5\]\(([\d, ]+)\)/
		.exec(stageGlsl)![1]!
		.split(",")
		.map(Number);
	expect(stageGlsl).toContain("STAGES[(k.x + 2 * k.y) % 5]");
	expect(stageGlsl).toContain("float((k.x * 7 + k.y * 13) % 16) / 16.0");
	for (const [i0, j0] of [
		[-13, 4],
		[-12, 4],
		[7, -222],
		[1009, 80],
	] as const) {
		const [x0, y0] = firstCell(i0, j0);
		expect(Math.min(x0, y0)).toBeGreaterThanOrEqual(0);
		for (let kx = 0; kx < 16; kx += 5)
			for (let ky = 0; ky < 16; ky += 3) {
				const [x, y] = [x0 + kx, y0 + ky];
				expect(stages[order[(x + 2 * y) % 5]!]).toBe(stageAt(i0 + kx, j0 + ky));
				expect(((x * 7 + y * 13) % 16) / 16).toBe(ownAt(i0 + kx, j0 + ky));
			}
	}
});

test("a crater has walls that slope, not steps", () => {
	for (const [seed, { massif, height }] of made) {
		const { size: n, height: h } = massif;
		const cell = MASSIF / n;
		const { u, v } = craterOf(height);
		const [x0, y0] = [u, v].map((at) =>
			Math.round((at + MASSIF / 2) / cell - 0.5),
		) as [number, number];
		const reach = Math.round(450 / cell);
		let step = 0;
		for (let y = y0 - reach; y < y0 + reach; y++)
			for (let x = x0 - reach; x < x0 + reach; x++) {
				const i = y * n + x;
				step = Math.max(
					step,
					Math.abs(h[i + 1]! - h[i]!),
					Math.abs(h[i + n]! - h[i]!),
				);
			}
		expect(step, `seed ${seed}`).toBeLessThan(40);
	}
});

test("the crater is found: a hollow with a rim all round, higher than what fills it", () => {
	const n = HEIGHTS;
	const cell = MASSIF / n;
	for (const [seed, { height }] of made) {
		const { u, v, floor } = craterOf(height);
		const at = (x: number, y: number) =>
			height[
				Math.round((v + y + MASSIF / 2) / cell - 0.5) * n +
					Math.round((u + x + MASSIF / 2) / cell - 0.5)
			]!;
		expect(at(0, 0), `seed ${seed}`).toBe(floor);
		for (let k = 0; k < 24; k++) {
			const a = (k / 24) * Math.PI * 2;
			let rim = 0;
			for (let r = 100; r < 420; r += 20)
				rim = Math.max(rim, at(Math.cos(a) * r, Math.sin(a) * r));
			expect(rim, `seed ${seed}, way ${k}`).toBeGreaterThan(floor + FILLED);
		}
	}
});

const layout = everywhere({
	seed: 23,
	cell: 4000,
	often: [1, 1, 1, 1],
	size: [0.55, 0.85],
	tall: [0.6, 0.95],
	meet: 90,
});

/** Each of 48 ways out from a mountain's crater: how far it rises again past the lowest it has come to, metres. */
function risesAgain(height: Float32Array) {
	const cell = MASSIF / HEIGHTS;
	const { u, v } = craterOf(height);
	const at = (x: number) => Math.round((x + MASSIF / 2) / cell - 0.5);
	return Array.from({ length: 48 }, (_, k) => {
		const a = (k / 48) * Math.PI * 2;
		let [low, rise] = [Infinity, 0];
		for (let r = 420; r <= 1400; r += 16) {
			const h =
				height[at(v + Math.sin(a) * r) * HEIGHTS + at(u + Math.cos(a) * r)]!;
			low = Math.min(low, h);
			rise = Math.max(rise, h - low);
		}
		return rise;
	});
}

test("a volcano fallen in has walls all round its new cone; one that slid away is open, on one side only", () => {
	const walls = (seed: number) =>
		risesAgain(made.get(seed)!.height).map((rise) => rise > 30);
	expect(walls(203).filter(Boolean).length).toBe(48);
	const slid = walls(17);
	const open = slid.filter((wall) => !wall).length;
	expect(open).toBeGreaterThan(6);
	expect(open).toBeLessThan(24);
	// One gap: its two sides are the only places where wall and none meet.
	expect(slid.filter((wall, k) => wall !== slid[(k + 1) % 48]).length).toBe(2);
	// A plain cone only falls away, but for a gully here and there.
	for (const seed of [92, 31])
		expect(walls(seed).filter(Boolean).length, `seed ${seed}`).toBeLessThan(8);
});

test("cinder cones stand whole within their cells, no steeper than about 45 degrees", () => {
	let cones = 0;
	let highest = 0;
	let steepest = 0;
	for (let x = 4; x < 4096; x += 16)
		for (let z = 4; z < 4096; z += 16) {
			const h = cinderAt(x, z, 3, -7, 0);
			expect(h).toBeGreaterThanOrEqual(0);
			if (h === 0) continue;
			cones++;
			highest = Math.max(highest, h);
			steepest = Math.max(
				steepest,
				Math.hypot(
					cinderAt(x + 1, z, 3, -7, 0) - h,
					cinderAt(x, z + 1, 3, -7, 0) - h,
				),
			);
		}
	expect(cones).toBeGreaterThan(0);
	expect(highest).toBeGreaterThan(30);
	expect(highest).toBeLessThan(140);
	expect(steepest).toBeLessThan(1.1);
	// None reaches the edge of a tile, where the next one's numbers begin.
	for (let at = 0; at < 4096; at += 8) {
		expect(cinderAt(0, at, 5, 2, 0)).toBe(0);
		expect(cinderAt(4096, at, 5, 2, 0)).toBe(0);
		expect(cinderAt(at, 0, 5, 2, 0)).toBe(0);
	}
});

test("no cinder cone stands in a volcano's crater, not even the lowest one's", () => {
	const sizes: number[] = [];
	for (let i = -40; i < 40; i++)
		for (let j = -40; j < 40; j++)
			sizes.push(siteIn(plans.volcano, i, j)?.tall ?? 1);
	for (const [seed, { height }] of made) {
		const lowest = craterOf(height).floor * Math.min(...sizes);
		for (let x = 4; x < 4096; x += 32)
			for (let z = 4; z < 4096; z += 32)
				expect(cinderAt(x, z, 3, -7, lowest), `seed ${seed}`).toBe(0);
	}
});

test("the vents stand over the craters as the layout turns, mirrors and sizes the mountains", () => {
	const heights = seeds.map((seed) => made.get(seed)!.height);
	const vents = ventsNear(layout, heights.map(craterOf), 900, -3100, 4);
	expect(vents.length).toBe(81);
	expect(vents.map(({ off }) => off)).toEqual(
		vents.map(({ off }) => off).toSorted((a, b) => a - b),
	);
	expect(new Set(vents.map(({ key }) => key)).size).toBe(vents.length);
	for (const { key, x, z, y, stage, size } of vents) {
		const [i, j] = key.split(",").map(Number) as [number, number];
		expect(stage).toBe(stageAt(i, j));
		const { tall } = siteIn(layout, i, j)!;
		const floor = rangeHeight(layout, heights, x, z);
		const filled = stage === "steaming" ? 0 : FILLED * tall;
		// (The heights lie cells apart, and a neighbour's foot may lift the floor a little.)
		expect(Math.abs(y - floor - filled), key).toBeLessThan(14);
		expect(size).toBeGreaterThanOrEqual(0.55 - 1e-9);
		expect(size).toBeLessThanOrEqual(0.85 + 1e-9);
	}
});

test("lava runs down from under the rim, hot and long cold, cooling on its way, and stays on its mountain", () => {
	const n = LAVA;
	const cell = MASSIF / n;
	for (const [seed, { height }] of made) {
		const picture = lavaOf(height, seed);
		expect(picture).toEqual(lavaOf(height, seed));
		const { u, v } = craterOf(height);
		const hot: { off: number; heat: number; high: number }[] = [];
		let cold = 0;
		for (let k = 0; k < n * n; k++) {
			const [x, y] = [k % n, (k / n) | 0];
			const some = picture[k * 3]! + picture[k * 3 + 2]!;
			if (Math.min(x, y, n - 1 - x, n - 1 - y) === 0) expect(some).toBe(0);
			if (picture[k * 3 + 2]! > 128) cold++;
			if (picture[k * 3]! > 128)
				hot.push({
					off: Math.hypot(
						(x + 0.5) * cell - MASSIF / 2 - u,
						(y + 0.5) * cell - MASSIF / 2 - v,
					),
					heat: picture[k * 3 + 1]! / 255,
					high: height[k]!,
				});
		}
		// (Neither a thread nor a coat all over.)
		expect(hot.length / n ** 2, `seed ${seed}`).toBeGreaterThan(0.0008);
		expect(hot.length / n ** 2, `seed ${seed}`).toBeLessThan(0.03);
		expect(cold, `seed ${seed}`).toBeGreaterThan(hot.length);
		hot.sort((a, b) => a.off - b.off);
		const mean = (part: typeof hot, key: "heat" | "high") =>
			part.reduce((all, one) => all + one[key], 0) / part.length;
		const third = Math.floor(hot.length / 3);
		const [near, far] = [hot.slice(0, third), hot.slice(-third)];
		expect(hot[0]!.off, `seed ${seed}`).toBeGreaterThan(200);
		expect(mean(near, "heat")).toBeGreaterThan(mean(far, "heat") + 0.15);
		expect(mean(near, "high")).toBeGreaterThan(mean(far, "high") + 200);
		expect(Math.min(...hot.map(({ heat }) => heat))).toBeGreaterThan(
			1 - LOST - 0.01,
		);
	}
}, 30_000);

test("the shaders' pieces are whole", () => {
	const pieces = craterGlsl([-1, 0, 1]) + lavaGlsl;
	expect(pieces).not.toMatch(/NaN|undefined|Infinity/);
	expect(pieces).toContain("Hollow hollowAt(vec2 p)");
	expect(pieces).toContain("Volcanic volcanicAt(");
});
