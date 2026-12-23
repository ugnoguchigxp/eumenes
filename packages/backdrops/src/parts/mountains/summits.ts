import { smooth } from "../vector";
import { cellHash, layered } from "./roughness";

/**
 * What volcanoes end in, let into a cone once the streams have cut it (./erosion.ts): heights in
 * metres, row by row, `n` cells a side, each `cell` metres.
 */
type Open = (h: Float32Array, n: number, cell: number, seed: number) => void;

/** Metres from a crater's middle to its rim, and how deep the bowl within it is. */
const RIM = 260;
const DEEP = 170;

/** The highest point. */
function highest(h: Float32Array, n: number) {
	let top = 0;
	for (let i = 0; i < h.length; i++) if (h[i]! > h[top]!) top = i;
	return { cx: top % n, cy: (top / n) | 0, peak: h[top]! };
}
/** How high a crater's rim stands at a cell, about `crest`: uneven. */
const rimAt = (x: number, y: number, n: number, crest: number, seed: number) =>
	crest + 90 * (layered((x / n) * 22, (y / n) * 22, seed + 17, 3) - 0.5);
/** The bowl within the rim, `r` metres from its middle; beyond the rim a slope up that cuts off what stands higher. */
const bowl = (edge: number, r: number) =>
	edge - DEEP * (1 - smooth(0.25, 0.95, r / RIM)) + Math.max(0, r - RIM);

/** The top blown off to an uneven rim, and a bowl within it. */
const crater: Open = (h, n, cell, seed) => {
	const { cx, cy, peak } = highest(h, n);
	for (let y = 0; y < n; y++)
		for (let x = 0; x < n; x++) {
			const r = Math.hypot(x - cx, y - cy) * cell;
			if (r > RIM * 2) continue;
			const i = y * n + x;
			h[i] = Math.min(h[i]!, bowl(rimAt(x, y, n, peak - 105, seed), r));
		}
};

/** A new cone within a wider hollow, its sides falling by `steep`, its crater on top. */
function within(
	h: Float32Array,
	n: number,
	cell: number,
	seed: number,
	{
		cx,
		cy,
		crest,
		steep,
	}: { cx: number; cy: number; crest: number; steep: number },
) {
	const reach = Math.ceil((RIM + crest / steep) / cell);
	for (let y = Math.max(1, cy - reach); y < Math.min(n - 1, cy + reach); y++)
		for (
			let x = Math.max(1, cx - reach);
			x < Math.min(n - 1, cx + reach);
			x++
		) {
			const r = Math.hypot(x - cx, y - cy) * cell;
			const i = y * n + x;
			const edge = rimAt(x, y, n, crest, seed);
			if (r < RIM) h[i] = bowl(edge, r);
			else {
				// Small gullies down its loose sides.
				const a = Math.atan2(y - cy, x - cx);
				const gully =
					14 *
					smooth(0, 200, r - RIM) *
					valueRidge(a * 5.5 + layered(x / 60, y / 60, seed + 23, 2) * 3);
				h[i] = Math.max(h[i]!, edge - (r - RIM) * steep - gully);
			}
		}
}
/** 0 to 1 and back, rounded above and sharp below. */
const valueRidge = (t: number) => 1 - Math.abs(Math.sin(t));

/**
 * One side slid away (as Mount St Helens' in 1980): a horseshoe of steep walls open down the
 * slope, hummocks on its floor, and a new crater grown in the middle of it.
 */
const breached: Open = (h, n, cell, seed) => {
	const { cx, cy, peak } = highest(h, n);
	const way = cellHash(3, 4, seed) * Math.PI * 2;
	const [c, s] = [Math.cos(way), Math.sin(way)];
	const floor = peak * 0.5;
	for (let y = 1; y < n - 1; y++)
		for (let x = 1; x < n - 1; x++) {
			const i = y * n + x;
			const [dx, dy] = [(x - cx) * cell, (y - cy) * cell];
			const down = dx * c + dy * s;
			const ragged = layered((x / n) * 26, (y / n) * 26, seed + 19, 4) - 0.5;
			const across = Math.abs(dy * c - dx * s) + 190 * ragged;
			const out =
				down < 0 ? Math.hypot(down, across) - 560 : across - 560 - 0.24 * down;
			const mounds =
				34 *
				layered((x / n) * 70, (y / n) * 70, seed + 29, 3) *
				smooth(400, 900, down);
			// The walls: a cliff, and scree under it.
			const wall = Math.max(0, out);
			const most =
				floor -
				0.42 * Math.max(0, down) +
				mounds +
				0.7 * Math.min(wall, 90) +
				2.1 * Math.max(0, wall - 90);
			// (Down the slope what slid has filled the scar again.)
			const own = h[i]!;
			if (most < own)
				h[i] = own + (most - own) * (1 - smooth(1000, 2500, down));
		}
	within(h, n, cell, seed, { cx, cy, crest: floor + 150, steep: 0.72 });
};

