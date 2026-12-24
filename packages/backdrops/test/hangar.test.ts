import { readFileSync, readdirSync } from "node:fs";
import { basename, join } from "node:path";
import { beforeAll, expect, test } from "bun:test";
import { faultsOf } from "../scripts/hangar/specs";
import { hallOf, shares, stateOf, OPEN } from "../src/parts/hangar/bays";
import { buildHangar } from "../src/parts/hangar/block";
import { DARK } from "../src/parts/hangar/contact";
import { createFloors } from "../src/parts/hangar/floors";
import { goodNames } from "../src/parts/hangar/goods";
import { lampsAt } from "../src/parts/hangar/hours";
import {
	ASIDE,
	BEND,
	CLEAR,
	CORRIDOR,
	DECK_HALF,
	DEEP,
	DOOR,
	FEW,
	GATE,
	Kind,
	LAMPS,
	LIGHTS,
	PANELS,
	POSTS,
	SCRAP,
	TUNNEL,
	isHall,
	long,
	plan,
	type District,
} from "../src/parts/hangar/kinds";
import { machineLit } from "../src/parts/hangar/light-glsl";
import { withOthers, type HangarShapes } from "../src/parts/hangar/load";
import {
	LIP,
	partNames,
	piecesOf,
	plates,
	slots,
	type Piece,
} from "../src/parts/hangar/machines";
import { smelterNames } from "../src/parts/hangar/smelter";
import { wreckNames } from "../src/parts/hangar/wrecks";
import { BLOCK, LAP, STRIDE } from "../src/parts/megacity/kinds";
import { readProp } from "../src/parts/megacity/load";
import { propFragment } from "../src/parts/megacity/prop-glsl";
import { createTownStreet } from "../src/themes/walk/street";

const seeds = [1, 7, 42];
const rowsOf = (values: readonly number[]) =>
	Array.from({ length: values.length / STRIDE }, (_, i) =>
		values.slice(i * STRIDE, (i + 1) * STRIDE),
	);
/** Metres of one whole round, in which each hall comes once. */
const round =
	long.gantry +
	long.floor +
	long.guns +
	long.scrap +
	4 * long.passage +
	long.command +
	long.descent;
const roads = new Map(
	seeds.map((seed) => [seed, createTownStreet(plan, seed)]),
);
/** The districts as one comes to them, over so many metres. */
const comes = (seed: number, metres = 3 * round) => {
	const all: { district: District; from: number; to: number }[] = [];
	for (const { district, from, to } of roads
		.get(seed)!
		.stretches(0, metres - 1)) {
		const last = all.at(-1);
		// (A passage is of a straight part and a bend.)
		if (last?.district === district) last.to = to;
		else all.push({ district, from, to });
	}
	return all;
};
const files = [...partNames, ...goodNames, ...wreckNames, ...smelterNames];
const bytesOf = (name: string) =>
	new Uint8Array(
		readFileSync(
			join(import.meta.dirname, `../src/parts/hangar/assets/${name}.glb`),
		),
	);
let shapes: HangarShapes;
beforeAll(async () => {
	shapes = withOthers(
		Object.fromEntries(
			await Promise.all(
				files.map(async (name) => [
					name,
					await readProp(name, bytesOf(name).buffer),
				]),
			),
		) as Parameters<typeof withOthers>[0],
	);
});
/** Each corner of a piece. */
function* cornersOf(piece: string) {
	const place = shapes[piece as Piece].near.getAttribute("position");
	for (let i = 0; i < place.count; i++)
		yield [place.getX(i), place.getY(i), place.getZ(i)] as const;
}

test("the files are as light as they have to be, without a picture in them", async () => {
	expect(
		await faultsOf(
			Object.fromEntries(files.map((name) => [name, bytesOf(name)])),
		),
	).toEqual([]);
});

