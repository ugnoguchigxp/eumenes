const skew = 1 / 3;
const unskew = 1 / 6;
/** The twelve edge directions of a cube, three numbers each. */
const edges = new Int8Array([
	1, 1, 0, -1, 1, 0, 1, -1, 0, -1, -1, 0, 1, 0, 1, -1, 0, 1, 1, 0, -1, -1, 0,
	-1, 0, 1, 1, 0, -1, 1, 0, 1, -1, 0, -1, -1,
]);

/**
 * Smooth noise in three dimensions (simplex), about -1 to 1. The same seed always gives the same
 * field, so a flight of ribbons can be repeated exactly.
 */
export function createNoise(seed: number) {
	const order = Uint8Array.from({ length: 256 }, (_, i) => i);
	let state = (Math.floor(seed) >>> 0) + 1;
	for (let i = 255; i > 0; i--) {
		state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
		const j = state % (i + 1);
		const held = order[i]!;
		order[i] = order[j]!;
		order[j] = held;
	}
	const table = new Uint8Array(512);
	for (let i = 0; i < 512; i++) table[i] = order[i & 255]!;

	function corner(
		i: number,
		j: number,
		k: number,
		x: number,
		y: number,
		z: number,
	) {
		const near = 0.6 - x * x - y * y - z * z;
		if (near <= 0) return 0;
		const edge =
			(table[(i & 255) + table[(j & 255) + table[k & 255]!]!]! % 12) * 3;
		return (
			near *
			near *
			near *
			near *
			(edges[edge]! * x + edges[edge + 1]! * y + edges[edge + 2]! * z)
		);
	}

	return (x: number, y: number, z: number) => {
		const s = (x + y + z) * skew;
		const i = Math.floor(x + s);
		const j = Math.floor(y + s);
		const k = Math.floor(z + s);
		const t = (i + j + k) * unskew;
		const x0 = x - i + t;
		const y0 = y - j + t;
		const z0 = z - k + t;
		// Which of the six tetrahedra of the cell the point is in.
		const xy = x0 >= y0;
		const yz = y0 >= z0;
		const xz = x0 >= z0;
		const i1 = xy && xz ? 1 : 0;
		const j1 = !xy && yz ? 1 : 0;
		const k1 = !xz && !yz ? 1 : 0;
		const i2 = xy || xz ? 1 : 0;
		const j2 = !xy || yz ? 1 : 0;
		const k2 = !xz || !yz ? 1 : 0;
		return (
			32 *
			(corner(i, j, k, x0, y0, z0) +
				corner(
					i + i1,
					j + j1,
					k + k1,
					x0 - i1 + unskew,
					y0 - j1 + unskew,
					z0 - k1 + unskew,
				) +
				corner(
					i + i2,
					j + j2,
					k + k2,
					x0 - i2 + 2 * unskew,
					y0 - j2 + 2 * unskew,
					z0 - k2 + 2 * unskew,
				) +
				corner(
					i + 1,
					j + 1,
					k + 1,
					x0 - 1 + 3 * unskew,
					y0 - 1 + 3 * unskew,
					z0 - 1 + 3 * unskew,
				))
		);
	};
}
