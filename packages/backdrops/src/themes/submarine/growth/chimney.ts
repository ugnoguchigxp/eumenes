import { noise2 } from "../noise";
import { Mesh, type Shade, type V3 } from "./forms-mesh";

/**
 * A vent's chimney: a crooked spire of sinter, knobbed all over, with shelves standing out to one
 * side and another, banded dark and ochre, narrowing to an open throat.
 */
export function chimney() {
	const mesh = new Mesh();
	// Height and radius up it, for a width of about one; `shelf` is how far a ledge stands out,
	// its sign telling to which side. The last two rows go down into the throat.
	const profile: [y: number, r: number, shelf: number][] = [
		[0, 0.5, 0],
		[0.09, 0.42, 0],
		[0.2, 0.34, 0],
		[0.36, 0.31, 0],
		[0.52, 0.3, 0],
		[0.66, 0.28, 0],
		[0.71, 0.3, 0.36],
		[0.79, 0.29, 0.3],
		[0.88, 0.26, 0.1],
		[1.06, 0.245, 0],
		[1.24, 0.25, 0],
		[1.42, 0.22, 0],
		[1.55, 0.2, 0],
		[1.59, 0.22, -0.3],
		[1.72, 0.19, -0.14],
		[1.9, 0.165, 0],
		[2.12, 0.17, 0],
		[2.34, 0.14, 0],
		[2.6, 0.135, 0],
		[2.55, 0.075, 0],
		[2.34, 0.05, 0],
	];
	const around = 22;
	const loops = profile.map(([y, r, shelf], i) => {
		const throat = i >= profile.length - 2;
		// A shelf's underside is the row below where it first stands out.
		const under = profile[i + 1]?.[2] && !shelf;
		const centre: V3 = [
			0.13 * Math.sin(y * 2.1),
			y * 1.3,
			0.09 * Math.sin(y * 3.3 + 1),
		];
		const out = (a: number) =>
			Math.max(0, Math.cos(a - (shelf > 0 ? 0.7 : 3.7))) ** 2;
		return mesh.ring(
			centre,
			around,
			(k, a) => {
				const knob = noise2(k * 0.55 + 0.3, y * 5, 41) - 0.5;
				const lumpy = throat ? 1 : 1 + knob * 0.6;
				return [
					r * lumpy + Math.abs(shelf) * out(a),
					(noise2(k * 0.8, y * 4, 43) - 0.5) * (i ? 0.11 : 0),
				];
			},
			0,
			(k): Shade => {
				if (throat) return -0.75;
				if (under) return -0.45;
				const band = noise2(y * 4.5, k * 0.16, 47);
				if (band > 0.56) return [0.34, 0.08, -0.3];
				return (noise2(k * 0.7, y * 7, 49) - 0.62) * 0.7 - (i ? 0 : 0.2);
			},
		);
	});
	for (let i = 1; i < loops.length; i++) mesh.band(loops[i - 1]!, loops[i]!);
	return mesh.geometry();
}