test("no model has the name of another part's: a page for trials knows them by it alone", () => {
	const parts = join(import.meta.dirname, "../src/parts");
	const names = readdirSync(parts, { recursive: true, encoding: "utf8" })
		.filter((path) => path.endsWith(".glb"))
		.map((path) => basename(path));
	expect(names.filter((name, i) => names.indexOf(name) !== i)).toEqual([]);
});

test("one comes to something else after 100 metres at most, and never from a hall into a hall", () => {
	// (What repeats along it goes on over the lap that the shaders count in, and from one district into the next.)
	for (const every of [
		2 * BLOCK,
		LAMPS.every * FEW,
		2 * SCRAP.lamps.every,
		LIGHTS,
		CORRIDOR.lights,
	]) {
		expect(LAP % every).toBe(0);
	}
	for (const every of [PANELS.every, POSTS.every, TUNNEL.every])
		expect((BLOCK / every) % 1).toBeCloseTo(0);
	const starts = new Set(
		Array.from(
			{ length: 12 },
			(_, seed) => createTownStreet(plan, seed).at(1).district,
		),
	);
	for (const seed of seeds) {
		const all = comes(seed);
		const met = new Set(all.map(({ district }) => district));
		expect(met.size).toBe(7);
		for (const [i, { district, from, to }] of all.entries()) {
			expect(to - from).toBe(long[district]);
			expect(to - from).toBeLessThanOrEqual(100);
			expect(from % BLOCK).toBe(0);
			const next = all[i + 1]?.district;
			if (isHall(district)) expect(next && isHall(next)).toBeFalsy();
		}
	}
	expect(starts).toEqual(new Set(["gantry", "floor"]));
});

test("the way is level but for the tunnel, which ends as high as it began; only a passage bends", () => {
	for (const seed of seeds) {
		const road = roads.get(seed)!;
		for (const { district, from, to } of comes(seed)) {
			let least = 0;
			for (let s = from; s <= to; s += 1) {
				const { y } = road.at(s);
				least = Math.min(least, y);
				if (district !== "descent") expect(y).toBeCloseTo(0);
			}
			expect(road.at(to).y).toBeCloseTo(0);
			if (district === "descent") expect(least).toBeCloseTo(-TUNNEL.deep, 1);
			const turn = Math.abs(road.at(to).heading - road.at(from).heading);
			if (district !== "passage") expect(turn).toBeCloseTo(0);
			else {
				expect(turn).toBeGreaterThan(BEND.least - 0.001);
				expect(turn).toBeLessThan(BEND.least + BEND.more + 0.001);
			}
		}
	}
});

test("in a hall most machines have some of their armour off, and few have none at all", () => {
	const all = Object.values<number>(shares).reduce((sum, share) => sum + share);
	expect(shares.worked / all).toBeGreaterThan(0.6);
	for (let n = 0; n < 200; n++) {
		const hall = hallOf(5, n * round);
		expect(hall).toEqual(hallOf(5, n * round));
		const { bays, gates } = hall;
		const met = Object.fromEntries(
			Object.keys(shares).map((state) => [
				state,
				bays.filter((bay) => stateOf(bay) === state).length,
			]),
		);
		expect(met).toEqual(shares);
		// What one sees first is neither an empty bay nor a skeleton.
		expect(bays.slice(0, 2).map(stateOf)).not.toContain("empty");
		expect(bays.slice(0, 4).map(stateOf)).not.toContain("bare");
		const open = bays.filter(({ machine }) => machine?.open);
		expect(open.length).toBe(OPEN);
		// (A hatch that is off cannot hang open.)
		for (const { machine } of open)
			expect(machine!.off.has("chest")).toBe(false);
		// A gate to either side, no bay before it, and one of them open at least.
		expect(gates.map(({ side }) => side).sort()).toEqual([-1, 1]);
		expect(gates.some((gate) => gate.open)).toBe(true);
		for (const gate of gates)
			for (const bay of bays)
				if (bay.side === gate.side)
					expect(Math.abs(bay.at - gate.at)).toBeGreaterThanOrEqual(
						GATE.half + 4,
					);
	}
});

