import { Matrix4, Vector3, type BufferGeometry } from "three";
import { beforeAll, expect, test } from "bun:test";
import { CRUISE } from "../src/themes/submarine/course";
import { MIDDLE_END, sightKinds } from "../src/themes/submarine/order";
import type { Dive } from "../src/themes/submarine/dive";
import { encounter } from "../src/themes/submarine/encounters";
import { floorAt, heightAt } from "../src/themes/submarine/ground";
import { LIFE_STRIDE } from "../src/themes/submarine/herd";
import { poseAt, stageAt } from "../src/themes/submarine/journey";
import { species } from "../src/themes/submarine/life";
import { encounterKinds, roster } from "../src/themes/submarine/meetings";
import { mixSeed, random } from "../src/themes/submarine/noise";
import { Glow, type Part } from "../src/themes/submarine/parts";
import { LAND_SHARE, landAfloat } from "../src/themes/submarine/scene-frame";
import { rockGeometries } from "../src/themes/submarine/growth/forms";
import {
	isModelled,
	livingShapeNames,
	Skin,
	type TuftForm,
	TILE,
} from "../src/themes/submarine/growth/kinds";
import { outcropHeight } from "../src/themes/submarine/growth/outcrop";
import { meshesOf } from "../src/themes/submarine/growth/parts-layer";
import { siteOf } from "../src/themes/submarine/growth/site";
import { buildTile } from "../src/themes/submarine/growth/tile";
import { finerGeometries } from "../src/themes/submarine/shapes";
import { buildSight } from "../src/themes/submarine/sights";
import { shoalsMet } from "../src/themes/submarine/shoal/plan";
import { creatureOf } from "./creature-files";
import { dives, raiseSea } from "./submarine-voyage";

beforeAll(raiseSea, 30_000);

test("every animal at its own depths, whales and dolphins every so often", () => {
	const list = [11, 23, 37, 41, 59].flatMap((seed) => dives(seed, 16));
	let dolphins = 0;
	let whaleless = 0;
	for (const dive of list) {
		const met = dive.encounters;
		for (let k = 1; k < met.length; k++)
			expect(met[k]!.start).toBeGreaterThanOrEqual(met[k - 1]!.end);
		if (met.some((e) => e.kind === "dolphins")) dolphins++;
		// Each voyage counts afresh from its first dive.
		if (dive.index === 0) whaleless = 0;
		if (met.some((e) => e.kind === "whale")) whaleless = 0;
		else whaleless++;
		expect(whaleless).toBeLessThan(6);
		const floor = dive.legs.find((leg) => leg.stage === "floor")!;
		for (const e of met) {
			const depth = (t: number) => -poseAt(dive, t).y;
			// Whales and dolphins swim in the open water, never along the floor or through the
			// sight; the small fish of the deep keep out of the sight while it is in the window.
			if (e.kind === "deepfish")
				expect(e.end < dive.round.from || e.start > dive.round.to).toBe(true);
			else expect(e.end < floor.start || e.start > floor.end).toBe(true);
			// In the middle of its time in the window at its own depths; at the ends a little
			// beyond, where the boat rises or sinks fast.
			const [shallowest, deepest] = roster[e.kind].depth;
			const middle = depth((e.start + e.end) / 2);
			// (The plan reads the depth at its half-second samples: a hair's difference.)
			expect(middle).toBeGreaterThanOrEqual(shallowest * 0.97);
			expect(middle).toBeLessThanOrEqual(deepest * 1.03);
			for (const end of [e.start, e.end]) {
				expect(depth(end)).toBeGreaterThan(shallowest / 1.5 - 0.1);
				expect(depth(end)).toBeLessThan(deepest * 1.5 * 1.03);
			}
			// A humpback in the open water; only a sperm whale (1) goes down into the deep.
			if (e.kind === "whale" && e.variant === 0)
				expect(Math.max(depth(e.start), middle, depth(e.end))).toBeLessThan(
					521,
				);
			if (e.kind === "deepfish") {
				expect(dive.sight.deep).toBe(true);
				expect(middle).toBeGreaterThan(MIDDLE_END);
			}
		}
	}
	expect(dolphins / list.length).toBeGreaterThan(0.07);
	expect(dolphins / list.length).toBeLessThan(0.4);
});

