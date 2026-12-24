import { expect, test } from "bun:test";
import {
	BLOCK,
	LAMP_ARM,
	STRIDE,
	across,
	lampAt as cityLampAt,
	sectionOf,
} from "../src/parts/megacity/kinds";
import type { Atmosphere } from "../src/parts/climate/atmosphere";
import { GRIME } from "../src/parts/megacity/grime";
import { createAirships } from "../src/parts/steamtown/airship";
import { buildTown } from "../src/parts/steamtown/block";
import { farTown } from "../src/parts/steamtown/far";
import {
	heightOf,
	ruleFor,
	storeysWithin,
} from "../src/parts/steamtown/heights";
import { isDoor } from "../src/parts/steamtown/front";
import { grainOf } from "../src/parts/steamtown/grain";
import { baysOf } from "../src/parts/steamtown/house";
import {
	BAYS,
	BAY_KINDS,
	Bay,
	Kind,
	PER_BAY,
	TIMBER,
	UPPER_LANTERN,
	cut,
	districts,
	lampAt,
	plan,
	sections,
} from "../src/parts/steamtown/kinds";
import {
	COLUMNS,
	DEPTH,
	layMoulds,
	mouldedUnit,
	turnedUnit,
} from "../src/parts/steamtown/moulds";
import { createTownStreet } from "../src/themes/walk/street";
import { createWalker } from "../src/themes/walk/walker";
import { cityWay } from "../src/themes/walk/way";

const seeds = [1, 7, 42];
const rowsOf = (values: readonly number[]) =>
	Array.from({ length: values.length / STRIDE }, (_, i) =>
		values.slice(i * STRIDE, (i + 1) * STRIDE),
	);

test("a street's width says how high its houses are, and whole storeys fit under it", () => {
	expect(ruleFor(7).wall).toBeLessThan(ruleFor(9).wall);
	expect(ruleFor(11.6).wall).toBeCloseTo(17.54);
	for (const across of [6, 9, 11.6, 33]) {
		const { wall } = ruleFor(across);
		expect(heightOf(storeysWithin(wall))).toBeLessThanOrEqual(wall + 0.05);
	}
});

test("the outlines lie within their picture, and the unit shapes within the outlines", () => {
	const { values, rows } = layMoulds();
	expect(rows).toBe(Object.keys(Kind).length);
	expect(values.length).toBe(rows * COLUMNS * DEPTH);
	for (let i = 0; i < values.length; i += DEPTH) {
		const [high, out, ...normal] = values.slice(i, i + DEPTH);
		expect(high).toBeGreaterThanOrEqual(0);
		expect(high).toBeLessThanOrEqual(1);
		expect(out).toBeGreaterThanOrEqual(0);
		expect(out).toBeLessThan(1.3);
		expect(Math.hypot(...normal)).toBeGreaterThan(0);
	}
	for (const unit of [
		turnedUnit(9, 2),
		turnedUnit(16),
		mouldedUnit(2),
		mouldedUnit(),
	]) {
		const corners = unit.position.length / 3;
		expect(Math.max(...unit.index)).toBeLessThan(corners);
		expect(unit.normal.length).toBe(unit.position.length);
	}
});

test("an outline seen from afar keeps to the one near by", () => {
	const { values } = layMoulds();
	for (const [name, row] of Object.entries(Kind)) {
		const corners = Array.from({ length: COLUMNS }, (_, i) => {
			const at = (row * COLUMNS + i) * DEPTH;
			return [values[at]!, values[at + 1]!] as const;
		});
		/** What it covers from its foot to its top, seen from the side. */
		const covers = (outline: typeof corners) =>
			outline.slice(1).reduce((sum, [high, out], i) => {
				const [low, before] = outline[i]!;
				return sum + ((high - low) * (out + before)) / 2;
			}, 0);
		/** How wide its top is. */
		const lid = (outline: typeof corners) => {
			const top = Math.max(...outline.map(([high]) => high));
			return Math.max(
				...outline.map(([high, out]) => (high === top ? out : 0)),
			);
		};
		const far = corners.filter((_, i) => i % 4 === 0 || i % 4 === 3);
		expect(lid(far), name).toBe(lid(corners));
		expect(Math.abs(covers(far) / covers(corners) - 1), name).toBeLessThan(
			0.16,
		);
	}
});

