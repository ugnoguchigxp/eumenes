/**
 * The noise the sea floor is made of, written twice: in TypeScript, where the voyage needs the
 * height of the ground under the boat and the things that stand on it, and in GLSL, where the
 * ground is drawn. Both use the same integer hash, so the two agree to within float rounding.
 */

/** Cell coordinates are shifted by this so they stay positive in both languages. */
const OFFSET = 1 << 20;

/** An integer hash (Chris Wellons' lowbias32): the same bits in JavaScript and in GLSL. */
export function hashU(value: number) {
	let x = value >>> 0;
	x ^= x >>> 16;
	x = Math.imul(x, 0x7feb352d);
	x ^= x >>> 15;
	x = Math.imul(x, 0x846ca68b);
	x ^= x >>> 16;
	return x >>> 0;
}

/** 0 up to 1 for one cell of the grid. */
export function hash2(ix: number, iy: number, seed: number) {
	const x = (ix + OFFSET) >>> 0;
	const y = (iy + OFFSET) >>> 0;
	return (
		hashU(
			((Math.imul(x, 1597334677) ^ Math.imul(y, 3812015801)) + seed) >>> 0,
		) / 4294967295
	);
}

/** Two numbers mixed into one well-spread seed. */
export function mixSeed(a: number, b: number) {
	return hashU((Math.imul(a >>> 0, 0x9e3779b1) ^ hashU(b >>> 0)) >>> 0);
}

/** The same numbers for the same seed, each from 0 up to 1. */
export function random(seed: number) {
	let state = hashU(seed) || 1;
	return () => {
		state = hashU((state + 0x6d2b79f5) >>> 0);
		return state / 4294967296;
	};
}

const fade = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);

/** Smooth value noise, 0 up to 1. */
export function noise2(x: number, y: number, seed: number) {
	const ix = Math.floor(x);
	const iy = Math.floor(y);
	const fx = fade(x - ix);
	const fy = fade(y - iy);
	const a = hash2(ix, iy, seed);
	const b = hash2(ix + 1, iy, seed);
	const c = hash2(ix, iy + 1, seed);
	const d = hash2(ix + 1, iy + 1, seed);
	return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
}

/** Four octaves of value noise, 0 up to about 1. */
export function fbm2(x: number, y: number, seed: number) {
	let sum = 0;
	let amplitude = 0.5;
	let scale = 1;
	for (let i = 0; i < 4; i++) {
		sum += amplitude * noise2(x * scale + i * 17.3, y * scale - i * 9.1, seed);
		scale *= 2.03;
		amplitude *= 0.5;
	}
	return sum / 0.9375;
}

/** Sharp crests where the noise crosses its middle: rock ridges and dunes. */
export function ridge2(x: number, y: number, seed: number) {
	const n = noise2(x, y, seed) * 2 - 1;
	const m = noise2(x * 2.1 + 5.2, y * 2.1 - 3.7, seed) * 2 - 1;
	return (1 - Math.abs(n)) ** 2 * 0.7 + (1 - Math.abs(m)) ** 2 * 0.3;
}

/** The same functions in GLSL 3.00, for the ground and the things drawn on it. */
export const noiseGlsl = /* glsl */ `
uint hashU(uint x) {
	x ^= x >> 16u;
	x *= 0x7feb352du;
	x ^= x >> 15u;
	x *= 0x846ca68bu;
	x ^= x >> 16u;
	return x;
}
float hash2(ivec2 cell, uint seed) {
	uint x = uint(cell.x + ${OFFSET});
	uint y = uint(cell.y + ${OFFSET});
	return float(hashU(((x * 1597334677u) ^ (y * 3812015801u)) + seed)) / 4294967295.0;
}
float fade1(float t) { return t * t * t * (t * (t * 6.0 - 15.0) + 10.0); }
float noise2(vec2 p, uint seed) {
	vec2 i = floor(p);
	vec2 f = p - i;
	ivec2 c = ivec2(i);
	float a = hash2(c, seed);
	float b = hash2(c + ivec2(1, 0), seed);
	float d0 = hash2(c + ivec2(0, 1), seed);
	float e = hash2(c + ivec2(1, 1), seed);
	float fx = fade1(f.x);
	float fy = fade1(f.y);
	return a + (b - a) * fx + (d0 - a) * fy + (a - b - d0 + e) * fx * fy;
}
float fbm2(vec2 p, uint seed) {
	float sum = 0.0;
	float amplitude = 0.5;
	float scale = 1.0;
	for (int i = 0; i < 4; i++) {
		float k = float(i);
		sum += amplitude * noise2(p * scale + vec2(k * 17.3, -k * 9.1), seed);
		scale *= 2.03;
		amplitude *= 0.5;
	}
	return sum / 0.9375;
}
float ridge2(vec2 p, uint seed) {
	float n = noise2(p, seed) * 2.0 - 1.0;
	float m = noise2(p * 2.1 + vec2(5.2, -3.7), seed) * 2.0 - 1.0;
	float a = 1.0 - abs(n);
	float b = 1.0 - abs(m);
	return a * a * 0.7 + b * b * 0.3;
}
`;
