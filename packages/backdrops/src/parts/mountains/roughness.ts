/** What makes one place on a mountain unlike the next: numbers from a cell and a seed, and smooth noise of them. */

/** 0 up to 1 for a cell, the same for the same cell and seed. */
export function cellHash(x: number, y: number, seed: number) {
	let h = Math.imul(x, 0x8da6b343) ^ Math.imul(y, 0xd8163841) ^ seed;
	h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
	h = Math.imul(h ^ (h >>> 12), 0x297a2d39);
	return ((h ^ (h >>> 15)) >>> 0) / 4294967296;
}

/** Smooth noise, 0 to 1. */
export function valueNoise(x: number, y: number, seed: number) {
	const ix = Math.floor(x);
	const iy = Math.floor(y);
	const fx = x - ix;
	const fy = y - iy;
	const u = fx * fx * (3 - 2 * fx);
	const v = fy * fy * (3 - 2 * fy);
	const a = cellHash(ix, iy, seed);
	const b = cellHash(ix + 1, iy, seed);
	const c = cellHash(ix, iy + 1, seed);
	const d = cellHash(ix + 1, iy + 1, seed);
	return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

/** Octaves of it, 0 to 1, each turned so none lines up with the grid. */
export function layered(x: number, y: number, seed: number, octaves = 4) {
	let sum = 0;
	let amplitude = 0.5;
	let total = 0;
	for (let i = 0; i < octaves; i++) {
		sum += amplitude * valueNoise(x, y, seed + i * 101);
		total += amplitude;
		amplitude *= 0.5;
		[x, y] = [1.6 * x - 1.2 * y + 7.3, 1.2 * x + 1.6 * y - 3.1];
	}
	return sum / total;
}
