import {
	aboutIn,
	wintering,
	type Haunt,
	type Passage,
} from "../../parts/birds/passing";
import { STRIDE } from "../../parts/buildings/writer";
import type { Atmosphere } from "../../parts/climate/atmosphere";
import { smooth } from "../../parts/vector";
import { WATER, type Land } from "./land";
import type { Chunk } from "./parts";
import { CHUNK } from "./route";

/** How the birds come past the window (../../parts/birds): beyond the first houses, over the roofs. */
export const trainPassage: Passage = {
	gap: [8, 26],
	most: 3,
	reach: 240,
	distance: 1,
	crowd: 1,
	slope: [0.03, 0.36],
	along: 0,
};

/** Metres a side of a square of `roofs`, how many go back from the line, and the first one's front: the line's own masts and walls lie before it. */
const CELL = 10;
const BACK = 34;
const FRONT = -8;
const COLUMNS = CHUNK / CELL;
/** Metres round a house that birds take as part of it. */
const ROOM = 3;

/** The highest roof in each square of a chunk's town. */
export function roofs({ box, prism }: Pick<Chunk, "box" | "prism">) {
	const tops = new Float32Array(COLUMNS * BACK).fill(Number.NEGATIVE_INFINITY);
	for (const values of [box, prism])
		for (let i = 0; i < values.length; i += STRIDE) {
			const [x, base, z] = [values[i]!, values[i + 1]!, values[i + 2]!];
			if (z > FRONT) continue;
			const [wide, tall, deep] = [
				values[i + 4]!,
				values[i + 5]!,
				values[i + 6]!,
			];
			// Turned either way, it stands within this of its middle.
			const reach = Math.hypot(wide, deep) / 2 + ROOM;
			const square = (v: number, most: number) =>
				Math.min(most - 1, Math.max(0, Math.floor(v / CELL)));
			for (
				let k = square(FRONT - z - reach, BACK);
				k <= square(FRONT - z + reach, BACK);
				k++
			)
				for (
					let c = square(x - reach, COLUMNS);
					c <= square(x + reach, COLUMNS);
					c++
				) {
					const at = k * COLUMNS + c;
					tops[at] = Math.max(tops[at]!, base + tall);
				}
		}
	return tops;
}
const known = new WeakMap<Chunk, Float32Array>();
/** The highest roof by (x, z), `x` metres into the chunk; far below everything where there is none. */
export function roofAt(chunk: Chunk, x: number, z: number) {
	let tops = known.get(chunk);
	if (!tops) {
		tops = roofs(chunk);
		known.set(chunk, tops);
	}
	const k = Math.floor((FRONT - z) / CELL);
	const c = Math.floor(x / CELL);
	return (
		(k >= 0 && k < BACK && c >= 0 && c < COLUMNS
			? tops[k * COLUMNS + c]
			: undefined) ?? Number.NEGATIVE_INFINITY
	);
}

/** Metres the woods stand over the ground. */
const WOODS = 14;

/**
 * Which birds the landscape at `x` along the line has: crows over the town, kites and sparrows over
 * the fields, kites in the hills, gulls by the sea (the common gull only in winter). `chunkAt`: the
 * town made there, if it is.
 */
export function trainHaunt(
	land: Land,
	chunkAt: (index: number) => Chunk | undefined,
	x: number,
	light: Atmosphere,
): Haunt {
	const { urban, relief, sea, farm } = land.along(x);
	const inland = 1 - sea;
	return {
		birds: {
			kite: Math.max(0, 0.3 + 1.6 * relief + 0.8 * farm + sea - urban),
			crow: (0.7 + 1.6 * urban + 0.4 * farm) * (1 - 0.7 * sea),
			sparrow: (1.4 * farm + 0.4 * urban) * inland,
			gull: 2.5 * sea * wintering(light.season),
			blacktail: 3 * sea,
		},
		lively: aboutIn(light),
		top(x, z) {
			const column = land.column(x);
			const ground = land.height(x, z, column);
			if (ground <= WATER) return WATER;
			const { forest } = land.cover(x, z, ground, column);
			const index = Math.floor(x / CHUNK);
			const chunk = chunkAt(index);
			return Math.max(
				ground + WOODS * smooth(0.2, 0.5, forest),
				chunk ? roofAt(chunk, x - index * CHUNK, z) : Number.NEGATIVE_INFINITY,
			);
		},
	};
}