test("every house has a door, and no more bays than its number holds", () => {
	for (let i = 0; i < 200; i++) {
		let n = i;
		const random = () => ((n = (n * 16807 + 11) % 2147483647) % 1000) / 1000;
		for (let count = 2; count <= BAYS; count++) {
			const bays = baysOf(count, random);
			expect(bays).toHaveLength(count);
			expect(bays.some(isDoor)).toBe(true);
		}
	}
	// (Read again by a shader that counts exactly this far.)
	expect(BAY_KINDS ** BAYS).toBeLessThan(2 ** 24);
});

test("the lamps stand where the ground is lit by them", () => {
	// As ../src/parts/megacity/light-glsl.ts, `lampRow`, has it for the sorts of street.
	const { galerie, portes, place, ruelle, quai } = sections;
	for (const [name, street] of Object.entries({ galerie, portes })) {
		expect(street.sort).toBe(4);
		expect(lampAt[name as "galerie"]).toBeCloseTo(street.right - 2.3);
	}
	expect(ruelle.sort).toBe(3);
	expect(lampAt.ruelle).toBeCloseTo(ruelle.right - 0.45 - LAMP_ARM);
	expect(quai.sort).toBe(2);
	expect(lampAt.quai).toBeCloseTo(cityLampAt("quay") - LAMP_ARM);
	expect(lampAt.place).toBeCloseTo(
		Math.min(place.closed, place.far) - 0.45 - LAMP_ARM,
	);
});

test.each(seeds)(
	"town %i: every block is of whole rows of numbers, the same each time, and leaves the way free",
	(seed) => {
		const road = createTownStreet(plan, seed);
		const way = cityWay(road);
		const met = new Set<string>();
		for (let index = 0; index < 40; index++) {
			const block = buildTown(road, index, false);
			met.add(road.at((index + 0.5) * BLOCK).district);
			expect(buildTown(road, index, false)).toEqual(block);
			for (const list of [
				block.boxes,
				block.signs,
				block.rounds,
				block.shops,
			]) {
				expect(list.length % STRIDE).toBe(0);
				expect(list.every(Number.isFinite)).toBe(true);
			}
			const rows = [
				...rowsOf(block.boxes),
				...rowsOf(block.signs),
				...rowsOf(block.rounds),
				...rowsOf(block.shops),
			];
			for (const row of rows) {
				const [x, y, z] = [row[0]!, row[1]!, row[2]!];
				const [wide, high, deep, kind] = row.slice(4, 8) as [
					number,
					number,
					number,
					number,
				];
				expect(Math.min(wide, high, deep)).toBeGreaterThan(0);
				// What goes through an arch stands to its sides.
				if (kind === Kind.gate || kind === Kind.viaduct) continue;
				const s = index * BLOCK;
				const at = [x + block.origin[0], z + block.origin[1]] as const;
				const near = road.near(at[0], at[1], 40);
				if (near > 20) continue;
				const ground = nearestHeight(road, at, s);
				if (y - ground > 2.4 || y + high < ground + 0.05) continue;
				// As far as it reaches towards the middle, whichever way it is turned there.
				const reach = kind === Kind.facade ? deep / 2 : Math.max(deep, 0) / 2;
				expect(near - reach).toBeGreaterThan(1.6);
			}
			for (const row of [...rowsOf(block.boxes), ...rowsOf(block.signs)])
				if (row[7] === Kind.facade) {
					const coded = row[17]! % TIMBER;
					const floors = coded % PER_BAY;
					expect(floors).toBeGreaterThanOrEqual(3);
					expect(Math.floor(coded / PER_BAY)).toBeLessThanOrEqual(BAYS);
				}
		}
		expect([...met].sort()).toEqual([...districts].sort());
		const walker = createWalker(way);
		expect(walker.pose(0, true).eye.every(Number.isFinite)).toBe(true);
	},
);
function nearestHeight(
	road: ReturnType<typeof createTownStreet>,
	[x, z]: readonly [number, number],
	from: number,
) {
	let best = { away: Infinity, y: 0 };
	for (let s = Math.max(0, from - 40); s < from + 80; s += 2) {
		const p = road.at(s);
		const away = Math.hypot(p.x - x, p.z - z);
		if (away < best.away) best = { away, y: p.y };
	}
	return best.y;
}

