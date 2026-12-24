/**
 * A figure built anew of cubes, once, as it stands at rest: what follows only moves the cubes, so that
 * each stays the piece of the figure it is. A cube has one colour, of the stuff there is most of on its
 * outside; what lies in one place but moves with other bones (a hand on a skirt) is cubes of its own.
 */

/** A surface of one stuff, at rest: what its corners are, and three of them to a triangle. */
export type Surface = {
	/** In metres, and the light it gives back, 0 to 1. */
	places: Float32Array;
	colours: Float32Array;
	/** Four bones to a corner, and how much each of them moves it. */
	bones: Uint16Array;
	weights: Float32Array;
	index: Uint32Array;
	/** How far each corner goes when the shape of that number is taken on. */
	shifts: ReadonlyMap<number, Float32Array>;
	/** Little of it is enough to be seen, if it stands out: not the single dark hairs. */
	rare: boolean;
	/** Its colours are looked up anew in every picture. */
	alive: boolean;
};

/** The outer sides of the cubes, four corners to a side. */
export type Cubes = {
	count: number;
	places: Float32Array;
	bones: Uint16Array;
	weights: Float32Array;
	/** The light the side gives back, as levels of a screen; and how open its corner lies, 0 to 255. */
	colours: Uint8Array;
	/** Whether its colour is looked up; and how many others are more seen in the very same place. */
	kinds: Uint8Array;
	/** The middle of the cube. */
	middles: Float32Array;
	index: Uint32Array;
	shifts: ReadonlyMap<number, Float32Array>;
};

/** How finely what lies outermost is told, to a cube. */
const fine = 4;
/** The least a cube holds of a surface, to the area of its side. */
const least = 0.12;
/** So much of their bones two pieces have to share to hang together. */
const alike = 0.45;
/** What moves less than this, in cubes, stands still. */
const still = 0.4;
/** How much more what is rare is worth: to this power. */
const rare = 0.35;
/** How far apart two colours are that are told apart at once, in levels. */
const strange = 90;
/** How many bones a cube is told by. */
const most = 8;
/** Joints bend where they are, and not over half a limb: the weights to this power. */
const stiff = 4;

/** The bones of a cube, as they add up. */
class Bones {
	of = new Uint16Array(0);
	by = new Float32Array(0);
	grow(count: number) {
		if (count * most <= this.of.length) return;
		const of = new Uint16Array(count * most * 2);
		const by = new Float32Array(count * most * 2);
		of.set(this.of);
		by.set(this.by);
		this.of = of;
		this.by = by;
	}
	add(at: number, bone: number, weight: number) {
		if (!weight) return;
		let low = at * most;
		for (let i = at * most; i < (at + 1) * most; i++) {
			if (this.by[i]! > 0 && this.of[i] === bone) {
				this.by[i]! += weight;
				return;
			}
			if (this.by[i]! < this.by[low]!) low = i;
		}
		if (this.by[low]! >= weight) return;
		this.of[low] = bone;
		this.by[low] = weight;
	}
	sum(at: number) {
		let sum = 0;
		for (let i = at * most; i < (at + 1) * most; i++) sum += this.by[i]!;
		return sum;
	}
	/** How much that bone moves it. */
	shareOf(at: number, bone: number) {
		for (let i = at * most; i < (at + 1) * most; i++)
			if (this.by[i]! > 0 && this.of[i] === bone) return this.by[i]!;
		return 0;
	}
	/** Shares of one. */
	settle(at: number) {
		const sum = this.sum(at);
		if (sum)
			for (let i = at * most; i < (at + 1) * most; i++) this.by[i]! /= sum;
	}
	/** What two have in common, 0 to 1, of shares of one. */
	common(a: number, b: number) {
		let sum = 0;
		for (let i = a * most; i < (a + 1) * most; i++)
			if (this.by[i]! > 0)
				sum += Math.min(this.by[i]!, this.shareOf(b, this.of[i]!));
		return sum;
	}
}

const level = (light: number) =>
	Math.round(255 * Math.min(1, Math.max(0, light)) ** (1 / 2.2));

