import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { atmosphere, inputsOf } from "../src/parts/climate/atmosphere";
import type { SceneryTime, SceneryWeather } from "../src/parts/climate/choice";
import { boxVertex } from "../src/parts/megacity/box-glsl";
import { BLOCK, LAP, STRIDE, type Block } from "../src/parts/megacity/kinds";
import { shopFragment } from "../src/parts/megacity/shop-glsl";
import { signFragment } from "../src/parts/megacity/sign-glsl";
import {
	bentVertex,
	glazed,
	roomLit,
	swapped,
} from "../src/parts/ringtown/bend";
import { buildRing } from "../src/parts/ringtown/block";
import { ringFloorFragment } from "../src/parts/ringtown/floor-glsl";
import { hourOf, indoors, lampsAt } from "../src/parts/ringtown/hours";
import {
	AREA,
	AREAS,
	BLOCKS,
	GATE_HALF,
	Kind,
	LIFTS,
	RADIUS,
	RING,
	ROUND,
	SPIN,
	ceilings,
	createRingRoad,
	districts,
	sections,
} from "../src/parts/ringtown/kinds";
import { aside, thrown } from "../src/parts/ringtown/falling";
import { ringWay } from "../src/themes/walk/ring-way";
import { createWalker } from "../src/themes/walk/walker";

const seeds = [1, 7, 42];
const rowsOf = (values: readonly number[]) =>
	Array.from({ length: values.length / STRIDE }, (_, i) =>
		values.slice(i * STRIDE, (i + 1) * STRIDE),
	);
const listsOf = ({ boxes, rounds, signs, shops }: Block) => [
	boxes,
	rounds,
	signs,
	shops,
];
const areasOf = (seed: number) =>
	createRingRoad(seed)
		.stretches(0, RING)
		.map(({ district }) => district);

test("the ring is some 5 km round, of whole areas and blocks, and one weighs in it what one does on Earth", () => {
	expect(RING).toBe(4992);
	expect(AREAS).toBe(52);
	expect(BLOCKS).toBe(208);
	expect(AREA % BLOCK).toBe(0);
	expect(SPIN * SPIN * RADIUS).toBeCloseTo(9.81);
	expect((SPIN * 60) / (2 * Math.PI)).toBeCloseTo(1.06, 2);
});

test.each(seeds)(
	"ring %i: a lift in every thirteenth area, a view of space in every fourth or so, and none twice running",
	(seed) => {
		const met = areasOf(seed);
		expect(met).toHaveLength(AREAS);
		expect([...new Set(met)].sort()).toEqual([...districts].sort());
		met.forEach((district, i) => {
			expect(district === "lift").toBe(i % ROUND === 0);
			expect(district).not.toBe(met[(i + 1) % AREAS]);
		});
		const views = met.flatMap((district, i) =>
			district === "view" ? [i] : [],
		);
		expect(views).toHaveLength(3 * LIFTS);
		views.forEach((at, i) => {
			const next =
				views[(i + 1) % views.length]! + (i + 1 < views.length ? 0 : AREAS);
			expect(next - at).toBeLessThanOrEqual(6);
		});
	},
);

