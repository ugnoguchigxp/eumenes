import { floorAt, type Floor } from "../ground";

/**
 * The floor under one tile, read once at the corners of a grid: enough for the many small things
 * that only need to know roughly how high and how steep it is where they are.
 */

/** Metres between the corners. */
const STEP = 2;

export function readTile(
	floor: Floor,
	west: number,
	north: number,
	size: number,
) {
	const CELLS = size / STEP;
	const side = CELLS + 1;
	const heights = new Float64Array(side * side);
	for (let j = 0; j < side; j++)
		for (let i = 0; i < side; i++)
			heights[j * side + i] = floorAt(floor, west + i * STEP, north + j * STEP);
	return {
		/** The height and slope at (x, z) within the tile. */
		at(x: number, z: number) {
			const u = Math.min(CELLS - 1e-6, Math.max(0, (x - west) / STEP));
			const v = Math.min(CELLS - 1e-6, Math.max(0, (z - north) / STEP));
			const [i, j] = [Math.floor(u), Math.floor(v)];
			const [fx, fz] = [u - i, v - j];
			const a = heights[j * side + i]!;
			const b = heights[j * side + i + 1]!;
			const c = heights[(j + 1) * side + i]!;
			const d = heights[(j + 1) * side + i + 1]!;
			const gx = ((b - a) * (1 - fz) + (d - c) * fz) / STEP;
			const gz = ((c - a) * (1 - fx) + (d - b) * fx) / STEP;
			return {
				y: (a * (1 - fx) + b * fx) * (1 - fz) + (c * (1 - fx) + d * fx) * fz,
				slope: Math.hypot(gx, gz),
				gx,
				gz,
			};
		},
		deepest: -Math.min(...heights),
		shallowest: -Math.max(...heights),
	};
}