test("streets that lie open come between those closed in, and none comes twice running", () => {
	for (const seed of seeds) {
		const road = createTownStreet(plan, seed);
		const met = road
			.stretches(0, 6000)
			.filter(({ begins }) => begins)
			.map(({ district }) => district);
		expect(met.length).toBeGreaterThan(30);
		met.forEach((district, i) => {
			expect(district).not.toBe(met[i + 1]);
			if (i + 3 > met.length) return;
			const open = met.slice(i, i + 3).filter((d) => sections[d].far);
			expect(open.length).toBeGreaterThan(0);
		});
	}
});

/** All the blocks of one district's `count` first. */
const blocksOf = (only: "portes" | "quai", count: number) => {
	const road = createTownStreet(plan, 7, only);
	return {
		road,
		blocks: Array.from({ length: count }, (_, i) => buildTown(road, i, false)),
	};
};
test("a street of gates has two or three of them, one every 36 metres", () => {
	const { road, blocks } = blocksOf("portes", 40);
	const gates = blocks
		.flatMap(({ signs }) => rowsOf(signs))
		.filter((row) => row[7] === Kind.gate)
		.map((row) => row[12]!);
	// (Those of iron are built of other things.)
	const streets = road
		.stretches(50, 920)
		.filter(
			({ bend, from, to, set = 0 }) =>
				!bend && from >= 50 && to <= 920 && set !== 2,
		);
	expect(streets.length).toBeGreaterThan(2);
	for (const { from, to } of streets) {
		// (The low one where a street begins stands by itself.)
		const own = gates.filter((s) => s > from + 2 && s < to);
		expect(own.length).toBeGreaterThanOrEqual(2);
		for (let i = 1; i < own.length; i++) expect(own[i]! - own[i - 1]!).toBe(36);
	}
});
test("nobody keeps a shop over the canal, and one can walk under what crosses it", () => {
	const { road, blocks } = blocksOf("quai", 12);
	const rows = blocks.flatMap(({ boxes, signs }) => [
		...rowsOf(boxes),
		...rowsOf(signs),
	]);
	const over = rows.filter(
		(row) => row[7] === Kind.facade && Math.abs(row[13]!) > 20,
	);
	expect(over.length).toBeGreaterThan(5);
	for (const row of over)
		for (let code = row[15]!, i = 0; i < BAYS; i++) {
			expect(code % BAY_KINDS).not.toBe(Bay.shop);
			code = Math.floor(code / BAY_KINDS);
		}
	const arches = rows.filter(
		(row) => row[7] === Kind.viaduct && Math.abs(row[13]!) < 1,
	);
	expect(arches.length).toBeGreaterThan(0);
	for (const row of arches) {
		// (../src/parts/steamtown/wall-glsl.ts has the arch 1.3 m from its sides.)
		const half = row[4]! / 2 - 1.3;
		const keeps = Math.abs(row[13]! - cityWay(road).keepAt(row[12]!));
		expect(half - keeps).toBeGreaterThan(1.2);
	}
});

test("the lanterns hang where the wall is lit by them: at every other joint of the bays, from the left as one faces it", () => {
	let met = 0;
	const road = createTownStreet(plan, 3);
	for (let index = 0; index < 60; index++) {
		const block = buildTown(road, index, false);
		const houses = rowsOf(block.boxes).filter(
			(row) => row[7] === Kind.facade && !row[16] && !row[18],
		);
		const low = rowsOf(block.rounds).filter(
			(row) => row[7] === Kind.lantern && Math.abs(row[4]! - 0.3) < 1e-6,
		);
		for (const house of houses) {
			const [side, long] = [Math.sign(house[13]!), house[4]! - 0.02];
			const cell = long / Math.floor((house[17]! % TIMBER) / PER_BAY);
			for (const lantern of low) {
				const x = lantern[12]! - house[12]!;
				if (Math.sign(lantern[13]!) !== side) continue;
				if (Math.abs(x) > long / 2 || Math.abs(house[13]!) > 20) continue;
				const joint = (long / 2 - side * x) / cell;
				expect(Math.abs(joint - Math.round(joint))).toBeLessThan(0.02);
				expect(Math.round(joint) % 2).toBe(1);
				met++;
			}
		}
	}
	expect(met).toBeGreaterThan(100);
});

