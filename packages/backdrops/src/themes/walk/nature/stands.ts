import {
	BufferGeometry,
	Float32BufferAttribute,
	Mesh,
	type Object3D,
	type Scene,
} from "three";
import type { Crag } from "../../../parts/crags/shape";
import { layPath, type PathPoint } from "../../../parts/paths/lay";
import { footpathSection } from "../../../parts/paths/section";
import type { Rock } from "../../../parts/rocks/surface";
import { plantNames, type PlantName } from "../../../parts/undergrowth/kinds";
import { PLANT, type PlantGroup } from "../../../parts/undergrowth/three";
import { smooth } from "../../../parts/vector";
import type { Land } from "./land";
import { APART, islandAt, ISLANDS } from "./islands";
import type { Plan } from "./lies";
import { earthPath, oldRoad, type Looks } from "./looks";
import type { Visit } from "./route";
import { putUp } from "./sets";
import { bare } from "./soil";
import type { Stage } from "./stage";
import { TREE_STRIDE } from "./trees";

/** Metres before a scene that it is put up, and after it that it is taken down again. */
const AHEAD = 430;
const BEHIND = 70;

type Stand = {
	x: number;
	z: number;
	/** Drawn and moved with the scene's origin. */
	things: Object3D[];
	/** Of these, what throws shadows, and how far round the middle of each. */
	casters: Mesh[];
	plants: [PlantName, PlantGroup][];
	clear: (() => void)[];
	/** The trees by the way (./trees.ts), counted from `x` and `z`. */
	trees: number[];
	visit: Visit;
	stage?: Stage;
	whole: boolean;
	steps: Generator<void>;
};

/** Counts places in a list, `stride` numbers each, from (x, z). */
function from(list: number[], stride: number, x: number, z: number) {
	for (let i = 0; i < list.length; i += stride) {
		list[i]! -= x;
		list[i + 2]! -= z;
	}
	return list;
}

/** The still water of a pond, over the ground round its middle. */
function pondOver(land: Land, { pond, mid }: Plan, x0: number, z0: number) {
	const { level, reach, inside } = pond!;
	const cells = Math.ceil(reach * 2);
	const position: number[] = [];
	const depth: number[] = [];
	const index: number[] = [];
	const corner = new Map<number, number>();
	const use = (a: number, b: number) => {
		const key = b * (cells + 1) + a;
		let v = corner.get(key);
		if (v === undefined) {
			corner.set(key, (v = depth.length));
			const [x, z] = [mid.x - reach + a, mid.z - reach + b];
			position.push(x - x0, level, z - z0);
			depth.push(level - land.height(x, z));
		}
		return v;
	};
	for (let a = 0; a < cells; a++)
		for (let b = 0; b < cells; b++) {
			if (inside(mid.x - reach + a + 0.5, mid.z - reach + b + 0.5) < -2.5)
				continue;
			const [p, q, r, t] = [
				use(a, b),
				use(a + 1, b),
				use(a, b + 1),
				use(a + 1, b + 1),
			];
			index.push(p, r, q, q, r, t);
		}
	return {
		position: new Float32Array(position),
		depth: new Float32Array(depth),
		index: new Uint32Array(index),
	};
}

/** Clouds in the valleys round the scene, `level` metres high: finer towards its middle. */
function* cloudsRound(land: Land, level: number, x: number, z: number) {
	const [around, out] = [72, 34];
	const position: number[] = [];
	const over: number[] = [];
	const index: number[] = [];
	for (let k = 0; k <= out; k++) {
		const r = 30 + 5200 * (k / out) ** 2.6;
		for (let a = 0; a <= around; a++) {
			const t = (a / around) * Math.PI * 2;
			const [px, pz] = [Math.cos(t) * r, Math.sin(t) * r];
			position.push(px, level, pz);
			over.push(level - land.height(Math.max(0, x + px), z + pz));
			if (!k || !a) continue;
			const v = over.length - 1;
			index.push(
				v - around - 2,
				v - around - 1,
				v - 1,
				v - around - 1,
				v,
				v - 1,
			);
		}
		if (k % 8 === 7) yield;
	}
	const geometry = new BufferGeometry();
	geometry.setAttribute("position", new Float32BufferAttribute(position, 3));
	geometry.setAttribute("aOver", new Float32BufferAttribute(over, 1));
	geometry.setIndex(index);
	return geometry;
}

