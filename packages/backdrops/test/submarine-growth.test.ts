import {
	DoubleSide,
	Matrix4,
	Mesh,
	MeshBasicMaterial,
	Raycaster,
	Vector3,
} from "three";
import { beforeAll, expect, test } from "bun:test";
import type { Dive } from "../src/themes/submarine/dive";
import { floorAt } from "../src/themes/submarine/ground";
import {
	growthShapeNames,
	stoneShapeNames,
	type StoneShape,
	type Tile,
	TILE,
} from "../src/themes/submarine/growth/kinds";
import { onLava } from "../src/themes/submarine/growth/garden";
import {
	meadowAt,
	meadowGlsl,
	spotAt,
} from "../src/themes/submarine/growth/habitat";
import { outcropHeight } from "../src/themes/submarine/growth/outcrop";
import { gardenHaunts, siteOf } from "../src/themes/submarine/growth/site";
import { stoneGeometries } from "../src/themes/submarine/growth/stones";
import { buildTile } from "../src/themes/submarine/growth/tile";
import { poseAt } from "../src/themes/submarine/journey";
import { random } from "../src/themes/submarine/noise";
import type { Part } from "../src/themes/submarine/parts";
import { buildSight } from "../src/themes/submarine/sights";
import { dives, raiseSea } from "./submarine-voyage";

beforeAll(raiseSea, 30_000);

/** Rock and stones that are no creature. */
const bare = new Set<string>([
	...stoneShapeNames,
	"mound",
	"stack",
	"lump",
	"chimney",
]);
const creatures = new Set<string>([
	...growthShapeNames.filter((name) => !bare.has(name)),
	"fan",
]);

/** A dive with its site, and its tiles made as they are asked for. */
function ready(dive: Dive) {
	const sight = buildSight(dive.sight).parts;
	const site = siteOf(dive, sight);
	const made = new Map<string, Tile>();
	const tile = (ix: number, iz: number) => {
		let found = made.get(`${ix},${iz}`);
		if (!found) {
			found = buildTile(site, ix, iz);
			made.set(`${ix},${iz}`, found);
		}
		return found;
	};
	/** The tiles round (x, z). */
	const about = (x: number, z: number) => {
		const [ix, iz] = [Math.floor(x / TILE), Math.floor(z / TILE)];
		return [-1, 0, 1].flatMap((i) =>
			[-1, 0, 1].map((j) => tile(ix + i, iz + j)),
		);
	};
	return { dive, sight, site, tile, about, made };
}

/** Where along its way a dive runs over the floor, every `step` seconds, with the floor within view. */
function* over(dive: Dive, step: number) {
	for (let t = dive.start; t < dive.end; t += step) {
		const pose = poseAt(dive, t);
		const floor = floorAt(dive.floor, pose.x, pose.z);
		const above = pose.y - floor;
		if (pose.y <= -3 && above <= 45) yield { t, pose, floor, above };
	}
}

test("the same dive plants the same again, and seldom more than a tile holds", () => {
	let tiles = 0;
	let partsFull = 0;
	let tuftsFull = 0;
	for (const dive of [...dives(7, 8), ...dives(11, 8), ...dives(23, 8)]) {
		const one = ready(dive);
		const two = ready(dive);
		for (const { pose } of over(dive, 12)) {
			const [ix, iz] = [Math.floor(pose.x / TILE), Math.floor(pose.z / TILE)];
			expect(two.tile(ix, iz)).toEqual(one.tile(ix, iz));
			one.about(pose.x, pose.z);
		}
		for (const { parts, tufts } of one.made.values()) {
			tiles++;
			// What is over is cut to 400 parts and 3,000 tufts, so a full tile has lost some.
			if (parts.length >= 399) partsFull++;
			if (tufts.length >= 2999) tuftsFull++;
			for (const part of parts)
				expect(part.matrix.every(Number.isFinite)).toBe(true);
			for (const tuft of tufts) {
				expect([...tuft.at, tuft.size, tuft.yaw].every(Number.isFinite)).toBe(
					true,
				);
				expect(tuft.size).toBeGreaterThan(0);
			}
		}
	}
	expect(tiles).toBeGreaterThan(500);
	expect(partsFull).toBe(0);
	expect(tuftsFull / tiles).toBeLessThanOrEqual(0.02);
}, 60_000);

