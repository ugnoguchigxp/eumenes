import { MASSIF } from "./erosion";
import { sitesNear, type Layout } from "./layout";

/** The higher of two slopes, meeting smoothly over `width` metres; at the foot of either, exactly the other. */
export function meet(a: number, b: number, width: number) {
	const k = Math.max(1e-3, Math.min(width, a, b));
	const t = Math.min(1, Math.max(0, 0.5 + (0.5 * (b - a)) / k));
	return a + (b - a) * t + k * t * (1 - t);
}

/**
 * The mountains' height at absolute metres `x`, `z`, from each stock mountain's grid of heights.
 * A mountain still being made is not there yet.
 */
export function rangeHeight(
	layout: Layout,
	heights: readonly (Float32Array | undefined)[],
	x: number,
	z: number,
) {
	let h = layout.none;
	for (const site of sitesNear(layout, x, z)) {
		const dx = x - site.x;
		const dz = z - site.z;
		const u = (site.flip * (dx * site.c - dz * site.s)) / MASSIF + 0.5;
		const v = (dx * site.s + dz * site.c) / MASSIF + 0.5;
		if (u <= 0 || v <= 0 || u >= 1 || v >= 1) continue;
		const grid = heights[site.which];
		if (!grid) continue;
		const n = Math.sqrt(grid.length);
		const a = Math.min(n - 1.001, Math.max(0, u * n - 0.5));
		const b = Math.min(n - 1.001, Math.max(0, v * n - 0.5));
		const p = a | 0;
		const q = b | 0;
		const f = a - p;
		const g = b - q;
		const k = q * n + p;
		const own =
			(grid[k]! * (1 - f) + grid[k + 1]! * f) * (1 - g) +
			(grid[k + n]! * (1 - f) + grid[k + n + 1]! * f) * g;
		h = meet(h, own * site.tall + site.foot, layout.meet);
	}
	return h;
}