/** The hill over a tunnel, where the ground itself (./tiles.ts) has the way in it. */
function lidOver(land: Land, { lid }: Plan, x0: number, z0: number) {
	const { from, to, half } = lid!;
	const [long, wide] = [Math.ceil((to - from) / 0.6), 16];
	const count = (long + 1) * (wide + 1);
	const position = new Float32Array(count * 3);
	const normal = new Float32Array(count * 3);
	const info = new Float32Array(count * 4);
	const index: number[] = [];
	const soil = bare();
	const height = (x: number, z: number) => land.soil(x, z, soil, true).h;
	for (let i = 0; i <= long; i++) {
		const p = land.route.at(from + ((to - from) * i) / long);
		for (let j = 0; j <= wide; j++) {
			const u = (half + 0.5) * ((2 * j) / wide - 1);
			const x = p.x - Math.sin(p.heading) * u;
			const z = p.z + Math.cos(p.heading) * u;
			const v = i * (wide + 1) + j;
			const dx = height(x + 0.5, z) - height(x - 0.5, z);
			const dz = height(x, z + 0.5) - height(x, z - 0.5);
			const l = Math.hypot(dx, 1, dz);
			normal.set([-dx / l, 1 / l, -dz / l], v * 3);
			position.set([x - x0, height(x, z), z - z0], v * 3);
			info.set([99, soil.woods, 99, 0], v * 4);
			if (!i || !j) continue;
			const [a, b] = [v - wide - 2, v - wide - 1];
			index.push(a, v - 1, b, b, v - 1, v);
		}
	}
	return {
		position,
		normal,
		info,
		grown: new Float32Array(count * 4),
		range: new Float32Array(count * 4),
		index: new Uint32Array(index),
	};
}

/** The way through a scene, but where it goes over boards or a bridge. */
function pathOf(
	land: Land,
	plan: Plan,
	{ build }: Looks["kinds"]["paths"]["earth"],
	x: number,
	z: number,
) {
	const { visit, decks } = plan;
	const paved = visit.scene === "pass";
	const shape = paved ? oldRoad : earthPath;
	const section = footpathSection(shape);
	const soil = bare();
	const pieces: [number, number][] = [];
	let at = visit.from;
	for (const [a, b] of paved ? [] : decks) {
		pieces.push([at, a]);
		at = b;
	}
	pieces.push([at, visit.to]);
	/** What lies on it there, from the ground on both sides of it. */
	const strewn = (s: number): readonly [number, number, number, number] => {
		const p = land.route.at(s);
		const sum = [0, 0, 0];
		for (const u of [-1.5, 1.5]) {
			land.soil(
				p.x - Math.sin(p.heading) * u,
				p.z + Math.cos(p.heading) * u,
				soil,
			);
			sum[0]! += smooth(0.3, 0.6, soil.woods) / 2;
			sum[1]! += soil.sand / 2;
			sum[2]! += (1 - smooth(1, 6, soil.bank)) / 2;
		}
		return [sum[0]!, sum[1]!, sum[2]!, 0];
	};
	return pieces
		.filter(([a, b]) => b - a > 0.3)
		.map(([a, b]) => {
			const parts = Math.max(1, Math.ceil((b - a) / 0.5));
			const points = Array.from({ length: parts + 1 }, (_, i): PathPoint =>
				land.route.at(a + ((b - a) * i) / parts),
			);
			const fold = points[0]!.s - (points[0]!.s % 10920);
			const known = new Map<
				number,
				readonly [number, number, number, number]
			>();
			return build(
				layPath(points, () => section, [x, z]),
				(along) => {
					const s = Math.round((along + fold) / 2) * 2;
					let own = known.get(s);
					if (!own) known.set(s, (own = strewn(s)));
					return own;
				},
			);
		});
}