/*
 * Counted as the evaluation counts: what lives 22 m ahead, within 44 degrees either way. Grass and
 * turf are not counted. Where the craft is higher over the floor than the last few numbers take,
 * the floor hardly comes into so short a view.
 */
test("by the way there is enough that lives, at every depth", () => {
	const bands = new Map<string, { n: number; live: number; none: number }>();
	const deepKinds = new Map<string, Set<string>>();
	const deepTime = new Map<string, number>();
	for (const seed of [7, 11, 23])
		for (const dive of dives(seed, 9)) {
			const { sight, about } = ready(dive);
			const living = sight.filter((part) => creatures.has(part.shape));
			for (const { t, pose, floor, above } of over(dive, 4)) {
				if (t >= dive.round.from && t <= dive.round.to) continue;
				const look = pose.heading + pose.look;
				const [ux, uz] = [Math.cos(look), Math.sin(look)];
				const seen = (x: number, y: number, z: number) => {
					const [dx, dz] = [x - pose.x, z - pose.z];
					const fore = dx * ux + dz * uz;
					return (
						fore > 1 &&
						Math.hypot(dx, y - pose.y, dz) < 22 &&
						Math.abs(dz * ux - dx * uz) < fore * 0.95
					);
				};
				const kinds: string[] = [];
				for (const { parts, tufts } of about(pose.x, pose.z)) {
					for (const { shape, matrix: m } of parts)
						if (creatures.has(shape) && seen(m[12]!, m[13]!, m[14]!))
							kinds.push(shape);
					for (const { form, at } of tufts)
						if (form !== "blades" && form !== "turf" && seen(...at))
							kinds.push(form);
				}
				for (const { shape, matrix: m } of living)
					if (seen(m[12]!, m[13]!, m[14]!)) kinds.push(shape);
				const depth = -floor;
				const band = depth < 60 ? "shallow" : depth < 200 ? "middle" : "deep";
				const key = `${band}${above <= 14 ? "" : " high"}`;
				const sum = bands.get(key) ?? { n: 0, live: 0, none: 0 };
				sum.n++;
				sum.live += kinds.length;
				if (kinds.length < 3) sum.none++;
				bands.set(key, sum);
				if (depth > 200) {
					const minute = `${seed}/${dive.index}/${Math.floor((t - dive.start) / 60)}`;
					const set = deepKinds.get(minute) ?? new Set();
					for (const kind of kinds) set.add(kind);
					deepKinds.set(minute, set);
					deepTime.set(minute, (deepTime.get(minute) ?? 0) + 4);
				}
			}
		}
	const mean = (key: string) => bands.get(key)!.live / bands.get(key)!.n;
	const empty = (key: string) => bands.get(key)!.none / bands.get(key)!.n;
	expect(mean("shallow")).toBeGreaterThanOrEqual(30);
	expect(empty("shallow")).toBeLessThanOrEqual(0.05);
	expect(mean("middle")).toBeGreaterThanOrEqual(15);
	expect(empty("middle")).toBeLessThanOrEqual(0.15);
	expect(mean("deep")).toBeGreaterThanOrEqual(7);
	expect(empty("deep")).toBeLessThanOrEqual(0.15);
	// Six kinds and more to a minute over the deep floor.
	const counts = [...deepKinds]
		.filter(([minute]) => deepTime.get(minute)! >= 40)
		.map(([, set]) => set.size)
		.sort((a, b) => a - b);
	expect(counts[Math.floor(counts.length / 2)]).toBeGreaterThanOrEqual(6);
}, 120_000);

