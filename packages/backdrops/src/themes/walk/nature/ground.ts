import type { Mesh, Scene } from "three";
import type { GroundUnder } from "../../../parts/grass/three";
import type { Layout } from "../../../parts/mountains";
import type { Land } from "./land";
import { PATH_HALF } from "./lies";
import type { Looks } from "./looks";
import {
	buildTile,
	cornerOf,
	FAR_WOODS,
	rings,
	tileOver,
	WOODS_RING,
	type Tile,
} from "./tiles";
import { SEEN, woodsOf } from "./trees";

type Piece = {
	x: number;
	z: number;
	meshes: Mesh[];
	/** Of the ground; not of the trees on it, where they are planted apart from it. */
	tile?: Tile;
	ring: number;
};
/** The ring beyond the woods' own, on which only the trees that are seen from so far stand. */
const FAR = WOODS_RING + 1;
/** The squares of trees round the one that the walker is in, any place of which may see trees there. */
const squares = (ci: number, cj: number) => {
	const most = Math.ceil(SEEN.to / FAR_WOODS);
	const list: [number, number][] = [];
	for (let i = -1; i <= most; i++)
		for (let j = -most; j <= most; j++) {
			const off = [i, j].map((n) => Math.max(0, Math.abs(n) - 1) * FAR_WOODS);
			if (Math.hypot(...off) < SEEN.to) list.push([ci + i, cj + j]);
		}
	return list;
};

/** Reads the finest tile there is at a place, as the meadow wants to know it (../../../parts/grass). */
const meadowOn =
	(
		tileAt: (ring: number, i: number, j: number) => Tile | undefined,
	): GroundUnder =>
	(x, z, into) => {
		for (let r = 0; r <= WOODS_RING; r++) {
			const ring = rings[r]!;
			const [i, j] = tileOver(ring, x, z);
			const tile = tileAt(r, i, j);
			if (!tile) continue;
			const { cells, size } = ring;
			const [x0, z0] = cornerOf(ring, i, j);
			const fa = ((x - x0) / size) * cells;
			const fb = ((z - z0) / size) * cells;
			const a = Math.min(cells - 1, Math.floor(fa));
			const b = Math.min(cells - 1, Math.floor(fb));
			const [ta, tb] = [fa - a, fb - b];
			const v = b * (cells + 1) + a;
			const mean = (list: Float32Array, wide: number, off: number) =>
				(list[v * wide + off]! * (1 - ta) + list[(v + 1) * wide + off]! * ta) *
					(1 - tb) +
				(list[(v + cells + 1) * wide + off]! * (1 - ta) +
					list[(v + cells + 2) * wide + off]! * ta) *
					tb;
			into[0] = mean(tile.position, 3, 1);
			into[1] = mean(tile.info, 4, 0);
			into[2] = Math.min(1, mean(tile.info, 4, 1));
			into[3] =
				into[1] > PATH_HALF + 0.25 && mean(tile.grows, 1, 0) > 0.5 ? 1 : 0;
			return true;
		}
		return false;
	};

