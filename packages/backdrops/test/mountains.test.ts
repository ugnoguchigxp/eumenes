import { expect, test } from "bun:test";
import { MASSIF, erode } from "../src/parts/mountains/erosion";
import { meet, rangeHeight } from "../src/parts/mountains/height";
import { mountainKinds, type MountainName } from "../src/parts/mountains/kinds";
import {
	FOOT,
	SITES,
	everywhere,
	fitting,
	largest,
	siteIn,
	sitesAround,
	type Layout,
} from "../src/parts/mountains/layout";
import { HEIGHTS, half, mapsOf } from "../src/parts/mountains/maps";
import {
	AROUND,
	UP,
	skylineBand,
	skylineStock,
} from "../src/parts/mountains/skyline";
import { createRangeTextures } from "../src/parts/mountains/textures";

const names = Object.keys(mountainKinds) as MountainName[];
/** Coarse mountains: the same steps, less waiting. */
const coarse = new Map(
	names.map((name) => [name, erode(mountainKinds[name], 7, 256)]),
);
const top = (h: Float32Array) => h.reduce((a, b) => Math.max(a, b), 0);

test("the same seed makes the same mountain, another seed another", () => {
	const kind = mountainKinds.range;
	expect(erode(kind, 7, 128).height).toEqual(erode(kind, 7, 128).height);
	expect(erode(kind, 7, 128).height).not.toEqual(erode(kind, 8, 128).height);
});

test("every kind stands on flat land: 0 all round its square, no holes, near its own height", () => {
	for (const [name, { size: n, height: h }] of coarse) {
		for (let i = 0; i < n; i++)
			for (const at of [i, (n - 1) * n + i, i * n, i * n + n - 1])
				expect(h[at], name).toBe(0);
		expect(h.every((v) => Number.isFinite(v) && v >= 0)).toBe(true);
		const kind = mountainKinds[name];
		const asked = kind.cap || kind.peak;
		expect(top(h), name).toBeGreaterThan(asked * 0.6);
		expect(top(h), name).toBeLessThan(asked * 1.35);
	}
});

test("rivers shaped the uplifted kinds: nearly every point has a way down to the foot", () => {
	for (const name of ["range", "wall", "horn"] as const) {
		const { size: n, height: h } = coarse.get(name)!;
		let land = 0;
		let pits = 0;
		for (let y = 1; y < n - 1; y++)
			for (let x = 1; x < n - 1; x++) {
				const i = y * n + x;
				if (h[i]! < 5) continue;
				land++;
				let lowest = Infinity;
				for (let b = -1; b <= 1; b++)
					for (let a = -1; a <= 1; a++)
						if (a || b) lowest = Math.min(lowest, h[i + b * n + a]!);
				if (lowest > h[i]!) pits++;
			}
		expect(pits / land, name).toBeLessThan(0.01);
	}
});

test("every kind's foot lies within the reach the layouts count on", () => {
	for (const [name, { size: n, height: h }] of coarse) {
		let foot = 0;
		for (let i = 0; i < n * n; i++)
			if (h[i]! > 1)
				foot = Math.max(
					foot,
					Math.hypot((i % n) + 0.5 - n / 2, ((i / n) | 0) + 0.5 - n / 2) / n,
				);
		expect(foot, name).toBeLessThan(FOOT);
	}
});

test("the pictures hold the height, its slope and its standing above the land round it", () => {
	for (const n of [512, 1024]) {
		const massif = {
			size: n,
			height: Float32Array.from(
				{ length: n * n },
				(_, i) =>
					300 + 200 * Math.sin((i % n) / 40) * Math.cos(((i / n) | 0) / 55),
			),
		};
		const { levels, height } = mapsOf(massif);
		expect(levels.length).toBe(Math.log2(n) + 1);
		levels.forEach((level, i) => expect(level.length).toBe((n >> i) ** 2 * 4));
		expect(height.length).toBe(HEIGHTS ** 2);
		const at = (n / 2 - 12) * n + n / 2 - 32;
		const slope =
			(massif.height[at + 1]! - massif.height[at - 1]!) / ((2 * MASSIF) / n);
		expect(levels[0]![at * 4]).toBe(half(massif.height[at]!));
		expect(levels[0]![at * 4 + 1]).toBe(half(slope));
	}
});