test("nothing that keeps still by the way stands up into it", () => {
	const hits: string[] = [];
	let parted = 0;
	let tufted = 0;
	const corner = new Vector3();
	const centred = new Set(["ring", "knob"]);
	for (const dive of dives(13, 24)) {
		const { about, made } = ready(dive);
		for (const { pose } of over(dive, 6)) about(pose.x, pose.z);
		const p = dive.path;
		/** The craft's lowest height within 6 m of a thing that reaches `reach` about (x, z). */
		const lowest = (x: number, z: number, reach: number) => {
			let height = Number.POSITIVE_INFINITY;
			for (let at = 0; at < p.length; at += 6)
				if (Math.hypot(p[at]! - x, p[at + 2]! - z) - reach < 6)
					height = Math.min(height, p[at + 1]!);
			return height;
		};
		for (const [key, { parts, tufts }] of made) {
			// (The craft's way is told at steps of it here: as for the parts, a little short of 2.5 m.)
			for (const { form, at, size } of tufts) {
				const height = lowest(at[0], at[2], 0);
				if (height === Number.POSITIVE_INFINITY) continue;
				tufted++;
				const top = at[1] + size;
				if (top > height - 2.4)
					hits.push(
						`${dive.index} ${key} ${form} ${(height - top).toFixed(1)}`,
					);
			}
			for (const part of parts) {
				const m = new Matrix4().fromArray(part.matrix);
				const [x, z] = [part.matrix[12]!, part.matrix[14]!];
				const reach =
					Math.max(
						corner.setFromMatrixColumn(m, 0).length(),
						corner.setFromMatrixColumn(m, 2).length(),
					) / 2;
				const height = lowest(x, z, reach);
				if (height === Number.POSITIVE_INFINITY) continue;
				parted++;
				const low = centred.has(part.shape) ? -0.5 : 0;
				// The middle of its top.
				const top = corner.set(0, low + 1, 0).applyMatrix4(m).y;
				if (top > height - 2.4)
					hits.push(
						`${dive.index} ${key} ${part.shape} ${(height - top).toFixed(1)}`,
					);
			}
		}
	}
	expect(parted).toBeGreaterThan(3000);
	expect(tufted).toBeGreaterThan(10_000);
	expect(hits.slice(0, 6)).toEqual([]);
}, 120_000);

