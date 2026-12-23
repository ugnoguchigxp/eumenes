/**
 * Gradient noise laid in square tiles, written twice: here, for heights the page asks for, and in
 * GLSL, for what is drawn. Places are kept as a tile and a position in it, so the numbers stay small
 * however far out they lie: each noise has a whole number of cells to a tile, and its cells are
 * counted from the tile's.
 */
/** Metres a side of a tile of land. */
export const TILE = 4096;

/** One layer of noise: cells to a tile and metres of height. */
export type Octave = { m: number; a: number };

/** The same 32 bits for the same cell, here and in GLSL (unsigned arithmetic). */
export function hash(x: number, y: number) {
	let h = (Math.imul(x, 0x8da6b343) ^ Math.imul(y, 0xd8163841)) >>> 0;
	h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d) >>> 0;
	h = Math.imul(h ^ (h >>> 12), 0x297a2d39) >>> 0;
	return (h ^ (h >>> 15)) >>> 0;
}

function grad(ix: number, iy: number): [number, number] {
	const h = hash(ix, iy);
	return [(h & 0xffff) / 32767.5 - 1, (h >>> 16) / 32767.5 - 1];
}

/**
 * Gradient noise with `m` cells to a tile, at `x`, `z` metres into the tile `tx`, `tz`: its value,
 * then its slope per metre in x and z (the same sums as `noised` in GLSL).
 */
export function noised(
	x: number,
	z: number,
	tx: number,
	tz: number,
	m: number,
): [number, number, number] {
	const cell = TILE / m;
	const px = x / cell;
	const pz = z / cell;
	const fx0 = Math.floor(px);
	const fz0 = Math.floor(pz);
	const fx = px - fx0;
	const fz = pz - fz0;
	const ix = fx0 + tx * m;
	const iz = fz0 + tz * m;
	const ga = grad(ix, iz);
	const gb = grad(ix + 1, iz);
	const gc = grad(ix, iz + 1);
	const gd = grad(ix + 1, iz + 1);
	const va = ga[0] * fx + ga[1] * fz;
	const vb = gb[0] * (fx - 1) + gb[1] * fz;
	const vc = gc[0] * fx + gc[1] * (fz - 1);
	const vd = gd[0] * (fx - 1) + gd[1] * (fz - 1);
	const ux = fx * fx * fx * (fx * (fx * 6 - 15) + 10);
	const uz = fz * fz * fz * (fz * (fz * 6 - 15) + 10);
	const dux = 30 * fx * fx * (fx * (fx - 2) + 1);
	const duz = 30 * fz * fz * (fz * (fz - 2) + 1);
	const k = va - vb - vc + vd;
	const v = va + ux * (vb - va) + uz * (vc - va) + ux * uz * k;
	const d = [0, 1].map(
		(i) =>
			ga[i]! +
			ux * (gb[i]! - ga[i]!) +
			uz * (gc[i]! - ga[i]!) +
			ux * uz * (ga[i]! - gb[i]! - gc[i]! + gd[i]!),
	);
	const dx = d[0]! + dux * (uz * k + vb - va);
	const dz = d[1]! + duz * (ux * k + vc - va);
	return [v, dx / cell, dz / cell];
}

/** Gradient noise with `m` cells to a tile, at `x`, `z` metres into the tile `tx`, `tz`. */
export function noise(x: number, z: number, tx: number, tz: number, m: number) {
	return noised(x, z, tx, tz, m)[0];
}

/**
 * GLSL noise laid in square tiles `tile` metres across: `vec3 noisedIn(vec2 q, int m, ivec2 t)`,
 * gradient noise with m cells to a tile at q (metres into the tile t): its value, then its slope
 * per metre. Counted from the tile, so it stays fine however far out the place lies, and no seam
 * shows where two tiles meet.
 */
