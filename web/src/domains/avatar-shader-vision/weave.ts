/**
 * A net of even squares over a surface that runs with its shape: round a sleeve and along it, down a
 * lock of hair. First every corner of the surface gets a direction, then a place in a grid of squares
 * that lies along it, each brought into line with its neighbours', from the coarse to the fine
 * (Jakob, Tarini, Panozzo and Sorkine-Hornung 2015, "Instant Field-Aligned Meshes"). There the squares
 * are made into a mesh; here each triangle is told where on the grid it lies, and the lines are drawn on
 * the surface as it is.
 */

import {
	collector,
	edges,
	middling,
	mirrorOf,
	straddles,
	weld,
	withoutCords,
} from "./pieces";

export type Cloth = {
	/** In metres, as it was modelled. */
	places: Float32Array;
	/** Three corners to a triangle. */
	index: Uint32Array;
	/** The side of a square, in metres. */
	size: number;
};
export type Woven = {
	/** Which corner of the surface each of these is: where two pieces of the grid meet, one is several. */
	from: Uint32Array;
	/** Where on the grid it lies, three numbers each: there is a line wherever one of them is whole. */
	on: Float32Array;
	index: Uint32Array;
};

/** How often a level is brought into line; and one so fine that the coarser ones have settled it. */
const rounds = 6;
const fewer = 2;

type Level = {
	count: number;
	place: Float64Array;
	normal: Float64Array;
	area: Float64Array;
	/** Where in `beside` the neighbours of each begin. */
	start: Uint32Array;
	beside: Uint32Array;
	/** Which of them lie on the plane a figure is mirrored at: there the grid stands square to it. */
	middle: Uint8Array;
	/** Which of the next, coarser level each has become part of. */
	part?: Uint32Array;
};

function unit(of: Float64Array, i: number) {
	const long = Math.hypot(of[i]!, of[i + 1]!, of[i + 2]!);
	if (long < 1e-20) return false;
	of[i]! /= long;
	of[i + 1]! /= long;
	of[i + 2]! /= long;
	return true;
}

/** Neighbours in rows, from pairs that may come more than once. */
function rowsOf(count: number, pairs: Float64Array) {
	pairs.sort();
	const start = new Uint32Array(count + 1);
	const beside = new Uint32Array(pairs.length);
	let filled = 0;
	for (let i = 0; i < pairs.length; i++) {
		if (i && pairs[i] === pairs[i - 1]) continue;
		const from = Math.floor(pairs[i]! / count);
		beside[filled++] = pairs[i]! - from * count;
		start[from + 1]!++;
	}
	for (let i = 0; i < count; i++) start[i + 1]! += start[i]!;
	return { start, beside: beside.slice(0, filled) };
}

