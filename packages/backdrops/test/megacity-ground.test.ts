import { expect, test } from "bun:test";
import { buildBlock } from "../src/parts/megacity/block";
import {
	BARE,
	BLOCK,
	Bore,
	Kind,
	STRIDE,
	Sign,
	districts,
	liesOpen,
	openSides,
	sections,
	wallAt,
	type District,
	type Road,
	type Side,
} from "../src/parts/megacity/kinds";
import { laneLong } from "../src/parts/megacity/lane";
import { groundOf, lotsOf } from "../src/parts/megacity/shops";
import { createStreet } from "../src/themes/walk/street";

const BLOCKS = 60;
const FAR = BLOCKS * BLOCK;
const rows = (values: number[]) =>
	Array.from({ length: values.length / STRIDE }, (_, i) =>
		values.slice(i * STRIDE, (i + 1) * STRIDE),
	);
const built = (seed: number, only?: District) => {
	const road = createStreet(seed, only);
	const blocks = Array.from({ length: BLOCKS }, (_, i) =>
		buildBlock(road, i, false),
	);
	return { seed, road, blocks };
};
const cities = [1, 1007, 54330].map((seed) => built(seed));
const places = [
	...cities,
	...districts.flatMap((only) => [built(3, only), built(9, only)]),
];

/** What stands on the ground, and how wide and deep: a stall's awning and a lamp's arm are overhead. */
const footprints: Partial<Record<string, [number, number]>> = {
	lamp: [0.2, 0.2],
	vending: [1, 0.55],
	stall: [3.2, 1.7],
	bin: [0.7, 0.6],
};
type Thing = {
	name: string;
	s: number;
	middle: readonly [number, number];
	/** Which way its width runs. */
	way: readonly [number, number];
	half: readonly [number, number];
};
function thingsOn({ blocks }: { blocks: ReturnType<typeof built>["blocks"] }) {
	const things: Thing[] = [];
	for (const block of blocks) {
		const [ox, oz] = block.origin;
		for (const foot of block.feet)
			things.push({
				name: `foot ${foot.size.map((v) => v.toFixed(2))}`,
				s: foot.s,
				middle: [ox + foot.at[0], oz + foot.at[2]],
				way: [Math.cos(foot.turn), -Math.sin(foot.turn)],
				half: [foot.size[0] / 2, foot.size[1] / 2],
			});
		for (const p of block.props) {
			const size = footprints[p.name];
			if (!size) continue;
			const [wide, deep] = [size[0] * p.size[0], size[1] * p.size[2]];
			const front = p.name === "lamp" ? 0 : deep / 2;
			things.push({
				name: p.name,
				s: p.s,
				middle: [
					ox + p.at[0] + Math.sin(p.turn) * front,
					oz + p.at[2] + Math.cos(p.turn) * front,
				],
				way: [-Math.cos(p.turn), Math.sin(p.turn)],
				half: [wide / 2, deep / 2],
			});
		}
		// The posts of a gate.
		for (const b of rows(block.boxes))
			if (b[7] === Kind.wall && b[4] === 3 && b[6] === 0.5)
				things.push({
					name: "gate",
					s: b[12]!,
					middle: [ox + b[0]!, oz + b[2]!],
					way: [Math.cos(b[3]!), Math.sin(b[3]!)],
					half: [1.5, 0.25],
				});
	}
	return things;
}
/** How deep two of them stand in one another, in metres; below nought they stand apart. */
function overlap(a: Thing, b: Thing) {
	const [dx, dz] = [b.middle[0] - a.middle[0], b.middle[1] - a.middle[1]];
	let least = Infinity;
	for (const { way } of [a, b])
		for (const axis of [way, [-way[1], way[0]] as const]) {
			const reach = (t: Thing) =>
				Math.abs(t.way[0] * axis[0] + t.way[1] * axis[1]) * t.half[0] +
				Math.abs(-t.way[1] * axis[0] + t.way[0] * axis[1]) * t.half[1];
			least = Math.min(
				least,
				reach(a) + reach(b) - Math.abs(dx * axis[0] + dz * axis[1]),
			);
		}
	return least;
}

test("nothing on the ground stands in anything else", () => {
	const found: string[] = [];
	let things = 0;
	for (const place of places) {
		const list = thingsOn(place).sort((a, b) => a.s - b.s);
		things += list.length;
		for (const [i, a] of list.entries())
			for (let j = i + 1; j < list.length && list[j]!.s < a.s + 5; j++) {
				const deep = overlap(a, list[j]!);
				if (deep > 0.03)
					found.push(
						`seed ${place.seed} ${place.road.at(a.s).district} s ${a.s.toFixed(1)}: ${a.name} and ${list[j]!.name} by ${deep.toFixed(2)}`,
					);
			}
	}
	expect(found).toEqual([]);
	expect(things).toBeGreaterThan(4000);
});