test("a house says where its lantern higher up hangs, for its wall to be lit from there", () => {
	let met = 0;
	const road = createTownStreet(plan, 3);
	for (let index = 0; index < 60; index++) {
		const block = buildTown(road, index, false);
		const high = rowsOf(block.rounds).filter(
			(row) => row[7] === Kind.lantern && Math.abs(row[4]! - 0.27) < 1e-6,
		);
		for (const house of rowsOf(block.boxes)) {
			if (house[7] !== Kind.facade || house[16] || house[18]) continue;
			if (Math.abs(house[13]!) > 20) continue;
			const [side, long] = [Math.sign(house[13]!), house[4]! - 0.02];
			const hung = Math.floor(house[17]! / UPPER_LANTERN);
			const cell = long / Math.floor((house[17]! % TIMBER) / PER_BAY);
			const own = high.filter(
				(row) =>
					Math.sign(row[13]!) === side &&
					Math.abs(row[12]! - house[12]!) < long / 2 - 0.1,
			);
			expect(own.length).toBe(hung ? 1 : 0);
			if (!hung) continue;
			const [joint, floor] = [hung % 8, Math.floor(hung / 8)];
			expect(own[0]![12]! - house[12]!).toBeCloseTo(
				side * (long / 2 - joint * cell),
				1,
			);
			expect(floor).toBeGreaterThan(0);
			expect(floor).toBeLessThan(house[17]! % PER_BAY);
			met++;
		}
	}
	expect(met).toBeGreaterThan(20);
});

test("no awning hangs where a clock stands", () => {
	let met = 0;
	for (const seed of seeds) {
		const road = createTownStreet(plan, seed);
		for (let index = 0; index < 60; index++) {
			const block = buildTown(road, index, false);
			const clocks = rowsOf(block.signs).filter(
				(row) => row[7] === Kind.clock && row[4] === 0.72,
			);
			for (const awning of rowsOf(block.shops)) {
				if (awning[7] !== Kind.awning) continue;
				met++;
				for (const clock of clocks)
					expect(
						Math.abs(clock[12]! - awning[12]!) > awning[4]! / 2 ||
							Math.abs(clock[13]! - awning[13]!) > awning[6]! / 2,
					).toBe(true);
			}
		}
	}
	expect(met).toBeGreaterThan(30);
});

test("the grain of stone is even where the dirt is, and leans where that rises", () => {
	const flat = new Uint8Array(GRIME * GRIME * 4).fill(128);
	expect(Array.from(grainOf(flat).subarray(0, 4))).toEqual([128, 128, 128, 0]);
	const rising = flat.slice();
	rising[4] = 168;
	const leans = grainOf(rising);
	// (The place before it looks back along the wall, and up it nothing changes.)
	expect(leans[0]).toBeLessThan(120);
	expect(leans[1]).toBe(128);
});