/** Two and two are made one, those that face the same way first; undefined if there are none left to join. */
function coarser(fine: Level): Level | undefined {
	const { count, place, normal, area, start, beside } = fine;
	const pairs: number[] = [];
	const worth: number[] = [];
	for (let i = 0; i < count; i++)
		for (let k = start[i]!; k < start[i + 1]!; k++) {
			const j = beside[k]!;
			if (j <= i) continue;
			const alike =
				normal[3 * i]! * normal[3 * j]! +
				normal[3 * i + 1]! * normal[3 * j + 1]! +
				normal[3 * i + 2]! * normal[3 * j + 2]!;
			const [a, b] = [area[i]!, area[j]!];
			worth.push(alike * (a > b ? a / b : b / a));
			pairs.push(i, j);
		}
	const order = Uint32Array.from(worth, (_, i) => i).sort(
		(a, b) => worth[b]! - worth[a]!,
	);
	const none = 0xffffffff;
	const part = new Uint32Array(count).fill(none);
	let made = 0;
	for (const e of order) {
		const [i, j] = [pairs[2 * e]!, pairs[2 * e + 1]!];
		if (part[i] === none && part[j] === none) part[i] = part[j] = made++;
	}
	if (!made) return;
	for (let i = 0; i < count; i++) if (part[i] === none) part[i] = made++;
	const next: Level = {
		count: made,
		place: new Float64Array(3 * made),
		normal: new Float64Array(3 * made),
		area: new Float64Array(made),
		middle: new Uint8Array(made),
		start: new Uint32Array(0),
		beside: new Uint32Array(0),
	};
	for (let i = 0; i < count; i++) {
		const to = part[i]!;
		next.area[to]! += area[i]!;
		next.middle[to]! |= fine.middle[i]!;
		for (let k = 0; k < 3; k++) {
			next.place[3 * to + k]! += place[3 * i + k]! * area[i]!;
			next.normal[3 * to + k]! += normal[3 * i + k]! * area[i]!;
		}
	}
	for (let i = 0; i < made; i++) {
		for (let k = 0; k < 3; k++) next.place[3 * i + k]! /= next.area[i]!;
		if (!unit(next.normal, 3 * i)) next.normal[3 * i] = 1;
	}
	const links: number[] = [];
	for (let i = 0; i < count; i++)
		for (let k = start[i]!; k < start[i + 1]!; k++) {
			const [a, b] = [part[i]!, part[beside[k]!]!];
			if (a !== b) links.push(a * made + b);
		}
	Object.assign(next, rowsOf(made, Float64Array.from(links)));
	fine.part = part;
	return next;
}

/** Two directions and what lies across them, as they agree best: how many quarter turns each is turned by. */
const turned = [0, 0];
function agree(q: Float64Array, n: Float64Array, i: number, j: number) {
	const [ax, ay, az] = [q[i]!, q[i + 1]!, q[i + 2]!];
	const [bx, by, bz] = [q[j]!, q[j + 1]!, q[j + 2]!];
	const [nx, ny, nz] = [n[i]!, n[i + 1]!, n[i + 2]!];
	const [mx, my, mz] = [n[j]!, n[j + 1]!, n[j + 2]!];
	const cx = ny * az - nz * ay;
	const cy = nz * ax - nx * az;
	const cz = nx * ay - ny * ax;
	const dx = my * bz - mz * by;
	const dy = mz * bx - mx * bz;
	const dz = mx * by - my * bx;
	const aa = ax * bx + ay * by + az * bz;
	const ad = ax * dx + ay * dy + az * dz;
	const ca = cx * bx + cy * by + cz * bz;
	const cd = cx * dx + cy * dy + cz * dz;
	let best = Math.abs(aa);
	turned[0] = 0;
	turned[1] = aa < 0 ? 2 : 0;
	if (Math.abs(ad) > best) {
		best = Math.abs(ad);
		turned[1] = ad < 0 ? 3 : 1;
	}
	if (Math.abs(ca) > best) {
		best = Math.abs(ca);
		turned[0] = 1;
		turned[1] = ca < 0 ? 2 : 0;
	}
	if (Math.abs(cd) > best) {
		turned[0] = 1;
		turned[1] = cd < 0 ? 3 : 1;
	}
}
/** `q` at `i` after so many quarter turns, and what lies across it, into `out` at `at`. */
function frame(
	q: Float64Array,
	n: Float64Array,
	i: number,
	turns: number,
	out: Float64Array,
	at: number,
) {
	const [x, y, z] = [q[i]!, q[i + 1]!, q[i + 2]!];
	const [nx, ny, nz] = [n[i]!, n[i + 1]!, n[i + 2]!];
	const cx = ny * z - nz * y;
	const cy = nz * x - nx * z;
	const cz = nx * y - ny * x;
	const c = turns === 0 ? 1 : turns === 2 ? -1 : 0;
	const s = turns === 1 ? 1 : turns === 3 ? -1 : 0;
	out[at] = c * x + s * cx;
	out[at + 1] = c * y + s * cy;
	out[at + 2] = c * z + s * cz;
	out[at + 3] = c * cx - s * x;
	out[at + 4] = c * cy - s * y;
	out[at + 5] = c * cz - s * z;
}

