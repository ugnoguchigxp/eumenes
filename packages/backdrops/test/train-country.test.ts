import { expect, test } from "bun:test";
import { Kind } from "../src/parts/buildings/writer";
import { buildChunk } from "../src/themes/train/city";
import { poles } from "../src/themes/train/countryside";
import { faceAt } from "../src/themes/train/cuttings";
import { fieldsOf, harvestAt, ROAD } from "../src/themes/train/farmland";
import {
	createLand,
	CUT,
	FOOT,
	WATER,
	type Land,
} from "../src/themes/train/land";
import { setTrainMassif, trainStock } from "../src/themes/train/ranges";
import { CHUNK, createRoute, landscapeAt } from "../src/themes/train/route";
import { TERRACED } from "../src/themes/train/terraces";
import { trees } from "../src/themes/train/trees";
import { CARD, Leaf, verge, VERGE } from "../src/themes/train/verge";
import { raiseCoarse } from "./coarse-mountains";

raiseCoarse(trainStock, setTrainMassif);
const seeds = [3, 42, 1001];
const LONG = 40_000;
const chunksOf = (every = 1) =>
	Array.from({ length: Math.floor(LONG / CHUNK / every) }, (_, i) => i * every);

/** How far a place is from the nearest road of the fields. */
function offRoad(land: Land, x: number, z: number) {
	const fields = fieldsOf(land.seed);
	const [u, v] = fields.inward([x, z]);
	const [column, row] = fields.plotAt([u, v]);
	const off = [
		...[row, row + 1]
			.filter(fields.roadAlong)
			.map((n) => Math.abs(v - fields.rowLine(n))),
		...[column, column + 1]
			.filter(fields.roadAcross)
			.map((n) => Math.abs(u - fields.columnLine(n, row))),
	];
	return Math.min(Number.POSITIVE_INFINITY, ...off);
}

test("grass and undergrowth grow only near by, and grass only along ridges and roads", () => {
	for (const seed of seeds) {
		const land = createLand(createRoute(seed));
		const fields = fieldsOf(land.seed);
		let grown = 0;
		let most = 0;
		for (const index of chunksOf(3)) {
			const from = index * CHUNK;
			const cards = verge(land, from, from + CHUNK);
			grown += cards.length / CARD;
			most = Math.max(most, cards.length / CARD);
			for (let i = 0; i < cards.length; i += CARD) {
				const [x, , z] = [cards[i]! + from, cards[i + 1]!, cards[i + 2]!];
				expect(-z).toBeLessThanOrEqual(VERGE[1]);
				if (cards[i + 6]! > Leaf.weeds) continue;
				const [u, v] = fields.inward([x, z]);
				const [column, row] = fields.plotAt([u, v]);
				const off = Math.min(
					...[row, row + 1].map((n) => Math.abs(v - fields.rowLine(n))),
					...[column, column + 1].map((n) =>
						Math.abs(u - fields.columnLine(n, row)),
					),
				);
				expect(off).toBeLessThan(ROAD + 0.6);
			}
		}
		expect(grown).toBeGreaterThan(5000);
		// (Some 103 m of the line are in view at once: a chunk and a third.)
		expect(most * 1.5).toBeLessThan(18_000);
	}
}, 30_000);

test("grass stands as thick where a chunk begins as anywhere along it", () => {
	let [first, all] = [0, 0];
	for (const seed of seeds) {
		const land = createLand(createRoute(seed, "fields"));
		for (const index of chunksOf()) {
			const cards = verge(land, index * CHUNK, (index + 1) * CHUNK);
			for (let i = 0; i < cards.length; i += CARD) {
				if (cards[i + 6]! > Leaf.weeds) continue;
				all++;
				if (cards[i]! < 2) first++;
			}
		}
	}
	expect(all).toBeGreaterThan(100_000);
	const share = first / ((all * 2) / CHUNK);
	expect(share).toBeGreaterThan(0.93);
	expect(share).toBeLessThan(1.07);
}, 30_000);

test("poles stand beside the roads of the fields, on open ground", () => {
	for (const seed of seeds) {
		const land = createLand(createRoute(seed, "fields"));
		const found = chunksOf(2).flatMap((index) =>
			poles(land, index * CHUNK, (index + 1) * CHUNK),
		);
		expect(found.length).toBeGreaterThan(200);
		for (const { at } of found) {
			const off = offRoad(land, at[0], at[1]);
			expect(off).toBeLessThan(3);
			expect(off).toBeGreaterThan(ROAD);
		}
	}
});

test("the paddies turn gold, are cut one after another, and lie bare by the winter", () => {
	expect(harvestAt(1.5)[0]).toBe(0);
	const [ripe, cut] = harvestAt(2.5);
	expect(ripe).toBe(1);
	expect(cut).toBeGreaterThan(0.25);
	expect(cut).toBeLessThan(0.75);
	expect(harvestAt(3.5)[0]).toBe(0);
});