test("no more than half a minute lies between the great shoals, the animals and the sight, and most dives go right through a shoal", () => {
	const seen = new Set<string>();
	let through = 0;
	let count = 0;
	for (const seed of [2, 3, 7, 19, 44])
		for (const dive of dives(seed, 12)) {
			const kinds = dive.encounters.map((e) => e.kind);
			expect(new Set(kinds).size).toBe(kinds.length);
			for (const kind of kinds) seen.add(kind);
			const shoals = shoalsMet(dive);
			count++;
			if (shoals.some((shoal) => shoal.through)) through++;
			const inView = (t: number) =>
				(t >= dive.round.from - 12 && t < dive.round.to + 2) ||
				dive.encounters.some((e) => t >= e.start && t < e.end) ||
				shoals.some(({ level }) => t >= level - 9 && t < level + 3) ||
				// Coming up, the surface itself with the light on it.
				(stageAt(dive, t).stage === "ascent" && poseAt(dive, t).y > -14);
			let empty = 0;
			let longest = 0;
			for (let t = dive.start; t < Math.min(dive.breach, dive.end); t += 1) {
				empty = inView(t) ? 0 : empty + 1;
				longest = Math.max(longest, empty);
			}
			expect(longest).toBeLessThanOrEqual(30);
			// The sight is in the window for a quarter of a minute to a little over a minute.
			expect(dive.round.to - dive.round.from).toBeGreaterThan(15);
			expect(dive.round.to - dive.round.from).toBeLessThan(80);
		}
	expect(through / count).toBeGreaterThan(0.95);
	expect(seen).toEqual(new Set(encounterKinds));
});

test("every sight builds from its number: the same one again, a different one for another", () => {
	const list = dives(21, 24);
	const seen = new Set<string>();
	for (const dive of list) {
		const build = buildSight(dive.sight);
		const again = buildSight(dive.sight);
		expect(again.parts.length).toBe(build.parts.length);
		expect(again.parts[3]!.matrix).toEqual(build.parts[3]!.matrix);
		expect(build.parts.length).toBeGreaterThan(30);
		expect(build.parts.length).toBeLessThan(6000);
		expect(build.lamps.length).toBeLessThanOrEqual(4);
		expect(build.sources.length).toBeLessThanOrEqual(4);
		for (const part of build.parts) {
			expect(part.matrix.every(Number.isFinite)).toBe(true);
			expect(part.glow).toBeLessThanOrEqual(1);
			// Each part is a shade lighter or darker than its kind.
			expect(Math.max(...part.colour)).toBeLessThanOrEqual(1.05);
		}
		seen.add(dive.sight.kind);
		const { kind } = dive.sight;
		const glowing = build.parts.filter((p) => p.glow > 0).length;
		if (kind === "city") {
			expect(build.parts.some((p) => p.glass)).toBe(true);
			// A living city: lights everywhere and always some on the move.
			expect(build.movers.length).toBeGreaterThan(15);
			expect(glowing).toBeGreaterThan(100);
		}
		if (kind === "ancient") expect(glowing > 0).toBe(dive.sight.sleeping);
		if (kind === "volcano") {
			expect(build.sources.some((s) => s.kind === "smoke")).toBe(true);
			expect(build.sources.some((s) => s.kind === "bubbles")).toBe(true);
		}
		if (kind === "alien") {
			// Long sunk: some light still on, but only faint.
			expect(glowing).toBeGreaterThan(0);
			expect(Math.max(...build.parts.map((p) => p.glow))).toBeLessThanOrEqual(
				0.7,
			);
		}
		if (kind === "reef")
			expect(build.haunts.reduce((n, h) => n + h.count, 0)).toBeGreaterThan(
				200,
			);
		if (kind === "galleon")
			expect(build.parts.some((p) => p.shape === "hull")).toBe(true);
		if (kind === "warship")
			expect(build.parts.filter((p) => p.shape.startsWith("hull")).length).toBe(
				dive.sight.pose === 2 ? 2 : 1,
			);
	}
	expect(seen).toEqual(new Set(sightKinds));
	const [a, b] = list.filter((d) => d.sight.kind === "galleon");
	expect(buildSight(a!.sight).parts.length).not.toBe(
		buildSight(b!.sight).parts.length,
	);
}, 60_000);

