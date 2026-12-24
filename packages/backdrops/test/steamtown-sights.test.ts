import { expect, test } from "bun:test";
import {
	BLOCK,
	LAMPS,
	STRIDE,
	sections as city,
	type Block,
} from "../src/parts/megacity/kinds";
import type { Atmosphere } from "../src/parts/climate/atmosphere";
import { createAirships } from "../src/parts/steamtown/airship";
import { buildTown } from "../src/parts/steamtown/block";
import { farTown } from "../src/parts/steamtown/far";
import {
	Kind,
	districts,
	plan,
	type TownStretch,
} from "../src/parts/steamtown/kinds";
import { dressOf, setsOf } from "../src/parts/steamtown/sights";
import { engineOf } from "../src/parts/steamtown/square";
import { wheelOf } from "../src/parts/steamtown/wheel";
import { createStreet, createTownStreet } from "../src/themes/walk/street";

const seeds = [5, 7, 11, 13];
const LONG = 9600;
const rowsOf = (values: readonly number[]) =>
	Array.from({ length: values.length / STRIDE }, (_, i) =>
		values.slice(i * STRIDE, (i + 1) * STRIDE),
	);
const ofKind = (values: readonly number[], kind: number) =>
	rowsOf(values).filter((row) => row[7] === kind);
/** The stretches of a road, those of one street at a time. */
const runsOf = (stretches: readonly TownStretch[]) => {
	const runs: TownStretch[][] = [];
	for (const seg of stretches)
		if (!runs.length || seg.begins) runs.push([seg]);
		else runs.at(-1)!.push(seg);
	return runs;
};
/** The first straight of a district that is dressed so, and its road. */
function dressed(seed: number, want: (seg: TownStretch) => boolean) {
	const road = createTownStreet(plan, seed);
	const seg = road.stretches(0, LONG).find((one) => !one.bend && want(one))!;
	const blocks: Block[] = [];
	for (let i = Math.floor(seg.from / BLOCK); i * BLOCK < seg.to; i++)
		blocks.push(buildTown(road, i, false));
	const list = (name: "boxes" | "signs" | "rounds") =>
		blocks.flatMap((block) => block[name]);
	return { road, seg, list };
}

test("how a town is dressed leaves its way as it was, and the megacity has no dressings", () => {
	const { sets: _, rare: __, ...bare } = plan;
	for (const seed of seeds) {
		const [road, plain] = [plan, bare].map((p) => createTownStreet(p, seed));
		for (let s = 0; s < 3000; s += 7) expect(road!.at(s)).toEqual(plain!.at(s));
		const [segs, others] = [road!, plain!].map((r) => r.stretches(0, 3000));
		expect(segs!.length).toBe(others!.length);
		segs!.forEach((seg, i) => expect(seg).toMatchObject(others![i]!));
		for (const seg of createStreet(seed).stretches(0, 1500)) {
			expect(city[seg.district]).toBeDefined();
			expect("set" in seg || "rare" in seg).toBe(false);
		}
	}
});

test("a district is dressed otherwise than the last time, and from end to end alike", () => {
	for (const seed of seeds) {
		const last = new Map<string, number>();
		const met = new Set<string>();
		for (const run of runsOf(createTownStreet(plan, seed).stretches(0, LONG))) {
			const [{ district, set, rare }] = run as [TownStretch];
			expect(setsOf(district)).toContain(set!);
			expect(set).not.toBe(last.get(district));
			for (const seg of run) expect(seg).toMatchObject({ district, set });
			for (const seg of run) expect(seg.rare).toBe(rare);
			last.set(district, set!);
			met.add(`${district} ${set}`);
		}
		expect(met.size).toBe(
			districts.reduce((sum, district) => sum + setsOf(district).length, 0),
		);
	}
});

