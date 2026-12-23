import { expect, test } from "bun:test";
import { buildBlock } from "../src/parts/megacity/block";
import { layFloor } from "../src/parts/megacity/floor";
import {
	BLOCK,
	DECK,
	Kind,
	STRIDE,
	sections,
} from "../src/parts/megacity/kinds";
import { createStreet } from "../src/themes/walk/street";

const rows = (values: number[]) =>
	Array.from({ length: values.length / STRIDE }, (_, i) =>
		values.slice(i * STRIDE, (i + 1) * STRIDE),
	);
const streets = [1, 2, 3, 1007, 54330].map((seed) => {
	const road = createStreet(seed);
	const bridges = road
		.stretches(0, 3000)
		.filter((seg) => seg.district === "bridge");
	return { seed, road, bridges };
});

test("a bridge comes by the quay in every round, goes up and down again, and ends as high as it began", () => {
	for (const { road, bridges } of streets) {
		expect(bridges.length).toBeGreaterThanOrEqual(3);
		for (const seg of bridges) {
			expect(seg.bend).toBe(0);
			const beside = [seg.from - 2, seg.to + 2].map((s) =>
				s < 0 ? "" : road.at(s).district,
			);
			expect(beside).toContain("quay");
			const middle = road.at((seg.from + seg.to) / 2);
			expect(middle.lift).toBeGreaterThan(2);
			expect(road.at(seg.from).lift).toBeCloseTo(0, 6);
			expect(road.at(seg.to).lift).toBeCloseTo(0, 6);
			for (let s = seg.from; s <= seg.to; s++) {
				const p = road.at(s);
				expect(Math.abs(p.grade)).toBeLessThan(0.12);
				// Its banks lie level, but for what the way before it still eases off.
				const bank = p.y - p.lift!;
				if (s > seg.from + 20)
					expect(bank).toBeCloseTo(middle.y - middle.lift!, 1);
			}
		}
	}
});

test("under a bridge the water goes on from bank to bank, and what stands on the banks keeps their level", () => {
	let banks = 0;
	for (const { road, bridges } of streets)
		for (const seg of bridges) {
			const { far } = sections.bridge;
			const index = Math.floor((seg.from + seg.to) / 2 / BLOCK);
			const { position, path } = layFloor(road, index);
			const water = new Set<number>();
			for (let i = 0; i < path.length / 2; i++) {
				const [s, u] = [path[i * 2]!, path[i * 2 + 1]!];
				if (s <= seg.from || s >= seg.to) continue;
				const p = road.at(s);
				const y = position[i * 3 + 1]!;
				if (Math.abs(y - p.y) < 1e-6) {
					expect(Math.abs(u)).toBeLessThan(sections.bridge.right + 0.2);
					continue;
				}
				expect(y).toBeCloseTo(p.y - p.lift! - 1.7, 6);
				water.add(u);
			}
			for (const u of [-far - 1, 0, far + 1]) expect(water).toContain(u);
			for (const b of rows(buildBlock(road, index, false).boxes)) {
				if (b[7] !== Kind.wall || Math.abs(b[13]!) < far) continue;
				const s = b[12]!;
				if (s < seg.from || s > seg.to || b[1]! > 0) continue;
				const p = road.at(s);
				if (Math.abs(b[1]! - (p.y - p.lift! - 4)) < 0.05) banks++;
			}
		}
	expect(DECK).toBeGreaterThan(sections.bridge.right + 1);
	expect(banks).toBeGreaterThan(10);
});

test("there are bridges with arches and bridges with a mast, and the same seed builds the same", () => {
	const looks = new Set<string>();
	for (const { road, bridges } of streets)
		for (const seg of bridges) {
			const blocks = [];
			for (let i = Math.floor(seg.from / BLOCK); i * BLOCK < seg.to; i++)
				blocks.push(buildBlock(road, i, false));
			const high = blocks
				.flatMap(({ boxes }) => rows(boxes))
				.filter(
					(b) =>
						b[7] === Kind.wall &&
						Math.abs(b[13]!) < DECK &&
						b[12]! > seg.from + 3 &&
						b[12]! < seg.to - 3,
				);
			const mast = high.some((b) => b[5]! > 12);
			const arch = high.filter((b) => b[5] === 0.48).length;
			expect(mast ? arch === 0 : arch > 20).toBe(true);
			looks.add(mast ? "mast" : "arch");
		}
	expect(looks.size).toBe(2);
	const again = createStreet(streets[0]!.seed);
	const index = Math.floor(streets[0]!.bridges[0]!.from / BLOCK) + 1;
	expect(buildBlock(again, index, false)).toEqual(
		buildBlock(streets[0]!.road, index, false),
	);
});
