import { createRandom } from "../../parts/backdrop-gl";
import { stack, type Crag } from "../../parts/crags/shape";
import {
	LAMP,
	lighthouse,
	LIGHTHOUSE,
	pierLight,
} from "../../parts/works/lighthouse";
import { beam, turned, type Works } from "../../parts/works/shape";
import type { V } from "../../parts/vector";
import { WATER, type Land } from "./land";
import { mix } from "./route";

/**
 * What stands out in the sea before the window: on every stretch of coast a lighthouse on a rock of its own,
 * and here and there a breakwater, from the shore out and then along it, with a small light at its end.
 */
/** No sea is built in further off than this, nor before the coast has come near. */
const COAST = 85;
/** Metres back from the line that the rock with the lighthouse stands. */
export const OUT = [92, 158] as const;
/** Nothing on the line, be it a river's mouth, stands this near before it. */
const CLEAR = 130;

export type Lighthouse = {
	x: number;
	back: number;
	rock: {
		low: number;
		high: number;
		wide: number;
		stretch: number;
		turn: number;
	};
	/** The height its tower stands at, and its size (../../parts/works/lighthouse.ts). */
	foot: number;
	size: number;
	seed: number;
};
export type Mole = {
	/** Where it leaves the shore, where it turns, and its end. */
	line: readonly [V, V, V];
	/** The light at its end, metres high. */
	high: number;
	red: boolean;
	seed: number;
};

const kept = new WeakMap<Land, Map<string, Lighthouse | Mole | null>>();
function once<T extends Lighthouse | Mole>(
	land: Land,
	key: string,
	make: () => T | null,
) {
	let own = kept.get(land);
	if (!own) kept.set(land, (own = new Map()));
	if (!own.has(key)) own.set(key, make());
	return own.get(key) as T | null;
}

/** Whether the sea before x is near, open and clear of what crosses the line. */
function open(land: Land, x: number) {
	const edge = land.shore(x);
	return (
		edge <= COAST &&
		land.sea(x) > 0.85 &&
		!land.events(x - CLEAR, x + CLEAR).some(({ kind }) => kind !== "station")
	);
}
const deep = (land: Land, x: number, back: number) =>
	land.height(x, -back) < WATER - 2.5;

/** The lighthouses whose rock stands in [from, to). */
export function lighthouses(
	land: Land,
	from: number,
	to: number,
): Lighthouse[] {
	return land
		.shores(from, to)
		.map(({ k, from: begins, to: ends }) =>
			once(land, `light ${k}`, (): Lighthouse | null => {
				const random = createRandom(mix(land.seed + 151, k));
				const middle = (begins + ends) / 2;
				const back = OUT[0] + (OUT[1] - OUT[0]) * random();
				const size = 1 + 0.3 * random();
				const wide = 10.5 + 2 * random();
				const turn = (random() - 0.5) * 0.8;
				const top = 6 + 1.8 * random();
				const seed = Math.floor(random() * 900);
				// As near the stretch's middle as it can.
				for (let off = 0; off < (ends - begins) / 2 - 200; off += 40)
					for (const side of off ? [-1, 1] : [1]) {
						const x = middle + side * off;
						if (!open(land, x) || land.shore(x) > back - 24) continue;
						const around = [-1, 0, 1].flatMap((a) =>
							[-1, 0, 1].map((b) => deep(land, x + a * 20, back + b * 15)),
						);
						if (!around.every(Boolean)) continue;
						const low = land.height(x, -back) - 1.2;
						return {
							x,
							back,
							rock: {
								low,
								// (Its head swells by a tenth of its width.)
								high: WATER + top - 0.1 * wide - low,
								wide,
								stretch: 1.45,
								turn,
							},
							foot: WATER + top - 1.1,
							size,
							seed,
						};
					}
				return null;
			}),
		)
		.filter((own) => own !== null)
		.filter(({ x }) => x >= from && x < to);
}