/** What settles on a sight one creature at a time. */
const settlers = new Set([
	"barnacles",
	"mussels",
	"anemone",
	"coral-massive-1",
	"coral-massive-2",
	"coral-head",
	"coral-branch-3",
	"sponge-barrel",
	"bamboo-coral",
	"sponge-tube",
	"fan",
	"sponge-glass",
	"sea-lily",
	"tube-worms",
]);
const centred = ["ball", "disc", "saucer", "spindle", "ring", "knob"];
const matrixOf = (part: Part) => new Matrix4().fromArray(part.matrix);
const footOf = (part: Part) =>
	new Vector3().setFromMatrixPosition(matrixOf(part));

test("growth on ruins and wrecks rests on them: upright, with a part or the floor just under its foot", () => {
	const local = new Vector3();
	const up = new Vector3();
	const floating: string[] = [];
	let checked = 0;
	for (const seed of [21, 5, 33]) {
		for (const dive of dives(seed, 24)) {
			const { sight } = dive;
			if (!["galleon", "warship", "alien", "ancient"].includes(sight.kind))
				continue;
			const parts = buildSight(sight).parts;
			const solids = parts
				.filter((part) => !settlers.has(part.shape) && part.sway === 0)
				.map((part) => ({ part, inverse: matrixOf(part).invert() }));
			for (const part of parts.filter((p) => settlers.has(p.shape))) {
				up.set(0, 1, 0).transformDirection(matrixOf(part));
				expect(up.y).toBeGreaterThan(0.999);
				const foot = footOf(part);
				foot.y -= 0.15;
				const within = (solid: Part, inverse: Matrix4, point: Vector3) => {
					local.copy(point).applyMatrix4(inverse);
					const low = centred.includes(solid.shape) ? -0.5 : 0;
					return (
						Math.max(Math.abs(local.x), Math.abs(local.z)) < 0.5 &&
						local.y > low &&
						local.y < low + 1
					);
				};
				const ground =
					sight.ground.base + heightAt(sight.ground, foot.x, foot.z);
				// Just under its foot is the floor or a part. On the floor and on a flat-topped block
				// (seen here as a box), not far under either: it is not buried. Curved hulls fill
				// only part of their box, so for them the foot alone is looked at.
				const above = foot.clone().setY(foot.y + 0.6);
				const held =
					(foot.y < ground && foot.y > ground - 0.6) ||
					solids.some(
						({ part: solid, inverse }) =>
							within(solid, inverse, foot) &&
							(solid.shape !== "box" || !within(solid, inverse, above)),
					);
				checked++;
				if (!held)
					floating.push(
						`${sight.kind} v${sight.variant}p${sight.pose} ${part.shape} at ${foot.toArray().map(Math.round)}`,
					);
			}
		}
	}
	expect(checked).toBeGreaterThan(1000);
	expect(floating.slice(0, 6)).toEqual([]);
}, 60_000);