test("gates of one form do not go on from one street to the next", () => {
	let met = 0;
	for (let seed = 1; seed <= 40; seed++) {
		const gates = runsOf(createTownStreet(plan, seed).stretches(0, 6000)).map(
			([seg]) =>
				seg!.district === "galerie" || seg!.district === "portes"
					? dressOf(seg!).gate
					: undefined,
		);
		gates.slice(1).forEach((gate, i) => {
			if (!gate || !gates[i]) return;
			met++;
			expect(gate).not.toBe(gates[i]!);
		});
	}
	expect(met).toBeGreaterThan(200);
});

test("the great wheel comes by after a quarter of an hour or so, and the first of them within ten minutes", () => {
	const gaps: number[] = [];
	const soon = (seed: number) => {
		const road = createTownStreet(plan, seed);
		return road.stretches(0, 820).some((seg) => wheelOf(road, seg)! < 820);
	};
	// (Now and then a canal has no room for it.)
	const roads = Array.from({ length: 24 }, (_, seed) => soon(seed));
	expect(roads.filter(Boolean).length).toBeGreaterThan(21);
	for (const seed of seeds) {
		const road = createTownStreet(plan, seed);
		const at = road
			.stretches(0, LONG)
			.flatMap((seg) => wheelOf(road, seg) ?? []);
		at.slice(1).forEach((s, i) => gaps.push(s - at[i]!));
	}
	expect(Math.min(...gaps)).toBeGreaterThan(400);
	const mean = gaps.reduce((a, b) => a + b) / gaps.length;
	expect(mean).toBeGreaterThan(1000);
	expect(mean).toBeLessThan(1600);
});

test("the wheel touches no house and no tower, near or far", () => {
	let met = 0;
	for (const seed of seeds) {
		const road = createTownStreet(plan, seed);
		for (const seg of road.stretches(0, LONG)) {
			const s = wheelOf(road, seg);
			if (s === undefined) continue;
			met++;
			const index = Math.floor(s / BLOCK);
			const own = buildTown(road, index, true);
			const [wheel] = ofKind(own.signs, Kind.wheel);
			const [x, z] = [wheel![0]! + own.origin[0], wheel![2]! + own.origin[1]];
			const turn = wheel![3]! + wheel![18]!;
			const [half, middle] = [wheel![5]! / 2, wheel![1]! + wheel![5]! / 2];
			/** Whether something with its middle at (cx, cz) and up to `top` is where the wheel is. */
			const touches = (
				[cx, cz, top]: readonly [number, number, number],
				inside: (dx: number, dz: number) => boolean,
			) => {
				for (let off = -half; off <= half; off++) {
					const low = middle - Math.sqrt(half * half - off * off);
					if (top < low) continue;
					const px = x - Math.sin(turn) * off;
					const pz = z + Math.cos(turn) * off;
					if (inside(px - cx, pz - cz)) return true;
				}
				return false;
			};
			const houses = (row: number[], [ox, oz]: readonly [number, number]) => {
				const heading = row[3]! + row[18]!;
				const [c, t] = [Math.cos(heading), Math.sin(heading)];
				const [bend, u] = [row[16]!, row[13]!];
				return touches(
					[row[0]! + ox, row[2]! + oz, row[1]! + row[5]!],
					(dx, dz) => {
						const [a, b] = [dx * c + dz * t, dz * c - dx * t];
						// (Narrower towards the middle of its bend.)
						const wide =
							(row[4]! / 2) * ((1 - bend * (u + b)) / (1 - bend * u));
						return Math.abs(a) < wide && Math.abs(b) < row[6]! / 2;
					},
				);
			};
			const drums = (row: number[], [ox, oz]: readonly [number, number]) =>
				touches(
					[row[0]! + ox, row[2]! + oz, row[1]! + row[5]!],
					(dx, dz) => Math.hypot(dx, dz) < row[4]! / 2,
				);
			// Its legs: under it, nine metres to either side and two before and behind.
			const legs = rowsOf(buildTown(road, index, false).boxes).filter(
				(row) => row[4] === 0.7 && row[5] === 13,
			);
			expect(legs.length).toBe(4);
			for (const row of legs) {
				const [dx, dz] = [row[0]! - wheel![0]!, row[2]! - wheel![2]!];
				const along = dz * Math.cos(turn) - dx * Math.sin(turn);
				expect(Math.abs(along)).toBeCloseTo(9, 1);
				expect(Math.hypot(dx, dz)).toBeCloseTo(Math.hypot(9, 2), 1);
			}
			for (let k = Math.max(0, index - 8); k < index + 10; k++) {
				const { boxes, rounds, origin } = buildTown(road, k, true);
				for (const kind of [Kind.facade, Kind.roof])
					for (const row of ofKind(boxes, kind))
						expect(houses(row, origin)).toBe(false);
				for (const row of ofKind(rounds, Kind.turret))
					expect(drums(row, origin)).toBe(false);
			}
			const far = farTown(road, s - 120);
			for (const row of rowsOf(far.rounds))
				expect(drums(row, far.origin)).toBe(false);
			for (const row of rowsOf(far.boxes))
				expect(houses(row, far.origin)).toBe(false);
		}
	}
	expect(met).toBeGreaterThan(20);
});

