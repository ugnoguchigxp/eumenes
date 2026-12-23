import { expect, test } from "bun:test";
import {
	BoxGeometry,
	Vector3,
	type InstancedBufferGeometry,
	type Mesh,
} from "three";
import { atmosphere, inputsOf } from "../src/parts/climate/atmosphere";
import type { SceneryTime, SceneryWeather } from "../src/parts/climate/choice";
import { boxVertex } from "../src/parts/megacity/box-glsl";
import { BLOCK, LAP, STRIDE, type Block } from "../src/parts/megacity/kinds";
import { shopFragment } from "../src/parts/megacity/shop-glsl";
import { signFragment } from "../src/parts/megacity/sign-glsl";
import { swapped } from "../src/parts/megacity/swapped";
import {
	bentVertex,
	boarded,
	fishBent,
	glazed,
	grassBent,
	roomLit,
	treeVertex,
} from "../src/parts/ringtown/bend";
import { buildRing } from "../src/parts/ringtown/block";
import { ringFloorFragment } from "../src/parts/ringtown/floor-glsl";
import { hourOf, indoors, lampsAt, sunInAt } from "../src/parts/ringtown/hours";
import {
	AREA,
	AREAS,
	BLOCKS,
	GATE,
	GATE_HALF,
	Kind,
	LIFTS,
	Leaf,
	RADIUS,
	RING,
	ROUND,
	SPIN,
	ceilings,
	createRingRoad,
	districts,
	TANK,
	TANKS,
	sections,
	skylights,
	watered,
	FALL,
	LAKE,
} from "../src/parts/ringtown/kinds";
import { OFF, Rides } from "../src/parts/ringtown/lifts";
import { emptyShoals, room, swim } from "../src/parts/ringtown/fishes";
import { FISH_STRIDE } from "../src/parts/shoal/rules";
import { shoalVertex } from "../src/parts/shoal/glsl";
import { grassVertex } from "../src/parts/grass/shaders";
import { aside, thrown } from "../src/parts/ringtown/falling";
import { createOutside } from "../src/parts/ringtown/outside-three";
import { outsideVertex } from "../src/parts/ringtown/outside-glsl";
import { ROW, Skin, hubOf, outsideOf } from "../src/parts/ringtown/outside";
import { growing } from "../src/parts/ringtown/planting";
import { transomOf } from "../src/parts/ringtown/frame";
import { sprinkled } from "../src/parts/ringtown/sprinkle";
import { SUNWARD, sunOn } from "../src/parts/ringtown/sunlight-glsl";
import { across, acrossOf } from "../src/parts/ringtown/views";
import { ringVertex } from "../src/parts/ringtown/wall-glsl";
import { barkVertex, foliageVertex } from "../src/parts/trees/shaders";
import { sprigVertex } from "../src/parts/trees/sprig-shaders";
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
		// (Hundreds of thousands of rows: what is wrong with any is gathered, and asked for once.)
		const wrong: string[] = [];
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
				if (Math.abs(z - way.keepAt(index * BLOCK + 1)) - reach <= 1)
					wrong.push(`${name} in block ${index}`);
			for (const list of listsOf(block)) {
				expect(list.length % STRIDE).toBe(0);
				expect(list.every(Number.isFinite)).toBe(true);
				for (const row of rowsOf(list)) {
					const [y, z] = [row[1]!, row[2]! + block.origin[1]];
					const [wide, high, deep] = [row[4]!, row[5]!, row[6]!];
					if (!(Math.min(wide, high, deep) > 0))
						wrong.push(
							`${row[7]} in block ${index} is ${wide}, ${high}, ${deep}`,
						);
					if (y > 2.4 || y + high < 0.05) continue;
					const s = index * BLOCK + 1;
					const keeps = way.keepAt(s);
					const turned = Math.abs(Math.sin(row[3]!)) > 0.5;
					const reach = (turned ? wide : deep) / 2;
					if (Math.abs(z - keeps) - reach <= 1)
						wrong.push(`${road.at(s).district} ${row[7]} at ${row[12]}, ${z}`);
				}
			}
		}
		expect(wrong).toEqual([]);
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