test("sunken things are grown over, never more creatures than the eye wants, and nothing lit or tended", () => {
	const seen = new Set<string>();
	for (const dive of dives(21, 24)) {
		const { sight } = dive;
		if (sight.kind === "reef") continue;
		seen.add(sight.kind);
		const { parts } = buildSight(sight);
		const creatures = parts.filter((p) => settlers.has(p.shape)).length;
		expect(creatures).toBeLessThanOrEqual(
			sight.floorDepth < 60 ? 320 : sight.floorDepth <= 200 ? 160 : 60,
		);
		const grown = parts.filter((p) => p.crust > 0);
		for (const part of grown) {
			expect(part.glass).toBe(false);
			expect(part.crust).toBeLessThanOrEqual(1);
		}
		for (const part of parts)
			if (part.glow > 0 && part.pattern !== Glow.carvings)
				expect(part.crust).toBe(0);
		if (sight.kind === "city") {
			// Only the stems under the halls.
			expect(creatures).toBe(0);
			expect(grown.every((p) => p.shape === "stick")).toBe(true);
			expect(grown.length).toBeGreaterThan(20);
		} else if (sight.kind === "volcano") {
			expect(parts.some((p) => p.shape === "chimney")).toBe(true);
			expect(parts.some((p) => p.shape === "tube-worms")).toBe(true);
			expect(grown.every((p) => p.skin === Skin.vent)).toBe(true);
		} else {
			expect(creatures).toBeGreaterThan(15);
			expect(grown.length).toBeGreaterThan(15);
		}
	}
	expect(seen.size).toBe(sightKinds.length - 1);
}, 60_000);

test("the stone of a ruin in shallow water is grown over, the carved stone too", () => {
	let ruins = 0;
	for (const dive of [3, 7, 11, 13].flatMap((seed) => dives(seed, 24))) {
		const { sight } = dive;
		if (sight.kind !== "ancient" || sight.floorDepth >= 60) continue;
		ruins++;
		// Paving, masonry and columns: what is neither alive, a lamp, a dark opening nor silt.
		const stonework = buildSight(sight).parts.filter(
			(p) =>
				["box", "fluted", "base", "capital"].includes(p.shape) &&
				(p.glow === 0 || p.pattern === Glow.carvings) &&
				Math.max(...p.colour) >= 0.12,
		);
		expect(stonework.length).toBeGreaterThan(200);
		const grown = stonework.filter((p) => p.crust > 0);
		expect(grown.length).toBeGreaterThanOrEqual(stonework.length * 0.9);
		// Thickest in the bright water, save on the carved faces.
		if (sight.floorDepth <= 45)
			for (const part of stonework)
				if (!part.glow) expect(part.crust).toBeGreaterThanOrEqual(0.85);
	}
	expect(ruins).toBeGreaterThan(1);
}, 60_000);

test("the reef is heads of rock grown over, within what can be drawn", async () => {
	const trisIn = (geometry: BufferGeometry) =>
		(geometry.index?.count ?? geometry.getAttribute("position").count) / 3;
	const tris: Record<string, number> = {};
	for (const [shape, geometry] of Object.entries({
		...finerGeometries(),
		...rockGeometries(),
	}))
		tris[shape] = trisIn(geometry);
	for (const shape of livingShapeNames) {
		const { near, far } = await creatureOf(shape);
		tris[shape] = trisIn(near);
		if (far) tris[`${shape} plain`] = trisIn(far);
	}
	/** Those of a part near by, where it has the most. */
	const trisOf = (part: Part) => {
		const m = part.matrix;
		const size = Math.max(
			...[0, 4, 8].map((k) => Math.hypot(m[k]!, m[k + 1]!, m[k + 2]!)),
		);
		const plain = isModelled(part.shape) && meshesOf(part, size, false)[0] % 2;
		return tris[plain ? `${part.shape} plain` : part.shape] ?? 12;
	};
	// Cards by the design's numbers.
	const cards: Partial<Record<TuftForm, number>> = {
		kelp: 240,
		turf: 12,
		ribbon: 16,
	};
	const colonies = /^(coral-|sponge-|anemone|fan)/;
	let reefs = 0;
	for (const dive of [7, 21, 5].flatMap((seed) => dives(seed, 24))) {
		if (dive.sight.kind !== "reef") continue;
		reefs++;
		const { parts, tufts } = buildSight(dive.sight);
		expect(parts.length).toBeLessThanOrEqual(1400);
		const triangles =
			parts.reduce((n, p) => n + trisOf(p), 0) +
			tufts.reduce((n, t) => n + cards[t.form]!, 0);
		expect(triangles).toBeLessThanOrEqual(300_000);
		const rocks = parts
			.filter((p) => p.shape === "mound" || p.shape === "stack")
			.map((part) => ({
				shape: part.shape as "mound" | "stack",
				matrix: matrixOf(part),
				inverse: matrixOf(part).invert(),
			}));
		const all = parts.filter((p) => colonies.test(p.shape));
		expect(all.length).toBeGreaterThan(220);
		const onRock = all.filter((part) => {
			const foot = footOf(part);
			return rocks.some(({ shape, matrix, inverse }) => {
				const at = foot.clone().applyMatrix4(inverse);
				if (Math.max(Math.abs(at.x), Math.abs(at.z)) >= 0.5) return false;
				const high = outcropHeight(shape, at.x, at.z);
				if (high <= 0) return false;
				const face = new Vector3(at.x, high, at.z).applyMatrix4(matrix).y;
				return foot.y < face + 0.1 && foot.y > face - 0.5;
			});
		});
		expect(onRock.length).toBeGreaterThanOrEqual(all.length * 0.8);
		// A forest at its end, with the boat's way left open through it.
		const kelp = tufts.filter((t) => t.form === "kelp");
		expect(kelp.length).toBeGreaterThan(80);
		const [ax, az] = dive.sight.axis;
		const [cx, cz] = dive.sight.centre;
		for (const { at } of kelp) {
			/** Metres toward the side the boat goes by; its way is `distance` out. */
			const out = ((at[2] - cz) * ax - (at[0] - cx) * az) * -dive.sight.side;
			expect(Math.abs(out - dive.sight.distance)).toBeGreaterThan(6);
		}
	}
	expect(reefs).toBeGreaterThan(3);
}, 60_000);

