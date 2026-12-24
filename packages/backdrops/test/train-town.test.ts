import { expect, test } from "bun:test";
import {
	frontOf,
	isMidrise,
	midrises,
	roofOf,
} from "../src/parts/buildings/plan";
import { designs, drawSigns, SHEET } from "../src/parts/buildings/sign-sheet";
import { facesOf } from "../src/parts/buildings/signs";
import { Kind, STRIDE } from "../src/parts/buildings/writer";
import { buildChunk } from "../src/themes/train/city";
import { CELL, createLayout, type Site } from "../src/themes/train/layout";
import { EYE } from "../src/themes/train/parts";
import type { TrainLandscape } from "../src/themes/train/environment";
import { CHUNK, createRoute } from "../src/themes/train/route";

/** Forty kilometres of three lines, cell by cell. */
const seeds = [2, 7, 42];
const cells = Math.floor(40_000 / CELL);
const towns = new Map<TrainLandscape, Site[][]>();
function sites(landscape: TrainLandscape) {
	const known = towns.get(landscape);
	if (known) return known;
	const town = seeds.flatMap((seed) => {
		const layout = createLayout(createRoute(seed, landscape));
		return Array.from({ length: cells }, (_, cell) =>
			layout.lots(cell * CELL, (cell + 1) * CELL),
		);
	});
	towns.set(landscape, town);
	return town;
}
const nearby = (landscape: TrainLandscape) =>
	sites(landscape)
		.flat()
		.filter((lot) => lot.plan && lot.front > -60);

test("the city's buildings of four to six floors are of eleven kinds, none of them more than a fifth", () => {
	const kinds = new Map<string, number>();
	let all = 0;
	for (const { plan } of nearby("city")) {
		if (!plan || !isMidrise(plan)) continue;
		kinds.set(plan.type, (kinds.get(plan.type) ?? 0) + 1);
		all++;
	}
	expect(all).toBeGreaterThan(5000);
	expect([...kinds.keys()].sort()).toEqual([...midrises].sort());
	for (const count of kinds.values()) {
		expect(count / all).toBeLessThan(0.2);
		expect(count / all).toBeGreaterThan(0.02);
	}
});

test("three or four in ten of the city's near buildings have signs; in a suburb only those along the main road", () => {
	const near = nearby("city");
	const signed = near.filter((lot) => facesOf(lot.plan!.signs).length);
	expect(signed.length / near.length).toBeGreaterThan(0.3);
	expect(signed.length / near.length).toBeLessThan(0.4);
	for (const lot of nearby("suburb"))
		if (lot.district === "suburb" && facesOf(lot.plan!.signs).length)
			expect(lot.corner).not.toBe(0);
});

test("boards between two floors go along half the wall to nine tenths of it", () => {
	let [all, short] = [0, 0];
	for (const { plan } of nearby("city")) {
		const row = plan?.signs.boards;
		if (!plan || !row) continue;
		const [a, b] = [row[0]!, row.at(-1)!];
		const share = (b.x + b.w / 2 - (a.x - a.w / 2)) / frontOf(plan).w;
		expect(share).toBeLessThan(0.901);
		for (const { h } of row) expect(h).toBeLessThan(1.101);
		all++;
		if (share < 0.499) short++;
	}
	expect(all).toBeGreaterThan(1000);
	expect(short / all).toBeLessThan(0.05);
});

test("no two houses wall to wall are of one kind of four to six floors, or have one design", () => {
	for (const landscape of ["city", "suburb"] as const)
		for (const lots of sites(landscape))
			for (const [i, lot] of lots.entries()) {
				const before = lots[i - 1];
				if (!before?.plan || !lot.plan || before.row !== lot.row) continue;
				if (isMidrise(before.plan) && isMidrise(lot.plan))
					expect(lot.plan.type).not.toBe(before.plan.type);
				const theirs = facesOf(before.plan.signs).map((face) => face.design);
				for (const { design } of facesOf(lot.plan.signs))
					expect(theirs).not.toContain(design);
			}
});

test("schools, hospitals, town halls and estates have blocks to themselves, past the first row", () => {
	for (const [landscape, least] of [
		["city", 3],
		["suburb", 4],
	] as const) {
		const lots = sites(landscape).flat();
		const own = lots.filter((lot) => lot.ground);
		expect(new Set(own.map((lot) => lot.ground)).size).toBeGreaterThanOrEqual(
			least,
		);
		for (const lot of own) expect(lot.front).toBeLessThanOrEqual(-35);
	}
});

