import { expect, test } from "bun:test";
import { buildBlock } from "../src/parts/megacity/block";
import {
	BLOCK,
	Kind,
	STRIDE,
	Sign,
	sections,
	wallAt,
	type Block,
	type Road,
} from "../src/parts/megacity/kinds";
import { ENTRY } from "../src/parts/megacity/hall";
import { sightEnd } from "../src/parts/megacity/landmark";
import { createStreet } from "../src/themes/walk/street";

const FAR = 1500;
const cities = [1, 2, 3].map((seed) => {
	const road = createStreet(seed);
	const blocks = Array.from({ length: Math.ceil(FAR / BLOCK) }, (_, i) =>
		buildBlock(road, i, false),
	);
	return { road, blocks };
});
type Part = {
	s: number;
	u: number;
	/** Of its foot above the road. */
	low: number;
	size: readonly [wide: number, high: number, deep: number];
	kind: number;
	sign: number;
	flag: number;
};
function parts(road: Road, blocks: Block[], of: "boxes" | "rounds" | "signs") {
	return blocks.flatMap((block) =>
		Array.from({ length: block[of].length / STRIDE }, (_, i): Part => {
			const b = block[of].slice(i * STRIDE, (i + 1) * STRIDE);
			return {
				s: b[12]!,
				u: b[13]!,
				low: b[1]! - road.at(b[12]!).y,
				size: [b[4]!, b[5]!, b[6]!],
				kind: b[7]!,
				sign: b[15]!,
				flag: b[17]!,
			};
		}),
	);
}

test("over every gate a lit board faces whoever comes to it, well over their head", () => {
	for (const { road, blocks } of cities) {
		const boards = parts(road, blocks, "signs").filter(
			(p) =>
				p.sign === Sign.wide &&
				p.size[0] < 0.5 &&
				p.size[2] > 5 &&
				// (The houses beside a gate have boards on their ends.)
				Math.abs(p.u) < 5,
		);
		const gates = road
			.stretches(0, FAR)
			.filter((seg) => seg.begins && seg.from > 0 && seg.from < FAR - BLOCK);
		expect(gates.length).toBeGreaterThan(3);
		for (const { from } of gates) {
			// (Out of a hall one goes below its upper floors: its board hangs before them.)
			const { roof } = sections[road.at(from - 1).district];
			const at = roof ? from - ENTRY - 0.55 : from;
			const over = boards.filter((p) => Math.abs(p.s - at) < 1);
			expect(over).toHaveLength(1);
			expect(over[0]!.flag).toBe(1);
			expect(over[0]!.low).toBeGreaterThan(7);
			expect(Math.abs(over[0]!.u)).toBeLessThan(over[0]!.size[2] / 2);
		}
	}
});

test("where the way bends off, the house one walks towards often has a large lit board", () => {
	let bends = 0;
	let lit = 0;
	for (const { road, blocks } of cities) {
		const boards = parts(road, blocks, "signs").filter(
			(p) => p.sign === Sign.wide && p.size[0] > 5 && p.flag === 1,
		);
		for (const seg of road.stretches(0, FAR - 60)) {
			if (!seg.bend) continue;
			const end = sightEnd(road, seg);
			if (!end) continue;
			// It is on the outside of the bend, no further along than the wall that shuts the view.
			expect(end.side).toBe(seg.bend > 0 ? -1 : 1);
			expect(end.s).toBeGreaterThanOrEqual(seg.from);
			bends++;
			if (
				boards.some(
					(p) => Math.sign(p.u) === end.side && Math.abs(p.s - end.s) < 14,
				)
			)
				lit++;
		}
	}
	expect(bends).toBeGreaterThan(20);
	expect(lit / bends).toBeGreaterThan(0.4);
});

test("lights on strings hang over the head, in the neon streets and the markets alone", () => {
	let count = 0;
	for (const { road, blocks } of cities)
		for (const p of parts(road, blocks, "rounds")) {
			if (p.kind !== Kind.lamp || p.size[0] > 0.12) continue;
			count++;
			const { district, open } = road.at(p.s);
			expect(["neon", "market"]).toContain(district);
			expect(p.low).toBeGreaterThan(4.6);
			expect(Math.abs(p.u)).toBeLessThan(
				wallAt(district, open, Math.sign(p.u) === -1 ? -1 : 1),
			);
		}
	expect(count).toBeGreaterThan(300);
});

test("cloth never hangs where one walks, and there is washing as well as banners", () => {
	let banners = 0;
	let washing = 0;
	for (const { road, blocks } of cities) {
		for (const p of parts(road, blocks, "signs")) {
			if (p.sign !== Sign.cloth) continue;
			banners++;
			// Over the street above a head, or out at the lamps.
			expect(p.low > 3.4 || (p.low > 2.2 && Math.abs(p.u) > 2.2)).toBe(true);
		}
		for (const p of parts(road, blocks, "boxes")) {
			if (p.kind !== Kind.cloth) continue;
			washing++;
			expect(p.low).toBeGreaterThan(3.4);
		}
	}
	expect(banners).toBeGreaterThan(30);
	expect(washing).toBeGreaterThan(30);
});

test("what stands between the shops of a neon street keeps to the walls, and its steam too", () => {
	let put = 0;
	const steaming = new Set<string>();
	for (const { road, blocks } of cities)
		for (const block of blocks) {
			for (const p of block.props) {
				const { district } = road.at(p.s);
				if (district !== "neon" || p.at[1] - road.at(p.s).y > 0.1) continue;
				if (!["vending", "crate", "bin", "potted"].includes(p.name)) continue;
				put++;
				const [x, z] = [p.at[0] + block.origin[0], p.at[2] + block.origin[1]];
				expect(road.near(x, z, 20)).toBeGreaterThan(4);
			}
			for (const { at } of block.vents) {
				const [x, z] = [at[0] + block.origin[0], at[2] + block.origin[1]];
				const s = block.index * BLOCK + BLOCK / 2;
				steaming.add(road.at(s).district);
				expect(road.near(x, z, 60)).toBeGreaterThan(2);
			}
		}
	expect(put).toBeGreaterThan(60);
	for (const district of ["neon", "market", "backstreet"])
		expect(steaming).toContain(district);
});

test("the same city has the same boards, lights and cloth again", () => {
	const road = createStreet(2);
	for (const index of [3, 17, 40])
		expect(buildBlock(road, index, false)).toEqual<unknown>(
			cities[1]!.blocks[index],
		);
});