test("a machine is put up of one piece to each place, whatever is off", () => {
	const whole = piecesOf({ off: new Set(), open: false });
	expect(new Set(whole).size).toBe(whole.length);
	expect(whole).toContain("hatch");
	const open = piecesOf({ off: new Set(), open: true });
	expect(open).toContain("hatchopen");
	expect(open).not.toContain("hatch");
	const bare = piecesOf({ off: new Set(slots), open: false });
	expect(bare.filter((piece) => whole.includes(piece))).toEqual([]);
	for (const slot of slots) {
		const one = piecesOf({ off: new Set([slot]), open: false });
		expect(new Set(one).size).toBe(one.length);
		expect(one).not.toEqual(whole);
	}
});

test("the armour that hangs there is as large as the code takes it for, and an open hatch's edge where the steps end", () => {
	for (const [name, { x, z, low, high, eyes }] of Object.entries(plates)) {
		const all = [...cornersOf(name)];
		const [y0, y1] = [
			Math.min(...all.map((c) => c[1])),
			Math.max(...all.map((c) => c[1])),
		];
		expect(Math.abs(y0 - low)).toBeLessThan(0.03);
		expect(Math.abs(y1 - high)).toBeLessThan(0.03);
		for (const [axis, middle] of [
			[0, x],
			[2, z],
		] as const) {
			const at = all.map((c) => c[axis]);
			expect(
				Math.abs((Math.min(...at) + Math.max(...at)) / 2 - middle),
			).toBeLessThan(0.05);
		}
		// What it hangs by is on its edge, all round its middle.
		for (const [aside, up, front] of eyes)
			expect(
				Math.min(
					...all.map((c) =>
						Math.hypot(c[0] - x - aside, c[1] - low - up, c[2] - z - front),
					),
				),
			).toBeLessThan(0.02);
		expect(
			new Set(eyes.map(([aside, , front]) => `${aside > 0} ${front > 0}`)).size,
		).toBe(4);
	}
	const lip = [...cornersOf("hatchopen")].reduce((a, b) =>
		b[2] > a[2] ? b : a,
	);
	expect(lip[2]).toBeCloseTo(LIP.z, 1);
	expect(
		Math.abs(
			Math.max(
				...[...cornersOf("hatchopen")]
					.filter((c) => c[2] > LIP.z - 0.2)
					.map((c) => c[1]),
			) - LIP.y,
		),
	).toBeLessThan(0.05);
});

/** Half the width of the way that has to be free, so far into a district. */
function freeIn(district: District, open: number, side: number) {
	if (district === "gantry") return DECK_HALF - 0.15;
	if (district === "floor") return CLEAR - 0.02;
	if (district === "guns") return side === open ? CORRIDOR.sill - 0.4 : 2;
	if (district === "passage") return DOOR.half - 0.01;
	if (district === "scrap") return SCRAP.clear - 0.02;
	return POSTS.aside - 0.2;
}

