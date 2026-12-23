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
	lasting,
	SEEN,
	TREE_STRIDE,
	woodsOf,
} from "../src/themes/walk/nature/trees";
import { dressesOf } from "../src/themes/walk/nature/groves";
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

test("no scene comes again within three, and never more than two shut in or open ones in a row", () => {
	let [near, rows, count] = [0, 0, 0];
	for (const list of visits)
		list.forEach(({ scene }, i) => {
			count++;
			const before = list.slice(Math.max(0, i - 3), i).map((v) => v.scene);
			expect(before.at(-1)).not.toBe(scene);
			if (before.includes(scene)) near++;
			const { open } = scenes[scene];
			if (
				open !== "half" &&
				before.length > 1 &&
				before.slice(-2).every((name) => scenes[name].open === open)
			)
				rows++;
		});
	expect(count).toBeGreaterThan(1500);
	expect(near).toBe(0);
	expect(rows).toBe(0);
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
	expect(soon / met).toBeLessThan(0.04);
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
	expect(count).toBeGreaterThan(20);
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
				const list = woodsOf(land, x, z, 100, false, under);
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
	expect(about.reduce((sum, n) => sum + n, 0) / about.length).toBeLessThan(2.4);
	// (More only where one scene goes over into another, and there seldom.)
	expect(about.filter((n) => n > 3).length / about.length).toBeLessThan(0.15);
}, 40_000);

test("only three trees in ten are planted where one sees them from afar, the same ones as near by", () => {
	const land = createLand(createRoute(7));
	const soil = bare();
	const under = (x: number, z: number) => land.soil(x, z, soil);
	const [near, far] = [false, true].map((afar) =>
		[500, 700, 900, 1100].flatMap((x) => {
			const list = woodsOf(land, x, 100, 100, afar, under);
			return Array.from({ length: list.length / TREE_STRIDE }, (_, n) =>
				list.slice(n * TREE_STRIDE, (n + 1) * TREE_STRIDE),
			);
		}),
	);
	expect(near!.length).toBeGreaterThan(200);
	expect(far!).toEqual(near!.filter((tree) => lasting(tree[6]!)));
	expect(far!.length / near!.length).toBeGreaterThan(0.2);
	expect(far!.length / near!.length).toBeLessThan(0.4);
	// The finer ring, on which all of them stand, ends no nearer than where the others are gone.
	const { size, reach, behind } = rings[WOODS_RING]!;
	expect(size * Math.min(reach, behind)).toBeGreaterThan(SEEN.thinned);
});