/** The cells of a cube's size that all of it lies in: the first one, and how many there are each way. */
function roomFor(surfaces: readonly Surface[], cube: number) {
	const low = [Infinity, Infinity, Infinity];
	const high = [-Infinity, -Infinity, -Infinity];
	for (const { places } of surfaces)
		for (let i = 0; i < places.length; i++) {
			low[i % 3] = Math.min(low[i % 3]!, places[i]!);
			high[i % 3] = Math.max(high[i % 3]!, places[i]!);
		}
	// A border of cubes lies in the middle, so that both sides of a face are alike.
	const from = low.map((v) => Math.floor(v / cube) - 1) as [
		number,
		number,
		number,
	];
	const size = high.map((v, i) => Math.floor(v / cube) + 2 - from[i]!) as [
		number,
		number,
		number,
	];
	return { from, size };
}

/** Goes over all surfaces in pieces no longer than `long`. */
function pieces(
	surfaces: readonly Surface[],
	long: number,
	visit: (
		place: readonly [number, number, number],
		normal: readonly [number, number, number],
		area: number,
	) => void,
	/** Before the pieces of each triangle. */
	begin?: (
		surface: Surface,
		corners: readonly [number, number, number],
	) => void,
) {
	const corners: [number, number, number] = [0, 0, 0];
	const place: [number, number, number] = [0, 0, 0];
	const normal: [number, number, number] = [0, 0, 0];
	for (const surface of surfaces) {
		const { index, places } = surface;
		for (let t = 0; t + 2 < index.length; t += 3) {
			const a = (corners[0] = index[t]!);
			const b = (corners[1] = index[t + 1]!);
			const c = (corners[2] = index[t + 2]!);
			const [x, y, z] = [
				places[3 * a]!,
				places[3 * a + 1]!,
				places[3 * a + 2]!,
			];
			const ex = places[3 * b]! - x;
			const ey = places[3 * b + 1]! - y;
			const ez = places[3 * b + 2]! - z;
			const fx = places[3 * c]! - x;
			const fy = places[3 * c + 1]! - y;
			const fz = places[3 * c + 2]! - z;
			normal[0] = ey * fz - ez * fy;
			normal[1] = ez * fx - ex * fz;
			normal[2] = ex * fy - ey * fx;
			const double = Math.sqrt(
				normal[0] ** 2 + normal[1] ** 2 + normal[2] ** 2,
			);
			if (!(double > 0)) continue;
			normal[0] /= double;
			normal[1] /= double;
			normal[2] /= double;
			const n = Math.ceil(
				Math.sqrt(
					Math.max(
						ex * ex + ey * ey + ez * ez,
						fx * fx + fy * fy + fz * fz,
						(ex - fx) ** 2 + (ey - fy) ** 2 + (ez - fz) ** 2,
					),
				) / long,
			);
			begin?.(surface, corners);
			const area = double / 2 / (n * n);
			for (let u = 0; u < n; u++)
				for (let v = 0; v < 2 * (n - u) - 1; v++) {
					// The middles of n by n smaller triangles.
					const odd = v % 2;
					const s = (u + (1 + odd) / 3) / n;
					const r = ((v - odd) / 2 + (1 + odd) / 3) / n;
					place[0] = x + s * ex + r * fx;
					place[1] = y + s * ey + r * fy;
					place[2] = z + s * ez + r * fz;
					visit(place, normal, area);
				}
		}
	}
}

/** The stuff each of `count` cubes takes its colour from, whose that is, and the colour. */
function choose(
	surfaces: readonly Surface[],
	count: number,
	/** Where in `seen` a stuff of a cube is told: by the cube's number times the surfaces, and the surface's. */
	stuffs: ReadonlyMap<number, number>,
	seen: readonly number[],
) {
	const best = Array.from({ length: count }, () => -1);
	const whose = Array.from({ length: count }, () => 0);
	const whole = surfaces.map(() => 0);
	for (const [key, stuff] of stuffs) {
		const own = Math.floor(key / surfaces.length);
		whole[key % surfaces.length]! += seen[stuff]!;
		if (best[own]! >= 0 && seen[best[own]!]! >= seen[stuff]!) continue;
		best[own] = stuff;
		whose[own] = key % surfaces.length;
	}
	// What there is little of on the whole figure, a hem or a button, was put there to be seen: if it
	// stands out by its colour, it takes the cube with less.
	const largest = Math.max(...whole);
	const stands = whole.map((sum, i) =>
		surfaces[i]!.rare ? (largest / sum) ** rare : 1,
	);
	const colourOf = (stuff: number, i: number) =>
		level(seen[stuff + 1 + i]! / seen[stuff]!);
	const first = [...best];
	for (const [key, stuff] of stuffs) {
		const own = Math.floor(key / surfaces.length);
		const surface = key % surfaces.length;
		if (
			seen[stuff]! * stands[surface]! <=
			seen[best[own]!]! * (best[own] === first[own] ? 1 : stands[whose[own]!]!)
		)
			continue;
		const apart = [0, 1, 2].map(
			(i) => colourOf(stuff, i) - colourOf(first[own]!, i),
		);
		if (Math.hypot(...apart) < strange) continue;
		best[own] = stuff;
		whose[own] = surface;
	}
	return { best, whose, colourOf };
}

