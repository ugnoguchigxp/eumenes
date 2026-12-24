import { expect, test } from "bun:test";
import { beginningOf } from "../src/themes/walk/beginning";
import { createLand } from "../src/themes/walk/nature/land";
import { walkRanges } from "../src/themes/walk/nature/ranges";
import { createRoute, type Visit } from "../src/themes/walk/nature/route";
import { putUp } from "../src/themes/walk/nature/sets";
import {
	buildTile,
	cornerOf,
	rings,
	tileOver,
	WOODS_RING,
} from "../src/themes/walk/nature/tiles";
import { TREE_STRIDE } from "../src/themes/walk/nature/trees";

/** Metres to either side of the way's middle that are to be free. */
const KEEPS = 0.45;

test("nothing stands on the way nor hangs into it, wherever one sets out", () => {
	const wrong: string[] = [];
	const met = new Set<string>();
	/** The scene one sets out in, for some walks, and the first of each kind of scene and thing. */
	const places: [ReturnType<typeof createLand>, Visit][] = [];
	for (let seed = 1; seed <= 8; seed++) {
		const land = createLand(createRoute(seed));
		const begun = land.route.visitAt(beginningOf(seed));
		places.push([land, begun]);
		for (const visit of land.route.between(0, 9000)) {
			const kind = visit.unique ?? `${visit.scene} ${visit.dress}`;
			if (met.has(kind)) continue;
			met.add(kind);
			places.push([land, visit]);
		}
	}
	expect(met.size).toBeGreaterThan(55);
	for (const [land, visit] of places) {
		const { stage, steps } = putUp(land, visit);
		while (!steps.next().done);
		const name = `${land.seed} ${visit.scene} ${visit.dress} ${visit.unique ?? ""}`;
		for (const { x, z, r, what } of stage.solid) {
			const near = land.route.near(x, z, 12);
			if (near && near.away - r < KEEPS) wrong.push(`${name}: ${what}`);
		}
		for (const { position } of [
			stage.crags.green,
			stage.crags.dry,
			stage.works,
		])
			for (let i = 0; i < position.length; i += 3) {
				const near = land.route.near(position[i]!, position[i + 2]!, 1.2);
				if (!near || near.away > KEEPS) continue;
				const up = position[i + 1]! - near.y;
				if (up > 0.25 && up < 2.1) wrong.push(`${name}: at ${near.s}, ${up}`);
			}
	}
	expect([...new Set(wrong)]).toEqual([]);
}, 120_000);

test("no rock of a gorge comes up through the bridge over it", () => {
	const wrong: string[] = [];
	const bridges = { stone: 0, hanging: 0 };
	for (let seed = 1; seed <= 24; seed++) {
		const land = createLand(createRoute(seed));
		for (const visit of land.route.between(0, 4000)) {
			const { decks } = land.plan(visit);
			const stone = visit.scene === "pass" && decks.length > 0;
			if (!stone && visit.unique !== "hangingBridge") continue;
			const kind = stone ? "stone" : "hanging";
			if (++bridges[kind] > 10) continue;
			const { stage, steps } = putUp(land, visit);
			while (!steps.next().done);
			const { position } = stage.crags.green;
			const [from, to] = decks[0]!;
			for (let i = 0; i < position.length; i += 3) {
				const near = land.route.near(position[i]!, position[i + 2]!, 2);
				if (!near || near.s < from || near.s > to) continue;
				const up = position[i + 1]! - near.y;
				if (near.away < (stone ? 1.8 : 0.8) && up > 0.05 && up < 2.2)
					wrong.push(`${seed} ${kind} at ${near.s}, ${up}`);
			}
		}
	}
	expect(Math.min(bridges.stone, bridges.hanging)).toBeGreaterThan(4);
	expect(wrong).toEqual([]);
}, 60_000);

test("no tree stands in a pond or a brook", () => {
	const wrong: string[] = [];
	const looked = { pond: 0, stream: 0 };
	for (let seed = 1; Math.min(looked.pond, looked.stream) < 3; seed++) {
		const land = createLand(createRoute(seed));
		const ranges = walkRanges(land);
		for (const visit of land.route.between(0, 3000)) {
			const { scene, unique } = visit;
			if ((scene !== "pond" && scene !== "stream") || looked[scene] > 2)
				continue;
			looked[scene]++;
			const { pond, mid } = land.plan(visit);
			const wet = (x: number, z: number) =>
				pond
					? pond.inside(x, z) > 0.2 && land.height(x, z) < pond.level
					: land.soil(x, z).bank < 0;
			const { stage, steps } = putUp(land, visit);
			while (!steps.next().done);
			const trees = stage.trees.map(({ x, z }) => [x, z] as const);
			const ring = rings[WOODS_RING]!;
			const tiles = new Map<string, readonly [number, number]>();
			for (const dx of [-45, 0, 45])
				for (const dz of [-40, 0, 40]) {
					const tile = tileOver(ring, mid.x + dx, mid.z + dz);
					tiles.set(tile.join(), tile);
				}
			for (const [i, j] of tiles.values()) {
				const { trees: woods } = buildTile(land, ranges, ring, i, j);
				const [x0, z0] = cornerOf(ring, i, j);
				for (let k = 0; k < woods.length; k += TREE_STRIDE)
					trees.push([x0 + woods[k + 1]!, z0 + woods[k + 3]!]);
			}
			for (const [x, z] of trees)
				if (wet(x, z)) wrong.push(`${seed} ${scene} ${unique}: ${x}, ${z}`);
		}
	}
	expect(wrong).toEqual([]);
}, 60_000);

test("the water of a fall comes down before its rock", () => {
	const wrong: string[] = [];
	const looked = new Map<string, number>();
	for (let seed = 1; seed < 9; seed++) {
		const land = createLand(createRoute(seed));
		for (const visit of land.route.between(0, 4000)) {
			const kind = visit.unique ?? visit.dress;
			const seen = looked.get(kind) ?? 0;
			if (visit.scene !== "waterfall" || kind === "fallToWalkBehind") continue;
			if (seen > 1) continue;
			looked.set(kind, seen + 1);
			const { stage, steps } = putUp(land, visit);
			while (!steps.next().done);
			const { stream, within } = stage.plan;
			const back = kind === "greatFall" ? 21 : 15;
			const falling = stream!.flatMap((p) => {
				const { along, down } = within(p.x, p.z);
				return Math.abs(down + back) < 0.4 ? [{ ...p, along, down }] : [];
			});
			const { position } = stage.crags.green;
			let near = 0;
			for (let i = 0; i < position.length; i += 3) {
				const [x, y, z] = [position[i]!, position[i + 1]!, position[i + 2]!];
				const { along, down } = within(x, z);
				if (down < -back - 1 || down > -back + 3) continue;
				const water = falling.find(({ level }) => level < y);
				// (Its top step only: what lies lower is behind the spray.)
				if (!water || y < falling.at(-1)!.level + 1) continue;
				// (Rocks may stand at its edges.)
				if (Math.abs(along - water.along) > water.half * 0.75) continue;
				near++;
				if (down > water.down + 0.12)
					wrong.push(`${seed} ${kind}: ${down - water.down} at ${along}, ${y}`);
			}
			expect(near).toBeGreaterThan(50);
		}
	}
	expect(looked.size).toBeGreaterThan(3);
	expect(wrong).toEqual([]);
}, 60_000);
