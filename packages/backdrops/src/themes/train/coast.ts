import { createRandom } from "../../parts/backdrop-gl";
import { Kind, shade, type Writer } from "../../parts/buildings/writer";
import { mix } from "../../parts/vector";
import { scatter } from "../../parts/rocks/scatter";
import type { Rock } from "../../parts/rocks/surface";
import { noise2, WATER, type Land } from "./land";

/** Metres from the line past which nothing is built at the shore. */
const FAR = 900;
/** Rocks further out than this stand in water: only their tops, a little under its face, count. */
const SHALLOW = WATER - 0.9;

/** Rocks along the water's edge (../../parts/rocks), fallen together or grown out of the shore; x from `from`. */
export function shoreRocks(land: Land, from: number, to: number): Rock[] {
	if (!(land.shore((from + to) / 2) < FAR)) return [];
	const random = createRandom(land.seed * 31 + Math.round(from) * 7 + 5);
	const ground = (x: number, z: number) =>
		Math.max(land.height(x + from, z), SHALLOW);
	const rocks: Rock[] = [];
	for (let x = from + random() * 12; x < to; x += 10 + random() * 16) {
		const edge = land.shore(x);
		if (!Number.isFinite(edge) || random() < 0.4) continue;
		const z = -(edge + (random() - 0.3) * 18);
		const y = land.height(x, z);
		if (y > 2 || y < WATER - 3) continue;
		const how = random();
		rocks.push(
			...scatter({
				kind: "granite",
				pattern: how < 0.5 ? "heap" : how < 0.8 ? "outcrop" : "single",
				at: [x - from, z],
				across: how < 0.8 ? mix(5, 10, random()) : mix(2, 5, random()),
				ground,
				random,
			}),
		);
	}
	return rocks;
}

/**
 * What stands where the land meets the sea, and the gate of a shrine's grove among the fields:
 * built whole in the town's chunks (see city.ts). Answers the blocks before the breakwaters, as
 * ./breakwater.ts draws them.
 */
export function coast(
	out: Writer,
	land: Land,
	from: number,
	to: number,
	random: () => number,
): number[] {
	const blocks: number[] = [];
	const middle = (from + to) / 2;
	const edge = land.shore(middle);
	if (Number.isFinite(edge) && edge < FAR) {
		// Now and then a breakwater out in the water, with blocks heaped on its sea side.
		if (random() < 0.3) {
			const length = 50 + random() * 60;
			const z = -(edge + 50 + random() * 120);
			const x = middle - from;
			if (land.height(middle, z) < WATER - 2) {
				out.put(
					"box",
					[x, WATER - 3, z, 0],
					[length, 5.2, 4, Kind.plain],
					[0.6, 0.6, 0.58],
				);
				for (let along = -length / 2 + 2; along < length / 2 - 2; along += 2.4)
					blocks.push(
						x + along,
						WATER + 0.6,
						z - 3 - random() * 0.6,
						random() * 6,
						1.3,
						1.1,
						1.3,
						...shade([0.56, 0.56, 0.54], random, 0.06),
					);
			}
		}
	}
	// The gate of a shrine's grove, at the edge of the cedars standing among the fields.
	for (let d = 60; d < 320 && random() < 0.85; d += 40) {
		const x = middle + (random() - 0.5) * 40;
		const z = -d;
		const column = land.column(x);
		const y = land.height(x, z, column);
		const cover = land.cover(x, z, y, column);
		if (
			cover.farm < 0.3 ||
			noise2(land.seed + 55, x / 70, (z + 14) / 70) < 0.88
		)
			continue;
		if (noise2(land.seed + 55, x / 70, z / 70) > 0.86) continue;
		torii(out, x - from, z, y);
		break;
	}
	return blocks;
}

/** Two posts, a lintel and a top beam, in a muted red. */
function torii(out: Writer, x: number, z: number, y: number) {
	const red = [0.62, 0.36, 0.32];
	for (const side of [-1.6, 1.6])
		out.put(
			"cylinder",
			[x + side, y, z, 0],
			[0.35, 4.2, 0.35, Kind.plain],
			red,
		);
	out.put("box", [x, y + 3.3, z, 0], [3.9, 0.25, 0.25, Kind.plain], red);
	out.put(
		"box",
		[x, y + 4.1, z, 0],
		[4.8, 0.35, 0.4, Kind.plain],
		[0.3, 0.28, 0.27],
	);
}
