/**
 * The noise corrosion is made of: the corners of a grid of tetrahedra, each with a height and a lean
 * of its own, run smoothly together. (A cubic grid shows: its spots come out square.) It is read at a
 * place in space and not on a face, so it needs no texture coordinates and shows no seam. One corner
 * holds four of each, so one look gives four patterns that have nothing to do with one another.
 * Written twice, the same to within rounding: in GLSL, and in TypeScript for the first of the four,
 * which says where barnacles gather.
 */
const HASH = [0x8da6b343, 0xd8163841, 0xcb1ab31f, 0x9e3779b1] as const;
const STIR = [0x2c1b3c6d, 0x297a2d39, 0x5bd1e995] as const;
/** How far a corner leans, against how high it stands. */
const LEAN = 1.6;
/** So that right at a corner its own height counts whole. */
const GAIN = 4;

function corner(x: number, y: number, z: number, seed: number) {
	let h =
		Math.imul(x, HASH[0]) ^
		Math.imul(y, HASH[1]) ^
		Math.imul(z, HASH[2]) ^
		Math.imul(seed, HASH[3]);
	h = Math.imul(h ^ (h >>> 15), STIR[0]);
	h = Math.imul(h ^ (h >>> 12), STIR[1]);
	h ^= h >>> 15;
	const g = Math.imul(h, STIR[2]);
	return { high: h & 255, lean: (g ^ (g >>> 13)) >>> 0 };
}

/** The first of the four patterns at a place, 0 to 1. */
export function corrosionField(x: number, y: number, z: number, seed: number) {
	const skew = (x + y + z) / 3;
	const whole = [x + skew, y + skew, z + skew].map(Math.floor);
	const [i, j, k] = whole as [number, number, number];
	const back = (i + j + k) / 6;
	const at = [x - i + back, y - j + back, z - k + back] as const;
	// The way from the first corner to the last goes along the longest first.
	// (Where all are alike one of them must still be first, or a corner counts twice.)
	const over = [at[0] >= at[1], at[1] >= at[2], at[2] > at[0]].map(Number);
	const [a, b, c] = over as [number, number, number];
	const [d, e, f] = [1 - a, 1 - b, 1 - c];
	const steps = [
		[0, 0, 0],
		[Math.min(a, f), Math.min(b, d), Math.min(c, e)],
		[Math.max(a, f), Math.max(b, d), Math.max(c, e)],
		[1, 1, 1],
	] as const;
	let sum = 0.5;
	steps.forEach(([u, v, w], n) => {
		const [p, q, r] = [at[0] - u + n / 6, at[1] - v + n / 6, at[2] - w + n / 6];
		const near = Math.max(0, 0.5 - p * p - q * q - r * r);
		if (near <= 0) return;
		const { high, lean } = corner(i + u, j + v, k + w, seed);
		const slope = [lean, lean >>> 8, lean >>> 16].map(
			(byte) => (byte & 255) / 255 - 0.5,
		) as [number, number, number];
		sum +=
			GAIN *
			near *
			near *
			(high / 255 - 0.5 + LEAN * (slope[0] * p + slope[1] * q + slope[2] * r));
	});
	return Math.min(1, Math.max(0, sum));
}

