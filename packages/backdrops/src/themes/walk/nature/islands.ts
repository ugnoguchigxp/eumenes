import { randomOf } from "../../../parts/megacity/writer";
import { noise2 } from "../../../parts/value-noise";
import { mix, smooth } from "../../../parts/vector";
import type { Land } from "./land";
import type { Tile } from "./tiles";

/** One island at most to every so many metres of coast. */
export const APART = 620;
/** Corners along each side of an island's grid. */
const CELLS = 72;
/** Metres past which an island is coming or gone. */
export const ISLANDS = { ahead: 4200, behind: 900 } as const;

export type Island = Pick<
	Tile,
	"position" | "normal" | "info" | "grown" | "range" | "index"
> & { x: number; z: number };

/**
 * The island off the `n`th stretch of the coast, if there is one: sheer all round, wooded on top, too far off
 * for single trees. Its places are counted from its middle.
 */
export function islandAt(land: Land, n: number): Island | undefined {
	const r = randomOf(land.seed, n, 77);
	const x = (n + 0.2 + 0.6 * r()) * APART;
	if (r() < 0.3 || x < 0) return;
	const there = [-500, 0, 500].map((off) => land.viewsAt(Math.max(0, x + off)));
	const { side, shore } = there[1]!;
	if (there.some((v) => v.sea < 0.97 || v.side !== side)) return;
	const wide = mix(90, 420, r() ** 1.6);
	const high = wide * mix(0.26, 0.42, r());
	const z = side * (shore + wide * 1.3 + mix(420, 1700, r()));
	const seed = Math.floor(r() * 900);
	/** How far out of the island a place is, in its own size: 0.76 at its cliffs. */
	const out = (a: number, b: number) =>
		Math.hypot(a * 0.85, b * 1.15) +
		0.5 * (noise2(a * 2.2 + seed, b * 2.2, 71) - 0.5) +
		0.2 * (noise2(a * 6 + seed, b * 6, 72) - 0.5);
	const height = (a: number, b: number) => {
		const o = out(a, b);
		return (
			-4 +
			(high + 4) *
				smooth(0.8, 0.72, o) *
				(0.24 + 0.76 * Math.max(0, 1 - o) ** 0.8) *
				(0.7 + 0.6 * noise2(a * 5, b * 5 + seed, 73))
		);
	};
	const corners = (CELLS + 1) ** 2;
	const position = new Float32Array(corners * 3);
	const normal = new Float32Array(corners * 3);
	const info = new Float32Array(corners * 4);
	const [spanA, spanB] = [2.6 / CELLS, 2 / CELLS];
	const at = (i: number, j: number) =>
		[(i - CELLS / 2) * spanA, (j - CELLS / 2) * spanB] as const;
	for (let j = 0; j <= CELLS; j++)
		for (let i = 0; i <= CELLS; i++) {
			const v = j * (CELLS + 1) + i;
			const [a, b] = at(i, j);
			position.set([a * wide, height(a, b), b * wide], v * 3);
			const dx =
				(height(a + spanA, b) - height(a - spanA, b)) / (2 * spanA * wide);
			const dz =
				(height(a, b + spanB) - height(a, b - spanB)) / (2 * spanB * wide);
			const l = Math.hypot(dx, 1, dz);
			normal.set([-dx / l, 1 / l, -dz / l], v * 3);
			info.set([99, smooth(0.74, 0.62, out(a, b)), 99, 0], v * 4);
		}
	const index = new Uint32Array(CELLS * CELLS * 6);
	for (let j = 0, o = 0; j < CELLS; j++)
		for (let i = 0; i < CELLS; i++, o += 6) {
			const v = j * (CELLS + 1) + i;
			index.set(
				[v, v + CELLS + 1, v + 1, v + 1, v + CELLS + 1, v + CELLS + 2],
				o,
			);
		}
	return {
		x,
		z,
		position,
		normal,
		info,
		grown: new Float32Array(corners * 4),
		// (Some of its trees are pines.)
		range: Float32Array.from({ length: corners * 4 }, (_, k) =>
			k % 4 === 3 ? 0.5 : 0,
		),
		index,
	};
}