test("fish live at every sight, which and how many by how deep it lies", () => {
	const seen = new Set<string>();
	for (const dive of [21, 7, 5, 33].flatMap((seed) => dives(seed, 24))) {
		const { sight } = dive;
		const down = sight.floorDepth;
		const counts: Record<string, number> = {};
		for (const { fish, count } of buildSight(sight).haunts)
			counts[fish] = (counts[fish] ?? 0) + count;
		seen.add(sight.kind);
		if (sight.kind === "ancient" || sight.kind === "galleon") {
			const ruin = sight.kind === "ancient";
			expect(counts).toEqual(
				down <= 45
					? { sardine: ruin ? 160 : 140, reef: 60, bream: 40 }
					: down <= 200
						? { sardine: 120, bream: 50 }
						: down <= 700
							? { bream: 20, lantern: 60 }
							: { rattail: ruin ? 16 : 14, lantern: 60 },
			);
		} else
			expect(counts).toEqual(
				{
					reef: { reef: 310, bream: 64 },
					city: { sardine: 280 },
					warship: { rattail: 22, lantern: 80 },
					alien: { lantern: 70, rattail: 8 },
					abyss: { lantern: 50, rattail: 10 },
					volcano: { rattail: 30 },
				}[sight.kind],
			);
	}
	expect(seen).toEqual(new Set(sightKinds));
}, 60_000);

test("afloat it is the open ocean: land in sight on few surfacings, and then over part of the horizon only", () => {
	let seen = 0;
	const surfacings = 4000;
	for (let i = 0; i < surfacings; i++) {
		const land = landAfloat(random(mixSeed(31, i)));
		if (!land.reach) {
			expect(land.lighthouse).toBe(false);
			continue;
		}
		seen++;
		// At most about 46 degrees of the 360 round the boat.
		expect(land.reach).toBeGreaterThanOrEqual(0.15);
		expect(land.reach).toBeLessThanOrEqual(0.4);
	}
	expect(seen / surfacings).toBeGreaterThan(LAND_SHARE - 0.03);
	expect(seen / surfacings).toBeLessThan(LAND_SHARE + 0.03);
});

const emptyHerds = () =>
	Object.fromEntries(
		species.map((kind) => [
			kind,
			{ data: new Float32Array(LIFE_STRIDE * 64), count: 0 },
		]),
	) as Parameters<typeof encounter>[0];