/** Where a district begins, with what was before it. */
const borders = (road: Road) =>
	road
		.stretches(1, FAR - 30)
		.flatMap((seg, i, all) =>
			seg.begins && i ? [{ before: all[i - 1]!, seg }] : [],
		);

test("the houses across a step of the street carry their boards on their faces", () => {
	let boards = 0;
	for (const { road, blocks } of cities)
		for (const { seg } of borders(road)) {
			const block = blocks[Math.floor(seg.from / BLOCK)]!;
			const near = (b: number[]) => Math.abs(b[12]! - seg.from) < 6;
			// One of 10 m along the road, whatever its height.
			const houses = rows(block.boxes).filter(
				(b) => near(b) && b[7] === Kind.wall && b[4] === 10,
			);
			for (const board of rows(block.signs).filter(
				(b) => near(b) && b[6] === 9.2,
			)) {
				boards++;
				const house = houses.find(
					(h) => Math.abs(h[13]! - board[13]!) < h[6]! / 2,
				)!;
				const out = Math.abs(board[12]! - house[12]!) - house[4]! / 2;
				// Its back is at the wall, and its face before it.
				expect(out).toBeGreaterThan(-board[4]! / 2);
				expect(out + board[4]! / 2).toBeGreaterThan(0.2);
				expect(out - board[4]! / 2).toBeLessThan(0.1);
			}
		}
	expect(boards).toBeGreaterThan(10);
});

test("where a street narrows, the road, the water or the tracks beside it go on into tunnels, and gates stand on the walk", () => {
	const ends = { road: 0, canal: 0, track: 0 };
	for (const { road, blocks } of places)
		for (const { before, seg } of borders(road)) {
			// (What ends there may be of the block before.)
			const i = Math.floor(seg.from / BLOCK);
			const here = blocks
				.slice(i - 1, i + 1)
				.flatMap((block) => rows(block.boxes))
				.filter((b) => Math.abs(b[12]! - seg.from) < 2.2);
			const level = road.at(seg.from).y;
			for (const post of here.filter(
				(b) => b[7] === Kind.wall && b[4] === 3 && b[6] === 0.5,
			))
				for (const g of [before, seg]) {
					const side: Side = post[13]! < 0 ? -1 : 1;
					const edge = liesOpen(sections[g.district], g.open, side)
						? sections[g.district].right
						: wallAt(g.district, g.open, side);
					expect(Math.abs(post[13]!) + 0.25).toBeLessThanOrEqual(edge + 1e-6);
				}
			for (const g of [before, seg])
				for (const side of openSides(g)) {
					const { beyond, right, far } = sections[g.district];
					if (!beyond || beyond === "square" || beyond === "wall")
						throw new Error(`nothing to go on beside ${g.district}`);
					const other = g === seg ? before : seg;
					if (openSides(other).includes(side)) continue;
					const where = `seed ${road.seed} ${g.district} at ${seg.from}`;
					ends[beyond]++;
					const floor = level - { road: 0.16, canal: 1.7, track: 1.25 }[beyond];
					const [low, high] = here
						.filter(
							(b) =>
								b[7] === Kind.tunnel &&
								Math.sign(b[13]!) === side &&
								Math.abs(b[1]! - floor) < 0.01 &&
								b[17] === Bore[beyond],
						)
						.map((b) => [
							Math.abs(b[13]!) - b[6]! / 2,
							Math.abs(b[13]!) + b[6]! / 2,
						])
						.sort((a, b) => a[0]! - b[0]!) as [number[], number[]];
					expect(low, where).toBeDefined();
					expect(high, where).toBeDefined();
					// All its lanes go in there, on either side of the elevated road's pillars.
					expect(low[0]).toBeLessThan(right + 0.7);
					expect(high[0]! - low[1]!).toBeLessThan(3.7);
					expect(high[1]).toBeGreaterThan(far - 4.4);
				}
		}
	expect(ends.road).toBeGreaterThan(3);
	expect(ends.canal).toBeGreaterThan(5);
	expect(ends.track).toBeGreaterThan(1);
});

