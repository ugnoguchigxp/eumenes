import { expect, test } from "bun:test";
import {
	HANGING,
	sceneNames,
	scenes,
	viewNames,
	views,
	type UniqueName,
} from "../src/themes/walk/nature/kinds";
import { createLand } from "../src/themes/walk/nature/land";
import { halfOf } from "../src/themes/walk/nature/lies";
import { createRoute, type Visit } from "../src/themes/walk/nature/route";
import { bare } from "../src/themes/walk/nature/soil";
import { walkRanges } from "../src/themes/walk/nature/ranges";
import {
	buildTile,
	cornerOf,
	rings,
	tileOver,
	WOODS_RING,
} from "../src/themes/walk/nature/tiles";
import {
	modelAt,
	SEEN,
	TREE_STRIDE,
	woodsOf,
} from "../src/themes/walk/nature/trees";
import { stair } from "../src/themes/walk/nature/brook";
import { dressesOf, groves } from "../src/themes/walk/nature/groves";
import { putUp } from "../src/themes/walk/nature/sets";
import { species } from "../src/parts/trees/species";

/** 200 km of the way: ten walks of 20 km. */
const LONG = 20_000;
const routes = Array.from({ length: 10 }, (_, k) => createRoute(k * 911 + 3));
const visits = routes.map((route) => route.between(0, LONG));

test("the same number makes the same way, another number another", () => {
	const plain = (list: Visit[]) =>
		list.map(({ scene, dress, unique, from }) => [scene, dress, unique, from]);
	const again = createRoute(3).between(0, LONG);
	expect(plain(again)).toEqual(plain(visits[0]!));
	expect(plain(visits[1]!)).not.toEqual(plain(visits[0]!));
});

test("no scene comes again within three, and one is seldom as open as the one before it", () => {
	let [near, alike, count] = [0, 0, 0];
	for (const list of visits)
		list.forEach(({ scene }, i) => {
			count++;
			const before = list.slice(Math.max(0, i - 3), i).map((v) => v.scene);
			const last = before.at(-1);
			expect(last).not.toBe(scene);
			if (before.includes(scene)) near++;
			if (last && scenes[last].open === scenes[scene].open) alike++;
		});
	expect(count).toBeGreaterThan(1500);
	expect(near / count).toBeLessThan(0.01);
	expect(alike / count).toBeLessThan(0.01);
});

test("every second or third scene has something there is only one of, seldom the same within 2 km", () => {
	let [soon, met] = [0, 0];
	const seen = new Set<UniqueName>();
	for (const list of visits) {
		const last = new Map<UniqueName, number>();
		let before: number | undefined;
		for (const { unique, index, from } of list) {
			if (!unique) continue;
			seen.add(unique);
			if (before === undefined) expect(index).toBeLessThan(3);
			else expect([2, 3]).toContain(index - before);
			before = index;
			met++;
			if (from - (last.get(unique) ?? -LONG) < 2000) soon++;
			last.set(unique, from);
		}
	}
	expect(seen.size).toBe(24);
	expect(soon / met).toBeLessThan(0.05);
});

test("the far view changes only where one is shut in, and every scene suits the one it stands in", () => {
	const seen = new Set<string>();
	for (const list of visits)
		list.forEach((visit, i) => {
			const { scene, view, dress, joint, side } = visit;
			seen.add(`${scene} ${dress}`);
			seen.add(view);
			expect(views[view].scenes).toContain(scene);
			const next = list[i + 1];
			if (!next) return;
			if (next.view !== view || next.side !== side) {
				expect(joint).toBe(true);
				expect(scenes[scene].open).toBe("closed");
				expect(views[next.view].scenes).toContain(scene);
			}
			// The woods wear what grows there; all else has other clothes on when one comes to it again.
			if (scene === "woods") {
				expect(dressesOf(visit.country)).toContain(dress);
				return;
			}
			const again = list.slice(i + 1).find((v) => v.scene === scene);
			if (again) expect(again.dress).not.toBe(dress);
		});
	expect(seen.size).toBe(sceneNames.length * 3 + viewNames.length);
});

