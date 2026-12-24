import { expect, test } from "bun:test";
import { Kind, STRIDE, type Road } from "../src/parts/megacity/kinds";
import { createTowers } from "../src/parts/megacity/towers";
import { createStreet } from "../src/themes/walk/street";

const seeds = [1, 1007, 54330];
const FAR = 2000;
const points = (road: Road, to: number, every = 5) =>
	Array.from({ length: to / every }, (_, i) => road.at(i * every));

test("the same seed is the same way, asked in any order", () => {
	const road = createStreet(4);
	const far = road.at(1500);
	const near = road.at(20);
	const again = createStreet(4);
	expect(again.at(20)).toEqual(near);
	expect(again.at(1500)).toEqual(far);
	expect(createStreet(5).at(1500)).not.toEqual(far);
});

test("it stays level enough and never comes back to itself", () => {
	for (const seed of seeds) {
		const way = points(createStreet(seed), FAR);
		expect(Math.max(...way.map((p) => Math.abs(p.y)))).toBeLessThan(12);
		let closest = Infinity;
		for (let i = 0; i < way.length; i++)
			for (let j = i + 24; j < way.length; j++)
				closest = Math.min(
					closest,
					Math.hypot(way[i]!.x - way[j]!.x, way[i]!.z - way[j]!.z),
				);
		expect(closest).toBeGreaterThan(45);
	}
});

test("its stretches follow one another and agree with its points", () => {
	const road = createStreet(2);
	const list = road.stretches(0, FAR);
	expect(list[0]!.from).toBe(0);
	expect(list.at(-1)!.to).toBeGreaterThanOrEqual(FAR);
	for (const [i, seg] of list.entries()) {
		if (i) expect(seg.from).toBe(list[i - 1]!.to);
		const p = road.at((seg.from + seg.to) / 2);
		expect([p.bend, p.district, p.open]).toEqual([
			seg.bend,
			seg.district,
			seg.open,
		]);
	}
	expect(new Set(list.map((g) => g.district)).size).toBeGreaterThan(1);
	expect(list.filter((g) => g.begins).length).toBeGreaterThan(3);
});

test("every district comes soon, never a closed one after another, and no two walks alike", () => {
	const orders = new Set<string>();
	for (let seed = 1; seed <= 40; seed++) {
		const road = createStreet(seed);
		const order = road
			.stretches(0, 2000)
			.filter((g, i) => i === 0 || g.begins)
			.map((g) => g);
		orders.add(
			order
				.slice(0, 6)
				.map((g) => g.district)
				.join(),
		);
		const narrow = (i: number) =>
			["backstreet", "market"].includes(order[i]!.district);
		expect(narrow(0)).toBe(false);
		for (let i = 1; i < order.length; i++) {
			expect(order[i]!.district).not.toBe(order[i - 1]!.district);
			expect(narrow(i) && narrow(i - 1)).toBe(false);
			// (A scene is a hundred metres or so.)
			expect(order[i]!.from - order[i - 1]!.from).toBeLessThan(125);
		}
		// (Beside them now and then one of the two halls: test/megacity-halls.test.ts.)
		const usual = order.filter(
			(g) => g.district !== "arcade" && g.district !== "station",
		);
		expect(new Set(usual.slice(0, 7).map((g) => g.district)).size).toBe(6);
	}
	expect(orders.size).toBeGreaterThan(10);
});

test("a street of one district is only that", () => {
	const road = createStreet(3, "market");
	for (const seg of road.stretches(0, 600)) expect(seg.district).toBe("market");
});

test("what is passed is let go, and the way goes on as before", () => {
	const kept = createStreet(9);
	const road = createStreet(9);
	for (let s = 0; s <= 3000; s += 100) {
		road.at(s);
		road.forget(s - 60);
	}
	for (const s of [2950, 3000, 3400]) {
		expect(road.at(s)).toEqual(kept.at(s));
		expect(road.stretches(s - 40, s + 40)).toEqual(
			kept.stretches(s - 40, s + 40),
		);
	}
});

test("how near a place is to the way", () => {
	const road = createStreet(6);
	const p = road.at(700);
	expect(road.near(p.x, p.z, 10)).toBeLessThan(0.5);
	const beside = road.near(
		p.x - Math.sin(p.heading) * 8,
		p.z + Math.cos(p.heading) * 8,
		20,
	);
	expect(beside).toBeGreaterThan(6.5);
	expect(beside).toBeLessThan(8.5);
	expect(road.near(p.x, p.z + 400, 30)).toBe(Infinity);
});

test("the far towers keep off the road and stay where they are", () => {
	const road = createStreet(11);
	const towers = createTowers(road);
	let before: string[] = [];
	for (let s = 0; s < 900; s += 60) {
		const { origin, boxes } = towers.near(s);
		const eye = road.at(s);
		expect(boxes.length % STRIDE).toBe(0);
		expect(boxes.every(Number.isFinite)).toBe(true);
		const rows = Array.from({ length: boxes.length / STRIDE }, (_, i) =>
			boxes.slice(i * STRIDE, (i + 1) * STRIDE),
		);
		const now = rows.map((b) => ({
			kind: b[7]!,
			x: b[0]! + origin[0],
			y: b[1]!,
			z: b[2]! + origin[1],
		}));
		expect(now.length).toBeGreaterThan(200);
		expect(now.filter((t) => t.kind !== Kind.tower)).toEqual([]);
		expect(now.filter((t) => road.near(t.x, t.z, 40) !== Infinity)).toEqual([]);
		const seen = new Set(
			now.map((t) => [t.x, t.y, t.z].map((v) => v.toFixed(1)).join()),
		);
		const gone = before.filter((key) => {
			const [x, , z] = key.split(",").map(Number) as [number, number, number];
			return (
				x > eye.x && Math.hypot(x - eye.x, z - eye.z) < 600 && !seen.has(key)
			);
		});
		expect(gone).toEqual([]);
		before = [...seen];
	}
});