/** Fills with 2 what can be come to from the first cell, by `steps` to the six sides, without going through a 1. */
function flood(
	air: Uint8Array,
	size: readonly [number, number, number],
	steps: readonly number[],
) {
	const reached = [0];
	air[0] = 2;
	for (let i = 0; i < reached.length; i++) {
		const at = reached[i]!;
		const x = at % size[0];
		const y = Math.floor(at / size[0]) % size[1];
		for (let side = 0; side < 6; side++) {
			if (side === 0 ? x === 0 : side === 1 && x === size[0] - 1) continue;
			if (side === 2 ? y === 0 : side === 3 && y === size[1] - 1) continue;
			const to = at + steps[side]!;
			if (to < 0 || to >= air.length || air[to]) continue;
			air[to] = 2;
			reached.push(to);
		}
	}
}

export function cubesOf(surfaces: readonly Surface[], cube: number): Cubes {
	const { from, size } = roomFor(surfaces, cube);
	const strides = [1, size[0], size[0] * size[1]] as const;

	// How far out the outermost lies, looked at along each axis from both ends.
	const wide = size.map((v) => v * fine) as [number, number, number];
	const across = [
		[1, 2],
		[0, 2],
		[0, 1],
	] as const;
	const outer = across.flatMap(([u, v]) =>
		[0, 1].map(() => new Float32Array(wide[u] * wide[v]).fill(-Infinity)),
	);
	/** Which spot of each of the three pictures a place lies in. */
	const spots = new Int32Array(3);
	const per = fine / cube;
	const [fromX, fromY, fromZ] = from.map((v) => v * fine) as typeof from;
	const [wideX, wideY] = wide;
	function look(place: readonly [number, number, number]) {
		const x = Math.floor(place[0] * per - fromX);
		const y = Math.floor(place[1] * per - fromY);
		const z = Math.floor(place[2] * per - fromZ);
		spots[0] = y + wideY * z;
		spots[1] = x + wideX * z;
		spots[2] = x + wideX * y;
	}
	pieces(surfaces, cube / fine, (place, normal) => {
		look(place);
		for (let axis = 0; axis < 3; axis++) {
			if (Math.abs(normal[axis]!) < 0.1) continue;
			const at = spots[axis]!;
			const out = place[axis]!;
			const under = outer[2 * axis]!;
			const over = outer[2 * axis + 1]!;
			if (-out > under[at]!) under[at] = -out;
			if (out > over[at]!) over[at] = out;
		}
	});

	// The cubes: which bones move them, how much there is in them, and of what.
	const bones = new Bones();
	const cells: number[] = [];
	const amounts: number[] = [];
	const heads = new Map<number, number>();
	/** The next cube in the same place. */
	const next: number[] = [];
	const stuffs = new Map<number, number>();
	/** Of a stuff in a cube: how much is seen, its colour, and whose it is. */
	const seen: number[] = [];
	const shifted = [...new Set(surfaces.flatMap((s) => [...s.shifts.keys()]))];
	const moved = new Map(shifted.map((key) => [key, [] as number[]]));
	const order = new Map(surfaces.map((surface, i) => [surface, i]));

	/** The bones of a triangle, each once, and its surface. */
	const mine = new Uint16Array(12);
	const by = new Float32Array(12);
	let known = 0;
	let of = surfaces[0]!;
	let corners: readonly [number, number, number] = [0, 0, 0];
	let number = 0;
	/** The cube in a cell that these bones move: a new one if there is none. */
	const cubeIn = (cell: number) => {
		for (let own = heads.get(cell) ?? -1; own >= 0; own = next[own]!) {
			const sum = bones.sum(own);
			let common = 0;
			for (let i = 0; i < known; i++)
				common += Math.min(by[i]!, bones.shareOf(own, mine[i]!) / sum);
			if (common >= alike) return own;
		}
		const own = cells.length;
		cells.push(cell);
		amounts.push(0);
		next.push(heads.get(cell) ?? -1);
		heads.set(cell, own);
		for (const list of moved.values()) list.push(0, 0, 0);
		bones.grow(own + 1);
		return own;
	};
	/** How far the triangle goes with each of its surface's shapes. */
	const shifting: { list: number[]; by: [number, number, number] }[] = [];
	const middle = (of: ArrayLike<number>, i: number) =>
		(of[3 * corners[0] + i]! +
			of[3 * corners[1] + i]! +
			of[3 * corners[2] + i]!) /
		3;
	const colour = [0, 0, 0];
	let last = -1;
	let own = -1;
	let stuff = 0;
	pieces(
		surfaces,
		cube / 2,
		(place, normal, area) => {
			const cell =
				Math.floor(place[0] / cube) -
				from[0] +
				strides[1] * (Math.floor(place[1] / cube) - from[1]) +
				strides[2] * (Math.floor(place[2] / cube) - from[2]);
			if (cell !== last) {
				last = cell;
				own = cubeIn(cell);
				const key = own * surfaces.length + number;
				stuff = stuffs.get(key) ?? -1;
				if (stuff < 0) {
					stuff = seen.length;
					stuffs.set(key, stuff);
					seen.push(0, 0, 0, 0);
				}
			}
			amounts[own]! += area;
			for (let i = 0; i < known; i++) bones.add(own, mine[i]!, area * by[i]!);
			for (const { list, by } of shifting)
				for (let i = 0; i < 3; i++) list[3 * own + i]! += area * by[i]!;
			let shows = 0.01;
			look(place);
			for (let axis = 0; axis < 3; axis++) {
				const faces = Math.abs(normal[axis]!);
				if (faces < 0.1) continue;
				const end = normal[axis]! > 0 ? 1 : 0;
				const out = end ? place[axis]! : -place[axis]!;
				if (out > outer[2 * axis + end]![spots[axis]!]! - cube * 0.3)
					shows += faces;
			}
			const amount = area * shows;
			seen[stuff]! += amount;
			for (let i = 0; i < 3; i++) seen[stuff + 1 + i]! += amount * colour[i]!;
		},
		(surface, three) => {
			if (surface !== of) number = order.get(surface)!;
			of = surface;
			corners = three;
			last = -1;
			for (let i = 0; i < 3; i++) colour[i] = middle(surface.colours, i);
			shifting.length = 0;
			for (const [key, deltas] of surface.shifts)
				shifting.push({
					list: moved.get(key)!,
					by: [middle(deltas, 0), middle(deltas, 1), middle(deltas, 2)],
				});
			known = 0;
			for (let i = 0; i < 12; i++) {
				const corner = 4 * three[(i / 4) | 0]! + (i % 4);
				const weight = surface.weights[corner]! / 3;
				if (!weight) continue;
				let at = 0;
				while (at < known && mine[at] !== surface.bones[corner]) at++;
				if (at === known) {
					mine[known++] = surface.bones[corner]!;
					by[at] = 0;
				}
				by[at]! += weight;
			}
		},
	);
	const { best, whose, colourOf } = choose(
		surfaces,
		cells.length,
		stuffs,
		seen,
	);
	const enough = least * cube * cube;
	const there = (own: number) => amounts[own]! >= enough;
	for (let own = 0; own < cells.length; own++) {
		for (const list of moved.values())
			for (let i = 0; i < 3; i++) list[3 * own + i]! /= amounts[own]!;
		bones.settle(own);
	}

	// What the air outside reaches.
	const air = new Uint8Array(size[0] * size[1] * size[2]);
	for (let own = 0; own < cells.length; own++)
		if (there(own)) air[cells[own]!] = 1;
	const steps = strides.flatMap((stride) => [-stride, stride]);
	flood(air, size, steps);

	/** The cube beside, or -1: only one that hangs together with it. */
	const beside = (own: number, step: number) => {
		for (let at = heads.get(cells[own]! + step) ?? -1; at >= 0; at = next[at]!)
			if (there(at) && bones.common(own, at) >= alike) return at;
		return -1;
	};
	const sides: [own: number, side: number][] = [];
	for (let own = 0; own < cells.length; own++) {
		if (!there(own)) continue;
		for (let side = 0; side < 6; side++) {
			const to = cells[own]! + steps[side]!;
			// Shut in on that side, or grown together with what is there.
			if (!air[to] || beside(own, steps[side]!) >= 0) continue;
			sides.push([own, side]);
		}
	}

	const count = sides.length * 4;
	const kept = shifted.filter((key) => {
		const list = moved.get(key)!;
		for (let i = 0; i < list.length; i += 3)
			if (Math.hypot(list[i]!, list[i + 1]!, list[i + 2]!) > still * cube)
				return true;
		return false;
	});
	const made = {
		count,
		places: new Float32Array(count * 3),
		bones: new Uint16Array(count * 4),
		weights: new Float32Array(count * 4),
		colours: new Uint8Array(count * 4),
		kinds: new Uint8Array(count * 2),
		middles: new Float32Array(count * 3),
		index: new Uint32Array(sides.length * 6),
		shifts: new Map(kept.map((key) => [key, new Float32Array(count * 3)])),
	};
	const sum = new Bones();
	sum.grow(1);
	const around: number[] = [];
	/** Along which axes each of them lies beyond the corner. */
	const ways: number[] = [];
	for (let n = 0; n < sides.length; n++) {
		const [own, side] = sides[n]!;
		const axis = side >> 1;
		const [u, v] = across[axis]!;
		const cell = cells[own]!;
		const at = [
			cell % size[0],
			Math.floor(cell / strides[1]) % size[1],
			Math.floor(cell / strides[2]),
		];
		const stuff = best[own]!;
		let behind = 0;
		for (let one = heads.get(cell)!; one >= 0; one = next[one]!)
			if (there(one) && seen[best[one]!]! > seen[stuff]!) behind++;
		for (let corner = 0; corner < 4; corner++) {
			const vertex = 4 * n + corner;
			const ends = [0, 0, 0];
			ends[axis] = side & 1;
			ends[u] = corner & 1;
			ends[v] = corner >> 1;
			// All that hangs together around this corner moves it.
			around.length = 0;
			around.push(own);
			ways.length = 0;
			ways.push(0);
			for (let i = 0; i < around.length; i++)
				for (let j = 0; j < 3; j++) {
					const step = ends[j] ? strides[j]! : -strides[j]!;
					const to = beside(around[i]!, ways[i]! & (1 << j) ? -step : step);
					if (to < 0 || around.includes(to)) continue;
					around.push(to);
					ways.push(ways[i]! ^ (1 << j));
				}
			sum.by.fill(0);
			for (const one of around)
				for (let i = one * most; i < (one + 1) * most; i++)
					sum.add(0, bones.of[i]!, bones.by[i]!);
			const top = [...sum.by.keys()]
				.sort((a, b) => sum.by[b]! - sum.by[a]!)
				.slice(0, 4);
			const force = top.map((i) => (sum.by[i]! / sum.by[top[0]!]!) ** stiff);
			const all = force.reduce((total, one) => total + one, 0);
			top.forEach((i, j) => {
				made.bones[4 * vertex + j] = sum.of[i]!;
				made.weights[4 * vertex + j] = force[j]! / all;
			});
			for (const key of kept)
				for (let i = 0; i < 3; i++)
					made.shifts.get(key)![3 * vertex + i] =
						around.reduce(
							(total, one) => total + moved.get(key)![3 * one + i]!,
							0,
						) / around.length;
			for (let i = 0; i < 3; i++) {
				made.places[3 * vertex + i] = (from[i]! + at[i]! + ends[i]!) * cube;
				made.middles[3 * vertex + i] = (from[i]! + at[i]! + 0.5) * cube;
				made.colours[4 * vertex + i] = colourOf(stuff, i);
			}
			// Three cubes can stand over a corner: the more of them, the less light comes to it.
			const out = cell + steps[side]!;
			const [alongU, alongV] = [u, v].map((i) =>
				ends[i] ? strides[i]! : -strides[i]!,
			) as [number, number];
			const [a, b] = [air[out + alongU] === 1, air[out + alongV] === 1];
			const c = air[out + alongU + alongV] === 1;
			const open = a && b ? 0 : 3 - +a - +b - +c;
			made.colours[4 * vertex + 3] = Math.round(open * 85);
			made.kinds[2 * vertex] = +surfaces[whose[own]!]!.alive;
			made.kinds[2 * vertex + 1] = behind;
		}
		// The same way round seen from outside, and split where it bends least.
		const first = 4 * n;
		const turn = (side & 1) === (axis === 1 ? 0 : 1);
		const [p, q, r, s] = turn ? [0, 1, 3, 2] : [0, 2, 3, 1];
		made.index.set(
			[p, q, r, p, r, s].map((i) => first + i),
			6 * n,
		);
	}
	return made;
}