test("where the wheel is to be seen, the houses before it are low and no wheels turn on the walls", () => {
	for (const seed of seeds) {
		const { road, seg, list } = dressed(seed, ({ rare }) => !!rare);
		const over = ofKind(list("boxes"), Kind.facade).filter(
			(row) =>
				row[12]! > seg.from && row[12]! < seg.to && row[13]! * seg.open > 20,
		);
		expect(over.length).toBeGreaterThan(3);
		// (Not those of the row at its beginning, which are turned.)
		for (const row of over.filter((one) => !one[18]))
			expect(row[1]! + row[5]! - road.at(row[12]!).y).toBeLessThan(13);
		const gears = ofKind(list("signs"), Kind.gear).filter(
			(row) => row[12]! > seg.from + 12 && row[12]! < seg.to - 12,
		);
		expect(gears).toEqual([]);
	}
});

test("a square has an engine tower with an airship, or a gas holder and neither tower nor viaduct", () => {
	for (const head of ["engine", "holder"] as const) {
		const { road, seg, list } = dressed(
			7,
			(one) => one.district === "place" && dressOf(one).square === head,
		);
		const lids = ofKind(list("rounds"), Kind.holder);
		const between = (row: number[]) => row[12]! > seg.from && row[12]! < seg.to;
		const arches = ofKind(list("signs"), Kind.viaduct).filter(between);
		expect(lids.length).toBe(head === "holder" ? 2 : 0);
		expect(arches.length > 0).toBe(head === "engine");
		expect(engineOf(seg) !== undefined).toBe(head === "engine");
		const ships = createAirships({}, road);
		const here = (seg.from + seg.to) / 2;
		const { x, z } = road.at(here);
		ships.light!({} as Atmosphere, 0, { here, eye: [x, z], base: [0, 0] });
		// Over a square without a tower there is none; one may be seen from it, over the next.
		const { visible, position } = ships.objects[1]!;
		const off = Math.hypot(position.x - x, position.z - z);
		if (head === "engine") expect(visible && off < 60).toBe(true);
		else expect(!visible || off > 60).toBe(true);
		ships.dispose();
		// By night its upper part has sunk, but not into the ground, and the lower one is within its wall.
		const tops = lids.map(
			(row) => row[1]! + row[5]! - row[17]! - road.at(here).y,
		);
		if (lids.length) {
			expect(Math.max(...tops)).toBeGreaterThan(7);
			expect(Math.min(...tops)).toBeLessThan(1.4);
		}
	}
});