test.each(seeds)(
	"ring %i: every block is of whole rows of numbers, the same each time, and leaves the way free",
	(seed) => {
		const road = createRingRoad(seed);
		const way = ringWay(road);
		for (let index = 0; index < BLOCKS; index++) {
			const block = buildRing(road, index, false);
			if (index % 16 === 0)
				expect(buildRing(road, index, false)).toEqual(block);
			// What is not built of boxes, and the foot of all that stands about.
			for (const [name, z, reach] of [
				...block.props
					.filter(({ at }) => at[1] < 2.4)
					.map(({ name, u }) => [name, u, 0.3] as const),
				...block.feet.map(({ at, turn, size }) => {
					const across =
						Math.abs(Math.sin(turn)) * size[0] +
						Math.abs(Math.cos(turn)) * size[1];
					return ["foot", at[2] + block.origin[1], across / 2] as const;
				}),
			])
				expect(
					Math.abs(z - way.keepAt(index * BLOCK + 1, 0.6)) - reach,
					`${name} in block ${index}`,
				).toBeGreaterThan(1);
			for (const list of listsOf(block)) {
				expect(list.length % STRIDE).toBe(0);
				expect(list.every(Number.isFinite)).toBe(true);
				for (const row of rowsOf(list)) {
					const [y, z] = [row[1]!, row[2]! + block.origin[1]];
					const [wide, high, deep] = [row[4]!, row[5]!, row[6]!];
					expect(Math.min(wide, high, deep)).toBeGreaterThan(0);
					if (y > 2.4 || y + high < 0.05) continue;
					const s = index * BLOCK + 1;
					const keeps = way.keepAt(s, 0.6);
					const turned = Math.abs(Math.sin(row[3]!)) > 0.5;
					const reach = (turned ? wide : deep) / 2;
					expect(
						Math.abs(z - keeps) - reach,
						`${road.at(s).district} ${row[7]} at ${row[12]}, ${z}`,
					).toBeGreaterThan(1);
				}
			}
		}
	},
);

test("after once round one comes by the same places, further on", () => {
	const road = createRingRoad(7);
	for (const index of [0, 5, 90, BLOCKS - 1]) {
		const [first, again] = [0, 1].map((round) =>
			buildRing(road, index + round * BLOCKS, false),
		);
		expect(again!.index).toBe(index + BLOCKS);
		expect(again!.origin).toEqual([first!.origin[0] + RING, first!.origin[1]]);
		listsOf(first!).forEach((list, i) => {
			const other = listsOf(again!)[i]!;
			expect(other).toHaveLength(list.length);
			other.forEach((value, n) => {
				if (n % STRIDE === 12)
					expect(value).toBeCloseTo((list[n]! + RING) % LAP, 6);
				else expect(value).toBe(list[n]!);
			});
		});
		expect(again!.glows).toHaveLength(first!.glows.length);
		again!.glows.forEach(({ from }, i) =>
			expect(from).toBeCloseTo(first!.glows[i]!.from + RING, 6),
		);
	}
	// Many times round, far beyond the numbers' lap.
	const far = buildRing(road, 9 * BLOCKS + 3, false);
	for (const row of rowsOf(far.boxes)) {
		expect(row[12]!).toBeGreaterThanOrEqual(-BLOCK);
		expect(row[12]!).toBeLessThan(LAP + BLOCK);
	}
	expect(road.at(9 * RING + 100).district).toBe(road.at(100).district);
});

test("each area lies under a ceiling and behind a gate that one can walk through", () => {
	const road = createRingRoad(7);
	for (const [index, { from, district }] of road.stretches(0, RING).entries()) {
		const block = buildRing(road, (index * AREA) / BLOCK, false);
		expect(block.covers).toEqual([{ from, to: from + BLOCK, share: 1 }]);
		const top = ceilings[district];
		expect(sections[district].eaves).toBe(top);
		// What bars the way across, over the middle of the walk.
		const over = rowsOf(block.boxes).filter(
			(row) =>
				Math.abs(row[12]! - from) < 1 &&
				Math.abs(row[13]!) - row[6]! / 2 < GATE_HALF - 1 &&
				row[5]! > 0.05,
		);
		expect(over.length).toBeGreaterThan(0);
		for (const row of over) expect(row[1]!).toBeGreaterThan(3.6);
	}
});

