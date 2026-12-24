import { expect, test } from "bun:test";
import {
	districts as hangarDistricts,
	plan as hangar,
} from "../src/parts/hangar/kinds";
import {
	districts as cityDistricts,
	type Road,
} from "../src/parts/megacity/kinds";
import {
	createRingRoad,
	districts as ringDistricts,
	RING,
} from "../src/parts/ringtown/kinds";
import { ends } from "../src/parts/steamtown/ends";
import {
	districts as townDistricts,
	plan as steampunk,
	sections,
} from "../src/parts/steamtown/kinds";
import { hangarAreas, quayside } from "../src/themes/walk/areas";
import {
	beforeDistrict,
	beforeView,
	beginningOf,
	SHORT_OF,
} from "../src/themes/walk/beginning";
import { defaultWalkChoice, walkAreas, walkLands } from "../src/themes/walk";
import {
	scenes,
	viewNames,
	views,
	type ViewName,
} from "../src/themes/walk/nature/kinds";
import { createRoute } from "../src/themes/walk/nature/route";
import { createStreet, createTownStreet } from "../src/themes/walk/street";

const sorted = (names: Iterable<string>) => [...names].sort();
const areasOf = (land: keyof typeof walkAreas) =>
	walkAreas[land].filter((area) => area !== "auto");

test("every place can be kept to in all its areas, and by default one goes through all of them", () => {
	for (const land of walkLands) expect(defaultWalkChoice[land]).toBe("auto");
	expect(sorted(areasOf("nature"))).toEqual(sorted(viewNames));
	expect(sorted(areasOf("steampunk"))).toEqual(sorted(townDistricts));
	expect(sorted(areasOf("spacestation"))).toEqual(sorted(ringDistricts));
	// (The bridge belongs to the quay; the hangar's passages lie between all else.)
	expect(sorted(new Set([...areasOf("cyberpunk"), ...quayside]))).toEqual(
		sorted(cityDistricts),
	);
	expect(sorted(new Set(Object.values(hangarAreas).flat()))).toEqual(
		sorted(hangarDistricts),
	);
});

/** The districts of a road as one comes to them. */
function comesTo(road: Pick<Road<string>, "stretches">) {
	return road
		.stretches(0, 1500)
		.filter(({ begins, from }) => begins || !from)
		.map(({ district }) => district);
}
test("an area of several districts goes through them in their order, over and over", () => {
	for (const seed of [1, 7, 42]) {
		for (const [road, area] of [
			[comesTo(createStreet(seed, quayside)), quayside],
			...Object.values(hangarAreas).map(
				(area) =>
					[comesTo(createTownStreet(hangar, seed, area)), area] as const,
			),
		] as const) {
			expect(road.length).toBeGreaterThan(6);
			road.forEach((district, i) =>
				expect(district).toBe(area[i % area.length]!),
			);
		}
	}
});

test("a square or a canal of the old town that comes twice running is closed by houses, and goes on on the other side", () => {
	for (const only of ["place", "quai"] as const)
		for (const seed of [1, 7, 42]) {
			const road = createTownStreet(steampunk, seed, only);
			const starts = road.stretches(0, 1500).filter(({ begins }) => begins);
			expect(starts.length).toBeGreaterThan(6);
			for (const seg of starts) {
				const before = road.at(seg.from - 1);
				expect(before.open).toBe(seg.open === 1 ? -1 : 1);
				let fronts = 0;
				const count = () => void fronts++;
				const draft = { road, box: count, shop: count, round: count };
				ends(draft as never, seg, seg.from, seg.from + 1);
				expect(fronts).toBeGreaterThan(6);
			}
			expect(sections[only].far).toBeGreaterThan(0);
		}
});