export const tiledNoiseGlsl = (tile: number) => /* glsl */ `
const float TILE = ${tile.toFixed(1)};
uint hash2(ivec2 p) {
	uint h = (uint(p.x) * 0x8da6b343u) ^ (uint(p.y) * 0xd8163841u);
	h = (h ^ (h >> 15u)) * 0x2c1b3c6du;
	h = (h ^ (h >> 12u)) * 0x297a2d39u;
	return h ^ (h >> 15u);
}
vec2 grad2(ivec2 p) {
	uint h = hash2(p);
	return vec2(float(h & 0xffffu), float(h >> 16u)) / 32767.5 - 1.0;
}
vec3 noisedIn(vec2 q, int m, ivec2 tile) {
	float cell = TILE / float(m);
	vec2 x = q / cell;
	vec2 fl = floor(x);
	vec2 f = x - fl;
	ivec2 i = ivec2(fl) + tile * m;
	vec2 ga = grad2(i);
	vec2 gb = grad2(i + ivec2(1, 0));
	vec2 gc = grad2(i + ivec2(0, 1));
	vec2 gd = grad2(i + ivec2(1, 1));
	float va = dot(ga, f);
	float vb = dot(gb, f - vec2(1.0, 0.0));
	float vc = dot(gc, f - vec2(0.0, 1.0));
	float vd = dot(gd, f - vec2(1.0, 1.0));
	vec2 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
	vec2 du = 30.0 * f * f * (f * (f - 2.0) + 1.0);
	float k = va - vb - vc + vd;
	float v = va + u.x * (vb - va) + u.y * (vc - va) + u.x * u.y * k;
	vec2 d = ga + u.x * (gb - ga) + u.y * (gc - ga) + u.x * u.y * (ga - gb - gc + gd)
		+ du * (u.yx * k + vec2(vb, vc) - va);
	return vec3(v, d / cell);
}
`;

/**
 * The same for land in tiles of TILE metres, places counted from the corner of the tile `uNoiseTile`:
 * `vec3 noised(vec2 q, int m)`; and `sided`, laid on surfaces however steep.
 */
export const landNoiseGlsl = /* glsl */ `
${tiledNoiseGlsl(TILE)}
uniform ivec2 uNoiseTile;
vec3 noised(vec2 q, int m) {
	return noisedIn(q, m, uNoiseTile);
}
/**
 * Noise laid on a surface from three sides (on the ground, and on faces turned east-west and
 * north-south), so it does not stretch down steep faces: value, then its slope in x, y and z.
 */
vec4 sided(vec3 p, vec3 n, int m) {
	vec3 w = pow(abs(n), vec3(4.0));
	w /= w.x + w.y + w.z;
	vec4 r = vec4(0.0);
	if (w.y > 0.01) { vec3 a = noised(p.xz, m); r += w.y * vec4(a.x, a.y, 0.0, a.z); }
	if (w.x > 0.01) { vec3 a = noisedIn(p.zy, m, ivec2(uNoiseTile.y, 0)); r += w.x * vec4(a.x, 0.0, a.z, a.y); }
	if (w.z > 0.01) { vec3 a = noisedIn(p.xy, m, ivec2(uNoiseTile.x, 0)); r += w.z * vec4(a.x, a.y, a.z, 0.0); }
	return r;
}
`;

/** Turns n by a height pattern whose slope is `slope` (per metre, in x and z). */
export const bendGlsl = /* glsl */ `
vec3 bent(vec3 n, vec2 slope) {
	return normalize(n + vec3(-slope.x, 0.0, -slope.y));
}
/** Turns n by a height pattern laid on the surface, whose slope in 3D is \`slope\`. */
vec3 bent3(vec3 n, vec3 slope) {
	return normalize(n - (slope - dot(slope, n) * n));
}
/** How much of a pattern of this wavelength (metres) still shows, given the pixel's footprint. */
float shows(float wavelength, float footprint) {
	return 1.0 - smoothstep(0.15, 0.35, footprint / wavelength);
}
`;