test("no pipe comes down to the ground before a shop, a door or a window", () => {
	const half: Partial<Record<number, number>> = {
		[Bay.window]: 0.55,
		[Bay.door]: 0.6,
		[Bay.low]: 0.6,
		[Bay.entry]: 0.6,
	};
	let met = 0;
	const road = createTownStreet(plan, 5);
	for (let index = 0; index < 120; index++) {
		const block = buildTown(road, index, false);
		const houses = rowsOf(block.boxes).filter(
			(row) => row[7] === Kind.facade && !row[16] && !row[18],
		);
		const pipes = rowsOf(block.rounds).filter(
			(row) =>
				row[7] === Kind.brass &&
				row[4]! < 0.19 &&
				row[5]! > 5 &&
				row[1]! - road.at(row[12]!).y < 1,
		);
		for (const house of houses) {
			const [side, long] = [Math.sign(house[13]!), house[4]! - 0.02];
			const cell = long / Math.floor((house[17]! % TIMBER) / PER_BAY);
			const wall = Math.abs(house[13]!) - house[6]! / 2;
			for (const pipe of pipes) {
				const x = pipe[12]! - house[12]!;
				if (Math.sign(pipe[13]!) !== side || Math.abs(x) > long / 2) continue;
				if (Math.abs(wall - Math.abs(pipe[13]!) - 0.2) > 0.01) continue;
				const from = (long / 2 - side * x) / cell;
				const bay = Math.floor(from);
				const as = Math.floor(house[15]! / BAY_KINDS ** bay) % BAY_KINDS;
				const off = Math.abs(from - bay - 0.5) * cell - pipe[4]! / 2;
				expect(off).toBeGreaterThan(half[as] ?? Number.POSITIVE_INFINITY);
				met++;
			}
		}
	}
	expect(met).toBeGreaterThan(10);
});

test("a tower beyond the houses neither comes nor goes while it is near and before the eye", () => {
	const road = createTownStreet(plan, 1);
	const towers = (here: number) => {
		const { origin, rounds } = farTown(road, here);
		return rowsOf(rounds).map(
			(row) => [row[0]! + origin[0], row[2]! + origin[1]] as const,
		);
	};
	let before = towers(0);
	for (let here = 60; here < 2400; here += 60) {
		const now = towers(here);
		const eye = road.at(here);
		const seen = ([x, z]: readonly [number, number]) => {
			const [dx, dz] = [x - eye.x, z - eye.z];
			const aside = Math.abs(Math.atan2(dz, dx) - eye.heading);
			return aside < 0.78 && Math.hypot(dx, dz) < 300;
		};
		const missing = (these: typeof now, those: typeof now) =>
			these.filter(
				(one) =>
					seen(one) &&
					!those.some(
						(two) => Math.hypot(one[0] - two[0], one[1] - two[1]) < 1,
					),
			);
		expect(missing(now, before)).toEqual([]);
		expect(missing(before, now)).toEqual([]);
		before = now;
	}
});

test("no tower at a street's end stands in a canal or on a square", () => {
	let met = 0;
	for (const seed of seeds) {
		const road = createTownStreet(plan, seed);
		for (let index = 0; index < 120; index++) {
			const { origin, rounds } = buildTown(road, index, true);
			for (const row of rowsOf(rounds)) {
				// (Only they are so wide and so high.)
				if (row[7] !== Kind.turret || row[4]! < 11 || row[5]! < 30) continue;
				met++;
				const [x, z] = [row[0]! + origin[0], row[2]! + origin[1]];
				for (let s = index * BLOCK; s < (index + 1) * BLOCK + 200; s += 2) {
					const p = road.at(s);
					const section = sectionOf(road, p);
					if (!section.far) continue;
					const [c, t] = [Math.cos(p.heading), Math.sin(p.heading)];
					const on = (x - p.x) * c + (z - p.z) * t;
					const u = (z - p.z) * c - (x - p.x) * t;
					if (Math.abs(on) > 2 || Math.sign(u) !== p.open) continue;
					expect(Math.abs(u)).toBeGreaterThan(section.far + 9);
				}
			}
		}
	}
	expect(met).toBeGreaterThan(40);
});

test("the airship over the town goes on smoothly, and keeps ahead", () => {
	const road = createTownStreet(plan, 7);
	const ships = createAirships({}, road);
	const [ship] = ships.objects;
	let before: readonly [number, number, number] | undefined;
	for (let i = 0; i < 4000; i++) {
		const here = i * 0.5;
		const { x, z } = road.at(here);
		ships.light!({} as Atmosphere, i * 0.5, {
			here,
			eye: [x, z],
			base: [0, 0],
		});
		const now = ship!.position.toArray();
		if (before) {
			expect(Math.hypot(...now.map((v, k) => v - before![k]!))).toBeLessThan(2);
		}
		const away = Math.hypot(now[0] - x, now[2] - z);
		expect(away).toBeGreaterThan(120);
		expect(away).toBeLessThan(700);
		before = now;
	}
	ships.dispose();
});