/** Everyone an encounter shows at `time`. */
function shown(
	herds: ReturnType<typeof emptyHerds>,
	e: Dive["encounters"][number],
	dive: Dive,
	time: number,
) {
	const pose = poseAt(dive, time);
	for (const herd of Object.values(herds)) herd.count = 0;
	encounter(
		herds,
		e,
		{
			...pose,
			yaw: pose.heading + pose.look,
			depth: -pose.y,
			visibility: 30,
			time,
		},
		dive,
	);
	return pose;
}

test("at ten knots the boat overtakes everything it meets but the dolphins, and leaves it behind", () => {
	const herds = emptyHerds();
	const herdOf = (e: Dive["encounters"][number]) =>
		({
			jellies: "jelly",
			hammerheads: "hammerhead",
			whale: e.variant === 0 ? "humpback" : "sperm",
			deepfish: e.variant === 0 ? "angler" : "gulper",
		})[e.kind as string] ?? e.kind;
	const kinds = new Set<string>();
	for (const dive of [...dives(5, 12), ...dives(8, 12)])
		for (const e of dive.encounters) {
			if (e.kind === "dolphins") continue;
			const herd = herds[herdOf(e) as keyof typeof herds];
			const at = (time: number) => {
				const pose = shown(herds, e, dive, time);
				return { pose, x: herd.data[0]!, z: herd.data[2]! };
			};
			const a = at(e.start + 2);
			const b = at(e.end - 2);
			const bx = b.pose.x - a.pose.x;
			const bz = b.pose.z - a.pose.z;
			const way = Math.hypot(bx, bz);
			// Along the boat's way it goes at most half as far as the boat: never past it.
			const along = ((b.x - a.x) * bx + (b.z - a.z) * bz) / way;
			expect(herd.count).toBeGreaterThan(0);
			expect(way / (e.end - e.start - 4)).toBeGreaterThan(CRUISE * 0.5);
			expect(Math.abs(along)).toBeLessThan(way * 0.5);
			kinds.add(e.kind);
		}
	expect(kinds.size).toBeGreaterThanOrEqual(10);
});

test("no animal swims into a hill, and none is thrown up or down where the ground rises", () => {
	const herds = emptyHerds();
	const buried = new Set<string>();
	const thrown = new Set<string>();
	for (const seed of [5, 7, 8])
		for (const dive of dives(seed, 10))
			for (const e of dive.encounters) {
				const last = new Map<string, readonly [number, number]>();
				for (let t = e.start + 1; t < e.end; t += 0.25) {
					const eye = shown(herds, e, dive, t);
					for (const [kind, { data, count }] of Object.entries(herds))
						for (let i = 0; i < count; i++) {
							const [x, y, z] = data.subarray(
								i * LIFE_STRIDE,
								i * LIFE_STRIDE + 3,
							) as unknown as [number, number, number];
							const at = `${seed}/${dive.index} ${kind}`;
							// Farther off than this it is hardly seen.
							if (Math.hypot(x - eye.x, z - eye.z) > 45) {
								last.delete(`${kind}${i}`);
								continue;
							}
							if (y < floorAt(dive.floor, x, z) + 0.3) buried.add(at);
							const before = last.get(`${kind}${i}`);
							// (They go down and up with the boat where it sinks fast through the deep.)
							const moved =
								before &&
								Math.min(
									Math.abs(y - before[0]),
									Math.abs(y - eye.y - before[1]),
								);
							if (moved && moved > 1.1)
								thrown.add(`${at} ${moved.toFixed(1)} @${t.toFixed(1)}`);
							last.set(`${kind}${i}`, [y, y - eye.y]);
						}
				}
			}
	expect([...buried].slice(0, 12)).toEqual([]);
	expect([...thrown].slice(0, 12)).toEqual([]);
});