test.each(seeds)(
	"hangar %i: every block is of whole rows of numbers, the same each time, and leaves the way free",
	(seed) => {
		const road = roads.get(seed)!;
		const kinds = new Set<number>();
		const names = new Set<string>();
		const bad = new Set<string>();
		for (let index = 0; index < round / BLOCK; index++) {
			const block = buildHangar(road, index, false);
			expect(buildHangar(road, index, false)).toEqual(block);
			const { district, open } = road.at((index + 0.5) * BLOCK);
			const { from, to } = comes(seed).find(
				(one) => one.to > (index + 0.5) * BLOCK,
			)!;
			for (const list of [block.boxes, block.rounds]) {
				expect(list.length % STRIDE).toBe(0);
				expect(list.every(Number.isFinite)).toBe(true);
				for (const row of rowsOf(list)) {
					const [, y, , , wide, high, deep, kind] = row;
					kinds.add(kind!);
					const s = row[12]!;
					const h = y! - road.at(s).y;
					// (Those that are turned lie across.)
					const across = row[18] ? wide! / 2 : deep! / 2;
					const u = Math.abs(row[13]!) - across;
					const rise = (Math.abs(row[14]!) * wide!) / 2;
					const half =
						Math.min(s - from, to - s) > 1.7
							? freeIn(district, open, Math.sign(row[13]!))
							: DOOR.half - 0.01;
					if (h - rise < 2.2 && h + rise + high! > 0.03 && u <= half)
						bad.add(
							`${district} ${kind} ${(s - from).toFixed(1)} u ${row[13]!.toFixed(2)} h ${h.toFixed(2)} ${wide} ${high} ${deep} > ${half}`,
						);
				}
			}
			const coarse = buildHangar(road, index, true);
			expect(coarse.boxes.length).toBeLessThan(block.boxes.length);
			expect(coarse.rounds).toEqual([]);
			for (const { name } of block.props) names.add(name);
		}
		expect([...bad]).toEqual([]);
		expect(kinds).toEqual(new Set(Object.values(Kind)));
		for (const name of names) expect(Object.keys(shapes)).toContain(name);
		for (const name of [...goodNames, ...wreckNames, ...smelterNames])
			expect([...names]).toContain(name);
	},
);

test("what runs along a passage goes on round its bend without a gap", () => {
	const road = roads.get(7)!;
	for (const { district, from } of comes(7)) {
		if (district !== "passage") continue;
		const { boxes } = buildHangar(road, from / BLOCK, false);
		const runs = new Map<string, number>();
		const rows = rowsOf(boxes).map((row) => {
			const [wide, high, deep] = row.slice(4, 7);
			const [u, bend] = [row[13]!, row[16]!];
			// (A box is as long as it is along its own line.)
			return {
				run: [u, high, deep, row[1]!.toFixed(3)].join(),
				length: wide! / (1 - bend * u),
			};
		});
		for (const { run, length } of rows) if (length > 4) runs.set(run, 0);
		for (const { run, length } of rows)
			if (runs.has(run)) runs.set(run, runs.get(run)! + length);
		expect(runs.size).toBeGreaterThan(8);
		for (const length of runs.values())
			expect(length).toBeCloseTo(long.passage);
	}
});

test("nothing is put up twice, by one block or by two", () => {
	for (const seed of seeds) {
		const road = roads.get(seed)!;
		const met = new Set<string>();
		for (let index = 0; index < round / BLOCK; index++) {
			const { boxes, rounds, props } = buildHangar(road, index, false);
			const all = [
				...[...rowsOf(boxes), ...rowsOf(rounds)].map((row) =>
					// Its place along, off the middle and up, its size and kind, how it slopes and turns.
					[12, 13, 1, 4, 5, 6, 7, 14, 18].map((i) => row[i]!.toFixed(3)).join(),
				),
				...props.map(({ name, at }) =>
					[name, ...at.map((n) => n.toFixed(2)), index].join(),
				),
			];
			for (const own of all) {
				expect(met.has(own) ? own : "").toBe("");
				met.add(own);
			}
		}
	}
});