test("no rail, line or skirting runs across a ward's door", () => {
	const road = createRingRoad(7, "clinic");
	let met = 0;
	const wrong: number[][] = [];
	for (let index = 0; index < AREA / BLOCK; index++) {
		const rows = rowsOf(buildRing(road, index, false).boxes).filter(
			(row) => Math.abs(row[13]!) > 4 && row[7] === Kind.metal,
		);
		const leaves = rows.filter(
			(row) => row[1]! === 0 && row[5] === 2.5 && row[4]! > 1,
		);
		met += leaves.length;
		for (const leaf of leaves)
			for (const row of rows) {
				const along = row[4]! > 1 && row[5]! < 0.2 && row[1]! < 2.4;
				const apart = Math.abs(row[12]! - leaf[12]!);
				if (
					along &&
					row[13]! * leaf[13]! > 0 &&
					apart < (row[4]! + leaf[4]!) / 2
				)
					wrong.push(row);
			}
	}
	expect(met).toBe(AREA / 4);
	expect(wrong).toEqual([]);
});

test("under the shaft stand four lifts: a cabin that fits its tube, two leaves that meet, and a way in that is free", () => {
	const road = createRingRoad(7);
	const rows = Array.from({ length: AREA / BLOCK }, (_, i) => {
		const { boxes, rounds, panes } = buildRing(road, i, false);
		return [boxes, rounds, panes].flatMap(rowsOf);
	}).flat();
	for (let which = 0; which < 4; which++) {
		const [s, u] = [
			AREA / 2 + (which < 2 ? -OFF : OFF),
			which % 2 ? OFF : -OFF,
		];
		const off = (row: number[]) => [row[12]! - s, row[13]! - u] as const;
		const cabin = rows.filter((row) => row[15] === Rides.cabin + which);
		expect(cabin.length).toBeGreaterThan(20);
		// (The glass stands 1.42 m from the middle, the rails 1.24.)
		for (const row of cabin) expect(Math.hypot(...off(row))).toBeLessThan(1.2);
		const leaves = [Rides.left, Rides.right].map(
			(part) => rows.filter((row) => row[15] === part + which)[0]!,
		);
		expect(leaves[0]![13]! + leaves[0]![6]! / 2).toBeCloseTo(
			leaves[1]![13]! - leaves[1]![6]! / 2,
			6,
		);
		const before = rows.filter((row) => {
			const [ds, du] = off(row);
			return (
				row[15]! < Rides.cabin &&
				row[1]! > 0.1 &&
				row[1]! < 2 &&
				ds > -3 &&
				ds < -1.2 &&
				Math.abs(du) - row[6]! / 2 < 0.5
			);
		});
		expect(before).toEqual([]);
	}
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
		).flatMap(({ panes }) => rowsOf(panes));
		// (Overhead there is some everywhere: one sees the ring through it.)
		expect(glass.some((row) => row[1]! > 4 && row[5]! < 0.2)).toBe(true);
		// (What is glazed over a gate lies across the way.)
		const beside = glass.filter(
			(row) => row[4]! > 1 && row[5]! > 4 && row[13]! > 0,
		);
		if (only === "view") expect(beside.length).toBeGreaterThan(3);
		// (The tanks' glass has the station's own water behind it, not space.)
		else if (only === "aquaria")
			for (const row of beside) expect(row[13]!).toBeCloseTo(TANK.glass);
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
		// (Where the light comes through water the room's own is less.)
		expect(roomLit(fragment)).toContain(
			"vec3 tint = uRoom * SHARE[districtOf(sectionAt(s).w)];",
		);
		expect(roomLit(fragment)).toContain("uHaze * 0.22 + uRoom * 0.13");
	}
	expect(glazed(shopFragment)).toContain("mix(street, airThere(), ");
	// A square board has no slashes across its pictogram.
	expect(boarded(signFragment)).toContain(
		"bool striped = w > h * 1.5 && hash(",
	);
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
		expect(indoors.figure(outside).sunStrength).toBe(0.7);
	}
	expect(indoors.figure(at("night")).night).toBeGreaterThan(0.5);
	expect(indoors.figure(at("day")).night).toBe(0);
});