test("every colony has its foot on the floor, on an outcrop or on a stone", () => {
	const stones = stoneGeometries();
	const stone = new Mesh(
		undefined,
		new MeshBasicMaterial({ side: DoubleSide }),
	);
	stone.matrixAutoUpdate = false;
	const ray = new Raycaster();
	const local = new Vector3();
	const floating: string[] = [];
	const shapes = new Set<string>(growthShapeNames);
	const supports = new Set<string>([...stoneShapeNames, "mound", "stack"]);
	/** What is left of people's things, which carries barnacles. */
	const remains = new Set<string>(["box", "cylinder", "fluted"]);
	let checked = 0;
	let raised = 0;
	for (const dive of [...dives(7, 6), ...dives(23, 6)]) {
		const { about, made } = ready(dive);
		for (const { pose } of over(dive, 10)) about(pose.x, pose.z);
		const all = [...made.values()].flatMap((tile) => tile.parts);
		/** What may hold a thing up, by squares of the map. */
		const near = new Map<string, Part[]>();
		for (const part of all) {
			if (!supports.has(part.shape) && !remains.has(part.shape)) continue;
			const key = `${Math.floor(part.matrix[12]! / 8)},${Math.floor(part.matrix[14]! / 8)}`;
			near.set(key, [...(near.get(key) ?? []), part]);
		}
		const held = (kinds: readonly string[], x: number, z: number) =>
			[-1, 0, 1].flatMap((i) =>
				[-1, 0, 1].flatMap((j) =>
					(near.get(`${Math.floor(x / 8) + i},${Math.floor(z / 8) + j}`) ?? [])
						.filter(({ shape }) => kinds.includes(shape))
						.map((part) => new Matrix4().fromArray(part.matrix)),
				),
			);
		for (const part of all) {
			if (!shapes.has(part.shape) || bare.has(part.shape)) continue;
			const [x, y, z] = [12, 13, 14].map((i) => part.matrix[i]!) as [
				number,
				number,
				number,
			];
			checked++;
			if (Math.abs(y - floorAt(dive.floor, x, z)) <= 0.15) continue;
			raised++;
			/** Whether the face of an outcrop of that shape, or of a stone, is at its foot. */
			const on = (kind: Part["shape"]) =>
				held([kind], x, z).some((m) => {
					if (kind in stones) {
						stone.geometry = stones[kind as StoneShape];
						stone.matrixWorld.copy(m);
						ray.set(local.set(x, y + 20, z), new Vector3(0, -1, 0));
						// Any face of it: a tilted stone may hang over its own foothold.
						return ray
							.intersectObject(stone)
							.some((hit) => Math.abs(hit.point.y - y) <= 0.15);
					}
					local.set(x, y, z).applyMatrix4(m.clone().invert());
					if (Math.abs(local.x) > 0.5 || Math.abs(local.z) > 0.5) return false;
					const high = outcropHeight(kind as "mound", local.x, local.z);
					const top = local.setY(high).applyMatrix4(m).y;
					return high > 0 && Math.abs(top - y) <= 0.15;
				});
			// (A column lies up to 5 m long, so its barnacles may be that far from its middle.)
			const relic =
				part.shape === "barnacles" &&
				held([...remains], x, z).some(
					(m) => Math.hypot(m.elements[12]! - x, m.elements[14]! - z) < 5,
				);
			if (![...supports].some((kind) => on(kind as Part["shape"])) && !relic)
				floating.push(
					`${part.shape} ${(y - floorAt(dive.floor, x, z)).toFixed(2)} at ${Math.round(x)},${Math.round(z)}`,
				);
		}
	}
	expect(checked).toBeGreaterThan(2000);
	expect(raised).toBeGreaterThan(100);
	expect(floating.slice(0, 6)).toEqual([]);
}, 120_000);

test("gardens follow one another by the way, each with those who live there", () => {
	const gaps: number[] = [];
	const counts: number[] = [];
	const kinds = new Set<string>();
	const misplaced: string[] = [];
	const fish = {
		coral: "reef",
		kelp: "bream",
		grove: "bream",
		cold: "rattail",
		sponge: "rattail",
	};
	const depths = {
		coral: [5, 40],
		kelp: [8, 35],
		grove: [40, 200],
		cold: [200, 2000],
		sponge: [1000, 20_000],
	};
	// (Some dives of the fourth seed have room for more gardens than one may have.)
	for (const seed of [4, 7, 11, 23])
		for (const dive of dives(seed, 9)) {
			const { site } = ready(dive);
			counts.push(site.gardens.length);
			site.gardens.forEach((garden, i) => {
				const {
					kind,
					centre: [x, z],
					depth,
				} = garden;
				kinds.add(kind);
				const before = site.gardens[i - 1];
				if (before)
					gaps.push(Math.hypot(x - before.centre[0], z - before.centre[1]));
				let off = Number.POSITIVE_INFINITY;
				for (let at = 0; at < dive.path.length; at += 6)
					off = Math.min(
						off,
						Math.hypot(dive.path[at]! - x, dive.path[at + 2]! - z),
					);
				// Beside the way, all but a kelp forest clear of it; at its depth, off new lava.
				if (off > 23 || (kind !== "kelp" && off < 7.5))
					misplaced.push(`${kind} ${off.toFixed(1)} m off`);
				const [shallowest, deepest] = depths[kind];
				if (depth < shallowest! || depth > deepest!)
					misplaced.push(`${kind} ${depth.toFixed(0)} m down`);
				if (onLava(dive.floor, x, z)) misplaced.push(`${kind} on lava`);
			});
			const haunts = gardenHaunts(site);
			expect(haunts.length).toBe(site.gardens.length);
			haunts.forEach((haunt, i) => {
				expect(haunt.fish).toBe<unknown>(fish[site.gardens[i]!.kind]);
				expect(haunt.at[1]).toBeGreaterThan(
					floorAt(dive.floor, haunt.at[0], haunt.at[2]) + 1,
				);
				expect(haunt.count).toBeGreaterThan(2);
			});
		}
	expect(misplaced.slice(0, 6)).toEqual([]);
	// One every 40 to 70 m of the way; further only where the floor is out of sight or full.
	gaps.sort((a, b) => a - b);
	expect(gaps[0]!).toBeGreaterThan(38);
	const middle = gaps[Math.floor(gaps.length / 2)]!;
	expect(middle).toBeGreaterThan(45);
	expect(middle).toBeLessThan(70);
	expect(gaps.filter((gap) => gap > 80).length / gaps.length).toBeLessThan(
		0.15,
	);
	counts.sort((a, b) => a - b);
	expect(counts[Math.floor(counts.length / 2)]!).toBeGreaterThanOrEqual(6);
	expect(counts.at(-1)!).toBeGreaterThanOrEqual(8);
	expect(counts.at(-1)!).toBeLessThanOrEqual(14);
	expect(kinds).toEqual(new Set(Object.keys(fish)));
}, 60_000);

