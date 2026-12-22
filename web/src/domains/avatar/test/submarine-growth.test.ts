import {
	DoubleSide,
	Matrix4,
	Mesh,
	MeshBasicMaterial,
	Raycaster,
	Vector3,
} from "three";
import { beforeAll, expect, test } from "vitest";
import type { Dive } from "../submarine/dive";
import { floorAt } from "../submarine/ground";
import {
	growthShapeNames,
	stoneShapeNames,
	type StoneShape,
	type Tile,
} from "../submarine/growth/kinds";
import { meadowGlsl, spotAt } from "../submarine/growth/habitat";
import { outcropHeight } from "../submarine/growth/outcrop";
import { gardenHaunts, siteOf } from "../submarine/growth/site";
import { stoneGeometries } from "../submarine/growth/stones";
import { buildTile, TILE } from "../submarine/growth/tile";
import { poseAt } from "../submarine/journey";
import { random } from "../submarine/noise";
import type { Part } from "../submarine/parts";
import { buildSight } from "../submarine/sights";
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
	"tube",
	"glass",
	"lily",
	"urchin",
	"star",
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

test("the same dive plants the same again, within its numbers to a tile", () => {
	for (const dive of dives(7, 8)) {
		const one = ready(dive);
		const two = ready(dive);
		for (const { pose } of over(dive, 12)) {
			const [ix, iz] = [Math.floor(pose.x / TILE), Math.floor(pose.z / TILE)];
			const tile = one.tile(ix, iz);
			expect(two.tile(ix, iz)).toEqual(tile);
			expect(tile.parts.length).toBeLessThanOrEqual(400);
			expect(tile.tufts.length).toBeLessThanOrEqual(3000);
			for (const part of tile.parts)
				expect(part.matrix.every(Number.isFinite)).toBe(true);
			for (const tuft of tile.tufts) {
				expect([...tuft.at, tuft.size, tuft.yaw].every(Number.isFinite)).toBe(
					true,
				);
				expect(tuft.size).toBeGreaterThan(0);
			}
		}
	}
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
	const corner = new Vector3();
	const centred = new Set(["ring", "knob"]);
	for (const dive of dives(13, 24)) {
		const { about, made } = ready(dive);
		for (const { pose } of over(dive, 6)) about(pose.x, pose.z);
		const p = dive.path;
		for (const [key, { parts }] of made)
			for (const part of parts) {
				const m = new Matrix4().fromArray(part.matrix);
				const [x, z] = [part.matrix[12]!, part.matrix[14]!];
				const reach =
					Math.max(
						corner.setFromMatrixColumn(m, 0).length(),
						corner.setFromMatrixColumn(m, 2).length(),
					) / 2;
				let height = Number.POSITIVE_INFINITY;
				for (let at = 0; at < p.length; at += 6)
					if (Math.hypot(p[at]! - x, p[at + 2]! - z) - reach < 6)
						height = Math.min(height, p[at + 1]!);
				if (height === Number.POSITIVE_INFINITY) continue;
				const low = centred.has(part.shape) ? -0.5 : 0;
				// The middle of its top.
				const top = corner.set(0, low + 1, 0).applyMatrix4(m).y;
				if (top > height - 2.4)
					hits.push(
						`${dive.index} ${key} ${part.shape} ${(height - top).toFixed(1)}`,
					);
			}
	}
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
	const supports = new Set<string>([
		...stoneShapeNames,
		"mound",
		"stack",
		"box",
		"cylinder",
		"fluted",
	]);
	let checked = 0;
	let raised = 0;
	for (const dive of [...dives(7, 6), ...dives(23, 6)]) {
		const { about, made } = ready(dive);
		for (const { pose } of over(dive, 10)) about(pose.x, pose.z);
		const all = [...made.values()].flatMap((tile) => tile.parts);
		/** What may hold a thing up, by squares of the map. */
		const near = new Map<string, Part[]>();
		for (const part of all) {
			if (!supports.has(part.shape)) continue;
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
			// What is left of people's things carries its barnacles too.
			const relic = held(["box", "cylinder", "fluted"], x, z).length > 0;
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
	const kinds = new Set<string>();
	let most = 0;
	for (const dive of [...dives(7, 9), ...dives(11, 9), ...dives(23, 9)]) {
		const { site } = ready(dive);
		most = Math.max(most, site.gardens.length);
		expect(site.gardens.length).toBeLessThanOrEqual(14);
		site.gardens.forEach((garden, i) => {
			kinds.add(garden.kind);
			const before = site.gardens[i - 1];
			if (before)
				gaps.push(
					Math.hypot(
						garden.centre[0] - before.centre[0],
						garden.centre[1] - before.centre[1],
					),
				);
		});
		const haunts = gardenHaunts(site);
		expect(haunts.length).toBe(site.gardens.length);
		haunts.forEach((haunt, i) => {
			const { kind } = site.gardens[i]!;
			const fish =
				kind === "coral" ? "reef" : kind === "kelp" ? "bream" : undefined;
			if (fish) expect(haunt.fish).toBe(fish);
			expect(haunt.at[1]).toBeGreaterThan(
				floorAt(dive.floor, haunt.at[0], haunt.at[2]),
			);
			expect(haunt.count).toBeGreaterThan(2);
		});
	}
	gaps.sort((a, b) => a - b);
	expect(gaps[0]!).toBeGreaterThan(18);
	const middle = gaps[Math.floor(gaps.length / 2)]!;
	expect(middle).toBeGreaterThan(40);
	expect(middle).toBeLessThan(75);
	expect(most).toBeGreaterThanOrEqual(8);
	expect(kinds).toEqual(new Set(["coral", "kelp", "grove", "cold", "sponge"]));
}, 60_000);

test("nothing is planted on the sight's own parts, but right up to them", () => {
	let beside = 0;
	for (const seed of [4, 9])
		for (const dive of dives(seed, 8)) {
			const { site, tile } = ready(dive);
			const [cx, cz] = dive.sight.centre.map((v) => Math.floor(v / TILE)) as [
				number,
				number,
			];
			for (let i = -1; i <= 1; i++)
				for (let j = -1; j <= 1; j++)
					for (const { matrix: m } of tile(cx + i, cz + j).parts) {
						const [x, z] = [m[12]!, m[14]!];
						// (What stands on a boulder or lies by a fallen thing is a step from its middle.)
						if (!site.footprint.covers(x, z, 0)) {
							if (site.footprint.covers(x, z, 3)) beside++;
						} else
							expect(site.footprint.covers(x, z, 0) && m[0]! > 3).toBe(false);
					}
		}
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
	])
		expect(meadowGlsl).toContain(part);
}, 60_000);