test("each machine on the gantry looks straight at it, its steps end right before its hatch, and the railing opens there", () => {
	for (const seed of seeds) {
		const road = roads.get(seed)!;
		for (const { district, from } of comes(seed, 2 * round)) {
			if (!isHall(district)) continue;
			const { bays } = hallOf(road.seed, from);
			const blocks = Array.from({ length: long[district] / BLOCK }, (_, i) =>
				buildHangar(road, from / BLOCK + i, false),
			);
			const props = blocks.flatMap((block) => block.props);
			const boxes = blocks.flatMap((block) => rowsOf(block.boxes));
			const near = (s: number, side: number) =>
				boxes.filter(
					(row) =>
						Math.abs(row[12]! - ((from + s) % LAP)) < 0.01 &&
						Math.sign(row[13]!) === side,
				);
			for (const { side, at: s, machine } of bays) {
				const steps = near(s, side).filter(
					(row) => row[7] === Kind.grating && row[4] === 1.7,
				);
				expect(steps.length).toBe(district === "gantry" && machine ? 8 : 0);
				if (!machine) continue;
				const heading = road.at(from + s).heading;
				const own = props.filter(
					(prop) =>
						Math.abs(prop.s - ((from + s) % LAP)) < 0.01 &&
						prop.u === side * ASIDE &&
						!goodNames.includes(prop.name as (typeof goodNames)[number]),
				);
				expect(own.map(({ name }) => name).sort()).toEqual(
					[...piecesOf(machine)].sort(),
				);
				for (const { turn } of own)
					// (Its front, as a way in the world, is the way across.)
					expect(
						side *
							(Math.sin(turn) * Math.sin(heading) -
								Math.cos(turn) * Math.cos(heading)),
					).toBeCloseTo(1);
				if (district !== "gantry") continue;
				const reach = machine.open ? LIP.z : 2.51;
				const ends = near(s, side)
					.filter((row) => row[7] === Kind.stripe)
					.map((row) => Math.abs(row[13]!));
				expect(ends.length).toBe(1);
				const gap = ASIDE - reach - ends[0]!;
				expect(gap).toBeGreaterThan(-0.05);
				expect(gap).toBeLessThan(0.15);
			}
		}
	}
});

test("nothing that stands or hangs by the gantry reaches over its railing", () => {
	for (const seed of seeds) {
		const road = roads.get(seed)!;
		for (const { district, from } of comes(seed, round)) {
			if (!isHall(district)) continue;
			const free = district === "gantry" ? DECK_HALF + 0.12 : CLEAR;
			const seen = new Map<string, number>();
			for (let i = 0; i < long[district] / BLOCK; i++)
				for (const { name, at, turn, u, s } of buildHangar(
					road,
					from / BLOCK + i,
					false,
				).props) {
					const side = Math.sign(u);
					const { heading } = road.at(from + i * BLOCK);
					// How far a corner is off the middle: its own place, turned, along the way across.
					const [x, z] = [
						-Math.sin(heading) * Math.cos(turn) -
							Math.cos(heading) * Math.sin(turn),
						-Math.sin(heading) * Math.sin(turn) +
							Math.cos(heading) * Math.cos(turn),
					];
					let least = Infinity;
					for (const c of cornersOf(name)) {
						const h = at[1] + c[1];
						if (h < -0.6 || h > 2.6) continue;
						least = Math.min(least, side * (u + x * c[0] + z * c[2]));
					}
					const key = `${name} ${Math.round(s)} ${side}`;
					if (least < free) seen.set(key, least);
				}
			expect([...seen]).toEqual([]);
		}
	}
});

test("a piece's right half turns into its plainer shape as its left does, and a hatch that hangs open as a closed one", () => {
	const across = (name: string, distance: "near" | "mid") => {
		const shape = shapes[name as Piece][distance];
		const [from, to] = ["position", "aPositionTo"].map((attribute) =>
			shape.getAttribute(attribute),
		);
		return Array.from({ length: from!.count }, (_, i) => [
			to!.getX(i) - from!.getX(i),
			to!.getY(i) - from!.getY(i),
			to!.getZ(i) - from!.getZ(i),
		]);
	};
	const rights = Object.keys(shapes).filter((name) => name.endsWith("_right"));
	expect(rights.length).toBeGreaterThan(5);
	for (const distance of ["near", "mid"] as const) {
		for (const name of rights) {
			const left = across(name.replace("_right", ""), distance);
			const off = across(name, distance).map(([x, y, z], i) =>
				Math.hypot(x! + left[i]![0]!, y! - left[i]![1]!, z! - left[i]![2]!),
			);
			expect(Math.max(...off)).toBeLessThan(1e-5);
		}
		const [closed, open] = ["hatch", "hatchopen"].map((name) =>
			across(name, distance).map((way) => Math.hypot(...way)),
		);
		expect(
			Math.max(...open!.map((far, i) => Math.abs(far - closed![i]!))),
		).toBeLessThan(1e-5);
	}
});