test("a half float's bits", () => {
	expect(half(0)).toBe(0);
	expect(half(1)).toBe(0x3c00);
	expect(half(-2)).toBe(0xc000);
	expect(half(1536)).toBe(0x6600);
	expect(half(1e9)).toBe(0x7bff);
});

const heights = names.map((name) => coarse.get(name)!.height);
const often = (...some: MountainName[]) =>
	names.map((name) => (some.includes(name) ? 1 : 0));
const range = everywhere({
	seed: 3,
	cell: 4600,
	often: often("range", "horn", "volcano"),
	size: [0.85, 1.05],
	tall: [0.8, 1.2],
});

test("a layout sets down only its own kinds, and all of them", () => {
	const seen = new Set<string>();
	for (let i = -8; i < 8; i++)
		for (let j = -8; j < 8; j++) seen.add(names[siteIn(range, i, j)!.which]!);
	expect([...seen].sort()).toEqual(["horn", "range", "volcano"]);
});

test("mountains too large to be seen from the next cell are refused", () => {
	const all = { seed: 1, cell: 3000, often: [1], tall: [1, 1] } as const;
	const most = largest(3000);
	expect(() => everywhere({ ...all, size: [0.2, most] })).not.toThrow();
	expect(() => everywhere({ ...all, size: [0.2, most * 1.01] })).toThrow();
});

/** The most the land rises over a centimetre, along slanting lines and across the cells' edges. */
function steps(layout: Layout) {
	const at = (x: number, z: number) => rangeHeight(layout, heights, x, z);
	let step = 0;
	let highest = 0;
	for (let i = -4000; i < 4000; i++) {
		const [x, z] = [i * 7.3, 900 + i * 3.1];
		const here = at(x, z);
		highest = Math.max(highest, here);
		step = Math.max(step, Math.abs(at(x + 0.01, z) - here));
	}
	for (let i = -6; i < 6; i++)
		for (let z = 0; z < layout.cell; z += 23) {
			const edge = i * layout.cell;
			step = Math.max(
				step,
				Math.abs(at(edge - 0.005, z) - at(edge + 0.005, z)),
			);
		}
	return { step, highest };
}

test("the range runs on without a step, across the cells' edges too", () => {
	const { step, highest } = steps(range);
	expect(highest).toBeGreaterThan(700);
	// A cliff rises a few metres to the metre at most; a step would be far more over a centimetre.
	expect(step).toBeLessThan(0.1);
});

test("fitted in, mountains keep off what they must, shrink where it is narrow, and stand nowhere too small", () => {
	const wide = 900;
	const layout = fitting({
		seed: 5,
		cell: 3000,
		meet: 20,
		least: 0.15,
		wish: () => ({
			size: 0.8,
			often: often("old", "range"),
			tall: [1, 1],
			clear: 1,
		}),
		// A road along z = 0, kept clear to either side.
		room: (_, z) => Math.abs(z) - wide,
	});
	const sizes: number[] = [];
	for (let i = -20; i < 20; i++)
		for (let j = -3; j < 3; j++) {
			const site = siteIn(layout, i, j);
			if (!site) continue;
			const size = 1 / Math.hypot(site.c, site.s);
			sizes.push(size);
			expect(Math.abs(site.z) - size * 0.4 * MASSIF).toBeGreaterThan(wide - 1);
		}
	expect(sizes.length).toBeGreaterThan(100);
	expect(Math.min(...sizes)).toBeGreaterThanOrEqual(0.15);
	expect(Math.min(...sizes)).toBeLessThan(0.4);
	expect(Math.max(...sizes)).toBeCloseTo(largest(3000), 5);
	expect(steps(layout).step).toBeLessThan(0.1);
	const nowhere = fitting({
		seed: 5,
		cell: 3000,
		meet: 20,
		least: 0.15,
		wish: () => undefined,
		room: () => 1e6,
	});
	expect(siteIn(nowhere, 0, 0)).toBeUndefined();
	expect(rangeHeight(nowhere, heights, 1500, 1500)).toBe(0);
});

test("a mountain still being made is not there yet", () => {
	const none = names.map(() => undefined);
	expect(rangeHeight(range, none, 2300, 2300)).toBe(0);
});

test("two slopes meet smoothly, and a slope meeting flat land is left as it is", () => {
	expect(meet(0, 0, 40)).toBeCloseTo(0, 2);
	expect(meet(0, 300, 40)).toBeCloseTo(300, 2);
	expect(meet(300, 0, 40)).toBeCloseTo(300, 2);
	expect(meet(200, 200, 40)).toBeGreaterThan(200);
	// With no width the higher shows, even below 0.
	expect(meet(-1000, -30, 0)).toBeCloseTo(-30, 2);
});

