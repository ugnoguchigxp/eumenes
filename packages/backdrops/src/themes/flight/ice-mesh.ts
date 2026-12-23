import { TILE, noise } from "../../parts/noise";
import { footing, heightAt } from "./ground";
import { ice, iceDepth, iceTop } from "./ice";

/**
 * The glaciers' own mesh. The rings of ground are far too coarse to hold a cliff, so the ice is cut
 * out along its very edge instead: its top from a coarse grid whose triangles end where the ice
 * does, and an upright wall down into the water along that edge. The rock hides what of it lies
 * inside the mountains.
 */
export const PATCH = TILE / 2;
/** Ice this far under the rock is not cut out at all, metres. */
const BURIED = 60;
/** How far below the water the walls reach, and how far down a patch's border is closed, metres. */
const FOOT = -8;
const SKIRT = 40;

/**
 * One patch of ice, `cells` grid cells along a side, its corner at patch (ix, iz) counted over the
 * whole world: triangles of four numbers a corner, x and z from the patch's corner, the height
 * above the water, and how deep in the ice it lies.
 */
export function icePatch(ix: number, iz: number, cells: number) {
	const tx = Math.floor(ix / 2);
	const tz = Math.floor(iz / 2);
	const x0 = (ix - tx * 2) * PATCH;
	const z0 = (iz - tz * 2) * PATCH;
	const step = PATCH / cells;
	const side = cells + 1;
	const read = (x: number, z: number) => (m: number) =>
		noise(x0 + x, z0 + z, tx, tz, m);
	const deep = new Float32Array(side * side);
	let some = false;
	for (let j = 0; j < side; j++)
		for (let i = 0; i < side; i++) {
			const d = iceDepth(read(i * step, j * step));
			deep[j * side + i] = d;
			some ||= d > 0;
		}
	const out: number[] = [];
	if (!some) return new Float32Array(0);
	type Corner = readonly [x: number, z: number, y: number, into: number];
	/** Whether the mountains stand well above the ice at a grid point. */
	const buried = new Uint8Array(side * side);
	for (let j = 0; j < side; j++)
		for (let i = 0; i < side; i++) {
			const d = deep[j * side + i]!;
			if (d <= 0) continue;
			const land = heightAt("glacier", x0 + i * step, z0 + j * step, tx, tz);
			if (land - footing.glacier.water > iceTop(d, () => 0) + BURIED)
				buried[j * side + i] = 1;
		}
	const corners = new Map<number, Corner>();
	const corner = (i: number, j: number) => {
		const k = j * side + i;
		let c = corners.get(k);
		if (!c) {
			const x = i * step;
			const z = j * step;
			c = [x, z, iceTop(deep[k]!, read(x, z)), deep[k]!];
			corners.set(k, c);
		}
		return c;
	};
	const wall = (a: Corner, b: Corner, drop: (y: number) => number) =>
		out.push(
			...a,
			...b,
			b[0],
			b[1],
			drop(b[2]),
			b[3],
			...a,
			b[0],
			b[1],
			drop(b[2]),
			b[3],
			a[0],
			a[1],
			drop(a[2]),
			a[3],
		);
	/** Where the ice ends between a grid point in it and one outside. */
	const end = (i0: number, j0: number, i1: number, j1: number): Corner => {
		const d0 = deep[j0 * side + i0]!;
		const d1 = deep[j1 * side + i1]!;
		const t = d0 / (d0 - d1);
		const x = (i0 + (i1 - i0) * t) * step;
		const z = (j0 + (j1 - j0) * t) * step;
		// As high as the tower it is broken from, so the front stands in blocks and not in shards.
		return [x, z, iceTop(0, read(i0 * step, j0 * step)), 0];
	};
	const triangle = (points: readonly (readonly [number, number])[]) => {
		// (A corner outside the ice does not count: the front near it may stand free.)
		if (points.every(([i, j]) => buried[j * side + i])) return;
		const kept: Corner[] = [];
		const ends: Corner[] = [];
		for (let n = 0; n < 3; n++) {
			const [i0, j0] = points[n]!;
			const [i1, j1] = points[(n + 1) % 3]!;
			const in0 = deep[j0 * side + i0]! > 0;
			const in1 = deep[j1 * side + i1]! > 0;
			if (in0) kept.push(corner(i0, j0));
			if (in0 !== in1) {
				const e = in0 ? end(i0, j0, i1, j1) : end(i1, j1, i0, j0);
				kept.push(e);
				ends.push(e);
			}
		}
		for (let n = 2; n < kept.length; n++)
			out.push(...kept[0]!, ...kept[n - 1]!, ...kept[n]!);
		if (ends.length === 2) wall(ends[0]!, ends[1]!, () => FOOT);
	};
	for (let j = 0; j < cells; j++)
		for (let i = 0; i < cells; i++) {
			triangle([
				[i, j],
				[i, j + 1],
				[i + 1, j + 1],
			]);
			triangle([
				[i, j],
				[i + 1, j + 1],
				[i + 1, j],
			]);
		}
	// The next patch may be cut finer or coarser: its border is closed downwards, so no gap shows.
	const border = (i0: number, j0: number, i1: number, j1: number) => {
		if (
			deep[j0 * side + i0]! > 0 &&
			deep[j1 * side + i1]! > 0 &&
			!(buried[j0 * side + i0] && buried[j1 * side + i1])
		)
			wall(corner(i0, j0), corner(i1, j1), (y) => y - SKIRT);
	};
	for (let n = 0; n < cells; n++) {
		border(n, 0, n + 1, 0);
		border(n, cells, n + 1, cells);
		border(0, n, 0, n + 1);
		border(cells, n, cells, n + 1);
	}
	return new Float32Array(out);
}