test("a hoarding is seen from straight before it: no building hides a fifth of its picture", () => {
	let seen = 0;
	for (const seed of seeds) {
		const route = createRoute(seed, "city");
		const layout = createLayout(route);
		for (const lot of layout.lots(0, 9000)) {
			const plan = lot.plan;
			const hoarding = plan?.signs.hoarding;
			if (!plan || !hoarding || lot.u < 0.12) continue;
			expect(lot.rear).toBe(false);
			const bottom = roofOf(plan) + 1.1;
			const z = plan.z + plan.d / 2 - 0.3;
			// What stands before it, however small, but for what one sees through.
			const walls: number[][] = [];
			const index = Math.floor(plan.x / CHUNK);
			for (const at of [index - 1, index, index + 1]) {
				const { box, cylinder } = buildChunk(route, at);
				for (const values of [box, cylinder])
					for (let i = 0; i < values.length; i += STRIDE) {
						const [x, y, deep, turn, w, h, d, kind] = values.subarray(i, i + 8);
						if (
							kind === Kind.fence ||
							kind === Kind.glow ||
							turn ||
							deep! > -12 ||
							deep! + d! / 2 <= z + 1
						)
							continue;
						walls.push([at * CHUNK + x!, y!, deep!, w!, h!, d!]);
					}
			}
			let hidden = 0;
			const across = 12;
			const up = 6;
			for (let i = 0; i < across; i++)
				for (let k = 0; k < up; k++) {
					const dx = ((i + 0.5) / across - 0.5) * hoarding.w;
					const y = bottom + ((k + 0.5) / up) * hoarding.h;
					if (
						walls.some(([x, base, deep, w, h, d]) =>
							[deep! + d! / 2, deep! - d! / 2].some((plane) => {
								const share = plane / z;
								const height = EYE + (y - EYE) * share;
								return (
									Math.abs(plan.x + dx * share - x!) < w! / 2 &&
									height > base! &&
									height < base! + h!
								);
							}),
						)
					)
						hidden++;
				}
			expect(hidden / (across * up)).toBeLessThan(0.2);
			seen++;
		}
	}
	expect(seen).toBeGreaterThan(40);
}, 60_000);

test("either side of a chunk's edge is the same town, whichever is built first", () => {
	const up = createRoute(42, "city");
	const down = createRoute(42, "city");
	const count = 14;
	const forward = Array.from({ length: count }, (_, i) => buildChunk(up, i));
	const back = Array.from({ length: count }, (_, i) =>
		buildChunk(down, count - 1 - i),
	).reverse();
	expect(back).toEqual(forward);
});

test("every design has a place of its own on the sheet, and dots of two sizes or more, or an emblem", () => {
	for (const [i, [x, y, w, h]] of designs.entries()) {
		expect(x + w).toBeLessThanOrEqual(SHEET[0]);
		expect(y + h).toBeLessThanOrEqual(SHEET[1]);
		for (const [ox, oy, ow, oh] of designs.slice(i + 1))
			expect(
				Math.min(x + w, ox + ow) > Math.max(x, ox) &&
					Math.min(y + h, oy + oh) > Math.max(y, oy),
			).toBe(false);
	}
	// What is drawn within each design's clip, told by a pen that only writes down.
	const drawn: { sizes: Set<number>; other: number }[] = [];
	const pen = new Proxy({} as Record<string, unknown>, {
		get: (_, name) => {
			if (name === "clip")
				return () => drawn.push({ sizes: new Set(), other: 0 });
			if (name === "arc")
				return (_x: number, _y: number, r: number) => {
					if (pen.fillStyle === "#f00") drawn.at(-1)?.sizes.add(r);
				};
			if (String(name).startsWith("create"))
				return () => ({ addColorStop() {} });
			if (name === "fillStyle") return style;
			return () => {
				const last = drawn.at(-1);
				if (last && style !== "#f00" && name === "fill") last.other++;
			};
		},
		set: (_, name, value) => {
			if (name === "fillStyle") style = value;
			return true;
		},
	});
	let style: unknown;
	drawSigns(pen as unknown as CanvasRenderingContext2D);
	expect(drawn).toHaveLength(designs.length);
	for (const { sizes, other } of drawn)
		expect(sizes.size >= 2 || other > 0).toBe(true);
});