/** Everything that stands in the scenes near by, and the islands: put up ahead of the walker, bit by bit. */
export function createStands(scene: Scene, land: Land, looks: Looks) {
	const stands = new Map<number, Stand>();
	const islands = new Map<number, { x: number; z: number; meshes: Mesh[] }>();
	const { kinds } = looks;
	const base: [number, number] = [0, 0];
	let changes = 0;
	const place = (things: readonly Object3D[], x: number, z: number) => {
		for (const thing of things) thing.position.set(x - base[0], 0, z - base[1]);
	};

	/** Puts up a scene; done bit by bit. */
	function* raise(stand: Stand): Generator<void> {
		const { visit, x, z, clear, casters, things } = stand;
		const show = (thing: Object3D) => {
			place([thing], x, z);
			things.push(thing);
			scene.add(thing);
		};
		const keep = (mesh: Mesh) => {
			show(mesh);
			clear.push(() => {
				scene.remove(mesh);
				mesh.geometry.dispose();
			});
			return mesh;
		};
		const { stage, steps } = putUp(land, visit);
		const { plan } = stage;
		const paths = kinds.paths[visit.scene === "pass" ? "road" : "earth"];
		for (const mesh of pathOf(land, plan, paths, x, z)) {
			show(mesh);
			clear.push(() => paths.clear(mesh));
		}
		yield;
		yield* steps;
		for (const key of ["green", "dry"] as const) {
			const crag: Crag = stage.crags[key];
			if (crag.index.length) {
				from(crag.position, 3, x, z);
				yield;
				casters.push(keep(kinds.crags[key].build(crag)));
				yield;
			}
			const rocks = stage.rocks[key];
			if (!rocks.length) continue;
			const group = kinds.rocks[key].place(
				rocks.map((rock): Rock => ({
					...rock,
					at: [rock.at[0] - x, rock.at[1], rock.at[2] - z],
				})),
			);
			for (const mesh of group.children as Mesh[]) {
				mesh.geometry.computeBoundingSphere();
				casters.push(mesh);
			}
			show(group);
			clear.push(() => kinds.rocks[key].clear(group));
			yield;
		}
		const { works, stream, puffs } = stage;
		if (works.index.length) {
			from(works.position, 3, x, z);
			yield;
			casters.push(keep(kinds.works.build(works)));
			yield;
		}
		if (stream.index.length) {
			from(stream.position, 3, x, z);
			keep(kinds.streams.build(stream));
			yield;
		}
		if (plan.pond) {
			const pond = keep(
				looks.waterOf(
					pondOver(land, plan, x, z),
					looks.water.materials.river,
					0,
				),
			);
			pond.renderOrder = 18;
			yield;
		}
		if (plan.lid) keep(looks.groundOf(lidOver(land, plan, x, z), looks.lid));
		if (puffs.length)
			keep(
				kinds.mist.build(
					puffs.map((puff) => ({
						...puff,
						at: [puff.at[0] - x, puff.at[1], puff.at[2] - z],
					})),
				),
			);
		if (stage.clouds !== undefined) {
			const mesh = keep(
				new Mesh(yield* cloudsRound(land, stage.clouds, x, z), looks.clouds),
			);
			mesh.frustumCulled = false;
			mesh.renderOrder = 22;
		}
		for (const name of plantNames) {
			const list = stage.plants[name];
			if (!list.length) continue;
			const group = kinds.undergrowth.place(name, from(list, PLANT, x, z));
			for (const { mesh } of group.patches) {
				mesh.visible = false;
				show(mesh);
			}
			stand.plants.push([name, group]);
			clear.push(() => kinds.undergrowth.clear(group));
			yield;
		}
		for (const {
			model,
			x: tx,
			y,
			z: tz,
			tall,
			turn,
			seed,
			shade,
		} of stage.trees)
			stand.trees.push(model, tx - x, y, tz - z, tall, turn, seed, shade);
		if (stand.trees.length) keep(looks.cardsOf(stand.trees, looks.cards.free));
		// (What was only needed to build it goes.)
		stand.stage = {
			...stage,
			crags: undefined!,
			works: undefined!,
			plants: undefined!,
		};
		if (stage.sight) land.sights.set(visit.index, stage.sight);
	}
	function drop(index: number) {
		for (const each of stands.get(index)?.clear ?? []) each();
		stands.delete(index);
		land.sights.delete(index);
		changes++;
	}
	function keepIslands(x: number, enough: () => boolean) {
		const [first, last] = [
			Math.floor((x - ISLANDS.behind) / APART),
			Math.floor((x + ISLANDS.ahead) / APART),
		];
		for (const [n, { meshes }] of islands) {
			if (n >= first && n <= last) continue;
			for (const mesh of meshes) {
				scene.remove(mesh);
				mesh.geometry.dispose();
			}
			islands.delete(n);
		}
		for (let n = first; n <= last; n++) {
			if (islands.has(n)) continue;
			if (enough()) return;
			const island = islandAt(land, n);
			const meshes = island ? [looks.groundOf(island, looks.islands)] : [];
			const own = { x: island?.x ?? 0, z: island?.z ?? 0, meshes };
			place(meshes, own.x, own.z);
			for (const mesh of meshes) scene.add(mesh);
			islands.set(n, own);
		}
	}
	return {
		/**
		 * Keeps the scenes round `walked` metres along, and the islands seen from `x`; makes what lacks, the
		 * nearest first, until `enough` says so. Returns whether nothing lacks.
		 */
		keep(walked: number, x: number, enough: () => boolean) {
			const visits = land.route.between(
				Math.max(0, walked - BEHIND),
				walked + AHEAD,
			);
			for (const index of stands.keys())
				if (!visits.some((v) => v.index === index)) drop(index);
			// (The one that one is in first, then those ahead.)
			for (const visit of visits.toSorted(
				(a, b) => Number(b.to > walked) - Number(a.to > walked),
			)) {
				let stand = stands.get(visit.index);
				if (stand?.whole) continue;
				if (enough()) return false;
				if (!stand) {
					const { mid } = land.plan(visit);
					const own = { x: Math.round(mid.x), z: Math.round(mid.z), visit };
					stand = {
						...own,
						things: [],
						casters: [],
						plants: [],
						clear: [],
						trees: [],
						whole: false,
						steps: undefined!,
					};
					stand.steps = raise(stand);
					stands.set(visit.index, stand);
				}
				while (!stand.whole && !enough())
					if (stand.steps.next().done) {
						stand.whole = true;
						changes++;
					}
			}
			keepIslands(x, enough);
			return !enough();
		},
		rebase(x: number, z: number) {
			base[0] = x;
			base[1] = z;
			for (const stand of stands.values())
				place(stand.things, stand.x, stand.z);
			for (const { meshes, x, z } of islands.values()) place(meshes, x, z);
		},
		/** Before each picture: which plants show from the eye, from the scene's origin. */
		show(x: number, z: number) {
			for (const { plants } of stands.values())
				for (const [name, group] of plants)
					kinds.undergrowth.show(group, name, x, z);
		},
		/** What throws shadows within `radius` metres of (x, z), from the scene's origin. */
		casters(x: number, z: number, radius: number) {
			const out: Mesh[] = [];
			for (const stand of stands.values())
				for (const mesh of stand.casters) {
					// (A group's rocks lie where the group does.)
					const at =
						mesh.parent === scene ? mesh.position : mesh.parent!.position;
					const { center, radius: own } = mesh.geometry.boundingSphere!;
					if (
						Math.hypot(at.x + center.x - x, at.z + center.z - z) <
						own + radius
					)
						out.push(mesh);
				}
			return out;
		},
		/** The trees of the scenes near by, and where each list is counted from. */
		woods: () =>
			[...stands.values()]
				.filter((s) => s.trees.length >= TREE_STRIDE)
				.map(({ x, z, trees }) => ({ x, z, trees })),
		/** How far the clouds below have come up at `walked` metres along, 0 to 1. */
		clouded(walked: number) {
			let most = 0;
			for (const { stage, visit } of stands.values())
				if (stage?.clouds !== undefined)
					most = Math.max(
						most,
						smooth(-34, 6, Math.min(walked - visit.from, visit.to - walked)),
					);
			return most;
		},
		get changes() {
			return changes;
		},
		get count() {
			return stands.size;
		},
		dispose() {
			for (const index of stands.keys()) drop(index);
			for (const { meshes } of islands.values())
				for (const mesh of meshes) {
					scene.remove(mesh);
					mesh.geometry.dispose();
				}
			islands.clear();
		},
	};
}