/** The ground round the walker, in rings of tiles (./tiles.ts), made as they go. */
export function createGround(
	scene: Scene,
	land: Land,
	ranges: Layout,
	{ meshesOf, cardsOf, cards, holes }: Looks,
) {
	const tiles = new Map<string, Piece>();
	const base: [number, number] = [0, 0];
	/** Counts every tile made or let go, so that what depends on them knows when to look again. */
	let changes = 0;
	let keptAt = "";
	let whole = false;
	const place = ({ meshes, x, z }: Piece) => {
		for (const mesh of meshes) mesh.position.set(x - base[0], 0, z - base[1]);
	};
	const keyOf = (r: number, i: number, j: number) => `${r}:${i}:${j}`;
	function drop(key: string) {
		for (const mesh of tiles.get(key)?.meshes ?? []) {
			scene.remove(mesh);
			mesh.geometry.dispose();
		}
		tiles.delete(key);
		changes++;
	}
	/** The key of a square of trees, and of the tile of the ground that it is on. */
	const squareKey = (i: number, j: number) => `trees:${i}:${j}`;
	function groundUnder(i: number, j: number) {
		const middle = FAR_WOODS / 2;
		const [x, z] = cornerOf({ size: FAR_WOODS }, i, j);
		return keyOf(FAR, ...tileOver(rings[FAR]!, x + middle, z + middle));
	}
	/** The rows and columns that a ring keeps round the walker at (x, z). */
	function around(r: number, x: number, z: number) {
		const ring = rings[r]!;
		const [ci, cj] = tileOver(ring, x, z);
		const list: [number, number][] = [];
		for (let i = ci - ring.behind; i <= ci + ring.reach; i++)
			for (let j = cj - ring.reach; j <= cj + ring.reach; j++)
				list.push([i, j]);
		return { ci, cj, list };
	}
	/** A ring's hole is the finer ring's square, a little shrunk, once that is complete. */
	function cut(x: number, z: number) {
		rings.forEach((_, r) => {
			const hole = holes[r]!.value;
			hole.set(0, 0, 0, 0);
			const finer = rings[r - 1];
			if (!finer) return;
			const { ci, cj, list } = around(r - 1, x, z);
			if (!list.every(([i, j]) => tiles.has(keyOf(r - 1, i, j)))) return;
			const { size, cells, behind, reach } = finer;
			const shrink = (size / cells) * 4;
			const [x0, z0] = cornerOf(finer, ci - behind, cj - reach);
			const [x1, z1] = cornerOf(finer, ci + reach + 1, cj + reach + 1);
			hole.set(
				x0 + shrink - base[0],
				z0 + shrink - base[1],
				x1 - shrink - base[0],
				z1 - shrink - base[1],
			);
		});
	}
	return {
		/**
		 * Keeps the tiles of every ring round the walker at (x, z) and makes the missing ones, the nearest and
		 * finest first, until `enough` says so. Returns whether none is missing.
		 */
		keep(x: number, z: number, enough: () => boolean) {
			const square = tileOver({ size: FAR_WOODS }, x, z);
			const at = `${rings.map((ring) => tileOver(ring, x, z)).join()};${square.join()};${base.join()}`;
			if (whole && at === keptAt) return true;
			keptAt = at;
			const wanted = new Set<string>();
			const missing: { far: number; make: () => void }[] = [];
			const put = (key: string, piece: Piece) => {
				place(piece);
				for (const mesh of piece.meshes) scene.add(mesh);
				tiles.set(key, piece);
				changes++;
			};
			rings.forEach((ring, r) => {
				for (const [i, j] of around(r, x, z).list) {
					const key = keyOf(r, i, j);
					wanted.add(key);
					if (tiles.has(key)) continue;
					const [x0, z0] = cornerOf(ring, i, j);
					const half = ring.size / 2;
					const far = r * 1e7 + Math.hypot(x0 + half - x, z0 + half - z);
					missing.push({
						far,
						make() {
							const tile = buildTile(land, ranges, ring, i, j);
							const meshes = meshesOf(tile, r);
							put(key, { x: x0, z: z0, meshes, tile, ring: r });
						},
					});
				}
			});
			for (const [i, j] of squares(...square)) {
				const key = squareKey(i, j);
				wanted.add(key);
				if (tiles.has(key)) continue;
				const [x0, z0] = cornerOf({ size: FAR_WOODS }, i, j);
				missing.push({
					// (After the ground they stand on, before the next ring's.)
					far: (FAR + 0.5) * 1e7 + Math.hypot(x0 - x, z0 - z),
					make() {
						const { under } = tiles.get(groundUnder(i, j))!.tile!;
						const trees = woodsOf(land, x0, z0, FAR_WOODS, true, under);
						const meshes = trees.length ? [cardsOf(trees, cards.holed)] : [];
						put(key, { x: x0, z: z0, meshes, ring: FAR });
					},
				});
			}
			for (const key of tiles.keys()) if (!wanted.has(key)) drop(key);
			missing.sort((a, b) => a.far - b.far);
			whole = true;
			for (const { make } of missing) {
				if (enough()) {
					whole = false;
					break;
				}
				make();
			}
			cut(x, z);
			return whole;
		},
		/** Moves everything to the scene's new origin. */
		rebase(x: number, z: number) {
			base[0] = x;
			base[1] = z;
			for (const piece of tiles.values()) place(piece);
		},
		meadow: meadowOn((r, i, j) => tiles.get(keyOf(r, i, j))?.tile),
		/** The tiles whose trees may be near enough to be drawn whole. */
		woods: () =>
			[...tiles.values()].flatMap(({ x, z, ring, tile }) =>
				ring === WOODS_RING && tile ? [{ x, z, trees: tile.trees }] : [],
			),
		get changes() {
			return changes;
		},
		get count() {
			return tiles.size;
		},
		dispose() {
			for (const key of tiles.keys()) drop(key);
		},
	};
}