test("nothing stands within the piers of a gate", () => {
	for (const seed of seeds) {
		const road = createTownStreet(plan, seed);
		for (let index = 0; index < 60; index++) {
			const { signs, props } = buildTown(road, index, false);
			const gates = rowsOf(signs).filter((row) => row[7] === Kind.gate);
			for (const gate of gates)
				for (const { at, name } of props) {
					if (name === "entrance") continue;
					const [c, t] = [Math.cos(gate[3]!), Math.sin(gate[3]!)];
					const [dx, dz] = [at[0] - gate[0]!, at[2] - gate[2]!];
					if (Math.abs(dx * c + dz * t) > gate[4]! / 2) continue;
					expect(Math.abs(dz * c - dx * t)).toBeLessThan(gate[6]! / 2 - 1.5);
				}
		}
	}
});

test("what has holes is drawn apart from the rest, near and far", () => {
	const road = createTownStreet(plan, 7);
	let met = 0;
	for (let index = 0; index < 20; index++)
		for (const coarse of [false, true]) {
			const { boxes, signs } = buildTown(road, index, coarse);
			expect(rowsOf(boxes).some((row) => cut.has(row[7]!))).toBe(false);
			expect(rowsOf(signs).every((row) => cut.has(row[7]!))).toBe(true);
			met += rowsOf(signs).length;
		}
	expect(met).toBeGreaterThan(200);
});

test("the shaft that drives a house's wheels goes over its shops' boards, and on into the next house", () => {
	const road = createTownStreet(plan, 5);
	let met = 0;
	for (let index = 0; index < 120; index++) {
		const block = buildTown(road, index, false);
		const boards = rowsOf(block.boxes).filter((row) => row[7] === Kind.board);
		const houses = rowsOf(block.boxes).filter((row) => row[7] === Kind.facade);
		const high = (row: number[]) => row[1]! - road.at(row[12]!).y;
		for (const rod of rowsOf(block.rounds)) {
			if (rod[7] !== Kind.rod) continue;
			const house = houses.find(
				(row) =>
					Math.abs(row[12]! - rod[12]!) < 0.01 && row[13]! * rod[13]! > 0,
			)!;
			expect(house[4]! - rod[4]!).toBeLessThan(0.4);
			for (const board of boards)
				if (Math.abs(board[12]! - rod[12]!) < house[4]! / 2)
					expect(high(rod)).toBeGreaterThan(high(board) + board[5]!);
			met++;
		}
	}
	expect(met).toBeGreaterThan(5);
});

test("far off a block is built in outline: its houses and towers, nothing on the ground", () => {
	const road = createTownStreet(plan, 7);
	for (let index = 0; index < 12; index++) {
		const whole = buildTown(road, index, false);
		const coarse = buildTown(road, index, true);
		const fronts = (values: number[]) =>
			rowsOf(values).filter((row) => row[7] === Kind.facade);
		expect(fronts(coarse.boxes)).toEqual(fronts(whole.boxes));
		expect(coarse.rounds.length).toBeLessThan(whole.rounds.length);
		expect(coarse.feet).toEqual([]);
		expect(coarse.vents).toEqual([]);
	}
});

test("the towers beyond the street stand clear of the road and of its houses", () => {
	const road = createTownStreet(plan, 7);
	for (const here of [0, 400, 900]) {
		const { origin, boxes, rounds } = farTown(road, here);
		const rows = [...rowsOf(boxes), ...rowsOf(rounds)];
		expect(rows.length).toBeGreaterThan(20);
		const p = road.at(here);
		const section = sectionOf(road, p);
		const most = Math.max(
			across(section, p.open, 1),
			across(section, p.open, -1),
		);
		for (const row of rows)
			expect(
				road.near(row[0]! + origin[0], row[2]! + origin[1], 200),
			).toBeGreaterThan(most + 9);
	}
});