test("nothing is planted on the sight's own parts, but right up to them", () => {
	const open: string[] = [];
	const planted: string[] = [];
	const point = new Vector3();
	let taken = 0;
	let beside = 0;
	for (const seed of [4, 9])
		for (const dive of dives(seed, 8)) {
			const { site, sight, tile } = ready(dive);
			// The ground under what stands low is taken, out toward its corners.
			for (const part of sight) {
				const m = new Matrix4().fromArray(part.matrix);
				const [x, y, z] = [12, 13, 14].map((i) => part.matrix[i]!);
				if (y! > floorAt(dive.floor, x!, z!) + 2) continue;
				for (const [lx, lz] of [
					[0, 0],
					[-0.4, -0.4],
					[0.4, -0.4],
					[-0.4, 0.4],
					[0.4, 0.4],
				] as const) {
					point.set(lx, 0.25, lz).applyMatrix4(m);
					taken++;
					if (!site.footprint.covers(point.x, point.z, 1))
						open.push(`${part.shape} ${seed}/${dive.index}`);
				}
			}
			const [cx, cz] = dive.sight.centre.map((v) => Math.floor(v / TILE)) as [
				number,
				number,
			];
			// Nothing of the open ground or of a garden stands or grows on what is taken.
			for (let i = -2; i <= 2; i++)
				for (let j = -2; j <= 2; j++) {
					const { parts, tufts } = tile(cx + i, cz + j);
					for (const { shape, matrix: m } of parts) {
						const [x, z] = [m[12]!, m[14]!];
						if (site.footprint.covers(x, z, 0))
							planted.push(`${shape} ${seed}/${dive.index}`);
						else if (site.footprint.covers(x, z, 3)) beside++;
					}
					for (const { form, at } of tufts)
						if (site.footprint.covers(at[0], at[2], 0))
							planted.push(`${form} ${seed}/${dive.index}`);
				}
		}
	expect(taken).toBeGreaterThan(1000);
	expect(open.slice(0, 6)).toEqual([]);
	expect(planted.slice(0, 6)).toEqual([]);
	expect(beside).toBeGreaterThan(200);
}, 60_000);