test("sea grass stands in clumps, thick in the heart of a meadow and alike from one to the next", () => {
	const near: number[] = [];
	const steps: number[] = [];
	for (const dive of [...dives(7, 6), ...dives(11, 6), ...dives(23, 6)]) {
		const { about, site } = ready(dive);
		for (const { pose, floor } of over(dive, 8)) {
			if (floor < -38 || floor > -6) continue;
			const blades = about(pose.x, pose.z)
				.flatMap((tile) => tile.tufts)
				.filter((tuft) => tuft.form === "blades");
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
				for (const one of here.slice(0, 12))
					for (const other of here)
						if (
							other !== one &&
							Math.hypot(other.at[0] - one.at[0], other.at[2] - one.at[2]) < 0.4
						)
							steps.push(Math.abs(other.size - one.size));
			}
			for (const { size } of blades) {
				expect(size).toBeGreaterThanOrEqual(0.25);
				expect(size).toBeLessThanOrEqual(0.7);
			}
		}
	}
	const mean = (list: number[]) =>
		list.reduce((a, b) => a + b, 0) / list.length;
	expect(near.length).toBeGreaterThan(10);
	expect(mean(near)).toBeGreaterThanOrEqual(2.5);
	expect(mean(steps)).toBeLessThan(0.08);
}, 60_000);