test("the way is even enough to walk and wide enough in its bends to ride, and turns away from every next scene", () => {
	for (const [k, route] of routes.entries()) {
		let [steep, tight, back, sharp] = [0, 0, 0, 0];
		let before = route.at(0);
		for (let s = 1; s < LONG; s++) {
			const p = route.at(s);
			steep = Math.max(steep, Math.abs(p.y - before.y));
			tight = Math.max(tight, Math.abs(p.curve));
			if (p.x <= before.x) back++;
			before = p;
		}
		expect(steep).toBeLessThan(0.2);
		expect(1 / tight).toBeGreaterThan(8);
		expect(back).toBe(0);
		// Within 25 m about each joint it turns by 30° or more; else what is shut in hides the next.
		for (const [i, visit] of visits[k]!.entries()) {
			if (!i) continue;
			const shut = [visits[k]![i - 1]!, visit].some(
				(v) => scenes[v.scene].open === "closed",
			);
			let turn = 0;
			for (let s = visit.from - 25; s <= visit.from; s++)
				turn = Math.max(
					turn,
					Math.abs(route.at(s + 25).heading - route.at(s).heading),
				);
			if (turn < Math.PI / 6 && !shut) sharp++;
		}
		expect(sharp).toBe(0);
	}
});

test("a place beside the way is found again as metres along it and off it", () => {
	const route = routes[0]!;
	for (let k = 0; k < 2000; k++) {
		const s = 100 + k * 2;
		const u = ((k * 37) % 24) - 12;
		const p = route.at(s);
		const near = route.near(
			p.x - Math.sin(p.heading) * u,
			p.z + Math.cos(p.heading) * u,
			40,
		)!;
		expect(near.s).toBeCloseTo(s, 0);
		expect(near.u).toBeCloseTo(u, 0);
	}
	expect(
		route.near(route.at(500).x, route.at(500).z + 300, 60),
	).toBeUndefined();
});

const KEEPS = 0.45;
test("the ground lies just under the way, and level with it at its edges, but under bridges and boards", () => {
	const wrong: string[] = [];
	for (const seed of [3, 12, 41]) {
		const land = createLand(createRoute(seed));
		const soil = bare();
		for (let s = 10; s < 6000; s += 3) {
			const p = land.route.at(s);
			const visit = land.route.visitAt(s);
			const decks = land.plan(visit).decks;
			if (decks.some(([a, b]) => s > a - 3 && s < b + 3)) continue;
			// (Its stone bridge is ground to walk on, with the brook under it.)
			if (visit.scene === "stream" && visit.dress === "maples") continue;
			const half = halfOf(visit.scene);
			for (const u of [-half - KEEPS, -0.3, 0.3, half + KEEPS]) {
				const { h, sea } = land.soil(
					p.x - Math.sin(p.heading) * u,
					p.z + Math.cos(p.heading) * u,
					soil,
				);
				const under = Math.abs(u) < half;
				if (sea > 0 || h > p.y + (under ? 0 : 0.6) || h < p.y - 0.8)
					wrong.push(`${seed} ${s} ${visit.scene} ${u} ${h - p.y}`);
			}
		}
	}
	expect(wrong).toEqual([]);
}, 20_000);

test("every bridge and all boards go on to where the ground bears the way", () => {
	const ends = new Set<string>();
	const wrong: string[] = [];
	for (const seed of [1, 7, 23]) {
		const land = createLand(createRoute(seed));
		for (const visit of land.route.between(0, 6000)) {
			const { decks } = land.plan(visit);
			for (const [from, to] of decks)
				for (const [end, way] of [
					[from, -1],
					[to, 1],
				] as const)
					for (let off = 0.35; off < 4; off += 0.25) {
						const p = land.route.at(end + way * off);
						ends.add(visit.unique ?? visit.scene);
						for (const u of [-0.6, 0, 0.6]) {
							const h = land.height(
								p.x - Math.sin(p.heading) * u,
								p.z + Math.cos(p.heading) * u,
							);
							// (It is sunk a little under the path that lies on it.)
							if (h < p.y - 0.4)
								wrong.push(`${seed} ${visit.scene} ${end} ${off} ${h - p.y}`);
						}
					}
		}
	}
	expect(wrong).toEqual([]);
	for (const name of ["waterfall", "stream", "bluePool", "pass"])
		expect(ends).toContain(name);
}, 20_000);

test("the way goes along a pond's shore, never over its water, and near enough to see it", () => {
	const wrong: string[] = [];
	let ponds = 0;
	for (const seed of [2, 9, 16, 30]) {
		const land = createLand(createRoute(seed));
		for (const visit of land.route.between(0, 5000)) {
			const { pond, decks } = land.plan(visit);
			if (!pond) continue;
			ponds++;
			expect(decks).toEqual([]);
			let least = Infinity;
			for (let s = visit.from; s < visit.to; s += 2) {
				const p = land.route.at(s);
				for (let u = 0; u < Math.min(least, 20); u += 0.25) {
					const off = u * visit.side;
					const deep = pond.inside(
						p.x - Math.sin(p.heading) * off,
						p.z + Math.cos(p.heading) * off,
					);
					if (deep > 0) least = u;
				}
			}
			if (least < halfOf("pond") + 0.75 || least > 6)
				wrong.push(`${seed} ${visit.from} ${least}`);
		}
	}
	expect(ponds).toBeGreaterThan(5);
	expect(wrong).toEqual([]);
});

