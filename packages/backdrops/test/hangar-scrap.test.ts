import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeAll, expect, test } from "bun:test";
import { buildHangar } from "../src/parts/hangar/block";
import {
	Kind,
	SCRAP,
	long,
	mastSide,
	plan,
	type District,
} from "../src/parts/hangar/kinds";
import { wreckNames, type WreckName } from "../src/parts/hangar/wrecks";
import { yardLightGlsl } from "../src/parts/hangar/yard-glsl";
import { BLOCK, LAP, STRIDE } from "../src/parts/megacity/kinds";
import { readProp, type PropShape } from "../src/parts/megacity/load";
import { createTownStreet } from "../src/themes/walk/street";

const seeds = Array.from({ length: 400 }, (_, i) => i + 1);
let shapes: Record<WreckName, PropShape>;
/** The corners that settle how far each reaches, however it is turned; and those of its foot, lower than a drum. */
const outlines = new Map<WreckName, number[][]>();
const feet = new Map<WreckName, number[][]>();
const LOW = 0.9;
beforeAll(async () => {
	shapes = Object.fromEntries(
		await Promise.all(
			wreckNames.map(async (name) => [
				name,
				await readProp(
					name,
					new Uint8Array(
						readFileSync(
							join(
								import.meta.dirname,
								`../src/parts/hangar/assets/${name}.glb`,
							),
						),
					).buffer,
				),
			]),
		),
	) as typeof shapes;
	for (const name of wreckNames) {
		const place = shapes[name].near.getAttribute("position");
		const all = Array.from({ length: place.count }, (_, i) => [
			place.getX(i),
			place.getY(i),
			place.getZ(i),
		]);
		const most = (of: (corner: number[]) => number) =>
			all.reduce((best, one) => (of(one) > of(best) ? one : best));
		outlines.set(name, [
			most(([, y]) => y!),
			most(([, y]) => -y!),
			// (Every three degrees is to within a centimetre or two of all of it.)
			...Array.from({ length: 120 }, (_, i) => {
				const [c, s] = [Math.cos(i * 0.05236), Math.sin(i * 0.05236)];
				return most(([x, , z]) => x! * c + z! * s);
			}),
		]);
		feet.set(
			name,
			all.filter(([, y]) => y! < LOW),
		);
	}
});
/** Where a thing's corners come to: along the way, off its middle and up. */
const putAt = (
	{ s, u, at, turn, size }: Prop,
	heading: number,
	corners: number[][],
) => {
	const [c, d] = [Math.cos(turn + heading), Math.sin(turn + heading)];
	return corners.map(([x, y, z]) => {
		const [a, b] = [x! * size[0], z! * size[2]];
		return [
			s + a * c + b * d,
			u + b * c - a * d,
			at[1] + y! * size[1],
		] as const;
	});
};
const rowsOf = (list: readonly number[]) =>
	Array.from({ length: list.length / STRIDE }, (_, i) =>
		list.slice(i * STRIDE, (i + 1) * STRIDE),
	);
/** The scrapyards of a road's first three rounds: what is put up in each, block by block. */
function yardsOf(seed: number) {
	const road = createTownStreet(plan, seed);
	const starts = new Set<number>();
	const metres = 3 * Object.values(long).reduce((sum, own) => sum + own, 0);
	for (const { district, from, begins } of road.stretches(0, metres))
		if (district === ("scrap" satisfies District) && begins) starts.add(from);
	return [...starts].map((from) => {
		const blocks = Array.from({ length: long.scrap / BLOCK }, (_, i) =>
			buildHangar(road, from / BLOCK + i, false),
		);
		return {
			from,
			to: from + long.scrap,
			turn: road.at(from + 1).heading,
			blocks,
			belts: blocks
				.flatMap(({ boxes }) => rowsOf(boxes))
				.filter((row) => row[7] === Kind.plate)
				.map((row) => ({ s: row[12]!, u: row[13]!, long: row[4]! })),
		};
	});
}
type Prop = ReturnType<typeof buildHangar>["props"][number];
/** Whether a thing that is put up is one of the files here. */
const isWreck = (name: string): name is WreckName =>
	(wreckNames as readonly string[]).includes(name);
