import type { Part, ShapeName } from "../parts";
import type { Footprint } from "./kinds";

/**
 * The ground a sight's own parts stand on or lie on, as squares of the map: what grows along the
 * way keeps off these, and comes right up to their sides.
 */

/** Metres a side of a square, and how near a part's outline must come to its middle to take it. */
const CELL = 2;
const TOUCH = 1;
/** A part wholly higher than this over the floor leaves the ground under it free. */
const OVERHEAD = 3;
/** The shapes centred on their origin; the others stand on it. */
const centred: ReadonlySet<ShapeName> = new Set<ShapeName>([
	"ball",
	"disc",
	"saucer",
	"spindle",
	"ring",
	"knob",
]);

const keyOf = (ix: number, iz: number) => (ix + 32768) * 65536 + iz + 32768;

type Corner = [x: number, z: number];

const cross = (o: Corner, a: Corner, b: Corner) =>
	(a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);

/** The outline round some points of the map, counterclockwise. */
function hull(points: Corner[]) {
	points.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
	const half = (list: readonly Corner[]) => {
		const out: Corner[] = [];
		for (const p of list) {
			while (out.length > 1 && cross(out.at(-2)!, out.at(-1)!, p) <= 0)
				out.pop();
			out.push(p);
		}
		out.pop();
		return out;
	};
	return [...half(points), ...half(points.toReversed())];
}

/** Whether (x, z) lies inside the outline or within `TOUCH` of it. */
function touches(outline: readonly Corner[], x: number, z: number) {
	let inside = outline.length > 2;
	let off = Number.POSITIVE_INFINITY;
	for (let i = 0; i < outline.length; i++) {
		const [ax, az] = outline[i]!;
		const [bx, bz] = outline[(i + 1) % outline.length]!;
		const [dx, dz] = [bx - ax, bz - az];
		if (dx * (z - az) - dz * (x - ax) < 0) inside = false;
		const u = Math.min(
			1,
			Math.max(0, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)),
		);
		off = Math.min(off, Math.hypot(x - ax - dx * u, z - az - dz * u));
	}
	return inside || off <= TOUCH;
}

export function footprintOf(
	parts: readonly Part[],
	floor: (x: number, z: number) => number,
): Footprint {
	const taken = new Set<number>();
	for (const { shape, matrix: m } of parts) {
		const low = centred.has(shape) ? -0.5 : 0;
		const corners: Corner[] = [];
		let foot = Number.POSITIVE_INFINITY;
		for (let k = 0; k < 8; k++) {
			const x = k & 1 ? 0.5 : -0.5;
			const y = k & 2 ? low + 1 : low;
			const z = k & 4 ? 0.5 : -0.5;
			corners.push([
				m[0]! * x + m[4]! * y + m[8]! * z + m[12]!,
				m[2]! * x + m[6]! * y + m[10]! * z + m[14]!,
			]);
			foot = Math.min(foot, m[1]! * x + m[5]! * y + m[9]! * z + m[13]!);
		}
		if (foot > floor(m[12]!, m[14]!) + OVERHEAD) continue;
		taken.add(keyOf(Math.floor(m[12]! / CELL), Math.floor(m[14]! / CELL)));
		const outline = hull(corners);
		const xs = outline.map(([x]) => x);
		const zs = outline.map(([, z]) => z);
		const east = Math.floor((Math.max(...xs) + TOUCH) / CELL);
		const south = Math.floor((Math.max(...zs) + TOUCH) / CELL);
		for (
			let ix = Math.floor((Math.min(...xs) - TOUCH) / CELL);
			ix <= east;
			ix++
		)
			for (
				let iz = Math.floor((Math.min(...zs) - TOUCH) / CELL);
				iz <= south;
				iz++
			)
				if (touches(outline, (ix + 0.5) * CELL, (iz + 0.5) * CELL))
					taken.add(keyOf(ix, iz));
	}
	return {
		covers(x, z, margin) {
			const east = Math.floor((x + margin) / CELL);
			const south = Math.floor((z + margin) / CELL);
			for (let ix = Math.floor((x - margin) / CELL); ix <= east; ix++)
				for (let iz = Math.floor((z - margin) / CELL); iz <= south; iz++) {
					if (!taken.has(keyOf(ix, iz))) continue;
					const dx = Math.max(ix * CELL - x, 0, x - (ix + 1) * CELL);
					const dz = Math.max(iz * CELL - z, 0, z - (iz + 1) * CELL);
					if (dx * dx + dz * dz <= margin * margin) return true;
				}
			return false;
		},
	};
}