/** Breakwaters start between these: no nearer to the line, nor where the window sees the ground. */
const ROOT = 13;
const HIDDEN = 26;
/** Once in so many metres of coast a breakwater may stand. */
const MOLES = 1100;
/** The breakwaters that leave the shore in [from, to). */
export function moles(land: Land, from: number, to: number): Mole[] {
	const found: Mole[] = [];
	for (let slot = Math.floor(from / MOLES); slot * MOLES < to; slot++) {
		const own = once(land, `mole ${slot}`, (): Mole | null => {
			const random = createRandom(mix(land.seed + 157, slot));
			if (random() < 0.2) return null;
			const x = (slot + 0.15 + 0.7 * random()) * MOLES;
			const way = random() < 0.5 ? -1 : 1;
			const long = 58 + 42 * random();
			const out = 42 + 26 * random();
			const lean = (random() - 0.5) * 10;
			const high = 6.2 + 1.7 * random();
			const red = random() < 0.5;
			const seed = Math.floor(random() * 900);
			if (![-60, 0, 60].every((off) => open(land, x + off + way * 40)))
				return null;
			const edge = land.shore(x);
			// (The water's edge lies a good way before "shore", which is where it is deep enough for waves.)
			let root = Math.min(edge - 10, HIDDEN);
			while (root > ROOT && land.height(x, -root) < WATER + 0.25) root -= 2;
			const turn = edge + out;
			const line: Mole["line"] = [
				[x, WATER, -root],
				[x + lean, WATER, -turn],
				[x + lean + way * long, WATER, -(turn + 6)],
			];
			if (land.height(x, -root) < WATER + 0.25) return null;
			if (!deep(land, line[1][0], turn) || !deep(land, line[2][0], turn + 6))
				return null;
			const near = lighthouses(land, x - 260, x + 260);
			if (
				near.some((light) => Math.abs(light.x - (x + (way * long) / 2)) < 120)
			)
				return null;
			return { line, high, red, seed };
		});
		if (own && own.line[0][0] >= from && own.line[0][0] < to) found.push(own);
	}
	return found;
}

/** The rock under a lighthouse with two lower ones that lean on it, x counted from its middle, a little at a time. */
export function* skerry(out: Crag, { back, rock, seed }: Lighthouse) {
	const breaks = { block: [4.6, 2.1], push: 1.9, step: 0.8 } as const;
	yield* stack(out, { x: 0, z: -back, ...rock }, { ...breaks, seed });
	const [c, s] = [Math.cos(rock.turn), Math.sin(rock.turn)];
	const over = WATER - rock.low;
	for (const [along, aside, top, wide] of [
		[-1.18, 0.12, 3.6, 0.52],
		[1.12, -0.3, 2.2, 0.62],
	] as const) {
		const [l, w] = [along * rock.wide * (seed % 2 ? 1 : -1), aside * rock.wide];
		yield* stack(
			out,
			{
				...rock,
				x: l * c - w * s,
				z: -back + l * s + w * c,
				high: over + top,
				wide: wide * rock.wide,
				turn: rock.turn + along * 0.5,
			},
			{ ...breaks, seed: seed + Math.round(along * 5) + 9 },
		);
	}
}

/** A lamp for ./sea-lights.ts: x, y, z, and how far its light turns (1) or stands (0); its size. */
export const LAMP_STRIDE = 5;
/** What a chunk [from, to) has of it all, x counted from `from`, but for the rock. */
export function seamarks(land: Land, from: number, to: number, works: Works) {
	const lamps: number[] = [];
	const blocks: number[] = [];
	for (const own of lighthouses(land, from, to)) {
		const [x, z] = [own.x - from, -own.back];
		const foot: V = [x, own.foot + 1.2, z];
		landing(works, own, foot);
		lighthouse(works, foot, Math.PI / 2, own.size, true);
		lamps.push(x, foot[1] + LAMP * own.size, z, 1, own.size);
	}
	for (const own of moles(land, from, to))
		lamps.push(...mole(works, blocks, own, from));
	return { lamps, blocks };
}
export const highest = ({ foot, size }: Lighthouse) =>
	foot + 1.2 + LIGHTHOUSE * size;

/** Half as wide as the steps down to the water are. */
const STEPS = 1.1;
/** A round terrace of concrete round the tower's foot with a low wall, and steps from there down to the water. */
function landing(works: Works, { rock, size, seed }: Lighthouse, [x, y, z]: V) {
	const wide = 5.6 * size;
	turned(
		works,
		[x, y, z],
		[
			[wide, -4.5],
			[wide, 0.95],
			[wide - 0.32, 0.95],
			[wide - 0.32, 0.05],
			[2.2, 0.06],
		],
		{ stuff: "mole", seed: WATER, sides: 28 },
	);
	// Over the rock's head to its rim, and steps down from there to the water, before the window.
	const side = seed % 2 ? 1 : -1;
	const way: V = [side * 0.72, 0, 0.694];
	const across: V = [way[2], 0, -way[0]];
	const [c, s] = [Math.cos(rock.turn), Math.sin(rock.turn)];
	const rim =
		(0.74 * rock.wide) /
		Math.hypot(
			(way[0] * c + way[2] * s) / rock.stretch,
			-way[0] * s + way[2] * c,
		);
	const slab = (from: number, to: number, top: number, shade: number) => {
		const out = (from + to) / 2;
		const [cx, cz] = [x + way[0] * out, z + way[2] * out];
		beam(
			works,
			[cx - across[0] * STEPS, top - 1.4, cz - across[2] * STEPS],
			[cx + across[0] * STEPS, top - 1.4, cz + across[2] * STEPS],
			[2.8, to - from],
			{ stuff: "mole", seed: WATER, shade },
		);
	};
	slab(wide - 0.2, rim, y + 0.12, 1);
	const drop = y - (WATER + 0.5);
	const count = Math.ceil(drop / 0.34);
	const reach = count * 0.42;
	for (let k = 0; k < count; k++)
		slab(
			rim + (reach * k) / count,
			rim + (reach * (k + 1)) / count + 0.05,
			y - ((k + 1) * drop) / count,
			0.92 + 0.12 * (k % 2),
		);
	// Where a boat lands.
	const out = rim + reach + 1.5;
	const [cx, cz] = [x + way[0] * out, z + way[2] * out];
	beam(
		works,
		[cx - across[0] * 2.6, WATER - 1.6, cz - across[2] * 2.6],
		[cx + across[0] * 2.6, WATER - 1.6, cz + across[2] * 2.6],
		[4, 3.2],
		{ stuff: "mole", seed: WATER },
	);
}