test("over the water there are stores on a wharf and no shops, and over a road a pavement before the shops", () => {
	const seen = { stores: 0, shops: 0 };
	for (const { road, blocks } of places) {
		// (A house that begins in one block goes on over the next one's pavement.)
		const bare = blocks
			.flatMap((block) => rows(block.boxes))
			.filter((b) => b[17] === BARE);
		for (const block of blocks.slice(0, -1)) {
			/** What is built at that `s` on the side over there. */
			const over = (r: number[]) => {
				const { district, open } = road.at(r[12]!);
				const { far, beyond } = sections[district];
				return liesOpen(sections[district], open, r[13]! < 0 ? -1 : 1) &&
					Math.abs(r[13]!) > far - 1.5
					? { beyond, far }
					: undefined;
			};
			for (const sign of rows(block.signs)) {
				if (over(sign)?.beyond !== "canal") continue;
				expect([Sign.head, Sign.tall]).not.toContain(sign[15]);
				if (sign[15] === Sign.mark) seen.stores++;
			}
			for (const shop of rows(block.shops)) {
				const there = over(shop);
				if (!there) continue;
				expect(there.beyond).toBe("road");
				seen.shops++;
				const pavement = bare.find(
					(b) =>
						Math.abs(b[12]! - shop[12]!) <= 2.05 &&
						Math.sign(b[13]!) === Math.sign(shop[13]!) &&
						Math.abs(b[13]!) - b[6]! / 2 <= there.far - 2.5 &&
						Math.abs(b[13]!) + b[6]! / 2 >= there.far,
				);
				expect(pavement, `s ${shop[12]}`).toBeDefined();
			}
		}
	}
	expect(seen.stores).toBeGreaterThan(5);
	expect(seen.shops).toBeGreaterThan(5);
});

test("an alley's ground goes on to the wall deep in it", () => {
	let alleys = 0;
	for (const { road, blocks } of places)
		for (const block of blocks) {
			const boxes = rows(block.boxes);
			// The door deep in the alley.
			for (const { name, s, u } of block.props) {
				const { closed, right, far } = sections[road.at(s).district];
				const deep = Math.abs(u);
				if (name !== "door" || deep < Math.max(closed, right) + 2.5) continue;
				// (Doors across the end of a wide road stand on its pavement.)
				if (far && Math.sign(u) === road.at(s).open && deep < far) continue;
				alleys++;
				const ground = boxes.find(
					(b) =>
						Math.abs(b[12]! - s) < 0.1 &&
						Math.abs(b[1]! + b[5]! - road.at(s).y) < 0.03 &&
						Math.abs(b[13]!) - b[6]! / 2 <= Math.max(closed, right) + 1 &&
						Math.abs(b[13]!) + b[6]! / 2 >= deep,
				);
				expect(ground, `seed ${road.seed} at ${s}`).toBeDefined();
			}
		}
	expect(alleys).toBeGreaterThan(10);
});

test("a lane is dark, and nothing shuts it before its other end", () => {
	const found: string[] = [];
	const seen = new Set<District>();
	let lanes = 0;
	for (const { seed, road, blocks } of places) {
		// (What is as wide as a house, but for the walls of lanes: where two meet behind a corner, one ends
		// at the other's dark wall.)
		const houses = blocks.flatMap((block) =>
			rows(block.boxes)
				.filter((b) => b[4]! > 1 && b[6]! > 1 && !b[16] && !b[17])
				.map((b) => ({
					b,
					x: block.origin[0] + b[0]!,
					z: block.origin[1] + b[2]!,
				})),
		);
		for (const seg of road.stretches(0, FAR - 60))
			for (const side of [-1, 1] as Side[])
				for (const lot of lotsOf(road, seg, side)) {
					const { bays, cell, cols } = groundOf(road, seg, side, lot);
					const lane = bays.find((bay) => bay.as === "lane");
					if (!lane) continue;
					lanes++;
					seen.add(seg.district);
					const s =
						(lot.from + lot.to) / 2 +
						(lane.col + lane.cols / 2 - cols / 2) * cell;
					const p = road.at(s);
					const [c, t] = [Math.cos(p.heading), Math.sin(p.heading)];
					// (No house is less than 9 m deep.)
					for (let far = 1; far < laneLong(9) - 0.5; far += 0.5) {
						const u = lot.u + side * far;
						const [x, z] = [p.x - t * u, p.z + c * u];
						const name = `seed ${seed} ${seg.district} s ${s.toFixed(1)}, ${far} m in`;
						if (far > 8 && road.near(x, z, 12) < 9)
							found.push(`${name}: the road`);
						for (const { b, ...at } of houses) {
							if (b[1]! > p.y + 2 || b[1]! + b[5]! < p.y + 0.5) continue;
							const turn = b[3]! + b[18]!;
							const [dx, dz] = [x - at.x, z - at.z];
							const along = dx * Math.cos(turn) + dz * Math.sin(turn);
							const across = dz * Math.cos(turn) - dx * Math.sin(turn);
							if (Math.abs(along) < b[4]! / 2 && Math.abs(across) < b[6]! / 2)
								found.push(`${name}: ${b.slice(4, 8).join(", ")}`);
						}
					}
				}
	}
	expect(found).toEqual([]);
	expect(lanes).toBeGreaterThan(60);
	expect(seen.size).toBe(5);
});
