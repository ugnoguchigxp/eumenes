import type { Program } from "../../parts/backdrop-gl";
import { TILE } from "../../parts/noise";
import type { FlightPose } from "./course";
import type { FlightCountry } from "./environment";
import { ISLES_HIGH } from "./isles";
import { RING_FAR, rings } from "./shaders";
import { outOfSight } from "./view";

/** A ring's grid is cut into BLOCKS × BLOCKS squares, so the parts out of sight are not drawn. */
const BLOCKS = 8;

/**
 * One ring's grid: (2·half + 1)² points in whole steps from the centre; its triangles, then
 * the same ring's triangles over every other point, for the mirrored ground. Both run square by
 * square (row of squares by row), each square's triangles together: `fineCount` and
 * `coarseCount` are one square's.
 */
function grid(half: number) {
	const side = half * 2 + 1;
	const points = new Float32Array(side * side * 2);
	for (let j = 0; j < side; j++)
		for (let i = 0; i < side; i++)
			points.set([i - half, j - half], (j * side + i) * 2);
	const cells = half * 2;
	const block = cells / BLOCKS;
	const fineCount = block * block * 6;
	const coarseCount = (block / 2) * (block / 2) * 6;
	const indices = new Uint16Array((fineCount + coarseCount) * BLOCKS * BLOCKS);
	let k = 0;
	for (const step of [1, 2])
		for (let bj = 0; bj < BLOCKS; bj++)
			for (let bi = 0; bi < BLOCKS; bi++)
				for (let j = bj * block; j < (bj + 1) * block; j += step)
					for (let i = bi * block; i < (bi + 1) * block; i += step) {
						const a = j * side + i;
						const b = a + step;
						const c = a + side * step;
						const d = c + step;
						// Every cell split along the same diagonal, a to d, as the rings' shapes are matched.
						indices.set([a, c, d, a, d, b], k);
						k += 6;
					}
	return { points, indices, fineCount, coarseCount };
}

/**
 * The lowest and highest each land's ground and sea come, metres, with room to spare (sampled
 * from heightAt over many tiles, then widened by the unseen detail and a fifth).
 */
const groundSpan: Record<FlightCountry, readonly [number, number]> = {
	clouds: [-340, 3000],
	ocean: [-30, ISLES_HIGH],
	desert: [-50, 230],
	glacier: [0, 3600],
	volcano: [-260, 2200],
};

/** The rings of ground round the eye, each fixed to the world's grid. */
export function createRings(gl: WebGL2RenderingContext) {
	/** The rings' grids, one for each fineness the countries use. */
	const grids = new Map(
		[...new Set(Object.values(rings).map(({ half }) => half))].map((half) => {
			const { points, indices, fineCount, coarseCount } = grid(half);
			const vao = gl.createVertexArray();
			gl.bindVertexArray(vao);
			const vertexBuffer = gl.createBuffer();
			gl.bindBuffer(gl.ARRAY_BUFFER, vertexBuffer);
			gl.bufferData(gl.ARRAY_BUFFER, points, gl.STATIC_DRAW);
			gl.enableVertexAttribArray(0);
			gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
			const indexBuffer = gl.createBuffer();
			gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indexBuffer);
			gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices, gl.STATIC_DRAW);
			gl.bindVertexArray(null);
			return [
				half,
				{ vao, vertexBuffer, indexBuffer, fineCount, coarseCount },
			] as const;
		}),
	);
	return {
		/** Draws the land with the program in use. `mirrored`: the level of the water it is seen in, coarser. */
		draw(
			at: Program["at"],
			land: FlightCountry,
			pose: FlightPose,
			viewProj: Float32Array,
			mirrored?: number,
		) {
			const { reach, half } = rings[land];
			const { vao, fineCount, coarseCount } = grids.get(half)!;
			gl.bindVertexArray(vao);
			// Only the squares in sight: none behind the eye or off to the sides. Seen in the
			// water, the ground stands upside down about the water's level.
			const span = groundSpan[land];
			const [low, high] =
				mirrored === undefined
					? span
					: [2 * mirrored - span[1], 2 * mirrored - span[0]];
			const count = mirrored === undefined ? fineCount : coarseCount;
			const first = mirrored === undefined ? 0 : fineCount * BLOCKS * BLOCKS;
			let inner = [1, 1, -1, -1];
			for (let ring = 0; reach * 2 ** ring <= RING_FAR; ring++) {
				const spacing = (reach / half) * 2 ** ring;
				const snap = spacing * 2;
				// Counted in the world, not the tile, which holds no whole number of most steps: at
				// each tile's edge the whole land would else change its shape at once.
				const [cx, cz] = [pose.x, pose.z].map((at, k) => {
					const from = pose.tile[k as 0 | 1] * TILE;
					return Math.floor((from + at) / snap) * snap - from;
				}) as [number, number];
				gl.uniform3f(at.uRing!, cx, cz, spacing);
				gl.uniform4fv(at.uInner!, inner);
				const size = ((half * 2) / BLOCKS) * spacing;
				const margin = spacing * 2;
				for (let b = 0; b < BLOCKS * BLOCKS; b++) {
					const x0 = cx - half * spacing + (b % BLOCKS) * size - pose.x;
					const z0 =
						cz - half * spacing + Math.floor(b / BLOCKS) * size - pose.z;
					if (
						outOfSight(
							viewProj,
							x0 - margin,
							x0 + size + margin,
							low - pose.y,
							high - pose.y,
							z0 - margin,
							z0 + size + margin,
						)
					)
						continue;
					gl.drawElements(
						gl.TRIANGLES,
						count,
						gl.UNSIGNED_SHORT,
						(first + b * count) * 2,
					);
				}
				// The next ring leaves this one's square to it, all but a thin band along the edge,
				// where the two lie on the same shape (the last twentieth, ./shaders.ts): no pixel falls
				// between them, not even on a steep face seen along its slope.
				const edge = (half - (half - 2) * 0.05) * spacing;
				inner = [cx - edge, cz - edge, cx + edge, cz + edge];
			}
		},
		dispose() {
			for (const { vao, vertexBuffer, indexBuffer } of grids.values()) {
				gl.deleteBuffer(vertexBuffer);
				gl.deleteBuffer(indexBuffer);
				gl.deleteVertexArray(vao);
			}
		},
	};
}
export type Rings = ReturnType<typeof createRings>;
