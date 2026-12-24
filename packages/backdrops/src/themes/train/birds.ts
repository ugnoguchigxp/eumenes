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
/** What a chunk holds may stand out over its ends so far. */
const OVER = 60;
const COLUMNS = (CHUNK + 2 * OVER) / CELL;
/** Metres round a house that birds take as part of it. */
const ROOM = 3;

const square = (v: number, most: number) =>
	Math.min(most - 1, Math.max(0, Math.floor(v / CELL)));
/** The highest roof, tank or chimney in each square of a chunk's town. */
export function roofs({
	works,
	...town
}: Pick<Chunk, "box" | "prism" | "cylinder" | "works">) {
	const tops = new Float32Array(COLUMNS * BACK).fill(Number.NEGATIVE_INFINITY);
	const stand = (x: number, z: number, reach: number, top: number) => {
		if (z > FRONT) return;
		const last = [
			square(FRONT - z + reach, BACK),
			square(OVER + x + reach, COLUMNS),
		] as const;
		for (let k = square(FRONT - z - reach, BACK); k <= last[0]; k++)
			for (let c = square(OVER + x - reach, COLUMNS); c <= last[1]; c++) {
				const at = k * COLUMNS + c;
				tops[at] = Math.max(tops[at]!, top);
			}
	};
	for (const shape of ["box", "prism", "cylinder"] as const) {
		const values = town[shape];
		for (let i = 0; i < values.length; i += STRIDE) {
			const [x, base, z, turn, wide, tall, deep] = values.subarray(i, i + 7);
			// Turned about y either way, it stands within this of its middle.
			const reach = Math.hypot(wide!, deep!) / 2 + ROOM;
			if (shape === "prism" || Math.abs(turn!) < 0.02) {
				stand(x!, z!, reach, base! + tall!);
				continue;
			}
			// Laid over, it goes from its foot along the line, and so high.
			const [along, up] = [-Math.sin(turn!) * tall!, Math.cos(turn!) * tall!];
			const parts = Math.max(1, Math.ceil(Math.abs(along) / CELL));
			for (let k = 0; k <= parts; k++)
				stand(
					x! + (along * k) / parts,
					z!,
					reach,
					base! +
						Math.max(0, (up * Math.min(k + 1, parts)) / parts) +
						wide! / 2,
				);
		}
	}
	const { position } = works;
	for (let i = 0; i < position.length; i += 3)
		stand(position[i]!, position[i + 2]!, ROOM, position[i + 1]!);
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
	const c = Math.floor((x + OVER) / CELL);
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
			let top = ground + WOODS * smooth(0.2, 0.5, forest);
			for (const at of [index - 1, index, index + 1]) {
				const chunk = chunkAt(at);
				if (chunk) top = Math.max(top, roofAt(chunk, x - at * CHUNK, z));
			}
			return top;
		},
	};
}
