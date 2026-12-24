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
import {
	DARK,
	DARK_ACROSS,
	DARK_LONG,
	createDark,
	type Form,
} from "../src/parts/hangar/contact";
import {
	BELT,
	meltSide,
	meltsOf,
	smelterNames,
} from "../src/parts/hangar/smelter";
import { wreckNames } from "../src/parts/hangar/wrecks";
import { yardLightGlsl } from "../src/parts/hangar/yard-glsl";
import { BLOCK, LAP, STRIDE } from "../src/parts/megacity/kinds";
import { readProp, type PropShape } from "../src/parts/megacity/load";
import { hangarWay } from "../src/themes/walk/hangar-way";
import { createTownStreet } from "../src/themes/walk/street";

/** All that there is a file of in the scrapyard. */
const names = [...wreckNames, ...smelterNames];
type Name = (typeof names)[number];
const seeds = Array.from({ length: 400 }, (_, i) => i + 1);
let shapes: Record<Name, PropShape>;
/** The corners that settle how far each reaches, however it is turned; and those of its foot, lower than a drum. */
const outlines = new Map<Name, number[][]>();
const feet = new Map<Name, number[][]>();
const LOW = 0.9;
beforeAll(async () => {
	shapes = Object.fromEntries(
		await Promise.all(
			names.map(async (name) => [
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
	for (const name of names) {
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
				.map((row) => ({
					s: row[12]!,
					u: row[13]!,
					long: row[4]!,
					top: row[1]! + row[5]!,
				})),
		};
	});
}
type Prop = ReturnType<typeof buildHangar>["props"][number];
/** Whether a thing that is put up is one of the files here. */
const isWreck = (name: string): name is Name =>
	(names as readonly string[]).includes(name);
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
				// (The furnace's smoke and its current go through the wall.)
				if (
					Math.max(-u0, u1) >
					SCRAP.half + (one.name === "furnacetop" ? 0.1 : 0.02)
				)
					say("in the wall");
				// (The ribs of the walls at its ends reach so far in.)
				if (s0 < yard.from + 0.66 || s1 > yard.to - 0.66) say("out at an end");
				if (h1 > SCRAP.high - 0.9) say("in the ceiling");
				if (one.name === "claw") continue;
				if (one.name === "bale") {
					bales++;
					// On another one, on the belt, in the claw; or on the floor.
					const held =
						Math.abs(one.h) < 0.02 ||
						yard.belts.some(
							(belt) =>
								Math.abs(one.h - belt.top) < 0.02 &&
								Math.abs(belt.s - one.s) < belt.long / 2 - 0.7 &&
								Math.abs(belt.u - one.u) < 0.1,
						) ||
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
					!/^(hulk(body|arm|left|right)|furnacetop)$/.test(one.name) &&
					h0 > one.h + 0.05
				)
					// (The machine sits: only its seat need be down there. The lid lies on the furnace.)
					say(`its foot at ${h0.toFixed(2)}`);
			}
		}
	expect([...faults]).toEqual([]);
	expect(bales).toBeGreaterThan(200);
}, 30_000);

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
		"sign(uMelt[melts].y) * (mod(block + float(k), 2.0) < 0.5 ? -1.0 : 1.0)",
	);
	// The masts stand where the shaders reckon with them.
	for (const seed of seeds.slice(0, 20))
		for (const { from, blocks } of yardsOf(seed))
			blocks.forEach(({ boxes }, block) => {
				const feet = rowsOf(boxes).filter(
					(row) => row[4] === 0.9 && row[5] === 0.12,
				);
				expect(feet).toHaveLength(1);
				expect(feet[0]![12]! - from).toBeCloseTo((block + 0.5) * BLOCK);
				expect(feet[0]![13]!).toBeCloseTo(
					Math.sign(meltsOf(seed, from)[0]!.u) *
						(block % 2 ? 1 : -1) *
						SCRAP.mast.aside,
				);
			});
	expect(yardLightGlsl).toContain(
		`mod(lamp, ${(LAP / SCRAP.lamps.every).toFixed(3)})`,
	);
});