test("tiles of every ring build with what they show, and stand no tree on the way or in the sea", () => {
	const land = createLand(createRoute(7));
	const ranges = walkRanges(land);
	const soil = bare();
	const p = land.route.at(900);
	for (const ring of rings) {
		const [i, j] = tileOver(ring, p.x, p.z);
		const [x0, z0] = cornerOf(ring, i, j);
		const tile = buildTile(land, ranges, ring, i, j);
		const corners = (ring.cells + 1) ** 2;
		expect(tile.position.length).toBe(corners * 3);
		expect(tile.info.length).toBe(corners * 4);
		expect(tile.position.every(Number.isFinite)).toBe(true);
		expect(tile.normal.every(Number.isFinite)).toBe(true);
		if (ring !== rings[WOODS_RING]) expect(tile.trees.length).toBe(0);
		for (let n = 0; n < tile.trees.length; n += TREE_STRIDE) {
			const x = x0 + tile.trees[n + 1]!;
			const z = z0 + tile.trees[n + 3]!;
			expect(land.soil(x, z, soil).sea).toBe(0);
			expect(soil.path).toBeGreaterThan(1.5);
		}
	}
});

test("the bridge on ropes hangs straight across, and bends only downwards", () => {
	let count = 0;
	routes.forEach((route, k) => {
		for (const { unique, from, to } of visits[k]!) {
			if (unique !== "hangingBridge") continue;
			count++;
			const { reach, held, sag } = HANGING;
			const mid = (from + to) / 2;
			const all = reach + held;
			const [a, b] = [route.at(mid - all), route.at(mid + all)];
			const long = Math.hypot(b.x - a.x, b.z - a.z);
			expect(long).toBeCloseTo(all * 2, 2);
			const [low, high] = [route.at(mid - reach), route.at(mid + reach)];
			for (let l = -all; l <= all; l += 0.5) {
				const p = route.at(mid + l);
				const off = (p.x - a.x) * (b.z - a.z) - (p.z - a.z) * (b.x - a.x);
				expect(Math.abs(off) / long).toBeLessThan(0.02);
				if (Math.abs(l) >= reach) continue;
				const t = (l + reach) / (2 * reach);
				const line = low.y + (high.y - low.y) * t;
				expect(line - p.y).toBeCloseTo(sag * 4 * t * (1 - t), 1);
			}
		}
	});
	expect(count).toBeGreaterThan(12);
});

test("trees of one kind stand together: about a tree nearly all are of its own kind, and along the way there are few", () => {
	const kinds = (model: number) => species[model]!.kind;
	let [own, all] = [0, 0];
	const about: number[] = [];
	const long = 700;
	for (const seed of [1, 2, 3, 4]) {
		const land = createLand(createRoute(seed));
		const soil = bare();
		const under = (x: number, z: number) => land.soil(x, z, soil);
		const trees: [number, number, number][] = [];
		for (const visit of land.route.between(0, long)) {
			// (An avenue is planted, and stands by itself.)
			if (visit.dress === "avenue") continue;
			const { stage, steps } = putUp(land, visit);
			while (!steps.next().done);
			for (const { model, x, z } of stage.trees)
				trees.push([kinds(model), x, z]);
		}
		for (let x = 0; x < land.route.at(long).x; x += 100)
			for (const z of [-150, -50, 50]) {
				const list = woodsOf(land, x, z, 100, under);
				for (let n = 0; n < list.length; n += TREE_STRIDE)
					trees.push([kinds(list[n]!), x + list[n + 1]!, z + list[n + 3]!]);
			}
		for (let i = 0; i < trees.length; i += 9) {
			const [kind, x, z] = trees[i]!;
			for (const [other, ox, oz] of trees) {
				if (Math.hypot(ox - x, oz - z) > 25) continue;
				all++;
				if (other === kind) own++;
			}
		}
		for (let s = 40; s < long - 40; s += 40) {
			const p = land.route.at(s);
			const near = trees.filter(
				([, x, z]) => Math.hypot(x - p.x, z - p.z) < 60,
			);
			about.push(new Set(near.map(([kind]) => kind)).size);
		}
	}
	expect(own / all).toBeGreaterThan(0.87);
	expect(about.reduce((sum, n) => sum + n, 0) / about.length).toBeLessThan(2.5);
	// (More only where one scene goes over into another, and there seldom.)
	expect(about.filter((n) => n > 3).length / about.length).toBeLessThan(0.15);
}, 40_000);