const uint = (value: number) => `0x${value.toString(16)}u`;
export const corrosionNoiseGlsl = /* glsl */ `
uint corrosionHash(ivec3 c, uint seed) {
	uint h = (uint(c.x) * ${uint(HASH[0])}) ^ (uint(c.y) * ${uint(HASH[1])}) ^ (uint(c.z) * ${uint(HASH[2])}) ^ (seed * ${uint(HASH[3])});
	h = (h ^ (h >> 15u)) * ${uint(STIR[0])};
	h = (h ^ (h >> 12u)) * ${uint(STIR[1])};
	return h ^ (h >> 15u);
}
vec4 corrosionBytes(uint h) { return vec4(uvec4(h, h >> 8u, h >> 16u, h >> 24u) & 255u) / 255.0; }
/** What one corner adds: its four heights, and how the first two rise. */
void corrosionCorner(ivec3 c, vec3 x, uint seed, inout vec4 sum, inout vec3 rise1, inout vec3 rise2) {
	float t = max(0.0, 0.5 - dot(x, x));
	if (t <= 0.0) return;
	uint h = corrosionHash(c, seed);
	uint g = h * ${uint(STIR[2])};
	vec4 lean = (corrosionBytes(g ^ (g >> 13u)) - 0.5) * ${LEAN.toFixed(2)};
	vec4 high = corrosionBytes(h) - 0.5 + vec4(dot(lean.xyz, x), dot(lean.yzw, x), dot(lean.zwx, x), dot(lean.wxy, x));
	float w = ${GAIN.toFixed(1)} * t * t;
	vec3 dw = ${(-4 * GAIN).toFixed(1)} * t * x;
	sum += w * high;
	rise1 += dw * high.x + w * lean.xyz;
	rise2 += dw * high.y + w * lean.yzw;
}
/** Four patterns at a place, 0 to 1; 'rise1', 'rise2': how fast the first and second rise, and which way. */
vec4 corrosionFields(vec3 p, uint seed, out vec3 rise1, out vec3 rise2) {
	vec3 whole = floor(p + dot(p, vec3(1.0 / 3.0)));
	ivec3 c = ivec3(whole);
	vec3 x = p - whole + dot(whole, vec3(1.0 / 6.0));
	vec3 a = vec3(step(x.yz, x.xy), 1.0 - step(x.z, x.x));
	vec3 b = 1.0 - a;
	vec3 one = min(a.xyz, b.zxy);
	vec3 two = max(a.xyz, b.zxy);
	vec4 sum = vec4(0.5);
	rise1 = vec3(0.0);
	rise2 = vec3(0.0);
	corrosionCorner(c, x, seed, sum, rise1, rise2);
	corrosionCorner(c + ivec3(one), x - one + 1.0 / 6.0, seed, sum, rise1, rise2);
	corrosionCorner(c + ivec3(two), x - two + 1.0 / 3.0, seed, sum, rise1, rise2);
	corrosionCorner(c + 1, x - 0.5, seed, sum, rise1, rise2);
	return clamp(sum, 0.0, 1.0);
}
vec4 corrosionFields(vec3 p, uint seed) {
	vec3 rise1;
	vec3 rise2;
	return corrosionFields(p, seed, rise1, rise2);
}
/** One shell or blister, the nearest to a place in its own measure. */
struct CorrosionCell {
	/** How far from its middle, 1 at its foot; and the way out from there, along the face. */
	float far;
	vec3 way;
	/** Two numbers of its own, 0 to 1. */
	vec2 own;
};
/**
 * One at the most in each cube of a grid, as 'often' says, set on the face whose way is 'n'. 'rises': how
 * fast 'often' rises, for how often counts at its own middle, or it would be large at one side and small
 * at the other. Of the
 * eight cubes about 'p' the nearest, so that they differ in size, crowd and leave bare places. One
 * whose middle lies off the face, or where there are to be few, is smaller, down to none. None is cut
 * off: a cube not looked in is at least 1 less half the scatter away, 0.72, and none reaches further
 * than 0.35 off the face and 1.25 of the largest size, 0.5, along it.
 */
CorrosionCell corrosionCell(vec3 p, vec3 n, float often, vec3 rises, uint seed) {
	ivec3 base = ivec3(floor(p - 0.5));
	CorrosionCell found = CorrosionCell(9.0, vec3(0.0), vec2(0.0));
	for (int k = 0; k < 8; k++) {
		ivec3 c = base + ivec3(k & 1, (k >> 1) & 1, k >> 2);
		vec4 r = corrosionBytes(corrosionHash(c, seed));
		vec3 off = p - vec3(c) - 0.5 - (r.xyz - 0.5) * 0.56;
		float over = dot(off, n);
		float many = min(1.0, often - dot(rises, off - n * over));
		if (r.w >= many) continue;
		vec2 own = fract(r.w * vec2(91.3, 357.7) + r.x * 7.7);
		float size = mix(0.25, 0.5, own.x) * smoothstep(0.35, 0.2, abs(over)) * smoothstep(0.0, 0.15, many - r.w);
		if (size < 0.02) continue;
		off -= n * over;
		float far = length(off);
		if (far < found.far * size) found = CorrosionCell(far / size, off / max(far, 1e-5), own);
	}
	return found;
}
/** One of the many-sided pieces a face is cracked into, and the one across its nearest edge. */
struct CorrosionChip {
	/** A number of its own, 0 to 1, and its neighbour's. */
	float own;
	float next;
	/** How far the edge between them is, along the face, and which way. */
	float edge;
	vec3 way;
};
CorrosionChip corrosionChip(vec3 p, vec3 n, uint seed) {
	ivec3 base = ivec3(floor(p - 0.5));
	vec4 first = vec4(9.0);
	vec4 second = vec4(9.0);
	float near1 = 99.0;
	float near2 = 99.0;
	for (int k = 0; k < 8; k++) {
		ivec3 c = base + ivec3(k & 1, (k >> 1) & 1, k >> 2);
		vec4 r = corrosionBytes(corrosionHash(c, seed));
		// (Scattered farther, one in a cube not looked in would now and then be nearer, and cut the piece off straight.)
		vec3 to = vec3(c) + 0.5 + (r.xyz - 0.5) * 0.46 - p;
		float far = dot(to, to);
		if (far < near1) {
			second = first;
			near2 = near1;
			first = vec4(to, r.w);
			near1 = far;
		} else if (far < near2) {
			second = vec4(to, r.w);
			near2 = far;
		}
	}
	vec3 wall = normalize(second.xyz - first.xyz);
	float away = dot(0.5 * (first.xyz + second.xyz), wall);
	wall -= n * dot(wall, n);
	float leans = max(length(wall), 0.25);
	return CorrosionChip(first.w, second.w, away / leans, wall / leans);
}
`;