test("on one side of each scrapyard the scrap goes from the press through the furnace into moulds, across from a machine that sits", () => {
	const places = new Set<string>();
	for (const seed of seeds)
		for (const { from, turn, blocks } of yardsOf(seed)) {
			const melts = meltSide(seed, from);
			const all = blocks.flatMap(({ props }) => props);
			const only = (name: Name) => {
				const some = all.filter((prop) => prop.name === name);
				expect(some).toHaveLength(1);
				return some[0]!;
			};
			const block = (s: number) => Math.floor((s - from) / BLOCK);
			const sits = only("hulkbody");
			expect(Math.sign(sits.u)).toBe(-melts);
			expect(Math.sign(sits.u)).toBe(mastSide(melts, block(sits.s)));
			places.add(`${block(sits.s)} ${melts}`);
			// (The press's bed is the one case that is five metres long.)
			const presses = blocks.flatMap(({ boxes }) =>
				rowsOf(boxes).filter((row) => row[7] === Kind.crate && row[4]! > 5),
			);
			expect(presses).toHaveLength(1);
			expect(Math.sign(presses[0]![13]!)).toBe(melts);
			expect(melts).toBe(mastSide(melts, block(presses[0]![12]!)));
			const [furnace, ladle] = [only("furnace"), only("ladle")];
			expect(only("furnacetop").at).toEqual(furnace.at);
			const moulds = all.filter(({ name }) => name === "mould");
			for (const one of [furnace, ladle, ...moulds])
				expect(Math.sign(one.u)).toBe(melts);
			expect([presses[0]![12]!, furnace.s, moulds[0]!.s].map(block)).toEqual([
				1, 2, 3,
			]);
			// The spout ends over the ladle, wherever it stands.
			const spout = putAt(furnace, turn, outlines.get("furnace")!).reduce(
				(a, b) => (Math.abs(b[1]) < Math.abs(a[1]) ? b : a),
			);
			expect(Math.hypot(ladle.s - furnace.s, ladle.u - spout[1])).toBeLessThan(
				0.3,
			);
			// The crane's claw holds a bale over the belt that goes in at the furnace's door.
			const claw = only("claw");
			expect(claw.u).toBeCloseTo(melts * BELT.aside);
			expect(claw.u).toBeCloseTo(furnace.u);
			expect(claw.s).toBeLessThan(furnace.s - 5);
			// What gives light is where it glows.
			const [first, second] = meltsOf(seed, from);
			expect(
				Math.hypot(from + first!.along - ladle.s, first!.u - ladle.u),
			).toBeLessThan(0.5);
			expect(
				moulds.some(
					({ s, u }) =>
						Math.hypot(from + second!.along - s, second!.u - u) < 0.5,
				),
			).toBe(true);
		}
	// It does not always sit in the same place, nor is it always the same side.
	expect(places.size).toBe(4);
});

test("one looks at the furnace as one comes up to it, then at the moulds, and in another room at neither", () => {
	for (const seed of seeds.slice(0, 8)) {
		const road = createTownStreet(plan, seed);
		const way = hangarWay(road);
		for (const { from } of yardsOf(seed)) {
			const { x, y, z, heading } = road.at(from);
			const seen = new Set<number>();
			for (let on = -40; on < long.scrap + 20; on += 2) {
				const sight = way.sightAt!(from + on);
				if (on < 0 || on >= long.scrap) {
					expect(sight).toBeUndefined();
					continue;
				}
				if (!sight) continue;
				const [dx, dz] = [sight[0] - x, sight[2] - z];
				const along = dx * Math.cos(heading) + dz * Math.sin(heading);
				const u = dz * Math.cos(heading) - dx * Math.sin(heading);
				const which = meltsOf(seed, from).findIndex(
					(melt) => Math.hypot(melt.along - along, melt.u - u) < 0.1,
				);
				expect(which).toBeGreaterThanOrEqual(0);
				expect(along).toBeGreaterThan(on);
				expect(sight[1]).toBeGreaterThan(y);
				seen.add(which);
			}
			expect([...seen]).toEqual([0, 1]);
		}
	}
});

test("below what lies in the scrapyard its floor is dark, on the way it is not, and it is the same in whichever order it is built", () => {
	const forms = new Map<string, Form>();
	const formOf = (name: string) => {
		if (!forms.has(name)) {
			const { near } = shapes[name as Name];
			const place = near.getAttribute("position");
			forms.set(name, {
				place: Array.from({ length: place.count }, (_, i) => [
					place.getX(i),
					place.getY(i),
					place.getZ(i),
				]).flat(),
				faces: near.index!.array,
			});
		}
		return forms.get(name)!;
	};
	for (const seed of seeds.slice(0, 3)) {
		const { from, turn, blocks } = yardsOf(seed)[0]!;
		const whole = (order: readonly number[]) => {
			const floor = createDark(formOf, { from, heading: turn, level: 0 });
			const all = new Uint8Array(DARK_LONG * DARK_ACROSS);
			for (const index of order) {
				const { first, long, dark } = floor.add(blocks[index]!, index);
				for (let row = 0; row < DARK_ACROSS; row++)
					all.set(
						dark.subarray(row * long, (row + 1) * long),
						row * DARK_LONG + first,
					);
			}
			return all;
		};
		const [on, back] = [whole([0, 1, 2, 3]), whole([3, 1, 0, 2])];
		expect(
			on.reduce((most, v, i) => Math.max(most, Math.abs(v - back[i]!)), 0),
		).toBeLessThan(2);
		const darkAt = (s: number, u: number) =>
			on[
				Math.floor((u + DARK.across / 2) * DARK.fine) * DARK_LONG +
					Math.floor((s - from) * DARK.fine)
			]! / 255;
		for (let s = from + 2; s < from + long.scrap - 2; s += 0.5)
			for (const u of [-1.5, 0, 1.5]) expect(darkAt(s, u)).toBeLessThan(0.05);
		// Where each comes nearest to the floor.
		for (const prop of blocks.flatMap(({ props }) => props)) {
			const { name, at } = prop;
			if (at[1] > 0.2 || !isWreck(name) || /^(hulk|furnacetop)/.test(name))
				continue;
			const [s, u] = putAt(prop, turn, outlines.get(name)!).reduce((a, b) =>
				b[2] < a[2] ? b : a,
			);
			expect(`${name} ${darkAt(s, u) > 0.35}`).toBe(`${name} true`);
		}
	}
});