test("nothing stands in the gardens' stairs, and no door is behind them", () => {
	let met = 0;
	const road = createRingRoad(7, "homes");
	for (let index = 0; index < 24; index++) {
		const { boxes, props } = buildRing(road, index, false);
		const rows = rowsOf(boxes);
		const steps = rows.filter(
			(row) =>
				Math.abs(row[4]! - 0.3) < 1e-6 &&
				Math.abs(row[6]! - 1) < 1e-6 &&
				Math.abs(Math.abs(row[13]!) - 6.7) < 1e-6,
		);
		for (const step of steps) {
			met++;
			const [s, u] = [step[12]!, step[13]!];
			for (const prop of props)
				expect(Math.hypot(prop.s - s, prop.u - u)).toBeGreaterThan(0.6);
			const doors = rows.filter(
				(row) =>
					Math.abs(row[4]! - 1.05) < 1e-6 &&
					row[1]! < 0.5 &&
					Math.sign(row[13]!) === Math.sign(u),
			);
			for (const door of doors)
				expect(Math.abs(door[12]! - s)).toBeGreaterThan(0.6);
		}
	}
	expect(met).toBeGreaterThan(20);
});

test("the screen over the hall's way out leaves the gate's board free", () => {
	const road = createRingRoad(7);
	for (let round = 0; round < LIFTS; round++) {
		const end = (round * ROUND + 1) * AREA;
		const rows = [end / BLOCK - 1, end / BLOCK].flatMap((index) => {
			const { boxes, signs } = buildRing(road, index, false);
			return [...rowsOf(boxes), ...rowsOf(signs)];
		});
		const near = (kind: number) =>
			rows.filter(
				(row) =>
					row[7] === kind &&
					Math.abs(row[12]! - end) < 1.2 &&
					Math.abs(row[13]!) < 0.1,
			);
		const [screen] = near(Kind.screen);
		for (const board of near(Kind.sign))
			expect(board[1]! + board[5]!).toBeLessThan(screen![1]!);
	}
});

test("wide windows look out in the areas that have a view, and there alone", () => {
	for (const only of districts) {
		const road = createRingRoad(7, only);
		const glass = Array.from({ length: AREA / BLOCK }, (_, i) =>
			buildRing(road, i, false),
		)
			.flatMap(({ boxes }) => rowsOf(boxes))
			.filter((row) => row[7] === Kind.glass);
		const beside = glass.filter((row) => row[5]! > 4 && row[13]! > 0);
		if (only === "view") expect(beside.length).toBeGreaterThan(3);
		else expect(beside).toEqual([]);
	}
});

test("water falls aside, against the turn, and the higher its spout the more", () => {
	expect(aside(5, 5)).toBe(0);
	expect(aside(5, 0)).toBeCloseTo(0.38, 1);
	expect(aside(15, 0)).toBeCloseTo(2, 0);
	expect(aside(15, 0)).toBeGreaterThan(aside(15, 7));
	expect(aside(20, 0)).toBeGreaterThan(aside(15, 0));
});

test("a jet comes down beside its spout, on the side the ring turns to", () => {
	const way = thrown(5, 41);
	expect(way).toHaveLength(41);
	expect(way[0]![0]).toBeCloseTo(0);
	expect(Math.max(...way.map(([, h]) => h))).toBeCloseTo(5, 1);
	expect(way.at(-1)![0]).toBeCloseTo(1.5, 1);
	expect(way.at(-1)![1]).toBeCloseTo(0);
	expect(thrown(8, 9).at(-1)![0]).toBeCloseTo(3, 0);
	way
		.slice(1)
		.forEach(([x], i) => expect(x).toBeGreaterThanOrEqual(way[i]![0]));
});

test("the city's own shaders are drawn in the ring and under its lamps", () => {
	const bent = bentVertex(boxVertex);
	expect(bent).toContain("vec4(ringBent(vWorld), 1.0)");
	expect(bent.indexOf("vec3 ringBent(")).toBeLessThan(
		bent.indexOf("void main()"),
	);
	for (const fragment of [signFragment, shopFragment]) {
		expect(roomLit(fragment)).toContain("vec3 tint = uRoom;");
		expect(roomLit(fragment)).toContain("uHaze * 0.22 + uRoom * 0.13");
	}
	expect(glazed(shopFragment)).toContain("mix(street, airThere(), ");
	// The floor mirrors the ring's lamps, and none of the city's own halls'.
	expect(ringFloorFragment).toContain("return light + uHouse * exp(");
	expect(ringFloorFragment).not.toContain("vec3(1.5, 1.28, 0.98)");
	expect(() => swapped("a b", "c", "d")).toThrow();
	expect(() => swapped("a b a", "a", "d")).toThrow();
});