const frames = new Float64Array(12);
const spotted = new Float64Array(3);
const whole = [0, 0, 0, 0];
const spots = new Float64Array(24);
/**
 * Of two grids, `spotted` at `i` and `o` at `j`, the two points nearest to each other, of those about
 * halfway between the corners: where in `spots` they begin. How many squares away they are is in `whole`.
 */
function meet(
	v: Float64Array,
	n: Float64Array,
	i: number,
	o: Float64Array,
	j: number,
	size: number,
) {
	// The point on both tangent planes that is nearest to both.
	const [ax, ay, az] = [v[i]!, v[i + 1]!, v[i + 2]!];
	const [bx, by, bz] = [v[j]!, v[j + 1]!, v[j + 2]!];
	const [nx, ny, nz] = [n[i]!, n[i + 1]!, n[i + 2]!];
	const [mx, my, mz] = [n[j]!, n[j + 1]!, n[j + 2]!];
	const pa = nx * ax + ny * ay + nz * az;
	const ab = nx * bx + ny * by + nz * bz;
	const bb = mx * bx + my * by + mz * bz;
	const ba = mx * ax + my * ay + mz * az;
	const nm = nx * mx + ny * my + nz * mz;
	const down = 1 / (1 - nm * nm + 1e-4);
	const la = 2 * (pa - ab - nm * (ba - bb)) * down;
	const lb = 2 * (ba - bb - nm * (pa - ab)) * down;
	const px = 0.5 * (ax + bx) - 0.25 * (nx * la + mx * lb);
	const py = 0.5 * (ay + by) - 0.25 * (ny * la + my * lb);
	const pz = 0.5 * (az + bz) - 0.25 * (nz * la + mz * lb);
	for (let g = 0; g < 2; g++) {
		const [from, at, f] = g ? [o, j, 6] : [spotted, 0, 0];
		const [ox, oy, oz] = [from[at]!, from[at + 1]!, from[at + 2]!];
		const [dx, dy, dz] = [px - ox, py - oy, pz - oz];
		const a = Math.floor(
			(frames[f]! * dx + frames[f + 1]! * dy + frames[f + 2]! * dz) / size,
		);
		const b = Math.floor(
			(frames[f + 3]! * dx + frames[f + 4]! * dy + frames[f + 5]! * dz) / size,
		);
		whole[2 * g] = a;
		whole[2 * g + 1] = b;
		for (let k = 0; k < 4; k++) {
			const [u, w] = [(a + (k & 1)) * size, (b + (k >> 1)) * size];
			spots[12 * g + 3 * k] = ox + frames[f]! * u + frames[f + 3]! * w;
			spots[12 * g + 3 * k + 1] = oy + frames[f + 1]! * u + frames[f + 4]! * w;
			spots[12 * g + 3 * k + 2] = oz + frames[f + 2]! * u + frames[f + 5]! * w;
		}
	}
	let [best, one, other] = [Infinity, 0, 0];
	for (let a = 0; a < 4; a++)
		for (let b = 0; b < 4; b++) {
			const x = spots[3 * a]! - spots[12 + 3 * b]!;
			const y = spots[3 * a + 1]! - spots[13 + 3 * b]!;
			const z = spots[3 * a + 2]! - spots[14 + 3 * b]!;
			const far = x * x + y * y + z * z;
			if (far < best) [best, one, other] = [far, a, b];
		}
	whole[0]! += one & 1;
	whole[1]! += one >> 1;
	whole[2]! += other & 1;
	whole[3]! += other >> 1;
	return one * 3 + (12 + other * 3) * 32;
}