test("within one far view the way goes on through all that suits it, and what grows there changes where one is shut in", () => {
	for (const view of areasOf("nature") as ViewName[])
		for (const seed of [3, 914, 1825]) {
			const list = createRoute(seed, view).between(0, 12_000);
			expect(new Set(list.map((visit) => visit.scene)).size).toBe(
				views[view].scenes.length,
			);
			expect(new Set(list.map((visit) => visit.country)).size).toBe(2);
			let alike = 0;
			list.forEach((visit, i) => {
				expect(visit.view).toBe(view);
				expect(visit.joint).toBe(false);
				expect(visit.side).toBe(list[0]!.side);
				const last = list[i - 1];
				if (!last) return;
				expect(visit.scene).not.toBe(last.scene);
				if (scenes[visit.scene].open === scenes[last.scene].open) alike++;
				if (visit.country !== last.country)
					expect(scenes[last.scene].open).toBe("closed");
			});
			expect(alike / list.length).toBeLessThan(0.03);
			expect(list.filter(({ unique }) => unique).length).toBeGreaterThan(
				list.length / 4,
			);
		}
});

const numbers = Array.from({ length: 40 }, (_, i) => i * 331);
test("whoever chooses an area of a town sets out a little before it, from another one, and then it goes on", () => {
	const wrong: string[] = [];
	for (const seed of numbers) {
		const past = beginningOf(seed);
		const roads = [
			...cityDistricts
				.filter((name) => name !== "bridge")
				.map((name) => {
					const area = name === "quay" ? quayside : [name];
					return [createStreet(seed, area, past), area] as const;
				}),
			...townDistricts.map(
				(name) =>
					[createTownStreet(steampunk, seed, name, past), [name]] as const,
			),
			...ringDistricts.map(
				(name) => [createRingRoad(seed, name, past), [name]] as const,
			),
			...Object.values(hangarAreas).map(
				(area) => [createTownStreet(hangar, seed, area, past), area] as const,
			),
		] as (readonly [Road<string>, readonly string[]])[];
		for (const [road, area] of roads) {
			const from = beforeDistrict(road, area[0]!, past);
			const comes = road
				.stretches(from + SHORT_OF, from + 1500)
				.filter(({ begins }) => begins)
				.map(({ district }) => district);
			const name = `${seed} ${area}`;
			if (from <= past - SHORT_OF) wrong.push(`${name}: before ${past}`);
			if (road.at(from).district === area[0]) wrong.push(`${name}: within`);
			if (road.at(from + SHORT_OF + 1).district !== area[0])
				wrong.push(`${name}: not yet`);
			if (comes.length < 5 || comes.some((d, i) => d !== area[i % area.length]))
				wrong.push(`${name}: ${comes}`);
			// One comes there within once round the ring, and as soon in a town.
			if (from > past + RING) wrong.push(`${name}: ${from - past} m on`);
		}
	}
	expect(wrong).toEqual([]);
});

test("whoever chooses a far view sets out where one comes out of the trees or the rocks into it, and it stays", () => {
	for (const view of areasOf("nature") as ViewName[])
		for (const seed of numbers) {
			const past = beginningOf(seed);
			const route = createRoute(seed, view, past);
			const from = beforeView(route, view, past);
			expect(from).toBeGreaterThan(past);
			expect(from).toBeLessThan(past + 6000);
			const here = route.visitAt(from);
			expect(scenes[here.scene].open).toBe("closed");
			expect(here.view).not.toBe(view);
			const first = route.visitAt(from + SHORT_OF + 1);
			expect(first.index).toBe(here.index + 1);
			// It is seen at once: neither trees nor rocks stand all about.
			expect(["stream", "waterfall", "woods", "cutting"]).not.toContain(
				first.scene,
			);
			for (const visit of route.between(from + SHORT_OF + 1, from + 4000)) {
				expect(visit.view).toBe(view);
				expect(visit.joint).toBe(false);
			}
		}
});

test("up to there the way is the one that goes through all", () => {
	const past = 2000;
	const whole = createStreet(5);
	const kept = createStreet(5, "market", past);
	for (let s = 0; s < past; s += 50) expect(kept.at(s)).toEqual(whole.at(s));
	const land = createRoute(5);
	const near = createRoute(5, "seaside", past);
	for (let s = 0; s < past - 200; s += 50)
		expect(near.at(s)).toEqual(land.at(s));
});