const at = (time: SceneryTime, weather: SceneryWeather = "clear") =>
	atmosphere(
		inputsOf(new Date(2026, 5, 23, 12), { time, season: "summer", weather }),
	);
test("the ceilings' lamps go with the hour on Earth, and no weather comes in", () => {
	for (const [time, hour] of [
		["day", "day"],
		["dusk", "dusk"],
		["sunset", "dusk"],
		["night", "night"],
	] as const) {
		const share = hourOf(at(time));
		expect(share[hour]).toBe(1);
		expect(share.day + share.dusk + share.night).toBeCloseTo(1);
	}
	const [day, dusk, night] = (["day", "dusk", "night"] as const).map((time) =>
		lampsAt(at(time), "room"),
	);
	expect(day![1]).toBeGreaterThan(dusk![1]);
	expect(dusk![1]).toBeGreaterThan(night![1]);
	expect(dusk![0]).toBeGreaterThan(dusk![2]);
	expect(night![2]).toBeGreaterThan(night![0]);
	for (const weather of ["clear", "rain", "snow", "fog"] as const) {
		const outside = at("day", weather);
		expect(lampsAt(outside, "house")).toEqual(lampsAt(at("day"), "house"));
		for (const light of [indoors.street(outside), indoors.figure(outside)])
			expect(light).toMatchObject({ rain: 0, snow: 0, wet: 0, cover: 0 });
		expect(indoors.street(outside).sunStrength).toBe(0);
		expect(indoors.figure(outside).sunStrength).toBe(0.86);
	}
	expect(indoors.figure(at("night")).night).toBeGreaterThan(0.5);
	expect(indoors.figure(at("day")).night).toBe(0);
});

test("one looks up into the lift's shaft before it, out where there is a view, and else as in a town", () => {
	const road = createRingRoad(7);
	const way = ringWay(road);
	const shaft = AREA / 2;
	expect(way.liftAt(shaft)).toBeGreaterThan(way.liftAt(4) + 0.3);
	expect(way.liftAt(AREA - 4)).toBe(way.liftAt(4));
	const { from } = road
		.stretches(0, RING)
		.find(({ district }) => district === "view")!;
	const eye = [from + 40, 1.6, 0] as const;
	expect(way.opennessAt(from + 40, eye, 1.05)).toBeGreaterThan(0.5);
	expect(way.opennessAt(from + 40, eye, -1.05)).toBeLessThan(0.3);
	expect(way.moodAt(from + 40)).toBe(1);
	// The whole way round, at any pace, the numbers stay whole and the head within reason.
	const walker = createWalker(way, RING - 30);
	walker.pace = "bike";
	walker.settle();
	for (let i = 0; i < 2000; i++) {
		walker.step(0.4);
		const { eye, yaw, pitch } = walker.pose(0.4, false);
		expect([...eye, yaw, pitch].every(Number.isFinite)).toBe(true);
		expect(Math.abs(yaw)).toBeLessThan(1);
		expect(pitch).toBeLessThan(0.8);
	}
	expect(walker.walked).toBeGreaterThan(2 * RING);
});

test("the shaders name the areas in the order they are told apart by", () => {
	const floor = readFileSync(
		join(import.meta.dirname, "../src/parts/ringtown/floor-glsl.ts"),
		"utf8",
	);
	for (const name of districts) expect(floor).toContain(`\t${name}: [`);
	// (From 8.5 on the city's light takes a hall for a station.)
	for (const { sort } of Object.values(sections)) {
		expect(sort).toBeGreaterThanOrEqual(8);
		expect(sort).toBeLessThan(8.5);
	}
});