test("what stands on a hall's floor stands in nothing else, and what hangs there hangs from something", () => {
	const standing = new Set([
		"clamp",
		"trestle",
		"trolley",
		"scaffold",
		"toolbox",
		"workbench",
	]);
	// How far each reaches from its own place, below the height of a clamp.
	const reach = new Map(
		[...standing].map((name) => {
			const low = [...cornersOf(name)].filter(([, h]) => h < 0.62);
			const over = (k: 0 | 2) => low.map((c) => c[k]);
			return [
				name,
				[
					Math.min(...over(0)),
					Math.max(...over(0)),
					Math.min(...over(2)),
					Math.max(...over(2)),
				] as const,
			];
		}),
	);
	const faults: string[] = [];
	let [stood, hung, cranes] = [0, 0, 0];
	for (const seed of seeds) {
		const road = roads.get(seed)!;
		for (const { district, from } of comes(seed, round)) {
			if (!isHall(district)) continue;
			const blocks = Array.from({ length: long[district] / BLOCK }, (_, i) =>
				buildHangar(road, from / BLOCK + i, false),
			);
			const things = blocks
				.flatMap(({ props }) => props)
				.filter(({ name }) => standing.has(name))
				.map(({ name, s: along, u, turn, size }) => {
					const [x0, x1, z0, z1] = reach.get(name)!;
					// (Along the way and across it.)
					const by = turn + road.at(from + 1).heading;
					const [c, s] = [Math.cos(by), Math.sin(by)];
					const corners = [
						[x0, z0],
						[x1, z0],
						[x1, z1],
						[x0, z1],
					].map(([x, z]) => {
						const [a, b] = [x! * size[0], z! * size[2]];
						return [along + c * a + s * b, u - s * a + c * b] as const;
					});
					return { name, axes: [[c, -s] as const, [s, c] as const], corners };
				});
			stood += things.length;
			for (const [i, a] of things.entries())
				for (const b of things.slice(i + 1)) {
					// Two rectangles lie apart if they do so along one of their sides.
					const apart = [...a.axes, ...b.axes].some(([x, z]) => {
						const [one, other] = [a, b].map(({ corners }) =>
							corners.map(([cx, cz]) => cx * x + cz * z),
						);
						return (
							Math.max(...one!) <= Math.min(...other!) ||
							Math.max(...other!) <= Math.min(...one!)
						);
					});
					if (!apart) faults.push(`${seed} ${district}: ${a.name} ${b.name}`);
				}
			const boxes = blocks.flatMap((block) => rowsOf(block.boxes));
			const lift = district === "floor" ? DEEP : 0;
			for (const row of blocks.flatMap((block) => rowsOf(block.rounds))) {
				if (Math.abs(row[4]! - 0.07) > 1e-4) continue;
				hung++;
				const top = row[1]! + row[5]!;
				const held = (from: readonly number[], h: number) =>
					boxes.find(
						(box) =>
							Math.abs(box[12]! - from[12]!) <= box[4]! / 2 &&
							Math.abs(box[13]! - from[13]!) <= box[6]! / 2 &&
							box[1]! <= h + 0.02 &&
							box[1]! + box[5]! > h + 0.02,
					);
				// A chain from its hoist, that from its rail, and the rail from a girder that it goes across.
				const hoist = held(row, top);
				const rail = hoist && held(row, hoist[1]! + hoist[5]!);
				const girder =
					rail &&
					boxes.some(
						(box) =>
							box[6]! > 20 &&
							Math.abs(box[12]! - rail[12]!) < rail[4]! / 2 &&
							Math.abs(box[1]! - rail[1]! - rail[5]!) < 0.02,
					);
				if (!girder) faults.push(`${seed} ${district}: a chain at ${row[12]!}`);
			}
			// A crane goes along between the walks on the walls.
			for (const box of boxes) {
				if (box[6]! < 20 || box[6]! > 32) continue;
				const h = box[1]! - lift;
				if (h < 10.5 || h > 13) continue;
				cranes++;
				for (const walk of boxes) {
					const low = walk[1]! - lift;
					if (walk[7] !== Kind.plate || low > 12.7 || low + walk[5]! < 10.8)
						continue;
					if (Math.abs(walk[13]!) - walk[6]! / 2 < box[6]! / 2)
						faults.push(`${seed} ${district}: a crane at ${box[12]!}`);
				}
			}
		}
	}
	expect(faults).toEqual([]);
	expect(Math.min(stood, hung, cranes)).toBeGreaterThan(20);
});

