import { noise2, WATER, type Land } from "./land";
import { Kind, shade, type Writer } from "./parts";

/**
 * What stands where the land meets the sea, and the gate of a shrine's grove among the fields:
 * built whole in the town's chunks (see city.ts).
 */
export function coast(
	out: Writer,
	land: Land,
	from: number,
	to: number,
	random: () => number,
) {
	const middle = (from + to) / 2;
	const edge = land.shore(middle);
	if (Number.isFinite(edge) && edge < 900) {
		// Rock outcrops along the water's edge: clusters of 2-4 angular boulders.
		for (let x = from + random() * 12; x < to; x += 10 + random() * 16) {
			const at = land.shore(x);
			if (!Number.isFinite(at) || random() < 0.4) continue;
			const z = -(at + (random() - 0.3) * 18);
			const y = land.height(x, z);
			if (y > 2 || y < WATER - 3) continue;
			const count = 2 + Math.floor(random() * 3);
			for (let k = 0; k < count; k++) {
				const spread = k === 0 ? 0 : 1.4 + random() * 2.4;
				const ang = random() * Math.PI * 2;
				const rx = x + Math.cos(ang) * spread;
				const rz = z + Math.sin(ang) * spread;
				const ry = land.height(rx, rz);
				const r = (k === 0 ? 1.4 + random() * 2.2 : 0.7 + random() * 1.4);
				out.put(
					"blob",
					[rx - from, Math.max(ry, WATER - 0.9) + r * 0.14, rz, random() * 6],
					[r * (1.1 + random() * 0.5), r * (0.58 + random() * 0.35), r * (0.9 + random() * 0.4), Kind.plain],
					shade([0.38, 0.37, 0.36], random, 0.12),
					Math.floor(random() * 997),
				);
			}
		}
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
					out.put(
						"blob",
						[x + along, WATER + 0.6, z - 3 - random() * 0.6, random() * 6],
						[1.3, 1.1, 1.3, Kind.plain],
						shade([0.56, 0.56, 0.54], random, 0.06),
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