/** Whether its corners lie far closer together than the lines will. */
function settled({ count, area }: Level, size: number) {
	let all = 0;
	for (const own of area) all += own;
	return all / count < (size / 5) ** 2;
}
function directions(levels: readonly Level[], size: number) {
	let q = new Float64Array(0);
	for (let l = levels.length - 1; l >= 0; l--) {
		const { count, normal, start, beside, part, middle } = levels[l]!;
		const own = new Float64Array(3 * count);
		for (let i = 0; i < count; i++) {
			// Across the coarsest ones anything will do; along the longest axis it is the same every time.
			const [x, y, z] = part
				? [q[3 * part[i]!]!, q[3 * part[i]! + 1]!, q[3 * part[i]! + 2]!]
				: [0.02, 1, 0.01];
			flatten(own, normal, 3 * i, x, y, z);
		}
		q = own;
		for (
			let round = 0;
			round < (settled(levels[l]!, size) ? fewer : rounds);
			round++
		)
			for (let i = 0; i < count; i++) {
				const at = 3 * i;
				if (middle[i]) {
					flatten(q, normal, at, 1, 0, 0);
					continue;
				}
				let weight = 0;
				let [x, y, z] = [q[at]!, q[at + 1]!, q[at + 2]!];
				for (let k = start[i]!; k < start[i + 1]!; k++) {
					const j = 3 * beside[k]!;
					agree(q, normal, at, j);
					frame(q, normal, at, turned[0]!, frames, 0);
					frame(q, normal, j, turned[1]!, frames, 6);
					x = frames[0]! * weight + frames[6]!;
					y = frames[1]! * weight + frames[7]!;
					z = frames[2]! * weight + frames[8]!;
					weight++;
					flatten(q, normal, at, x, y, z);
				}
			}
	}
	return q;
}
/** A direction laid on the tangent plane. */
function flatten(
	q: Float64Array,
	n: Float64Array,
	i: number,
	x: number,
	y: number,
	z: number,
) {
	const off = x * n[i]! + y * n[i + 1]! + z * n[i + 2]!;
	q[i] = x - off * n[i]!;
	q[i + 1] = y - off * n[i + 1]!;
	q[i + 2] = z - off * n[i + 2]!;
	if (unit(q, i)) return;
	const [a, b] = Math.abs(n[i]!) < 0.8 ? [1, 0] : [0, 1];
	const most = a * n[i]! + b * n[i + 1]!;
	q[i] = a - most * n[i]!;
	q[i + 1] = b - most * n[i + 1]!;
	q[i + 2] = -most * n[i + 2]!;
	unit(q, i);
}

function origins(
	levels: readonly Level[],
	fields: Float64Array[],
	size: number,
) {
	let o = new Float64Array(0);
	for (let l = levels.length - 1; l >= 0; l--) {
		const { count, place, normal, start, beside, part, middle } = levels[l]!;
		const q = fields[l]!;
		const own = new Float64Array(3 * count);
		for (let i = 0; i < count; i++) {
			const at = 3 * i;
			const from = part
				? o.subarray(3 * part[i]!, 3 * part[i]! + 3)
				: undefined;
			for (let k = 0; k < 3; k++) spotted[k] = from ? from[k]! : place[at + k]!;
			settle(own, place, normal, at);
		}
		o = own;
		for (
			let round = 0;
			round < (settled(levels[l]!, size) ? fewer : rounds);
			round++
		)
			for (let i = 0; i < count; i++) {
				const at = 3 * i;
				let weight = 0;
				for (let k = 0; k < 3; k++) spotted[k] = o[at + k]!;
				for (let k = start[i]!; k < start[i + 1]!; k++) {
					const j = 3 * beside[k]!;
					agree(q, normal, at, j);
					frame(q, normal, at, turned[0]!, frames, 0);
					frame(q, normal, j, turned[1]!, frames, 6);
					const both = meet(place, normal, at, o, j, size);
					const [a, b] = [both & 31, both >> 5];
					for (let c = 0; c < 3; c++)
						spotted[c] =
							(spots[a + c]! * weight + spots[b + c]!) / (weight + 1);
					weight++;
					settle(spotted, place, normal, at, 0);
				}
				// Of the points of its grid the one nearest to itself.
				frame(q, normal, at, 0, frames, 0);
				const dx = place[at]! - spotted[0]!;
				const dy = place[at + 1]! - spotted[1]!;
				const dz = place[at + 2]! - spotted[2]!;
				const a =
					Math.round(
						(frames[0]! * dx + frames[1]! * dy + frames[2]! * dz) / size,
					) * size;
				const b =
					Math.round(
						(frames[3]! * dx + frames[4]! * dy + frames[5]! * dz) / size,
					) * size;
				for (let c = 0; c < 3; c++)
					o[at + c] = spotted[c]! + frames[c]! * a + frames[3 + c]! * b;
				if (!middle[i]) continue;
				// One of its lines runs down the middle.
				const [way, off] =
					Math.abs(frames[0]!) > Math.abs(frames[3]!)
						? [0, o[at]! / frames[0]!]
						: [3, o[at]! / frames[3]!];
				for (let c = 0; c < 3; c++) o[at + c]! -= frames[way + c]! * off;
			}
	}
	return o;
}
/** `spotted` laid on the tangent plane at `i`. */
function settle(
	to: Float64Array,
	v: Float64Array,
	n: Float64Array,
	i: number,
	at = i,
) {
	const off =
		n[i]! * (spotted[0]! - v[i]!) +
		n[i + 1]! * (spotted[1]! - v[i + 1]!) +
		n[i + 2]! * (spotted[2]! - v[i + 2]!);
	for (let k = 0; k < 3; k++) to[at + k] = spotted[k]! - off * n[i + k]!;
}

