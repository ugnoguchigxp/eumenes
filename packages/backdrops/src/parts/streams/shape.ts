import { noise2 } from "../value-noise";

/** One place on a brook's middle line, down its way: where, its water's level, and half its width, in metres. */
export type StreamPoint = { x: number; z: number; level: number; half: number };

export type Stream = {
	position: number[];
	/** Metres down it, how far aside (-1 to 1), how steeply it falls, and half its width. */
	flow: number[];
	/** How far the water is churned up there by a fall, 0 to 1. */
	foam: number[];
	index: number[];
};
export const stream = (): Stream => ({
	position: [],
	flow: [],
	foam: [],
	index: [],
});

const ACROSS = 12;
/** It falls, not runs, where it drops more than so much to a metre. */
const FALLS = 1;
/** Metres round the foot of a fall in which the water is churned up, for each metre of its height, and at most. */
const CHURNED = [0.7, 5] as const;

/** Lays a brook down `points`, its falls curtains that bulge a little. */
export function layStream(out: Stream, points: readonly StreamPoint[]) {
	const lengths = [0];
	const falls: { x: number; z: number; high: number }[] = [];
	points.forEach((p, i) => {
		if (!i) return;
		const q = points[i - 1]!;
		const flat = Math.hypot(p.x - q.x, p.z - q.z);
		lengths.push(lengths[i - 1]! + Math.hypot(flat, p.level - q.level));
		const drop = q.level - p.level;
		if (drop / (flat || 1e-6) > FALLS) {
			const last = falls.at(-1);
			if (last && Math.hypot(last.x - q.x, last.z - q.z) < 1)
				Object.assign(last, { x: p.x, z: p.z, high: last.high + drop });
			else falls.push({ x: p.x, z: p.z, high: drop });
		}
	});
	const first = out.position.length / 3;
	points.forEach((p, i) => {
		const a = points[Math.max(0, i - 1)]!;
		const b = points[Math.min(points.length - 1, i + 1)]!;
		const [dx, dz] = [b.x - a.x, b.z - a.z];
		const long = Math.hypot(dx, dz) || 1;
		const fall = (a.level - b.level) / long;
		const [ux, uz] = [dx / long, dz / long];
		for (let k = 0; k <= ACROSS; k++) {
			const w = (k / ACROSS) * 2 - 1;
			const bulge = fall > FALLS ? 0.35 * noise2(w * 3, lengths[i]! / 2, 3) : 0;
			const x = p.x + uz * w * p.half + ux * bulge;
			const z = p.z - ux * w * p.half + uz * bulge;
			out.position.push(x, p.level, z);
			out.flow.push(lengths[i]!, w, fall, p.half);
			let foam = 0;
			for (const f of falls) {
				const reach = Math.min(CHURNED[1], 1 + CHURNED[0] * f.high);
				foam = Math.max(foam, 1 - Math.hypot(x - f.x, z - f.z) / reach);
			}
			out.foam.push(foam);
			if (!i || k === ACROSS) continue;
			const v = first + i * (ACROSS + 1) + k;
			const u = v - ACROSS - 1;
			out.index.push(v, v + 1, u, v + 1, u + 1, u);
		}
	});
}
