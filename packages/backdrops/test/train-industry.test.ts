import { expect, test } from "bun:test";
import { trades } from "../src/parts/buildings/plant";
import { Kind, STRIDE } from "../src/parts/buildings/writer";
import { roofAt } from "../src/themes/train/birds";
import { buildChunk } from "../src/themes/train/city";
import { CELL, createLayout, tradeOf } from "../src/themes/train/layout";
import {
	CHUNK,
	createRoute,
	landscapeAt,
	landscapes,
} from "../src/themes/train/route";

const seeds = [2, 7, 42];
const LONG = 40_000;

test("factories are a landscape of their own, as likely as the others, and stand in no other", () => {
	const kilometres = new Map<string, number>();
	for (const seed of [1, 2, 3, 4, 5, 6]) {
		const route = createRoute(seed);
		const layout = createLayout(route);
		for (let x = 0; x < 400_000; x += 1000) {
			const { kind } = landscapeAt(seed, x);
			kilometres.set(kind, (kilometres.get(kind) ?? 0) + 1);
		}
		for (let x = 0; x < LONG; x += CELL) {
			const units = layout.units(x, x + CELL);
			expect(units.length > 0).toBe(route.works(x + CELL / 2) > 0.5);
			if (units.length) expect(layout.lots(x, x + CELL)).toHaveLength(0);
		}
	}
	const all = [...kilometres.values()].reduce((a, b) => a + b);
	for (const kind of landscapes)
		expect(Math.abs((kilometres.get(kind) ?? 0) / all - 1 / 6)).toBeLessThan(
			0.05,
		);
	for (const kind of landscapes)
		if (kind !== "industry")
			expect(
				createLayout(createRoute(2, kind)).units(0, LONG),
				kind,
			).toHaveLength(0);
});

test("one trade follows another, so a stretch of factories has them all, a station's cell too", () => {
	for (const seed of seeds) {
		const route = createRoute(seed, "industry");
		const layout = createLayout(route);
		const found = new Set<string>();
		for (let cell = 0; cell < 83; cell++) {
			const trade = tradeOf(route, cell);
			found.add(trade);
			expect(tradeOf(route, cell + 1)).not.toBe(trade);
			expect(
				new Set([0, 1, 2, 3].map((k) => tradeOf(route, cell + k))).size,
			).toBe(4);
			const units = layout.units(cell * CELL, (cell + 1) * CELL);
			expect(units.length).toBeGreaterThan(20);
			for (const unit of units) expect(unit.trade).toBe(trade);
			// The bridge of pipes goes on from one end of the cell to the other.
			const bridge = units.filter((unit) => unit.kind === "pipes");
			for (const [i, unit] of bridge.entries())
				expect(unit.x - unit.w / 2).toBeCloseTo((cell + i / 20) * CELL, 6);
			if (bridge.length) expect(bridge).toHaveLength(CELL / 24);
		}
		expect([...found].sort()).toEqual([...trades].sort());
		const events = route.between(0, LONG);
		const share = (kind: string) =>
			events.filter((event) => event.kind === kind).length / events.length;
		expect(share("tunnel")).toBe(0);
		expect(share("station")).toBeGreaterThan(0.2);
		expect(share("river")).toBeGreaterThan(0.35);
	}
});

test("by the line nothing stands over the eye but an office, and that by little; the tallest are at the back", () => {
	let tallest = 0;
	let vents = 0;
	let chimneys = 0;
	for (const seed of seeds) {
		const route = createRoute(seed, "industry");
		const layout = createLayout(route);
		for (let index = 0; index < 60; index++) {
			const chunk = buildChunk(route, index);
			vents += chunk.vents.length / 4;
			const units = layout.units(index * CHUNK, (index + 1) * CHUNK);
			chimneys += units.filter(({ kind }) => kind === "chimneys").length;
			const offices = units.filter(({ kind }) => kind === "office");
			// The line's own poles and wires stand nearer than this.
			const events = route.between((index - 3) * CHUNK, (index + 4) * CHUNK);
			for (const shape of ["box", "prism", "cylinder"] as const)
				for (let i = 0; i < chunk[shape].length; i += STRIDE) {
					const [x, base, z, turn, w, h] = chunk[shape].subarray(i, i + 6);
					const top =
						shape === "prism" || !turn
							? base! + h!
							: base! + Math.max(0, Math.cos(turn) * h!) + w! / 2;
					tallest = Math.max(tallest, top);
					if (z! > -15.5 || z! < -35) continue;
					const at = index * CHUNK + x!;
					if (events.some((e) => e.start - 40 < at && e.end + 40 > at))
						continue;
					const office = offices.some(
						(unit) => Math.abs(unit.x - at) <= unit.w / 2 + 1,
					);
					expect(top, `${seed}:${at}:${z}`).toBeLessThanOrEqual(
						office ? 12 : 10.01,
					);
				}
		}
	}
	expect(tallest).toBeGreaterThan(90);
	expect(tallest).toBeLessThan(125);
	expect(vents).toBeGreaterThan(chimneys / 4);
	expect(vents).toBeLessThan(chimneys * 1.5);
});

test("birds keep over the tanks and the chimneys, those of the next chunk too", () => {
	const route = createRoute(7, "industry");
	for (let index = 5; index < 25; index++) {
		const chunk = buildChunk(route, index);
		for (let i = 0; i < chunk.cylinder.length; i += STRIDE) {
			const [x, base, z, turn, , h, , kind] = chunk.cylinder.subarray(i, i + 8);
			if (turn || kind === Kind.fence || z! > -30 || z! < -340) continue;
			if (x! < -55 || x! > CHUNK + 55) continue;
			expect(roofAt(chunk, x!, z!)).toBeGreaterThanOrEqual(base! + h! - 0.01);
		}
		const { position } = chunk.works;
		for (let i = 0; i < position.length; i += 3)
			if (position[i]! > -55 && position[i]! < CHUNK + 55)
				expect(roofAt(chunk, position[i]!, position[i + 2]!)).toBeGreaterThan(
					position[i + 1]! - 0.01,
				);
	}
});