test("the rail over the canal goes from its one end to the other, and its frames stand clear", () => {
	for (const seed of seeds) {
		const { road, seg, list } = dressed(
			seed,
			(one) => one.district === "quai" && dressOf(one).canal === "hanging",
		);
		expect(
			ofKind(list("signs"), Kind.viaduct).some(
				(row) => Math.abs(row[13]!) < 2 && !row[18],
			),
		).toBe(false);
		const { right, far } = plan.sections.quai;
		const rail = ofKind(list("boxes"), Kind.groove).filter(
			(row) => row[12]! > seg.from && row[12]! < seg.to,
		);
		expect(rail.reduce((sum, row) => sum + row[4]!, 0)).toBeGreaterThan(
			(seg.to - seg.from) * 0.95,
		);
		// (Lying across the road and leaning: the legs.)
		const legs = ofKind(list("boxes"), Kind.iron).filter(
			(row) => row[5] === 0.75 && row[14],
		);
		expect(legs.length).toBeGreaterThan(3);
		for (const row of legs) {
			const reach = [-1, 1].map((k) => Math.abs(row[13]! + (k * row[4]!) / 2));
			expect(Math.min(...reach)).toBeGreaterThan(right + 0.5);
			expect(Math.max(...reach)).toBeLessThan(far);
			// Midway between two lamps, give or take.
			const off = Math.abs((row[12]! % LAMPS) - LAMPS / 2);
			expect(off).toBeLessThan(1);
		}
		expect(road.at(seg.from).district).toBe("quai");
	}
});

test("the barges lie in the water, clear of what stands in it", () => {
	let met = 0;
	for (const seed of seeds)
		for (const canal of ["viaduct", "hanging"] as const) {
			const { road, seg, list } = dressed(
				seed,
				(one) => one.district === "quai" && dressOf(one).canal === canal,
			);
			const hulls = ofKind(list("boxes"), Kind.iron).filter(
				(row) => row[6] === 3.3 && row[12]! > seg.from && row[12]! < seg.to,
			);
			met += hulls.length;
			const { right, far } = plan.sections.quai;
			// (Lying across the road, their width is what they take of its length.)
			const across = [
				...ofKind(list("boxes"), Kind.iron).filter(
					(row) => row[5] === 0.75 && row[14],
				),
				...ofKind(list("signs"), Kind.viaduct).filter(
					(row) => Math.abs(row[18]!) > 1 && row[13]! * seg.open > right,
				),
			];
			expect(across.length).toBeGreaterThan(2);
			for (const hull of hulls) {
				const u = hull[13]! * seg.open;
				expect(u - 1.65).toBeGreaterThan(right);
				expect(u + 1.65).toBeLessThan(far);
				expect(hull[1]! - road.at(hull[12]!).y).toBeLessThan(-1.7);
				// (With its round ends it is as much longer as it is wide.)
				const half = (hull[4]! + 3.3) / 2;
				for (const row of across)
					expect(Math.abs(row[12]! - hull[12]!)).toBeGreaterThan(
						half + row[6]! / 2,
					);
			}
		}
	expect(met).toBeGreaterThan(5);
});

test("a gate has the form of its street, and all gates of one street the same", () => {
	const roofs = { tower: Kind.dome, dial: Kind.roof, iron: undefined };
	for (const gate of ["tower", "dial", "iron"] as const) {
		const { seg, list } = dressed(
			7,
			(one) => one.district === "portes" && dressOf(one).gate === gate,
		);
		const over = (row: number[]) =>
			Math.abs(row[13]!) < 0.1 && row[12]! > seg.from + 6 && row[12]! < seg.to;
		const arches = ofKind(list("signs"), Kind.gate).filter(over);
		const fans = ofKind(list("signs"), Kind.truss).filter(
			(row) => over(row) && row[17] === 1,
		);
		if (gate === "iron") {
			expect(arches).toEqual([]);
			expect(fans.length).toBeGreaterThanOrEqual(4);
		} else {
			expect(arches.length).toBeGreaterThanOrEqual(2);
			expect(fans).toEqual([]);
		}
		const roof = roofs[gate];
		if (!roof) continue;
		const lids = [
			...ofKind(list("rounds"), roof),
			...ofKind(list("boxes"), roof),
		].filter(over);
		expect(lids.length).toBeGreaterThanOrEqual(arches.length);
	}
});
