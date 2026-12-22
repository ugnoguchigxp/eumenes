import { random } from "../noise";
import { Mesh, ROUND, type V3 } from "./forms-mesh";
import { ringFaces } from "./outcrop";

/**
 * The corals that grow as one rounded body: a brain coral's even dome, a star coral's uneven one, a
 * knot of round-headed columns, and the boulder coral grown old and large. None has a flat face or an
 * edge, or it is taken for a painted stone. Their valleys, cups and polyps are the shader's.
 */

/** How far a body's face lies from the middle of its foot, and how deep in a crease it is there, 0 to 1. */
type Reach = (way: V3) => { far: number; crease: number };

/** The way out at `yaw`, `up` radians over level. */
const wayOut = (yaw: number, up: number): V3 => [
	Math.cos(yaw) * Math.cos(up),
	Math.sin(up),
	Math.sin(yaw) * Math.cos(up),
];

/** Dark in its creases and down where it meets the rock, paler over its crown. */
const tone = (up: number, crease: number) =>
	-0.34 * crease - 0.34 * Math.max(0, 1 - up / 0.5) + 0.1 * Math.sin(up);

/** A small dome of 96 faces: a crown of eight, then rings of sixteen down to its foot in the rock. */
function dome(reach: Reach) {
	const mesh = new Mesh();
	const ring = (count: number, up: number) =>
		Array.from({ length: count }, (_, k) => {
			const way = wayOut((k / count) * Math.PI * 2, up);
			const { far, crease } = reach(way);
			return mesh.point(
				way[0] * far,
				way[1] * far,
				way[2] * far,
				tone(up, crease),
			);
		});
	const top = mesh.point(0, reach([0, 1, 0]).far, 0, 0.1);
	const crown = ring(8, 1.06);
	const rings = [ring(16, 0.66), ring(16, 0.3), ring(16, 0)];
	mesh.fan(crown, top);
	// From eight points to sixteen: each of the eight over three of theirs.
	const wide = rings[0]!;
	for (let k = 0; k < 8; k++) {
		const [here, next] = [crown[k]!, crown[(k + 1) % 8]!];
		const [a, b, c] = [2 * k, 2 * k + 1, (2 * k + 2) % 16];
		mesh.face(wide[a]!, here, wide[b]!);
		mesh.face(wide[b]!, here, next);
		mesh.face(wide[b]!, next, wide[c]!);
	}
	for (let i = 1; i < rings.length; i++) mesh.band(rings[i]!, rings[i - 1]!);
	return mesh.geometry({ crease: ROUND });
}

/** Balls of radius `r` about points of a body, run softly into one another and into its core. */
function grownTogether(
	core: number,
	balls: readonly { at: V3; r: number }[],
	/** The higher, the sharper the creases between them. */
	sharp: number,
): Reach {
	return (way) => {
		const reaches = [core];
		for (const { at, r } of balls) {
			const near = way[0] * at[0] + way[1] * at[1] + way[2] * at[2];
			const under =
				near * near - (at[0] ** 2 + at[1] ** 2 + at[2] ** 2) + r * r;
			if (under > 0) reaches.push(near + Math.sqrt(under));
		}
		const most = Math.max(...reaches);
		// Each one's say, the furthest's being 1.
		const says = reaches.map((reach) => Math.max(0, reach / most) ** sharp);
		const all = says.reduce((sum, say) => sum + say, 0);
		return {
			far: most * all ** (1 / sharp),
			crease: Math.min(1, Math.max(0, (all - 1) / 1.6)),
		};
	};
}

/** Balls all over a dome, `count` of them, `out` from the middle of its foot. */
function overDome(
	seed: number,
	count: number,
	out: readonly [number, number],
	r: readonly [number, number],
) {
	const next = random(seed);
	return Array.from({ length: count }, (_, k) => {
		const up = Math.asin(1 - ((k + 0.5) / count) * 0.94);
		const way = wayOut(k * 2.39996 + (next() - 0.5) * 0.7, up);
		const far = out[0] + (out[1] - out[0]) * next();
		return {
			at: [way[0] * far, way[1] * far, way[2] * far] as V3,
			r: r[0] + (r[1] - r[0]) * next(),
		};
	});
}

/** A brain coral: an even dome out of round, broad on the rock. */
export const brain = () =>
	dome(([x, y, z]) => {
		const yaw = Math.atan2(z, x);
		const side = Math.hypot(x, z);
		return {
			far:
				0.5 *
				(1 +
					side *
						(0.08 * Math.cos(2 * yaw + 0.6) +
							0.06 * Math.cos(3 * yaw + 2.1) +
							0.04 * Math.cos(5 * yaw + 0.4)) -
					0.07 * y ** 4),
			crease: 0,
		};
	});

/** A star coral: a broad mound that swells here and there. */
export const starCoral = () =>
	dome(grownTogether(0.4, overDome(613, 9, [0.25, 0.35], [0.14, 0.21]), 15));

/** Columns with round heads, standing close from one foot, the tallest in the middle. */
export function knobs() {
	const mesh = new Mesh();
	const next = random(271);
	const count = 7;
	for (let k = 0; k < count; k++) {
		const out = 0.35 * Math.sqrt(k / (count - 1));
		const yaw = k * 2.39996 + (next() - 0.5) * 0.5;
		const r = 0.155 + 0.045 * next();
		const high = 0.62 - 0.85 * out ** 1.4 + (next() - 0.5) * 0.1;
		const [x, z] = [Math.cos(yaw) * out, Math.sin(yaw) * out];
		const rings = (
			[
				[0.8, 0, -0.56],
				[1.04, high - 0.95 * r, -0.14],
				[0.74, high - 0.3 * r, 0.06],
			] as const
		).map(([wide, y, shade], i) =>
			mesh.ring(
				// Leaning out from the middle as it climbs.
				[x * (1 + 0.18 * i), y, z * (1 + 0.18 * i)],
				6,
				() => [r * wide * (0.93 + 0.14 * next()), 0],
				yaw + i * 0.5,
				shade,
			),
		);
		mesh.band(rings[0]!, rings[1]!);
		mesh.band(rings[1]!, rings[2]!);
		mesh.fan(rings[2]!, mesh.point(x * 1.38, high, z * 1.38, 0.14));
	}
	return mesh.geometry({ crease: ROUND });
}

/** A boulder coral grown old: a great helmet, all over low swellings run into one another. */
export function massive() {
	const mesh = new Mesh();
	const reach = grownTogether(
		0.41,
		overDome(2203, 24, [0.27, 0.33], [0.15, 0.19]),
		16,
	);
	// Rows from the crown down to the rock, each four points more round than the one above.
	const rows = 12;
	for (let i = 0; i <= rows; i++) {
		const up = (1 - i / rows) * (Math.PI / 2);
		for (let k = 0; k < Math.max(1, 4 * i); k++) {
			const way = wayOut((k / Math.max(1, 4 * i)) * Math.PI * 2, up);
			const { far, crease } = reach(way);
			// Its foot is drawn in, so that it overhangs the rock a little.
			const r = far * (i < rows ? 1 : 0.92);
			mesh.point(way[0] * r, way[1] * r, way[2] * r, tone(up, crease));
		}
	}
	const faces = ringFaces(rows, 4);
	for (let f = 0; f < faces.length; f += 3)
		mesh.face(faces[f]!, faces[f + 1]!, faces[f + 2]!);
	return mesh.geometry({ crease: ROUND });
}