test("the shaders get the same sites, counted from the eye's tile, and are told which cells are empty", () => {
	const { data, corner } = sitesAround(range, 50_000, -9_000, 49_152, -12_288);
	const i0 = Math.floor(50_000 / range.cell) - SITES / 2;
	const j0 = Math.floor(-9_000 / range.cell) - SITES / 2;
	expect(corner).toEqual([i0 * range.cell - 49_152, j0 * range.cell + 12_288]);
	const site = siteIn(range, i0 + 5, j0 + 9)!;
	const at = (9 * SITES + 5) * 8;
	expect(data[at]).toBeCloseTo(site.x - 49_152, 1);
	expect(data[at + 1]).toBeCloseTo(site.z + 12_288, 1);
	expect(data[at + 5]).toBe(site.which);
	expect(data[at + 6]).toBeCloseTo(site.tall, 5);
	const empty = sitesAround({ ...range, site: () => undefined }, 0, 0, 0, 0);
	for (let k = 0; k < SITES * SITES; k++)
		expect(empty.data[k * 8 + 5]).toBe(-1);
});

test("the far mountains stand all round the horizon, each distance's picture whole and meeting itself", () => {
	const far = skylineStock.map(
		({ kind, seed }) => erode(kind, seed, 128).height,
	);
	for (const band of [0, 1, 2]) {
		const picture = skylineBand(far, band);
		expect(picture.length).toBe(AROUND * UP * 4);
		let floating = 0;
		const crest = Array.from({ length: AROUND }, (_, i) => {
			let top = 0;
			while (top < UP && picture[(top * AROUND + i) * 4 + 3] === 255) top++;
			for (let row = top; row < UP; row++)
				if (picture[(row * AROUND + i) * 4 + 3] !== 0) floating++;
			return top;
		});
		// Nothing floats over the crest.
		expect(floating).toBe(0);
		expect(Math.max(...crest)).toBeGreaterThan(UP * 0.4);
		// No mountain is cut off by the picture's top.
		expect(crest.filter((top) => top === UP).length).toBeLessThan(
			AROUND * 0.02,
		);
		const jumps = crest.map((top, i) =>
			Math.abs(top - crest[(i + 1) % AROUND]!),
		);
		// Where the picture's ends meet it is no rougher than elsewhere.
		expect(jumps.at(-1)!).toBeLessThanOrEqual(Math.max(...jumps.slice(0, -1)));
		expect(Math.max(...jumps)).toBeLessThan(UP * 0.25);
	}
}, 30_000);

test("beside three.js the pictures and the places still go up as they lie, not upside down", () => {
	const wishes = new Map<string, unknown>();
	const sent: boolean[] = [];
	// Names stand for themselves, calls do nothing; what is sent up notes how it would be turned.
	const gl = new Proxy({} as Record<string, unknown>, {
		get: (_, name: string) => {
			if (/^[A-Z]/.test(name)) return name;
			if (name === "pixelStorei")
				return (wish: string, value: unknown) => wishes.set(wish, value);
			if (name.startsWith("texSubImage"))
				return () =>
					sent.push(
						[...wishes.values()].every((value) => value === false) &&
							wishes.size === 2,
					);
			return name === "isContextLost" ? () => false : () => ({});
		},
	}) as unknown as WebGL2RenderingContext;
	/** As three.js leaves them after a sign's letters or a picture of grass. */
	const beside = () => {
		wishes.set("UNPACK_FLIP_Y_WEBGL", true);
		wishes.set("UNPACK_PREMULTIPLY_ALPHA_WEBGL", true);
	};
	const layout = everywhere({
		seed: 3,
		cell: 7000,
		often: [1],
		size: [0.9, 1.1],
		tall: [1, 1],
	});
	const range = createRangeTextures(
		gl,
		[{ kind: mountainKinds.range, seed: 1, cells: 512 }],
		null,
		() => {},
	);
	beside();
	expect(range.aim(layout, 0, 0, 0, 0)).toBe(true);
	beside();
	range.take(0, {
		levels: [new Uint16Array(4)],
		height: new Float32Array(1),
	});
	expect(sent).toEqual([true, true]);
});
