import { expect, test } from "bun:test";
import { createLand, FOOT, WATER } from "../src/themes/train/land";
import { setTrainMassif, trainStock } from "../src/themes/train/ranges";
import { createRoute, landscapes } from "../src/themes/train/route";
import {
	buildTile as buildTrainTile,
	far,
	near,
} from "../src/themes/train/terrain";
import { createRoad } from "../src/themes/walk/road";
import {
	rangeShare,
	setWalkMassif,
	walkStock,
} from "../src/themes/walk/ranges";
import { buildTile as buildWalkTile, rings } from "../src/themes/walk/terrain";
import { createWorld, walkLands } from "../src/themes/walk/world";
import { raiseCoarse } from "./coarse-mountains";

raiseCoarse(walkStock, setWalkMassif);
raiseCoarse(trainStock, setTrainMassif);

test("on a walk the big mountains leave the land the road wanders in as it is, and the sea open", () => {
	let highest = 0;
	for (const land of walkLands) {
		const world = createWorld(12, land);
		for (let x = 0; x < 12_000; x += 311) {
			const place = world.placeAt(x);
			for (let z = -1050; z <= 1050; z += 70)
				expect(world.heightAt(x, z)).toBe(world.landAt(x, z, place, 0));
			for (const z of [-4000, -2500, 2500, 4000]) {
				const share = rangeShare(x, z, place);
				if (place.sea > 0.99 && place.side * z + place.shore < 0)
					expect(share).toBeLessThan(0.01);
				highest = Math.max(
					highest,
					world.heightAt(x, z) - world.landAt(x, z, place, 0),
				);
			}
		}
	}
	expect(highest).toBeGreaterThan(300);
}, 30_000);

/** The ground's slope as the shaders put it together, against the grid's own. */
function slopesOf(
	{ normal, range }: { normal: Float32Array; range: Float32Array },
	v: number,
) {
	return {
		share: range[v * 3]!,
		rest: [range[v * 3 + 1]!, range[v * 3 + 2]!],
		whole: [
			-normal[v * 3]! / normal[v * 3 + 1]!,
			-normal[v * 3 + 2]! / normal[v * 3 + 1]!,
		],
	};
}

test("ground without mountains keeps the slope of its grid; where they stand the rest is told apart", () => {
	const world = createWorld(12, "plain");
	const road = createRoad(world, 12);
	const route = createRoute(42, "mountains");
	const land = createLand(route);
	const tiles = [
		...rings.flatMap((ring) => [
			buildWalkTile(world, road, ring, 0, 0),
			buildWalkTile(world, road, ring, 0, 1),
		]),
		buildTrainTile(land, near, 3),
		buildTrainTile(land, far, 1),
	];
	let plain = 0;
	let raised = 0;
	for (const tile of tiles)
		for (let v = 0; v < tile.range.length / 3; v++) {
			const { share, rest, whole } = slopesOf(tile, v);
			expect(share).toBeGreaterThanOrEqual(0);
			expect(share).toBeLessThanOrEqual(1);
			if (share > 0) {
				raised++;
				continue;
			}
			plain++;
			expect(rest[0]).toBeCloseTo(whole[0]!, 2);
			expect(rest[1]).toBeCloseTo(whole[1]!, 2);
		}
	expect(plain).toBeGreaterThan(1000);
	expect(raised).toBeGreaterThan(1000);
}, 30_000);

test("from the train the plain by the line is free of mountains, and valleys stay open where rivers cross", () => {
	const raised = { range: 0, share: 0 };
	for (const kind of landscapes) {
		const route = createRoute(19, kind);
		const land = createLand(route);
		for (let x = 0; x < 20_000; x += 173) {
			const column = land.column(x);
			const clear = Math.min(column.flat, column.edge);
			for (let d = -20; d < clear; d += 31) {
				land.height(x, -d, column, raised);
				expect(raised.share).toBe(0);
			}
		}
		for (const river of route
			.between(0, 40_000)
			.filter((e) => e.kind === "river")) {
			const x = (river.start + river.end) / 2;
			land.height(x, -1400, land.column(x), raised);
			expect(raised.share).toBeLessThan(0.05);
		}
	}
}, 30_000);

test("mountains close in on the line in the mountains, stand low and far off elsewhere, and rise from the sea as islands", () => {
	/** The highest angle the land reaches above the window, by place along the line. */
	const rises = (kind: (typeof landscapes)[number]) => {
		const land = createLand(createRoute(42, kind));
		const out: number[] = [];
		for (let x = 0; x < 20_000; x += 500) {
			let best = 0;
			for (let d = 100; d < 8000; d *= 1.08)
				best = Math.max(best, Math.atan2(land.height(x, -d) - 6, d));
			out.push((best * 180) / Math.PI);
		}
		return out.reduce((a, b) => a + b, 0) / out.length;
	};
	expect(rises("mountains")).toBeGreaterThan(15);
	expect(rises("fields")).toBeGreaterThan(1.5);
	expect(rises("fields")).toBeLessThan(9);
	const sea = createLand(createRoute(42, "sea"));
	let wet = 0;
	let islands = 0;
	let steepest = 0;
	let all = 0;
	for (let x = 0; x < 20_000; x += 211)
		for (let d = 700; d < 6000; d += 20) {
			const h = sea.height(x, -d);
			all++;
			if (h < WATER) wet++;
			else if (h > 40) islands++;
			steepest = Math.max(steepest, Math.abs(sea.height(x, -d - 20) - h) / 20);
		}
	// Mostly open water, some islands, none of them a pillar.
	expect(wet / all).toBeGreaterThan(0.6);
	expect(islands / all).toBeGreaterThan(0.02);
	expect(steepest).toBeLessThan(2);
}, 30_000);

test("no town, field or village climbs the hills seen from the train", () => {
	let hills = 0;
	let plain = 0;
	for (const landscape of ["city", "suburb", "fields"] as const) {
		const land = createLand(createRoute(3, landscape));
		for (let x = 0; x < 12_000; x += 240) {
			const column = land.column(x);
			for (let z = -40; z > -3000; z -= 60) {
				const h = land.height(x, z, column);
				const { town, farm, village } = land.cover(x, z, h, column);
				if (h < FOOT[0]) {
					if (Math.max(town, farm, village) > 0.35) plain++;
				} else if (h >= FOOT[1]) {
					hills++;
					expect(Math.max(town, farm, village)).toBe(0);
				}
			}
		}
	}
	expect(hills).toBeGreaterThan(500);
	expect(plain).toBeGreaterThan(3000);
});