export function weave({ places, index, size }: Cloth): Woven {
	const { one, at, corners: all } = weld(places, index);
	const { left: corners, wide } = withoutCords(at, one, all, size);
	if (wide > size ** 2) return edges(at, one, corners);
	if (!corners.length) return collector().done();
	const other = mirrorOf(at, one, corners);
	const count = at.length / 3;
	const normal = new Float64Array(at.length);
	const area = new Float64Array(count);
	const links = new Float64Array(corners.length * 2);
	for (let t = 0; t < corners.length; t += 3) {
		const [a, b, c] = [
			one[corners[t]!]!,
			one[corners[t + 1]!]!,
			one[corners[t + 2]!]!,
		];
		const e = (to: number, k: number) => at[3 * to + k]! - at[3 * a + k]!;
		const x = e(b, 1) * e(c, 2) - e(b, 2) * e(c, 1);
		const y = e(b, 2) * e(c, 0) - e(b, 0) * e(c, 2);
		const z = e(b, 0) * e(c, 1) - e(b, 1) * e(c, 0);
		const wide = Math.hypot(x, y, z) / 6;
		[a, b, c].forEach((i, k, all) => {
			normal[3 * i]! += x;
			normal[3 * i + 1]! += y;
			normal[3 * i + 2]! += z;
			area[i]! += wide;
			const j = all[(k + 1) % 3]!;
			links[2 * (t + k)] = i * count + j;
			links[2 * (t + k) + 1] = j * count + i;
		});
	}
	for (let i = 0; i < count; i++) {
		if (!unit(normal, 3 * i)) normal[3 * i] = 1;
		area[i] = Math.max(area[i]!, 1e-12);
	}
	const levels: Level[] = [
		{
			count,
			place: at,
			normal,
			area,
			middle: Uint8Array.from({ length: count }, (_, i) =>
				other && Math.abs(at[3 * i]!) < middling ? 1 : 0,
			),
			...rowsOf(count, links),
		},
	];
	for (;;) {
		const next = coarser(levels.at(-1)!);
		if (!next) break;
		levels.push(next);
	}
	// Each level's own directions, from the finest, which is what counts: averaged, not smoothed once more.
	const fields = [directions(levels, size)];
	for (let l = 0; l + 1 < levels.length; l++) {
		const { count: many, part } = levels[l]!;
		const next = levels[l + 1]!;
		const q = new Float64Array(3 * next.count);
		const has = new Uint8Array(next.count);
		for (let i = 0; i < many; i++) {
			const to = part![i]!;
			if (has[to]) continue;
			has[to] = 1;
			const own = fields[l]!;
			flatten(
				q,
				next.normal,
				3 * to,
				own[3 * i]!,
				own[3 * i + 1]!,
				own[3 * i + 2]!,
			);
		}
		fields.push(q);
	}
	const o = origins(levels, fields, size);
	const q = fields[0]!;

	/** Where each lies on its own grid. */
	const own = new Float64Array(2 * count);
	for (let i = 0; i < count; i++) {
		const v = 3 * i;
		frame(q, normal, v, 0, frames, 0);
		for (let k = 0; k < 3; k++) {
			const off = (at[v + k]! - o[v + k]!) / size;
			own[2 * i]! += off * frames[k]!;
			own[2 * i + 1]! += off * frames[3 + k]!;
		}
	}
	/** How the grid of `j` lies on that of `i`: quarter turns, and squares each way. */
	const relation = [0, 0, 0];
	const relate = (i: number, j: number) => {
		agree(q, normal, 3 * i, 3 * j);
		const [a, b] = [turned[0]!, turned[1]!];
		frame(q, normal, 3 * i, a, frames, 0);
		frame(q, normal, 3 * j, b, frames, 6);
		for (let k = 0; k < 3; k++) spotted[k] = o[3 * i + k]!;
		meet(at, normal, 3 * i, o, 3 * j, size);
		const [x, y] = quarter(whole[0]! - whole[2]!, whole[1]! - whole[3]!, a);
		relation[0] = (a - b + 4) & 3;
		relation[1] = x;
		relation[2] = y;
	};
	// One grid for as much of it as hangs together.
	const turns = new Int8Array(count).fill(-1);
	const shift = new Float64Array(2 * count);
	const { start, beside } = levels[0]!;
	for (let seed = 0; seed < count; seed++) {
		if (turns[seed]! >= 0) continue;
		turns[seed] = 0;
		const queue = [seed];
		for (let head = 0; head < queue.length; head++) {
			const i = queue[head]!;
			for (let k = start[i]!; k < start[i + 1]!; k++) {
				const j = beside[k]!;
				if (turns[j]! >= 0) continue;
				relate(i, j);
				turns[j] = (turns[i]! + relation[0]!) & 3;
				const [x, y] = quarter(relation[1]!, relation[2]!, turns[i]!);
				shift[2 * j] = shift[2 * i]! + x;
				shift[2 * j + 1] = shift[2 * i + 1]! + y;
				queue.push(j);
			}
		}
	}
	const out = collector();
	for (let t = 0; t < corners.length; t += 3) {
		if (other && straddles(at, one, corners, t)) continue;
		const three = [corners[t]!, corners[t + 1]!, corners[t + 2]!];
		// What lies on the left has the grid of its fellow on the right.
		const left =
			other && three.some((corner) => at[3 * one[corner]!]! < -middling);
		const its = (corner: number) =>
			left ? other[one[corner]!]! : one[corner]!;
		// Of a triangle and its fellow the same corner comes first.
		const a = Math.min(...three.map(its));
		for (const corner of three) {
			const i = its(corner);
			let [x, y] = [own[2 * i]!, own[2 * i + 1]!];
			if (i !== a) {
				relate(a, i);
				[x, y] = quarter(x, y, relation[0]!);
				x += relation[1]!;
				y += relation[2]!;
			}
			[x, y] = quarter(x, y, turns[a]!);
			out.add(corner, x + shift[2 * a]!, y + shift[2 * a + 1]!, 0.5);
		}
	}
	return out.done();
}
function quarter(x: number, y: number, turns: number): [number, number] {
	return turns === 0
		? [x, y]
		: turns === 1
			? [-y, x]
			: turns === 2
				? [-x, -y]
				: [y, -x];
}