test("one looks out where there is a view, and else ahead as in a town", () => {
	const road = createRingRoad(7);
	const way = ringWay(road);
	// (The ring is seen through the roofs as one goes: nowhere does one stop to look up.)
	for (let s = 0; s < RING; s += 8) expect(way.liftAt(s)).toBe(way.liftAt(4));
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

test("trees of one sort line each area that has any, and many grow in the wood, clear of the way and under the ceiling", () => {
	for (const seed of seeds) {
		const road = createRingRoad(seed);
		const sorts = new Map<number, Set<unknown>>();
		for (let i = 0; i < BLOCKS; i++) {
			const at = road.at((i + 0.5) * BLOCK);
			const from = Math.floor((i * BLOCK) / AREA);
			const block = buildRing(road, i, false);
			for (const { species, tall, at: foot, seed } of block.trees) {
				expect([...foot, tall, seed].every(Number.isFinite)).toBe(true);
				expect(Math.abs(foot[2])).toBeGreaterThan(2.4);
				expect(foot[1] + tall).toBeLessThan(ceilings[at.district]);
				sorts.set(from, (sorts.get(from) ?? new Set()).add(species));
			}
		}
		expect(sorts.size).toBeGreaterThan(LIFTS * 4);
		for (const [area, kinds] of sorts)
			if (road.at((area + 0.5) * AREA).district === "woods")
				expect(kinds.size).toBeGreaterThan(3);
			else expect(kinds.size).toBe(1);
	}
});

test("the trees' own shaders can be bent into the ring, and what lies along it is turned, not mirrored", () => {
	for (const vertex of [barkVertex, foliageVertex, sprigVertex])
		expect(treeVertex(vertex)).toContain("ringBent(world.xyz)");
	expect(grassBent(grassVertex(2.4))).toContain("ringBent(");
	expect(fishBent(shoalVertex(""))).toContain("ringBent(");
	const [, x, y, z] = outsideVertex
		.match(/p = vec3\((-?)p\.y - size\.y \* 0\.5, (-?)p\.x, (-?)p\.z\)/)!
		.map((sign) => (sign === "-" ? -1 : 1));
	// (Two axes change places, so one of them has to change its sign.)
	expect(-x! * y! * z!).toBe(1);
});

test("the trees flower and turn, but no winter comes in", () => {
	expect(growing(0.5)).toBe(0.5);
	expect(growing(2.5)).toBe(2.5);
	for (const cold of [0, 0.1, 2.8, 3.5, 4]) expect(growing(cold)).toBe(1.5);
});

test("nothing solid of the ring's outside stands over the glass one looks through, nor before a view", () => {
	for (const seed of seeds) {
		const road = createRingRoad(seed);
		const { boxes, rounds } = outsideOf(road);
		const seen: number[] = [Skin.truss, Skin.beacon, Skin.glazing, Skin.lamp];
		for (const list of [boxes, rounds]) {
			expect(list.length % ROW).toBe(0);
			expect(list.every(Number.isFinite)).toBe(true);
			for (let i = 0; i < list.length; i += ROW) {
				const [s, h, u, , , high, across, skin] = list.slice(i, i + ROW) as [
					number,
					number,
					number,
					number,
					number,
					number,
					number,
					number,
				];
				expect(s >= 0 && s < RING).toBe(true);
				if (seen.includes(skin)) continue;
				const { district, open } = road.at(s);
				const from = Math.floor(s / AREA) * AREA;
				// (A lift goes up in its shaft; next to it are only its own walls.)
				if (district === "lift" && Math.abs(s - from - AREA / 2) < 12) continue;
				const { half, aside } = skylights[district];
				const off = Math.abs(u - open * aside) - across / 2;
				if (h + high > ceilings[district])
					expect(off).toBeGreaterThan(half - 0.1);
				if (district === "view" && s - from > 2)
					expect(u * open - across / 2).toBeLessThan(sections.view.closed + 2);
			}
		}
	}
});

test("all of the ring that rises before the eye is drawn, and what is behind it is not", () => {
	const road = createRingRoad(7);
	const { boxes, rounds } = outsideOf(road);
	const outside = createOutside(
		{ uRing: { value: new Vector3(0, 0, RADIUS) } },
		new BoxGeometry(),
		road,
	);
	for (const here of [0, 5, 1000, RING - 3, RING + 40, 3 * RING + 2500]) {
		outside.stand(here, 12);
		[boxes, rounds].forEach((list, k) => {
			const { geometry } = outside.objects[k] as Mesh<InstancedBufferGeometry>;
			const spot = geometry.getAttribute("aSpot");
			const drawn = new Set<string>();
			for (let i = 0; i < geometry.instanceCount; i++)
				drawn.add(
					[spot.getX(i), spot.getY(i), spot.getZ(i)].map(Math.fround).join(),
				);
			let missing = 0;
			for (let i = 0; i < list.length; i += ROW) {
				const off = (((list[i]! - here) % RING) + RING) % RING;
				const row = [list[i]!, list[i + 1]!, list[i + 2]!].map(Math.fround);
				if ((off < 1300 || off > RING - 90) && !drawn.has(row.join()))
					missing++;
			}
			expect(missing).toBe(0);
			expect(geometry.instanceCount).toBeLessThan((list.length / ROW) * 0.5);
		});
	}
	outside.dispose();
});

test("the shaders can tell every area from the others, and none is taken for the city's station", () => {
	const sorts = districts.map((district) => sections[district].sort);
	expect(new Set(sorts).size).toBe(districts.length);
	expect(sorts).toEqual(sorts.toSorted((a, b) => a - b));
	// (From 8.5 on the city's light takes a hall for one.)
	for (const sort of sorts) {
		expect(sort).toBeGreaterThanOrEqual(8);
		expect(sort).toBeLessThan(8.5);
	}
});

test("the fish go round in their tanks, all of them behind the glass, and there is room for all one may see", () => {
	const road = createRingRoad(7, "aquaria");
	const shoals = emptyShoals();
	let [low, high, near, far, along] = [99, 0, 99, 0, 0];
	for (const [here, clock] of [
		[0, 0],
		[5, 41],
		[300, 777],
		[RING + 91, 5000],
	] as const) {
		swim(road, here, clock, [0, 0], shoals);
		for (const [fish, { data, many }] of Object.entries(shoals)) {
			expect(many).toBeGreaterThan(0);
			// (One that found no room would be left out: there is always some over.)
			expect(many, fish).toBeLessThan(room[fish as keyof typeof room]);
			for (let i = 0; i < many * FISH_STRIDE; i += FISH_STRIDE) {
				const [x, y, z, long] = [0, 1, 2, 3].map((k) => data[i + k]!);
				low = Math.min(low, y! - long! / 4);
				high = Math.max(high, y! + long! / 4);
				near = Math.min(near, Math.abs(z!) - long! / 8);
				far = Math.max(far, Math.abs(z!));
				const within = (x! % TANKS) - TANKS / 2;
				along = Math.max(along, Math.abs(within) + long! / 2);
			}
			expect(data.subarray(0, many * FISH_STRIDE).every(Number.isFinite)).toBe(
				true,
			);
		}
	}
	expect(low).toBeGreaterThan(TANK.low);
	expect(high).toBeLessThan(TANK.high);
	expect(near).toBeGreaterThan(TANK.glass);
	expect(far).toBeLessThan(TANK.glass + TANK.deep);
	expect(along).toBeLessThan(TANKS / 2);
	// Where there are no tanks there are none, and as many every time.
	swim(createRingRoad(7, "homes"), 0, 9, [0, 0], shoals);
	for (const { many } of Object.values(shoals)) expect(many).toBe(0);
});

test("the axle and the port that the hall's screen shows are whole, and lie round the middle of the ring", () => {
	const { boxes, rounds } = hubOf();
	for (const list of [boxes, rounds]) {
		expect(list.length).toBeGreaterThan(0);
		expect(list.length % ROW).toBe(0);
		expect(list.every(Number.isFinite)).toBe(true);
		for (let i = 0; i < list.length; i += ROW)
			expect(list[i + 1]!).toBeGreaterThan(RADIUS - 200);
	}
});

test("a lantern stands wherever the wood's floor is lit by one", () => {
	const road = createRingRoad(7, "woods");
	const lamps = Array.from(
		{ length: AREA / BLOCK },
		(_, i) => buildRing(road, i, false).props,
	)
		.flat()
		.filter(({ name }) => name === "lantern")
		.map(({ s, u }) => [s, u] as const);
	// (`woodland`, ../src/parts/ringtown/floor-glsl.ts: every 12 m, from 1.5 on the left and 7.5 on the right.)
	for (const [first, u] of [
		[1.5, -2.35],
		[7.5, 2.35],
	] as const) {
		const there = lamps.filter((lamp) => Math.abs(lamp[1] - u) < 1e-6);
		expect(there.map(([s]) => s)).toEqual(
			Array.from({ length: AREA / 12 }, (_, k) => first + k * 12),
		);
	}
});

/** All the rows of an area of one district, the bulkhead at its end among them. */
const rowsIn = (only: (typeof districts)[number], seed = 7) => {
	const road = createRingRoad(seed, only);
	return Array.from({ length: AREA / BLOCK + 1 }, (_, i) =>
		listsOf(buildRing(road, AREA / BLOCK + i, false)).flatMap(rowsOf),
	).flat();
};

test("the sun comes in by the glass overhead, goes round once a turn, and stays out by night", () => {
	const area = { from: 0, district: "homes", open: 1 } as const;
	const turns = Array.from({ length: 360 }, (_, i) => (i * Math.PI) / 180);
	const floor = turns.map((by) => sunOn(area, [48, 0, 0], by));
	expect(Math.max(...floor)).toBe(1);
	// (More than half the turn the ring itself is between the floor and the sun.)
	expect(floor.filter((sun) => sun > 0).length).toBeLessThan(180);
	for (const by of turns) {
		const { from, open } = area;
		// Under a ceiling as low as the clinic's, one who stands beyond its glass is in the shade.
		expect(sunOn({ from, district: "clinic", open }, [48, 4.3, 5], by)).toBe(0);
	}
	// None comes through the bulkheads: right after one it is dark while the sun stands behind it.
	const behind = turns.filter(
		(by) =>
			sunOn(area, [60, 0, 0], by) > 0 &&
			SUNWARD[0] * Math.cos(by) + SUNWARD[1] * Math.sin(by) < -0.1,
	);
	expect(behind.length).toBeGreaterThan(5);
	for (const by of behind) expect(sunOn(area, [0.5, 0, 0], by)).toBe(0);
	// Nor through the shaft over the lifts.
	const hall = { ...area, district: "lift" } as const;
	expect(sunOn(hall, [40, 0, 0], 0)).toBe(0);
	expect(sunOn(hall, [20, 0, 0], 0)).toBeGreaterThan(0.5);
	const at = (time: SceneryTime) =>
		atmosphere(
			inputsOf(new Date(2026, 5, 23, 12), {
				time,
				season: "summer",
				weather: "clear",
			}),
		);
	expect(sunInAt(at("night"))).toEqual([0, 0, 0]);
	expect(sunInAt(at("day"))[0]).toBeGreaterThan(sunInAt(at("dusk"))[0]);
	const [shade, sun] = [0, 1].map((sunny) => indoors.figure(at("day"), sunny));
	expect(sun!.sunStrength).toBeGreaterThan(shade!.sunStrength);
	expect(indoors.figure(at("night"), 1).sunStrength).toBe(
		indoors.figure(at("night"), 0).sunStrength,
	);
});

test("what an area ends in, and what stands half-way through it, leave the way free", () => {
	for (const only of districts) {
		if (only === "clinic" || only === "waterwall") continue;
		for (const row of rowsIn(only)) {
			const [low, kind] = [row[1]!, row[7]!];
			const s = row[12]! - AREA;
			const near = Math.abs(s - AREA / 2) < 4 || s > AREA - 3.2;
			if (!near || kind === Kind.glass || low + row[5]! < 0.35) continue;
			// (A turned one is as wide as it is long.)
			const wide = row[18] ? Math.max(row[4]!, row[6]!) : row[6]!;
			if (Math.abs(row[13]!) - wide / 2 > 1.25) continue;
			expect(low).toBeGreaterThan(2.45);
		}
	}
});

test("the wall over a gate is glass where the ceiling is high, over its board and under the roof", () => {
	const glazed_ = districts.filter((district) => transomOf(district));
	expect(glazed_.sort()).toEqual(
		districts.filter((district) => ceilings[district] >= 18).sort(),
	);
	for (const only of glazed_) {
		const { from, to, half } = transomOf(only)!;
		expect(from).toBeGreaterThan(GATE + 2.6);
		expect(to).toBeLessThan(ceilings[only]);
		const road = createRingRoad(7, only);
		const { boxes, signs } = buildRing(road, AREA / BLOCK, false);
		// No sheet of the wall, and no cloth, is left before it.
		for (const row of [...rowsOf(boxes), ...rowsOf(signs)]) {
			if (row[7] !== Kind.wall && row[7] !== Kind.sign) continue;
			if (Math.abs(row[12]! - AREA) > 2) continue;
			const beside = Math.abs(row[13]!) - row[6]! / 2 > half - 0.1;
			const above = row[1]! > to - 0.1 || row[1]! + row[5]! < from + 0.1;
			expect(beside || above).toBe(true);
		}
	}
});

test("each of the four kinds of view is there, and no two that follow each other are the same", () => {
	for (const seed of seeds) {
		const views = createRingRoad(seed)
			.stretches(0, RING)
			.filter(({ district }) => district === "view")
			.map(({ from }) => acrossOf(from));
		expect(new Set(views).size).toBe(across.length);
		views.forEach((what, i) =>
			expect(what).not.toBe(views[(i + 1) % views.length]!),
		);
	}
});

test("what grows is green: no hedge and nothing that climbs is brown", () => {
	for (const only of districts)
		for (const row of rowsIn(only)) {
			if (row[7] !== Kind.crop || row[17] === Leaf.blossom) continue;
			const [red, green, blue] = row.slice(8, 11) as [number, number, number];
			// (The farm's beets are as dark as beets are.)
			if (only === "farm") continue;
			expect(green).toBeGreaterThan(red * 1.1);
			expect(green).toBeGreaterThan(blue * 1.1);
		}
});

test("the gardens are watered when it rains, and the way through them stays dry", () => {
	expect(sprinkled(0)).toBe(0);
	expect(sprinkled(1)).toBe(1);
	expect(Object.keys(watered).sort()).toEqual(["farm", "homes", "woods"]);
	for (const [district, [from, to]] of Object.entries(watered)) {
		// (Its edge wavers, and comes at the most 1.9 m nearer: ./floor-glsl.ts, `pouredOn`.)
		expect(from).toBeGreaterThanOrEqual(1.9);
		expect(to).toBeLessThan(
			sections[district as keyof typeof watered].closed + 0.1,
		);
	}
	expect(ringFloorFragment).toContain("pouredOn(woodland(");
});

test("overhead the ring's decks run on in even bands, as no city's roofs do", () => {
	const { boxes } = outsideOf(createRingRoad(7));
	const tops = new Map<number, Set<number>>();
	for (let i = 0; i < boxes.length; i += ROW) {
		const [h, u, along, high] = [1, 2, 4, 5].map((k) => boxes[i + k]!);
		// (Only the decks reach down below the floor.)
		if (h !== -8 || along !== 23.8 || Math.abs(u!) < 36) continue;
		const band = Math.round(Math.abs(u!));
		tops.set(band, (tops.get(band) ?? new Set()).add(h + high!));
	}
	expect(tops.size).toBeGreaterThan(3);
	for (const heights of tops.values()) expect(heights.size).toBe(1);
});

test("a board of two colours changes them between two of its marks", () => {
	expect(signFragment).toContain("q.y < h * 0.36");
	expect(boarded(signFragment)).not.toContain("q.y < h * 0.36");
	expect(boarded(signFragment)).toContain(
		"q.y < top - pitch * max(n - 1.0, 1.0)",
	);
});

test("what one sees through is drawn apart, the round of it as rounds", () => {
	const kinds = (list: readonly number[]) =>
		new Set(rowsOf(list).map((row) => row[7]!));
	const airy = [Kind.plant, Kind.crop, Kind.fall, Kind.bubbles] as number[];
	const rising = new Set<string>();
	const [apart, round] = [new Set<number>(), new Set<number>()];
	for (const only of districts) {
		const road = createRingRoad(7, only);
		for (let i = 0; i < AREA / BLOCK; i++) {
			const block = buildRing(road, i, false);
			// The walls' shader draws neither.
			for (const list of [block.boxes, block.rounds])
				for (const kind of airy) expect(kinds(list).has(kind)).toBe(false);
			for (const kind of kinds(block.airy)) apart.add(kind);
			for (const kind of kinds(block.airyRounds)) round.add(kind);
			for (const kind of kinds(block.bubbles)) rising.add(`${only} ${kind}`);
		}
	}
	for (const kind of [Kind.plant, Kind.crop, Kind.fall, Kind.pipe] as number[])
		expect(apart.has(kind)).toBe(true);
	// The fountain; and each bubble in the tanks by itself.
	expect([...round]).toEqual([Kind.fall]);
	expect([...rising]).toEqual([`aquaria ${Kind.bubbles}`]);
});

test("the water works' lake alone is drawn as the shared water, whole along its area", () => {
	for (const only of districts) {
		const road = createRingRoad(7, only);
		const rows = Array.from({ length: AREA / BLOCK }, (_, i) => {
			const block = buildRing(road, i, false);
			expect(rowsOf(block.boxes).some((row) => row[7] === Kind.pond)).toBe(
				false,
			);
			return rowsOf(block.ponds);
		}).flat();
		if (only !== "water") expect(rows).toEqual([]);
		else {
			const long = rows.reduce((sum, row) => sum + row[4]!, 0);
			expect(Math.abs(long - AREA)).toBeLessThan(2);
			for (const row of rows) expect(row[1]! + row[5]!).toBeCloseTo(LAKE.up);
		}
	}
});

test("the sheets of a fall go aside in the shader as the water does", () => {
	// (What is reckoned here by hand is what the shader says.)
	expect(ringVertex).toContain(
		"p.x -= uRing.z * gone * gone * gone * (0.33333 - 0.2 * gone * gone);",
	);
	expect(ringVertex).toContain("sqrt(max(down * (2.0 * uRing.z - 30.0 + down)");
	for (let h = 0; h <= FALL.top; h += 0.5) {
		const down = FALL.top - h;
		const from = RADIUS - FALL.top;
		const gone = Math.sqrt(down * (2 * from + down)) / from;
		const series = RADIUS * gone ** 3 * (0.33333 - 0.2 * gone ** 2);
		expect(Math.abs(series - aside(FALL.top, h))).toBeLessThan(0.02);
	}
});