/** How wide a breakwater is, and how high over the water; the low wall on its sea side. */
const WIDE = 5;
const HIGH = 2.3;
function mole(
	works: Works,
	blocks: number[],
	{ line, high, red, seed }: Mole,
	from: number,
): number[] {
	const random = createRandom(seed);
	const [root, turn, end] = line.map(([x, y, z]): V => [x - from, y, z]) as [
		V,
		V,
		V,
	];
	// (Its sea side is the one away from the land: on the way out, the one it does not turn to.)
	const along = Math.sign(end[0] - turn[0]);
	const legs = [
		{ a: root, b: turn, sea: -along },
		{ a: turn, b: end, sea: 1 },
	];
	for (const [i, { a, b, sea }] of legs.entries()) {
		const [dx, dz] = [b[0] - a[0], b[2] - a[2]];
		const long = Math.hypot(dx, dz);
		const [ux, uz] = [dx / long, dz / long];
		// Away from the line and the land (-z) on the leg along the shore.
		const [nx, nz] = i
			? [uz * along, -ux * along]
			: [sea * Math.abs(uz), (-sea * ux * uz) / Math.abs(uz)];
		const place = (l: number, off: number, y: number): V => [
			a[0] + ux * l + nx * off,
			y,
			a[2] + uz * l + nz * off,
		];
		const piece = (
			l0: number,
			l1: number,
			off: number,
			low: number,
			top: number,
			wide: number,
			shade: number,
		) =>
			beam(
				works,
				place(l0, off, (low + top) / 2),
				place(l1, off, (low + top) / 2),
				[top - low, wide],
				{
					stuff: "mole",
					seed: WATER,
					shade,
				},
			);
		const [first, last] = [i ? -WIDE / 2 : 0, long + WIDE / 2];
		const parts = Math.max(1, Math.round((last - first) / 9));
		for (let k = 0; k < parts; k++) {
			const [l0, l1] = [
				first + ((last - first) * k) / parts,
				first + ((last - first) * (k + 1)) / parts,
			];
			const shade = 0.95 + 0.1 * random();
			piece(l0 + 0.03, l1 - 0.03, 0, WATER - 7, WATER + HIGH, WIDE, shade);
			piece(
				l0 + 0.03,
				l1 - 0.03,
				WIDE / 2 - 0.5,
				WATER + HIGH,
				WATER + HIGH + 1.25,
				1,
				shade * 1.02,
			);
			piece(
				l0 + 0.03,
				l1 - 0.03,
				WIDE / 2 - 1.4,
				WATER + HIGH,
				WATER + HIGH + 0.45,
				0.8,
				shade,
			);
		}
		/** One of the blocks that break the waves, thrown one on another. */
		const block = (l: number, off: number, y: number) => {
			const [x, , z] = place(
				l + (random() - 0.5) * 0.7,
				off + (random() - 0.5) * 0.6,
				0,
			);
			const size = 1.5 + 0.35 * random();
			const pale = 0.94 + 0.14 * random();
			blocks.push(
				x,
				y + (random() - 0.5) * 0.4,
				z,
				random() * 6.28,
				size,
				size,
				size,
				0.62 * pale,
				0.61 * pale,
				0.58 * pale,
			);
		};
		const heap = (l: number, off: number) => {
			block(l, off + 1.2, WATER + 1.1);
			block(l + 1, off + 2.7, WATER + 0.1);
		};
		for (let l = i ? -2 : 16; l < long + (i ? 3 : 1); l += 2.1)
			heap(l, WIDE / 2);
		// Round its end, and a little way back on the near side.
		if (i) {
			for (let off = -WIDE / 2 - 1; off <= WIDE / 2 + 1; off += 2) {
				block(long + WIDE / 2 + 1.1, off, WATER + 1.1);
				block(long + WIDE / 2 + 2.6, off + 0.8, WATER + 0.1);
			}
			for (let l = long + 2.5; l > long - 13; l -= 2) heap(l, -WIDE / 2 - 3.8);
		}
	}
	const top: V = [end[0], WATER + HIGH + 0.5, end[2]];
	const lamp = pierLight(works, top, high, red ? "vermilion" : "whitewash");
	return [top[0], top[1] + lamp + 0.2, top[2], 0, 0.4];
}