/** Fallen in over its emptied chamber: a wide ring of cliffs, a floor of old lava, and a new cone on it. */
const caldera: Open = (h, n, cell, seed) => {
	const { cx, cy, peak } = highest(h, n);
	const floor = peak * 0.42;
	// (The new cone stands a little to one side.)
	const way = cellHash(5, 6, seed) * Math.PI * 2;
	const aside = 130 / cell;
	for (let y = 1; y < n - 1; y++)
		for (let x = 1; x < n - 1; x++) {
			const i = y * n + x;
			const ragged = layered((x / n) * 17, (y / n) * 17, seed + 19, 4) - 0.5;
			const out = Math.hypot(x - cx, y - cy) * cell - 830 + 330 * ragged;
			if (out > 900) continue;
			const wall = Math.max(0, out);
			const flat = 16 * layered((x / n) * 60, (y / n) * 60, seed + 29, 3);
			h[i] = Math.min(
				h[i]!,
				floor + flat + 0.65 * Math.min(wall, 80) + 2.3 * Math.max(0, wall - 80),
			);
		}
	within(h, n, cell, seed, {
		cx: Math.round(cx + Math.cos(way) * aside),
		cy: Math.round(cy + Math.sin(way) * aside),
		crest: floor + 365,
		steep: 0.66,
	});
};

/** `taller`: how much higher the cone stood than what is left of it. */
export const summits = {
	crater: { open: crater, taller: 1 },
	breached: { open: breached, taller: 1.45 },
	caldera: { open: caldera, taller: 1.72 },
} satisfies Record<string, { open: Open; taller: number }>;
export type Summit = keyof typeof summits;

/**
 * All that wind and rain have left of a volcano long dead (as Ship Rock): the lava that set in its
 * throat, a cluster of towers over a low apron, and walls of it running out where it filled cracks.
 */
export function neck(n: number, cell: number, seed: number, peak: number) {
	const h = new Float32Array(n * n);
	const own = (k: number) => cellHash(k, 7, seed);
	const towers = Array.from({ length: 6 }, (_, k) => {
		const a = own(k) * Math.PI * 2;
		const off = k ? 90 + 190 * own(k + 10) : 0;
		return {
			x: Math.cos(a) * off,
			y: Math.sin(a) * off,
			wide: 105 + 70 * own(k + 20) - (k > 3 ? 40 : 0),
			tall: peak * (k ? 0.42 + 0.42 * own(k + 30) : 0.97),
		};
	});
	const walls = Array.from({ length: 3 }, (_, k) => {
		const a = ((k + 0.55 * own(k + 40)) / 3) * Math.PI * 2;
		return { c: Math.cos(a), s: Math.sin(a), long: 700 + 1100 * own(k + 50) };
	});
	for (let y = 1; y < n - 1; y++)
		for (let x = 1; x < n - 1; x++) {
			const px = (x + 0.5 - n / 2) * cell;
			const py = (y + 0.5 - n / 2) * cell;
			const r = Math.hypot(px, py);
			if (r > 2300) continue;
			const rough = layered((x / n) * 70, (y / n) * 70, seed + 3, 4) - 0.5;
			const broad = layered((x / n) * 12, (y / n) * 12, seed + 5, 3) - 0.5;
			const apron = Math.max(0, 1 - r / 2200 + 0.25 * broad);
			const foot = 1 - smooth(1900, 2300, r);
			let top =
				(peak * 0.34 * apron ** 2.2 + 18 * rough * smooth(0, 0.2, apron)) *
				foot;
			const ground = top;
			for (const { c, s, long } of walls) {
				const on = px * c + py * s;
				if (on < 0 || on > long) continue;
				// Broken here and there, and never quite straight.
				const beside = Math.abs(
					py * c - px * s + 260 * broad * smooth(0, 900, on) + 20 * rough,
				);
				const standing = smooth(-0.22, 0.12, rough + 0.5 * broad);
				const crest =
					peak * 0.24 * (1 - (on / long) ** 1.4) * (0.25 + standing);
				top = Math.max(
					top,
					ground + crest * (1 - smooth(0.4, 1.9, beside / 26)),
				);
			}
			for (const { x: tx, y: ty, wide, tall } of towers) {
				const from = Math.hypot(px - tx, py - ty) * (1 + 1.3 * rough);
				const up = 1 - smooth(0.55, 1.4, from / wide);
				top = Math.max(top, ground + up * (tall * (1 + 0.3 * rough) - ground));
			}
			h[y * n + x] = Math.max(0, top);
		}
	return h;
}
