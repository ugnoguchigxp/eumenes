import { SAMPLE, type Dive } from "../dive-plan";
import type { Way } from "./kinds";

/**
 * The craft's way over the ground of one dive, its path's steps kept by the cell of the map they
 * cross, so that whoever plants a thing can ask cheaply how near the craft comes to it.
 */

/** Metres a side of a cell, and how far off the way is still looked for. */
const CELL = 16;
const REACH = 28;
/** Where the craft passes more than once, the lowest it comes within this far counts. */
const CLOSE = 8;

const keyOf = (ix: number, iz: number) => (ix + 32768) * 65536 + iz + 32768;

/** For each cell, where the steps of the path that come within reach of it begin. */
const tracks = new WeakMap<Dive, Map<number, number[]>>();

function trackOf(dive: Dive) {
	let track = tracks.get(dive);
	if (track) return track;
	track = new Map();
	const p = dive.path;
	for (let at = 0; at + SAMPLE < p.length; at += SAMPLE) {
		const [ax, az] = [p[at]!, p[at + 2]!];
		const [bx, bz] = [p[at + SAMPLE]!, p[at + SAMPLE + 2]!];
		const east = Math.floor((Math.max(ax, bx) + REACH) / CELL);
		const south = Math.floor((Math.max(az, bz) + REACH) / CELL);
		for (
			let ix = Math.floor((Math.min(ax, bx) - REACH) / CELL);
			ix <= east;
			ix++
		)
			for (
				let iz = Math.floor((Math.min(az, bz) - REACH) / CELL);
				iz <= south;
				iz++
			) {
				const key = keyOf(ix, iz);
				const cell = track.get(key);
				if (cell) cell.push(at);
				else track.set(key, [at]);
			}
	}
	tracks.set(dive, track);
	return track;
}

/** The step of the path nearest to (x, z) within reach: how far off, and the craft's height there. */
function nearest(dive: Dive, x: number, z: number) {
	const steps = trackOf(dive).get(
		keyOf(Math.floor(x / CELL), Math.floor(z / CELL)),
	);
	const p = dive.path;
	let off = REACH * REACH;
	let height = 0;
	let low = Number.POSITIVE_INFINITY;
	let step = -1;
	for (const at of steps ?? []) {
		const ax = p[at]!;
		const az = p[at + 2]!;
		const dx = p[at + SAMPLE]! - ax;
		const dz = p[at + SAMPLE + 2]! - az;
		const u = Math.min(
			1,
			Math.max(0, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)),
		);
		const ex = x - ax - dx * u;
		const ez = z - az - dz * u;
		const d = ex * ex + ez * ez;
		if (d > off && d > CLOSE * CLOSE) continue;
		const y = p[at + 1]! + (p[at + SAMPLE + 1]! - p[at + 1]!) * u;
		if (d <= CLOSE * CLOSE) low = Math.min(low, y);
		if (d < off) {
			off = d;
			height = y;
			step = at;
		}
	}
	if (step < 0) return { off: Number.POSITIVE_INFINITY, y: 0, step };
	off = Math.sqrt(off);
	return { off, y: off <= CLOSE ? low : height, step };
}

export function createWay(dive: Dive): Way {
	return { near: (x, z) => nearest(dive, x, z) };
}

/** Which way the craft goes where it passes nearest (x, z), as an angle in x and z; none far off. */
export function headingNear(dive: Dive, x: number, z: number) {
	const { step } = nearest(dive, x, z);
	if (step < 0) return undefined;
	const p = dive.path;
	return Math.atan2(
		p[step + SAMPLE + 2]! - p[step + 2]!,
		p[step + SAMPLE]! - p[step]!,
	);
}