/** The terraces along the line, and a grid of places over each. */
function terracesOf(land: Land) {
	return Array.from({ length: LONG / 2500 }, (_, i) =>
		land.terraces(i * 2500 + 1),
	)
		.filter((own) => own !== null)
		.map((own) => {
			const places: [x: number, back: number, h: number, share: number][] = [];
			for (let x = own.from - 60; x <= own.to + 60; x += 10) {
				const column = land.column(x);
				for (let back = 300; back <= 560; back += 10) {
					const h = land.height(x, -back, column);
					const { steps } = land.cover(x, -back, h, column);
					if (steps > 0) places.push([x, back, h, steps]);
				}
			}
			return { own, places };
		});
}

test("rice terraces lie on mountains' feet alone, far enough off, and not too often", () => {
	let count = 0;
	for (const seed of seeds)
		for (const landscape of ["mountains", "auto"] as const) {
			const route = createRoute(seed, landscape);
			for (const { own, places } of terracesOf(createLand(route))) {
				count++;
				expect(landscapeAt(seed, own.from, landscape).kind).toBe("mountains");
				expect(landscapeAt(seed, own.to, landscape).kind).toBe("mountains");
				expect(own.to - own.from).toBeGreaterThanOrEqual(TERRACED.wide[0]);
				expect(own.to - own.from).toBeLessThanOrEqual(TERRACED.wide[1]);
				for (const [, back, h] of places) {
					expect(back).toBeGreaterThanOrEqual(TERRACED.back[0]);
					expect(back).toBeLessThanOrEqual(TERRACED.back[1]);
					expect(h).toBeLessThan(TERRACED.high[1] + 12);
				}
				expect(Math.max(...places.map(([, , h]) => h))).toBeGreaterThan(9);
				expect(
					route
						.between(own.from, own.to)
						.filter((event) => event.kind !== "station"),
				).toEqual([]);
			}
		}
	expect(count).toBeGreaterThan(12);
	// Elsewhere there are none.
	for (const landscape of [
		"city",
		"suburb",
		"fields",
		"sea",
		"industry",
	] as const)
		expect(terracesOf(createLand(createRoute(42, landscape)))).toEqual([]);
});

test("from the line at least half of the terraces are seen between the trees", () => {
	for (const seed of seeds) {
		const route = createRoute(seed, "mountains");
		const land = createLand(route);
		for (const { own, places } of terracesOf(land)) {
			const eye = (own.from + own.to) / 2;
			const wood = trees(land, own.from - 120, own.to + 120, 18, 520);
			const seen = places.filter(([x, back, h, share]) => {
				if (share < 0.6) return false;
				return !wood.some((tree) => {
					const t = -tree.z / back;
					if (t >= 0.985) return false;
					const [atX, atY] = [eye + (x - eye) * t, 10.4 + (h - 10.4) * t];
					return (
						Math.abs(atX - tree.x) < tree.tall * 0.28 &&
						atY > tree.y + tree.tall * 0.2 &&
						atY < tree.y + tree.tall
					);
				});
			});
			const all = places.filter(([, , , share]) => share >= 0.6);
			expect(seen.length / all.length).toBeGreaterThan(0.5);
		}
	}
}, 30_000);

test("but for the terraces, fields and villages lie on level ground alone", () => {
	for (const seed of seeds) {
		const land = createLand(createRoute(seed, "mountains"));
		for (let x = 1000; x < LONG; x += 130) {
			const column = land.column(x);
			for (let back = 40; back < 1500; back += 45) {
				const h = land.height(x, -back, column);
				if (h < FOOT[1]) continue;
				const { farm, village, town } = land.cover(x, -back, h, column);
				expect(farm + village + town).toBe(0);
			}
		}
	}
});

test("two to four farms stand before the terraces, on level ground", () => {
	for (const seed of seeds) {
		const route = createRoute(seed, "mountains");
		const land = createLand(route);
		for (const { own } of terracesOf(land)) {
			let count = 0;
			for (
				let index = Math.floor((own.farms - 60) / CHUNK);
				index * CHUNK < own.farms + 60;
				index++
			) {
				const { box } = buildChunk(route, index);
				for (let i = 0; i < box.length; i += 18) {
					const [x, z] = [box[i]! + index * CHUNK, box[i + 2]!];
					if (box[i + 7] !== Kind.house) continue;
					if (Math.abs(x - own.farms) > 60 || z > -250 || z < -320) continue;
					expect(Math.abs(land.height(x, z))).toBeLessThan(1);
					count++;
				}
			}
			expect(count).toBeGreaterThanOrEqual(2);
			expect(count).toBeLessThanOrEqual(4);
		}
	}
});

test("a face of rock stands before each end of a tunnel, over the foot of the cut", () => {
	const route = createRoute(42, "mountains");
	const land = createLand(route);
	const tunnels = route
		.between(0, LONG)
		.filter((event) => event.kind === "tunnel");
	expect(tunnels.length).toBeGreaterThan(10);
	for (const event of tunnels)
		for (const end of ["start", "end"] as const) {
			const feet = faceAt(land, event, end);
			expect(feet.length).toBeGreaterThan(6);
			for (const { x, low, high } of feet) {
				const at = event[end] + x;
				expect(low).toBeLessThan(land.height(at, -CUT.near));
				expect(high).toBeGreaterThan(land.height(at, -CUT.far));
				expect(high).toBeGreaterThan(WATER);
			}
			expect(Math.max(...feet.map(({ high }) => high))).toBeGreaterThan(9);
		}
});