test("no tree that has grown up tall and bare in a wood stands in the open", () => {
	const land = createLand(createRoute(12));
	const { models } = groves.beeches;
	const stood = (woods: number) =>
		new Set(
			Array.from({ length: 200 }, (_, i) =>
				modelAt(land, "beeches", i * 9.3, i * 4.1, woods),
			),
		);
	expect(stood(0.9)).toEqual(new Set(models));
	expect(stood(0.2)).toEqual(new Set([models.at(-1)!]));
});

test("a step of a brook's bed is sheer under its water, and a slope aside from it", () => {
	const level = stair(0.05, [
		[-7, 2.5],
		[-20, 5],
	]);
	const steepest = (at: number, aside: number) =>
		Math.max(
			...Array.from({ length: 80 }, (_, i) => {
				const down = at - 4 + i * 0.1;
				return (level(down, aside) - level(down + 0.1, aside)) / 0.1;
			}),
		);
	expect(steepest(-7, 0)).toBeGreaterThan(3);
	expect(steepest(-7, 3)).toBeLessThan(0.8);
	// (Rock stands before a higher one, and it stays a cliff.)
	expect(steepest(-20, 3)).toBeCloseTo(steepest(-20, 0));
	expect(level(3, 3)).toBeCloseTo(level(3));
});

test("far off the woods thin out over more than one step of the ground's coarse grid", () => {
	const land = createLand(createRoute(5));
	const soil = bare();
	const { size, cells } = rings[3]!;
	const step = size / cells;
	let [jumps, met] = [0, 0];
	for (let x = 2000; x < 6000; x += step)
		for (const z of [-920, -840, 760, 880]) {
			const [a, b] = [x, x + step].map((at) => {
				land.soil(at, z, soil);
				return soil.sea > 0 ? undefined : soil.woods;
			});
			if (a === undefined || b === undefined) continue;
			met++;
			if (Math.abs(a - b) > 0.5) jumps++;
		}
	expect(met).toBeGreaterThan(200);
	expect(jumps / met).toBeLessThan(0.01);
});

test("the ring that has the trees ends no nearer than where the last of them are drawn", () => {
	const { size, reach, behind } = rings[WOODS_RING]!;
	expect(size * Math.min(reach, behind)).toBeGreaterThanOrEqual(SEEN.to);
	expect(SEEN.from).toBeLessThan(SEEN.to);
});

test("from one scene to the next the land lies otherwise, and the way goes up or down between them", () => {
	const long = 6000;
	let [same, scenesSeen] = [0, 0];
	const rises: number[] = [];
	const relief: number[] = [];
	for (const seed of [1, 2, 3, 4, 5, 6]) {
		const land = createLand(createRoute(seed));
		const list = land.route.between(0, long);
		list.forEach((visit, i) => {
			const next = list[i + 1];
			if (!next) return;
			scenesSeen++;
			if (next.form === visit.form && visit.form !== "own") same++;
			const heights = Array.from(
				{ length: 11 },
				(_, k) =>
					land.route.at(visit.from + ((visit.to - visit.from) * k) / 10).y,
			);
			rises.push(Math.max(...heights) - Math.min(...heights));
			const mid = land.route.at((visit.from + visit.to) / 2);
			const round = Array.from({ length: 24 }, (_, k) => {
				const turn = (k / 12) * Math.PI;
				const r = 30 + 20 * (k % 3);
				return land.height(
					mid.x + Math.cos(turn) * r,
					mid.z + Math.sin(turn) * r,
				);
			}).sort((a, b) => a - b);
			relief.push(round.at(-2)! - round[1]!);
		});
	}
	const middle = (of: number[]) => of.sort((a, b) => a - b)[of.length >> 1]!;
	expect(same / scenesSeen).toBeLessThan(0.03);
	expect(middle(rises)).toBeGreaterThan(3.5);
	expect(middle(relief)).toBeGreaterThan(22);
	// (Nowhere is it flat all round but by the sea.)
	expect(relief.filter((h) => h < 8).length / relief.length).toBeLessThan(0.05);
});