/** The patches' grids by how far off they lie: cells along a side up to this many metres. */
const levels = [
	{ to: 5000, cells: 24 },
	{ to: 11000, cells: 10 },
	{ to: Number.POSITIVE_INFINITY, cells: 5 },
] as const;
/** How many patches may be cut anew in one picture for being nearer or farther than before. */
const RECUT = 2;
/** The highest the ice stands above the water, for leaving out what is not in sight. */
export const ICE_HIGH = ice.cliff + ice.rise + 60;

type Patch = {
	vao: WebGLVertexArrayObject;
	buffer: WebGLBuffer;
	count: number;
	cells: number;
};

/** The patches of ice round the eye on the graphics card, cut as they come into reach. */
export function createIceMesh(gl: WebGL2RenderingContext, reach: number) {
	const patches = new Map<string, Patch>();
	const drop = ({ vao, buffer }: Patch) => {
		gl.deleteVertexArray(vao);
		gl.deleteBuffer(buffer);
	};
	const cut = (ix: number, iz: number, cells: number): Patch => {
		const points = icePatch(ix, iz, cells);
		const vao = gl.createVertexArray();
		const buffer = gl.createBuffer();
		gl.bindVertexArray(vao);
		gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
		gl.bufferData(gl.ARRAY_BUFFER, points, gl.STATIC_DRAW);
		gl.enableVertexAttribArray(0);
		gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 0, 0);
		gl.bindVertexArray(null);
		return { vao, buffer, count: points.length / 4, cells };
	};
	let near: { x: number; z: number; patch: Patch }[] = [];
	return {
		/** Cuts what has come into reach of the eye, `x`, `z` metres into the tile, and drops the rest. */
		follow(x: number, z: number, tile: readonly [number, number]) {
			const ex = Math.floor(x / PATCH) + tile[0] * 2;
			const ez = Math.floor(z / PATCH) + tile[1] * 2;
			const n = Math.ceil(reach / PATCH);
			const kept = new Set<string>();
			let recut = 0;
			near = [];
			for (let iz = ez - n; iz <= ez + n; iz++)
				for (let ix = ex - n; ix <= ex + n; ix++) {
					const px = (ix - tile[0] * 2) * PATCH;
					const pz = (iz - tile[1] * 2) * PATCH;
					const away = Math.hypot(
						Math.max(px - x, 0, x - px - PATCH),
						Math.max(pz - z, 0, z - pz - PATCH),
					);
					if (away > reach) continue;
					const key = `${ix},${iz}`;
					kept.add(key);
					const { cells } = levels.find(({ to }) => away <= to)!;
					let patch = patches.get(key);
					if (!patch || (patch.cells !== cells && recut < RECUT)) {
						if (patch) {
							recut++;
							drop(patch);
						}
						patch = cut(ix, iz, cells);
						patches.set(key, patch);
					}
					if (patch.count) near.push({ x: px, z: pz, patch });
				}
			for (const [key, patch] of patches)
				if (!kept.has(key)) {
					drop(patch);
					patches.delete(key);
				}
		},
		/** Draws the patches in sight; `place` tells the program where a patch's corner lies. */
		draw(
			inSight: (x: number, z: number) => boolean,
			place: (x: number, z: number) => void,
		) {
			for (const { x, z, patch } of near) {
				if (!inSight(x, z)) continue;
				place(x, z);
				gl.bindVertexArray(patch.vao);
				gl.drawArrays(gl.TRIANGLES, 0, patch.count);
			}
		},
		dispose() {
			for (const patch of patches.values()) drop(patch);
			patches.clear();
			near = [];
		},
	};
}
