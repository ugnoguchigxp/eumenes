import { mix, unit, type V } from "../vector";
import { axesOf, blockOf, proportionsOf } from "./block";
import { moved, spanAt, stretched, type Plane } from "./cut";
import type { RockKind } from "./kinds";

/**
 * Rocks that have come down together, as one thing: each let fall where it comes to rest lowest on
 * those already there. The ground is y = 0, the largest rock about 1 across.
 */
export type Fallen = { planes: Plane[]; size: number; centre: V };

/** Half the width of the map of a heap's top, and its cells to a side. */
const REACH = 2;
const SIDE = 56;
/** Places and turns tried for each rock, and how many across it are felt out as it falls. */
const TRIES = 10;
const FEEL = 9;
/** Of its size: how far the first sinks into the ground, and any other into what it lies on. */
const SETTLED = 0.24;
const BEDDED = 0.2;

export function pileUp(
	kind: RockKind,
	next: () => number,
	many: number,
): Fallen[] {
	const top = new Float32Array(SIDE * SIDE);
	const cell = (v: number) => Math.floor(((v + REACH) / (2 * REACH)) * SIDE);
	const topAt = (x: number, z: number) => {
		const [i, j] = [cell(x), cell(z)];
		return i < 0 || j < 0 || i >= SIDE || j >= SIDE ? 0 : top[j * SIDE + i]!;
	};
	const metres = (i: number) => ((i + 0.5) / SIDE) * 2 * REACH - REACH;
	function lie({ planes, size, centre }: Fallen) {
		const from = (v: number) => Math.max(0, cell(v - size));
		const to = (v: number) => Math.min(SIDE - 1, cell(v + size));
		for (let j = from(centre[2]); j <= to(centre[2]); j++)
			for (let i = from(centre[0]); i <= to(centre[0]); i++) {
				const span = spanAt(planes, metres(i), metres(j));
				if (span && span[1] > top[j * SIDE + i]!) top[j * SIDE + i] = span[1];
			}
	}
	/** How far up a rock comes to rest, let fall upon the heap, and how much room it leaves under it there. */
	function rest(planes: readonly Plane[], size: number, x: number, z: number) {
		let high = -Infinity;
		let room = 0;
		let felt = 0;
		for (let j = 0; j < FEEL; j++)
			for (let i = 0; i < FEEL; i++) {
				const px = x + ((i + 0.5) / FEEL - 0.5) * 1.5 * size;
				const pz = z + ((j + 0.5) / FEEL - 0.5) * 1.5 * size;
				const span = spanAt(planes, px, pz);
				if (!span) continue;
				const under = topAt(px, pz);
				// The ground gives way more than rock does.
				const sunk = (under > 0 ? BEDDED : SETTLED) * size;
				if (under - span[0] - sunk > high) high = under - span[0] - sunk;
				room += span[0] - under;
				felt++;
			}
		return [high, high + room / felt] as const;
	}

	const fallen: Fallen[] = [];
	for (let k = 0; k < many; k++) {
		// The largest first.
		const size = k
			? (0.86 - 0.5 * (k / many) ** 0.6) * mix(0.85, 1.15, next())
			: 1;
		const half = size / 2;
		const [high, deep] = proportionsOf(kind, next);
		const block = stretched(blockOf(kind, next, false), [
			half,
			half * high,
			half * deep,
		]);
		// Some of the small ones are let fall close in, to lodge among the others.
		const inner = k > 3 && k % 3 === 1;
		let best: { fallen: Fallen; cost: number } | undefined;
		for (let go = 0; go < (k ? TRIES : 1); go++) {
			const angle = next() * Math.PI * 2;
			const off = !k
				? 0
				: inner
					? 0.45 + 0.3 * next()
					: (0.5 + half) * (0.8 + 0.75 * next());
			const [x, z] = [Math.cos(angle) * off, Math.sin(angle) * off];
			const lean = k ? 0.45 : 0.15;
			const up = unit([(next() * 2 - 1) * lean, 1, (next() * 2 - 1) * lean]);
			const axes = axesOf(up, next() * Math.PI * 2);
			const [y, room] = rest(moved(block, axes, [x, 0, z]), size, x, z);
			// Low, near, and lying on a face rather than a corner.
			const cost = 2 * y + 0.2 * off + 2.5 * Math.max(0, room);
			if (best && cost >= best.cost) continue;
			const centre: V = [x, y, z];
			best = {
				fallen: { planes: moved(block, axes, centre), size, centre },
				cost,
			};
		}
		lie(best!.fallen);
		fallen.push(best!.fallen);
	}
	return fallen;
}