test("four chains go from each hook's bar down to the edge of the armour below it", () => {
	let hooks = 0;
	for (const seed of seeds) {
		const road = roads.get(seed)!;
		for (const { district, from, to } of comes(seed, round)) {
			if (!isHall(district)) continue;
			const { heading } = road.at(from + 1);
			for (let s0 = from; s0 < to; s0 += BLOCK) {
				const { boxes, props } = buildHangar(road, s0 / BLOCK, false);
				// (Drawn slanting, a chain is a little higher than it is wide; the rails by the steps are not.)
				const chains = rowsOf(boxes).filter(
					(row) => row[7] === Kind.tube && row[6] === 0.045 && row[5]! > 0.0451,
				);
				/** A corner of a thing: along, across and up. */
				const put = (
					{ s, u, at, turn }: (typeof props)[number],
					[x, y, z]: readonly [number, number, number],
				) => {
					const [c, d] = [Math.cos(turn + heading), Math.sin(turn + heading)];
					return [s + x * c + z * d, u + z * c - x * d, at[1] + y] as const;
				};
				const armour = props
					.filter(({ name }) => name.startsWith("plate"))
					.flatMap((one) =>
						[...cornersOf(one.name)].map((corner) => put(one, corner)),
					);
				const off = (
					a: readonly [number, number, number],
					b: readonly [number, number, number],
				) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
				const mine = props.filter(({ name }) => name === "hook");
				hooks += mine.length;
				expect(chains).toHaveLength(4 * mine.length);
				const bars = mine.flatMap((hook) =>
					[-0.5, 0.5].map((x) => put(hook, [x, -3.02, 0])),
				);
				for (const row of chains) {
					const [low, run, thick, s, u, yaw, shear] = [
						1, 4, 5, 12, 13, 18, 14,
					].map((k) => row[k]!) as [
						number,
						number,
						number,
						number,
						number,
						number,
						number,
					];
					const [top, end] = [-0.5, 0.5].map(
						(k) =>
							[
								s + k * run * Math.cos(yaw),
								u + k * run * Math.sin(yaw),
								low + thick / 2 + k * run * shear,
							] as const,
					) as [
						readonly [number, number, number],
						readonly [number, number, number],
					];
					expect(Math.min(...bars.map((bar) => off(bar, top)))).toBeLessThan(
						0.05,
					);
					expect(
						Math.min(...armour.map((corner) => off(corner, end))),
					).toBeLessThan(0.05);
				}
			}
		}
	}
	expect(hooks).toBeGreaterThan(5);
});