test("sea grass takes about two fifths of the sunlit sand, by the same rule as the floor's colour", () => {
	const next = random(5);
	let sand = 0;
	let meadow = 0;
	for (const seed of [3, 4, 7, 11, 23])
		for (const dive of dives(seed, 9))
			for (const { pose } of over(dive, 4))
				for (let k = 0; k < 4; k++) {
					const spot = spotAt(
						dive.floor,
						pose.x + (next() - 0.5) * 60,
						pose.z + (next() - 0.5) * 60,
					);
					if (spot.ground !== "sand" || spot.depth < 5 || spot.depth > 40)
						continue;
					sand++;
					if (spot.meadow > 0.3) meadow++;
				}
	expect(meadow / sand).toBeGreaterThan(0.3);
	expect(meadow / sand).toBeLessThan(0.45);
	for (const part of [
		"p / 23.0000",
		"uSeed + 61u",
		"smoothstep(0.5000, 0.6000",
		"smoothstep(3.0000, 6.0000, down)",
		"smoothstep(28.0000, 40.0000, down)",
		"* lies;",
	])
		expect(meadowGlsl).toContain(part);
}, 60_000);

test("sea grass stands in clumps, thick in the heart of a meadow and alike from one to the next", () => {
	const near: number[] = [];
	const steps: number[] = [];
	const clumping: number[] = [];
	let sown = 0;
	let astray = 0;
	for (const dive of [...dives(7, 6), ...dives(11, 6), ...dives(23, 6)]) {
		const { about, site } = ready(dive);
		for (const { pose, floor } of over(dive, 8)) {
			if (floor < -38 || floor > -6) continue;
			const blades = about(pose.x, pose.z)
				.flatMap((tile) => tile.tufts)
				.filter((tuft) => tuft.form === "blades");
			for (const { at, size } of blades) {
				expect(size).toBeGreaterThanOrEqual(0.25);
				expect(size).toBeLessThanOrEqual(0.7);
				sown++;
				const down = -floorAt(dive.floor, at[0], at[2]);
				const seed = dive.floor.to.seed;
				if (meadowAt(at[0], at[2], seed, down, 1) < 0.01) astray++;
			}
			for (const [ahead, aside] of [
				[6, -6],
				[10, 0],
				[14, 6],
			] as const) {
				const look = pose.heading + pose.look;
				const x = pose.x + Math.cos(look) * ahead - Math.sin(look) * aside;
				const z = pose.z + Math.sin(look) * ahead + Math.cos(look) * aside;
				const spot = spotAt(dive.floor, x, z);
				// The open heart of a meadow: not on rock, under kelp or by the sight.
				if (spot.meadow < 0.9 || spot.ground !== "sand") continue;
				if (site.footprint.covers(x, z, 4)) continue;
				const wild = site.gardens.every(
					({ centre, radius }) =>
						Math.hypot(x - centre[0], z - centre[1]) > radius + 3,
				);
				if (!wild) continue;
				const here = blades.filter(
					({ at }) => Math.abs(at[0] - x) < 2 && Math.abs(at[2] - z) < 2,
				);
				near.push(here.length / 16);
				// How unevenly they stand over squares of half a metre: 1 if strewn at random.
				const squares = Array.from({ length: 64 }, () => 0);
				for (const { at } of here) {
					const [i, j] = [at[0] - x, at[2] - z].map((d) =>
						Math.min(7, Math.floor((d + 2) * 2)),
					) as [number, number];
					squares[i * 8 + j]!++;
				}
				const each = here.length / 64;
				clumping.push(
					squares.reduce((sum, n) => sum + (n - each) ** 2, 0) / 64 / each,
				);
				for (const one of here.slice(0, 12))
					for (const other of here)
						if (
							other !== one &&
							Math.hypot(other.at[0] - one.at[0], other.at[2] - one.at[2]) < 0.4
						)
							steps.push(Math.abs(other.size - one.size));
			}
		}
	}
	const mean = (list: number[]) =>
		list.reduce((a, b) => a + b, 0) / list.length;
	expect(near.length).toBeGreaterThan(10);
	expect(mean(near)).toBeGreaterThanOrEqual(3.5);
	expect(mean(clumping)).toBeGreaterThan(1.3);
	expect(mean(steps)).toBeLessThan(0.06);
	// Only where the floor is coloured as meadow, but for a clump's rim.
	expect(astray / sown).toBeLessThan(0.001);
}, 60_000);