/** How far each thing reaches: along the way, off its middle and up. */
function reachesOf({ blocks, turn }: ReturnType<typeof yardsOf>[number]) {
	return blocks.flatMap(({ props }) =>
		props.flatMap((prop) => {
			const { name, s, u, at } = prop;
			if (!isWreck(name)) return [];
			const spots = putAt(prop, turn, outlines.get(name)!);
			const over = (k: 0 | 1 | 2) => spots.map((spot) => spot[k]);
			return [
				{
					name,
					s,
					u,
					h: at[1],
					least: ([0, 1, 2] as const).map((k) => Math.min(...over(k))),
					most: ([0, 1, 2] as const).map((k) => Math.max(...over(k))),
				},
			];
		}),
	);
}

test("what lies in the scrapyard leaves the way free, stays between its walls, and lies on something", () => {
	const faults = new Set<string>();
	let bales = 0;
	for (const seed of seeds)
		for (const yard of yardsOf(seed)) {
			const all = reachesOf(yard);
			for (const one of all) {
				const [s0, u0, h0] = one.least as [number, number, number];
				const [s1, u1, h1] = one.most as [number, number, number];
				const say = (what: string) =>
					faults.add(
						`${seed} ${one.name} at ${(one.s - yard.from).toFixed(1)}, ${one.u.toFixed(1)}: ${what}`,
					);
				if (u0 < SCRAP.clear && u1 > -SCRAP.clear)
					say(`${Math.min(Math.abs(u0), Math.abs(u1)).toFixed(2)} off the way`);
				if (Math.max(-u0, u1) > SCRAP.half + 0.02) say("in the wall");
				// (The ribs of the walls at its ends reach so far in.)
				if (s0 < yard.from + 0.66 || s1 > yard.to - 0.66) say("out at an end");
				if (h1 > SCRAP.high - 0.9) say("in the ceiling");
				if (one.name === "claw") continue;
				if (one.name === "bale") {
					bales++;
					// On another one, on the belt, in the claw; or on the floor.
					const held =
						Math.abs(one.h) < 0.02 ||
						(Math.abs(one.h - 0.86) < 0.02 &&
							yard.belts.some(
								(belt) =>
									Math.abs(belt.s - one.s) < belt.long / 2 - 0.7 &&
									Math.abs(belt.u - one.u) < 0.1,
							)) ||
						all.some(
							(other) =>
								(other.name === "bale" &&
									Math.abs(other.s - one.s) < 0.01 &&
									Math.abs(other.u - one.u) < 0.01 &&
									Math.abs(one.h - other.h - 1.08) < 0.01) ||
								(other.name === "claw" &&
									Math.abs(other.s - one.s) < 0.01 &&
									Math.abs(other.u - one.u) < 0.01),
						);
					if (!held) say(`up at ${one.h.toFixed(2)} on nothing`);
				} else if (
					!/^hulk(body|arm|left|right)$/.test(one.name) &&
					h0 > one.h + 0.05
				)
					// (The machine sits: only its seat need be down there.)
					say(`its foot at ${h0.toFixed(2)}`);
			}
		}
	expect([...faults]).toEqual([]);
	expect(bales).toBeGreaterThan(200);
});