test("tiles along the way hold small things up to a sight's parts, and none where they stand", () => {
	for (const dive of dives(4, 3)) {
		const { sight } = dive;
		const site = siteOf(dive, buildSight(sight).parts);
		const ix = Math.floor(sight.centre[0] / TILE);
		const iz = Math.floor(sight.centre[1] / TILE);
		let items = 0;
		let taken = 0;
		for (let i = -2; i <= 2; i++)
			for (let k = -2; k <= 2; k++) {
				const tile = buildTile(site, ix + i, iz + k);
				const feet = [
					...tile.parts.map((p) => [p.matrix[12]!, p.matrix[14]!] as const),
					...tile.tufts.map((t) => [t.at[0], t.at[2]] as const),
				];
				items += feet.length;
				taken += feet.filter(([x, z]) => site.footprint.covers(x, z, 0)).length;
			}
		expect(items).toBeGreaterThan(30);
		expect(taken).toBe(0);
		expect(buildTile(site, ix + 2, iz + 1)).toEqual(
			buildTile(site, ix + 2, iz + 1),
		);
	}
});

test("going round its sight the boat never runs into any part of it, nor of what lies on the way", () => {
	const hits: string[] = [];
	const local = new Vector3();
	// The boat as seven points: its middle and 0.8 m out each way.
	const reach = [
		[0, 0, 0],
		[0.8, 0, 0],
		[-0.8, 0, 0],
		[0, 0.8, 0],
		[0, -0.8, 0],
		[0, 0, 0.8],
		[0, 0, -0.8],
	];
	const inside = (
		part: Part,
		inverse: Matrix4,
		x: number,
		y: number,
		z: number,
	) => {
		local.set(x, y, z).applyMatrix4(inverse);
		const centred = ["ball", "disc", "saucer", "spindle", "ring", "knob"];
		const low = centred.includes(part.shape) ? -0.5 : 0;
		return (
			Math.max(Math.abs(local.x), Math.abs(local.z)) < 0.5 &&
			local.y > low &&
			local.y < low + 1
		);
	};
	for (const dive of dives(13, 32)) {
		const solid = (parts: Part[]) =>
			parts
				.filter((part) => part.sway === 0)
				.map((part) => ({
					part,
					inverse: new Matrix4().fromArray(part.matrix).invert(),
				}));
		const built = buildSight(dive.sight).parts;
		const sight = solid(built);
		const site = siteOf(dive, built);
		const tiles = new Map<string, ReturnType<typeof solid>>();
		const floor = dive.legs.find((leg) => leg.stage === "floor")!;
		for (let t = floor.start; t < floor.end + 60; t += 0.5) {
			const pose = poseAt(dive, t);
			const ix = Math.floor(pose.x / TILE);
			const iz = Math.floor(pose.z / TILE);
			const key = `${ix},${iz}`;
			if (!tiles.has(key)) tiles.set(key, solid(buildTile(site, ix, iz).parts));
			for (const { part, inverse } of [...sight, ...tiles.get(key)!])
				for (const [dx, dy, dz] of reach)
					if (inside(part, inverse, pose.x + dx!, pose.y + dy!, pose.z + dz!)) {
						hits.push(
							`${dive.sight.kind} ${part.shape} at ${Math.round(t)} v${dive.sight.variant}p${dive.sight.pose}`,
						);
						break;
					}
		}
	}
	expect(hits.slice(0, 6)).toEqual([]);
}, 60_000);

test("the rounded corals of the reef are brown, ochre or olive, and no part is the plain rock of the distance", () => {
	const rounded = new Set(["coral-massive-1", "coral-massive-2", "coral-head"]);
	const seen = new Set<string>();
	const look = (parts: readonly Part[]) => {
		for (const { shape, colour } of parts) {
			expect(shape).not.toBe("lump");
			if (!rounded.has(shape)) continue;
			seen.add(shape);
			// Never pink, mint or violet.
			const [red, green, blue] = colour;
			expect(Math.min(red, green), shape).toBeGreaterThan(blue);
			expect(red / green, shape).toBeGreaterThan(0.95);
		}
	};
	for (const dive of dives(21, 24)) {
		look(buildSight(dive.sight).parts);
		const site = siteOf(dive, []);
		for (const { kind, centre } of site.gardens)
			if (kind === "coral")
				look(
					buildTile(
						site,
						Math.floor(centre[0] / TILE),
						Math.floor(centre[1] / TILE),
					).parts,
				);
	}
	expect(seen).toEqual(rounded);
}, 60_000);