test("the floors are dark below what was put there and not on the way, wherever one is and whatever way one was on before", () => {
	const floors = createFloors(shapes);
	const wide = DARK.every * DARK.fine;
	const darkAt = (s: number, u: number) =>
		(floors.dark.image.data as Uint8Array)[
			Math.floor((u + DARK.across / 2) * DARK.fine) * wide +
				(Math.floor(s * DARK.fine) % wide)
		]! / 255;
	const low = new Set<string>([
		"trolley",
		"toolbox",
		"workbench",
		"trestle",
		"wrecktorso",
		"wreckleg",
		"drum",
	]);
	/** The corner of each that comes nearest to the floor. */
	const feet = new Map(
		[...low].flatMap((name) =>
			name in shapes
				? [
						[
							name,
							[...cornersOf(name)].reduce((a, b) => (b[1] < a[1] ? b : a)),
						] as const,
					]
				: [],
		),
	);
	const met = new Set<District>();
	// (The second way is taken up where the first one was left, as when one chooses anew.)
	for (const [seed, first] of [
		[7, 0],
		[1, 0],
		[42, LAP / BLOCK - 8],
	] as const) {
		const road = roads.get(seed)!;
		road.stretches(0, (first + 60) * BLOCK);
		// Twice as far as the picture goes, the block after the next always before the next.
		for (let k = first; k < first + 48; k += 2)
			for (const index of [k + 1, k]) floors.build(road, index, false);
		for (let index = first + 34; index < first + 46; index++) {
			const { district, from, to } = road.stretches(
				index * BLOCK,
				(index + 1) * BLOCK,
			)[0]!;
			if (!isHall(district) && district !== "scrap") continue;
			met.add(district);
			const { heading } = road.at(from + 1);
			// (Below the gantry stand its posts; and at either end a wall.)
			if (district !== "gantry")
				for (
					let s = Math.max(index * BLOCK, from + 2);
					s < Math.min((index + 1) * BLOCK, to - 2);
					s++
				)
					for (const u of [-1.5, 0, 1.5])
						expect(darkAt(s, u)).toBeLessThan(0.05);
			for (const { name, s: place, u, turn } of buildHangar(road, index, false)
				.props) {
				const foot = feet.get(name);
				if (!foot) continue;
				const [x, , z] = foot;
				const [c, d] = [Math.cos(turn + heading), Math.sin(turn + heading)];
				// (It is written less whole laps.)
				const s = place + LAP * Math.round((from - place) / LAP);
				expect(darkAt(s + x * c + z * d, u + z * c - x * d)).toBeGreaterThan(
					0.25,
				);
			}
		}
	}
	expect([...met].toSorted()).toEqual(["floor", "gantry", "scrap"]);
	floors.dispose();
});

test("nothing of a hall reaches out through its ends, to be seen from the bridge's window", () => {
	const out: string[] = [];
	for (const seed of seeds)
		for (const { district, from, to } of comes(seed, round)) {
			if (!isHall(district)) continue;
			for (const at of [from, to - BLOCK]) {
				const block = buildHangar(roads.get(seed)!, at / BLOCK, false);
				for (const row of [...rowsOf(block.boxes), ...rowsOf(block.rounds)]) {
					const [s, half] = [row[12]!, row[4]! / 2];
					if (s - half < from - 0.021 || s + half > to + 0.021)
						out.push(`${seed} ${district}: ${row[7]} at ${row[13]}`);
				}
			}
		}
	expect(out).toEqual([]);
});

test("by night the hall's great lamps give less light and those low down more", () => {
	const at = (high: number) =>
		lampsAt({ sky: { sun: [0, high, 0] } } as Parameters<typeof lampsAt>[0]);
	const [day, night] = [at(0.9), at(-0.9)];
	expect(day.few).toBeCloseTo(0);
	expect(night.few).toBeCloseTo(1);
	expect(night.room[0]).toBeLessThan(day.room[0]);
	expect(night.low[0]).toBeGreaterThan(day.low[0]);
});

test("the city's things are lit by the hangar's lamps", () => {
	const lit = machineLit(propFragment);
	for (const name of ["lightAt", "streetIn", "hazed"])
		expect(
			lit.match(new RegExp(`^\\w+ ${name}\\([^)]*\\) \\{`, "gm")),
		).toHaveLength(1);
});