test("by the way nothing lies in a drum, in a lamp's foot or in the litter, and no litter in anything", () => {
	const faults = new Set<string>();
	let [drums, litters] = [0, 0];
	for (const seed of seeds.slice(0, 60))
		for (const { from, turn, blocks } of yardsOf(seed)) {
			const low = blocks
				.flatMap(({ props }) => props)
				.flatMap((prop) =>
					isWreck(prop.name) && prop.at[1] < 0.5
						? [
								{
									name: prop.name,
									s: prop.s,
									foot: putAt(prop, turn, feet.get(prop.name)!),
								},
							]
						: [],
				);
			const say = (what: string, s: number) =>
				faults.add(`${seed} ${what} at ${(s - from).toFixed(1)}`);
			// Drums, and what the masts stand on.
			const stands = blocks.flatMap(({ boxes, rounds }) => [
				...rowsOf(rounds)
					.filter((row) => row[4] === 0.58)
					.map((row) => ({ what: "a drum", row, half: 0.29 })),
				...rowsOf(boxes)
					.filter((row) => row[4] === 0.9 && row[5] === 0.12)
					.map((row) => ({ what: "a mast", row, half: 0.45 })),
			]);
			for (const { what, row, half } of stands) {
				if (what === "a drum") drums++;
				for (const { name, s: at, foot } of low)
					if (
						Math.abs(at - row[12]!) < 9 &&
						foot.some(
							([s, u, h]) =>
								h < row[5]! &&
								Math.abs(s - row[12]!) < half - 0.03 &&
								Math.abs(u - row[13]!) < half - 0.03,
						)
					)
						say(`${name} in ${what}`, row[12]!);
			}
			for (const litter of low.filter(({ name }) => name === "litter")) {
				litters++;
				const [ss, us] = [0, 1].map((k) => litter.foot.map((p) => p[k]!));
				const [s0, s1, u0, u1] = [
					Math.min(...ss!),
					Math.max(...ss!),
					Math.min(...us!),
					Math.max(...us!),
				];
				for (const other of low)
					if (
						other !== litter &&
						Math.abs(other.s - litter.s) < 11 &&
						other.foot.some(
							([s, u, h]) =>
								h < 0.4 &&
								s > s0 + 0.05 &&
								s < s1 - 0.05 &&
								u > u0 + 0.05 &&
								u < u1 - 0.05,
						)
					)
						say(`${other.name} in the litter`, s0);
			}
		}
	expect([...faults]).toEqual([]);
	expect(Math.min(drums, litters)).toBeGreaterThan(500);
});

test("the shaders' lamps are the ones that stand there, and come round after a lap", () => {
	expect(yardLightGlsl).toContain(
		"mod(block + float(k), 2.0) < 0.5 ? -1.0 : 1.0",
	);
	for (const block of [0, 1, 2, LAP / BLOCK - 1, LAP / BLOCK])
		expect(mastSide(block * BLOCK)).toBe(block % 2 ? 1 : -1);
	expect(yardLightGlsl).toContain(
		`mod(lamp, ${(LAP / SCRAP.lamps.every).toFixed(3)})`,
	);
});

test("in each scrapyard one machine sits and one press stands, each in the light of its block's lamp", () => {
	const places = new Set<string>();
	for (const seed of seeds)
		for (const { from, blocks } of yardsOf(seed)) {
			const sits = blocks.flatMap(({ props }) =>
				props.filter(({ name }) => name === "hulkbody"),
			);
			expect(sits).toHaveLength(1);
			expect(Math.sign(sits[0]!.u)).toBe(mastSide(sits[0]!.s));
			// (The press's bed is the one case that is five metres long.)
			const presses = blocks.flatMap(({ boxes }) =>
				rowsOf(boxes).filter((row) => row[7] === Kind.crate && row[4]! > 5),
			);
			expect(presses).toHaveLength(1);
			expect(Math.sign(presses[0]![13]!)).toBe(mastSide(presses[0]![12]!));
			places.add(
				`${Math.floor((sits[0]!.s - from) / BLOCK)} ${Math.floor((presses[0]![12]! - from) / BLOCK)}`,
			);
			// The crane's claw hangs over what lies to one side.
			const claws = blocks.flatMap(({ props }) =>
				props.filter(({ name }) => name === "claw"),
			);
			expect(claws).toHaveLength(1);
			expect(Math.abs(claws[0]!.u)).toBeGreaterThan(2 * SCRAP.clear);
		}
	// They are not always the same ones.
	expect(places.size).toBeGreaterThan(2);
});
