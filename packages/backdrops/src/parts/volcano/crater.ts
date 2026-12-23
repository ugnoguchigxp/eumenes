import { MASSIF } from "../mountains/erosion";

/** Metres from a crater's middle to about its rim (../mountains/erosion.ts digs them). */
const RIM = 250;
/** Within so many metres of its middle a place lies in the crater, not on the mountain's side. */
export const HOLLOW = 235;
/** Metres above the crater's floor that what fills it stands, lava or water: the lake is some 200 metres across. */
export const FILLED = 40;
/** Where a volcano's crater lies: metres from the middle of its square along the square's two sides, and how high its floor. */
export type Crater = { u: number; v: number; floor: number };

/**
 * Finds the crater in a volcano's heights: the place that lies deepest below the ring round it, all
 * the way round, or a deep gully would pass for one.
 */
export function craterOf(height: Float32Array): Crater {
	const n = Math.sqrt(height.length);
	const cell = MASSIF / n;
	const ring = Array.from({ length: 16 }, (_, k) => {
		const a = (k / 16) * Math.PI * 2;
		return (
			Math.round((Math.sin(a) * RIM) / cell) * n +
			Math.round((Math.cos(a) * RIM) / cell)
		);
	});
	const deep = (x: number, y: number) => {
		const at = y * n + x;
		let sum = 0;
		let least = Infinity;
		for (const off of ring) {
			sum += height[at + off]!;
			least = Math.min(least, height[at + off]!);
		}
		return 0.25 * (sum / ring.length) + 0.75 * least - height[at]!;
	};
	let best = { x: n >> 1, y: n >> 1, deep: -Infinity };
	const look = (x0: number, x1: number, y0: number, y1: number, by: number) => {
		for (let y = y0; y <= y1; y += by)
			for (let x = x0; x <= x1; x += by) {
				const own = deep(x, y);
				if (own > best.deep) best = { x, y, deep: own };
			}
	};
	// It lies near the middle. First every few cells, then each one round the best of those.
	const by = Math.max(1, Math.round(60 / cell));
	const [from, to] = [Math.floor(n * 0.3), Math.ceil(n * 0.7)];
	look(from, to, from, to, by);
	if (by > 1) {
		const { x, y } = best;
		look(x - by, x + by, y - by, y + by, 1);
	}
	return {
		u: (best.x + 0.5) * cell - MASSIF / 2,
		v: (best.y + 0.5) * cell - MASSIF / 2,
		floor: height[best.y * n + best.x]!,
	};
}
