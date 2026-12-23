import type { Paving } from "./kinds";

/**
 * What a path is laid with, each a function of GLSL that answers a `Surface`: its colour, how it
 * tilts, how it shines. The light is put on afterwards (./glsl.ts). A place is told by `p` (metres
 * along the path and across it, right positive) and, for a way for feet, `v` (metres from its one
 * edge) and `out1` (0 at its middle to 1 at its edges).
 */
export const surfaceGlsl = /* glsl */ `
struct Surface {
	vec3 colour;
	/** How it tilts, along the path and across it: metres up to a metre on. */
	vec2 tilt;
	/** How far it shines in the sun. */
	float gloss;
	/** How far its wet skin is a mirror. */
	float mirror;
	/** How many of its grains catch the sun, one by one. */
	float glints;
};
/** Metres of the path, across it and along it, that a pixel covers, and the larger of the two. */
float du;
float ds;
float pixel;
/** How much of the fine detail a pixel can still show: none past a few centimetres a pixel. */
float fine;
float middling;
/** Whether \`v\` grows to the path's right, 1, or to its left, -1. */
float rising = 1.0;
void lookFrom(vec2 p) {
	du = max(fwidth(p.y), 1e-3);
	ds = max(fwidth(p.x), 1e-3);
	pixel = max(du, ds);
	fine = 1.0 - smoothstep(0.004, 0.02, pixel);
	middling = 1.0 - smoothstep(0.02, 0.09, pixel);
}
float band(float x, float from, float to, float blur) {
	return smoothstep(from - blur, from + blur, x) * (1.0 - smoothstep(to - blur, to + blur, x));
}
/** Exact box-filtered coverage of periodic joints (width on each side of joint center): zero moiré at any grazing angle. */
float joints(float s, float period, float width, float ds) {
	float duty = clamp((width * 2.0) / period, 0.0, 1.0);
	float fw = max(ds / period, 1e-4);
	float x = s / period + 0.5 * duty;
	float a = x - 0.5 * fw;
	float b = x + 0.5 * fw;
	float ia = floor(a) * duty + min(fract(a), duty);
	float ib = floor(b) * duty + min(fract(b), duty);
	return clamp((ib - ia) / fw, 0.0, 1.0);
}
/**
 * How steeply the sides of those joints fall and rise again, for a groove 1 deep: from the joints'
 * own shape, averaged over the pixel. (dFdx would give each four pixels one slope, in steps.)
 */
float groove(float s, float period, float width, float ds) {
	return (joints(s + 0.5 * ds, period, width, ds) - joints(s - 0.5 * ds, period, width, ds)) / ds;
}
/** Stones in their binder at \`scale\` a metre: Nyquist-faded shade (x) and mask (y). */
vec2 stones(vec2 q, float scale, float pixel) {
	float vis = 1.0 - smoothstep(0.14, 0.34, pixel * scale);
	if (vis <= 0.001) return vec2(0.5, 0.0);
	vec2 g = q * scale;
	vec2 cell = floor(g);
	vec2 f = fract(g) - 0.5;
	vec2 jitter = vec2(hash(vec3(cell, 11.0)), hash(vec3(cell, 12.0))) - 0.5;
	float r = length(f - jitter * 0.45);
	float size = 0.3 + 0.16 * hash(vec3(cell, 13.0));
	float edge = max(0.08, pixel * scale * 0.85);
	float mask = 1.0 - smoothstep(size - edge, size + edge * 0.25, r);
	return vec2(mix(0.5, hash(vec3(cell, 14.0)), vis), mask * vis);
}
const mat2 aslant = mat2(0.8, -0.6, 0.6, 0.8);
`;

const asphalt = /* glsl */ `
Surface asphaltPaving(vec2 p, float v, float out1) {
	vec2 grit = stones(aslant * p, 120.0, pixel);
	vec3 colour = mix(vec3(0.31, 0.31, 0.31), vec3(0.5, 0.49, 0.47), grit.y * 0.6) * (0.92 + 0.12 * fbm2(p / 1.6));
	return Surface(colour * (0.94 + 0.08 * fbm2(p / 3.0)), vec2(0.0), 0.0, 0.7, 0.3);
}
`;

const tiles = /* glsl */ `
Surface tilesPaving(vec2 p, float v, float out1) {
	float tint = noise2(vec2(p.x / 700.0, 2.2));
	vec3 stone = mix(vec3(0.56, 0.54, 0.5), vec3(0.6, 0.5, 0.46), tint);
	float course = floor(v / 0.1);
	float staggered = p.x + 0.1 * mod(course, 2.0);
	float own = hash(vec3(course, floor(staggered / 0.2), 21.0));
	float brickVis = (1.0 - smoothstep(0.16, 0.4, du / 0.1)) * (1.0 - smoothstep(0.16, 0.4, ds / 0.2));
	float staggerVis = 1.0 - smoothstep(0.16, 0.36, du / 0.1);
	vec3 laid = stone * mix(0.96, 0.86 + 0.2 * own, brickVis);
	float uJoint = joints(v, 0.1, 0.004, du);
	float sJoint = mix(joints(p.x, 0.2, 0.004, ds), joints(staggered, 0.2, 0.004, ds), staggerVis);
	float gap = 1.0 - (1.0 - uJoint) * (1.0 - sJoint);
	laid = mix(laid, mix(vec3(0.25, 0.25, 0.23), uLeaf * 0.5, 0.35), gap * 0.8);
	vec2 sides = vec2(groove(staggered, 0.2, 0.004, ds) * (1.0 - uJoint), rising * groove(v, 0.1, 0.004, du) * (1.0 - sJoint));
	return Surface(laid * (0.94 + 0.08 * fbm2(p / 3.0)), -0.004 * sides * brickVis, 0.0, 0.7, 0.3);
}
`;

/** Metres of a row of stones, and of a stone in it, before each is set off by its own bit. */
const ROW = 0.35;
const STONE = 0.56;
const stones = /* glsl */ `
/** Where the joint before piece k of a row lies: every piece its own length, none the next one's. */
float jointAt(float k, float period, float row) {
	return (k + 0.34 * (hash(vec3(k, row, 31.0)) - 0.5)) * period;
}
/** The piece x lies in: its number, its middle and half its length. */
vec3 pieceAt(float x, float period, float row) {
	float k = floor(x / period);
	if (x < jointAt(k, period, row)) k -= 1.0;
	else if (x >= jointAt(k + 1.0, period, row)) k += 1.0;
	float from = jointAt(k, period, row);
	float to = jointAt(k + 1.0, period, row);
	return vec3(k, 0.5 * (from + to), 0.5 * (to - from));
}
/** Hewn stones: worn round at the edges, each lying a little its own way, with moss and earth between. */
Surface stonesPaving(vec2 p, float v, float out1) {
	float seen = 1.0 - smoothstep(0.1, 0.3, pixel);
	vec3 row = pieceAt(p.x, ${ROW}, 0.0);
	float across = v + 0.21 * mod(row.x, 2.0) + 0.17 * hash(vec3(row.x, 5.0, 32.0));
	vec3 piece = pieceAt(across, ${STONE}, row.x);
	vec2 own = vec2(row.x, piece.x);
	vec2 at = vec2(p.x - row.y, across - piece.y);
	// Its outline, metres outside of it: a rectangle with round corners, by a hand's work not quite straight.
	const float ROUND = 0.045;
	vec2 past = abs(at) - vec2(row.z, piece.z) + 0.007 + ROUND;
	vec2 corner = max(past, 0.0);
	float beyond = length(corner) + min(max(past.x, past.y), 0.0) - ROUND;
	beyond += (0.016 * (noise2(p * 13.0) - 0.5) + 0.008 * (noise2(p * 41.0) - 0.5)) * middling;
	vec2 way = sign(at) * (past.x > 0.0 && past.y > 0.0 ? normalize(corner) : vec2(step(past.y, past.x), step(past.x, past.y)));
	// How much of the pixel is joint: from this stone's edge to the next one's, or all of a corner.
	float wide = max(0.004, abs(way.x) * ds + abs(way.y) * du);
	float joint = clamp((min(beyond + 0.5 * wide, max(0.014, 2.0 * beyond)) - max(beyond - 0.5 * wide, 0.0)) / wide, 0.0, 1.0);
	joint = mix(0.08, joint, seen);
	float edge = smoothstep(-0.035, 0.0, beyond) * fine;
	// Granite of one quarry: grey, some of it a little warm or dark; paler where feet have worn it.
	float lot = hash(vec3(own, 33.0));
	vec3 rock = mix(vec3(0.44, 0.437, 0.42), lot < 0.3 ? vec3(0.455, 0.432, 0.4) : lot > 0.75 ? vec3(0.385, 0.388, 0.385) : vec3(0.458, 0.455, 0.438), seen);
	rock *= mix(1.0, 0.9 + 0.2 * hash(vec3(own, 34.0)), seen);
	// Its grains, dark and pale, the marks of the chisel, and stains over several stones.
	vec2 grain = stones(aslant * p, 230.0, pixel);
	vec2 fleck = stones(p + 0.7, 120.0, pixel);
	rock *= 1.0 + 0.5 * (grain.x - 0.5) * grain.y - 0.22 * step(0.72, fleck.x) * fleck.y;
	rock *= 1.0 + (0.12 * (noise2(p * 61.0) - 0.5) + 0.1 * (noise2(p * 27.0 + 5.0) - 0.5)) * middling + 0.2 * (fbm2(p * 1.3) - 0.5);
	rock *= 1.06 - 0.16 * out1 * out1;
	rock *= 1.0 - 0.22 * edge;
	// Moss in the joints and over the stones' edges, most where nobody treads.
	float damp = fbm2(p * 1.1 + 4.0);
	float mossy = smoothstep(0.35, 0.75, damp + 0.35 * out1 * out1);
	vec3 moss = mix(vec3(0.34, 0.36, 0.22), uEvergreen, 0.35) * (0.8 + 0.4 * noise2(p * 60.0) * fine);
	vec3 between = mix(vec3(0.27, 0.25, 0.21), moss, 0.25 + 0.7 * mossy);
	float creeping = mossy * smoothstep(0.5, 0.85, noise2(p * 9.0) * 0.6 + 0.55 * smoothstep(-0.07, 0.0, beyond)) * middling * (0.3 + 0.7 * out1);
	vec3 colour = mix(rock, moss, 0.75 * creeping);
	colour = mix(colour, between, joint * 0.92);
	// Each lies a little its own way, hollows and bumps in its face, its edges falling to the joint.
	vec2 lie = 0.05 * (vec2(hash(vec3(own, 35.0)), hash(vec3(own, 36.0))) - 0.5) * seen;
	vec2 q = p * 17.0;
	float here = fbm2(q);
	vec2 worn = 0.0065 * vec2(fbm2(q + vec2(0.25, 0.0)) - here, fbm2(q + vec2(0.0, 0.25)) - here) / 0.0147 * middling;
	// (Rain fills the hollows and lies smooth over them.)
	vec2 tilt = lie + worn * (1.0 - 0.9 * uWet) * (1.0 - joint) - vec2(way.x, rising * way.y) * 0.22 * edge * (1.0 - joint);
	return Surface(colour, tilt, 0.12 * (1.0 - joint) * (1.0 - out1), 0.75 * (1.0 - 0.6 * joint), 0.0);
}
`;

const earth = /* glsl */ `
/** Stones lying in the earth at \`scale\` a metre, this share of the places taken: shade, mask, and how they tilt. */
vec4 pebbles(vec2 q, float scale, float share, float seed) {
	float vis = 1.0 - smoothstep(0.12, 0.32, pixel * scale);
	vec2 cell = floor(q * scale);
	if (vis <= 0.001 || hash(vec3(cell, seed)) > share) return vec4(0.5, 0.0, 0.0, 0.0);
	vec2 off = fract(q * scale) - 0.5 - 0.4 * (vec2(hash(vec3(cell, seed + 1.0)), hash(vec3(cell, seed + 2.0))) - 0.5);
	// Longer one way than the other, lying any way.
	float turn = 6.2832 * hash(vec3(cell, seed + 3.0));
	vec2 along = vec2(cos(turn), sin(turn));
	vec2 own = vec2(dot(off, along), 1.45 * dot(off, vec2(-along.y, along.x)));
	float size = 0.14 + 0.16 * hash(vec3(cell, seed + 4.0));
	float r = length(own) / size;
	float soft = max(0.12, pixel * scale / size);
	float mask = (1.0 - smoothstep(1.0 - soft, 1.0 + 0.3 * soft, r)) * vis;
	return vec4(hash(vec3(cell, seed + 5.0)), mask, -off / size * 0.4 * smoothstep(0.2, 1.0, r) * mask);
}
/** Trodden earth: hard and pale down its middle, loose and darker to the sides, stones pressed into it. */
Surface earthPaving(vec2 p, float v, float out1) {
	float patches = fbm2(p / vec2(2.6, 0.9) + 3.0);
	float crumbs = noise2(p * 19.0);
	float trodden = 1.0 - smoothstep(0.2, 0.8, out1 + 0.8 * (fbm2(p * 1.5) - 0.5));
	vec3 colour = mix(vec3(0.3, 0.268, 0.222), vec3(0.455, 0.418, 0.358), 0.15 + 0.75 * trodden);
	colour *= 0.7 + 0.6 * patches;
	// Damp and crumbs of soil show dark, the hard skin between them pale.
	colour *= 1.0 - 0.2 * smoothstep(0.5, 0.75, fbm2(p * 3.7 + 8.0)) * (1.0 - 0.5 * trodden);
	colour *= 1.0 + (0.3 * (crumbs - 0.5) + 0.26 * (noise2(p * 47.0) - 0.5)) * middling * (1.0 - 0.45 * trodden);
	vec2 grit = stones(aslant * p, 95.0, pixel);
	colour *= 1.0 + 0.6 * (grit.x - 0.55) * grit.y;
	vec4 small = pebbles(aslant * p, 26.0, 0.3 - 0.14 * trodden, 41.0);
	vec4 big = pebbles(p + 0.31, 9.5, 0.16 + 0.16 * out1, 51.0);
	colour = mix(colour, mix(vec3(0.27, 0.262, 0.247), vec3(0.42, 0.405, 0.375), small.x), small.y * 0.85);
	colour = mix(colour, mix(vec3(0.3, 0.292, 0.277), vec3(0.42, 0.408, 0.382), big.x) * (0.94 + 0.12 * crumbs), big.y * 0.9);
	vec2 q = p * 6.0;
	float here = fbm2(q);
	vec2 uneven = 0.02 * vec2(fbm2(q + vec2(0.3, 0.0)) - here, fbm2(q + vec2(0.0, 0.3)) - here) / 0.05 * middling;
	vec2 tilt = uneven * (1.0 - 0.5 * trodden) + small.zw * aslant * 0.8 + big.zw;
	// Rain darkens it more than stone, and gathers where feet have hollowed it.
	float puddle = uWet * smoothstep(0.66, 0.74, fbm2(p / vec2(1.2, 0.6) + 11.0) + 0.14 * trodden - 0.1 * out1) * (1.0 - big.y);
	colour *= 1.0 - 0.22 * uWet - 0.3 * puddle;
	return Surface(colour, tilt * (1.0 - puddle), 0.0, mix(0.12, 1.9, puddle), 0.0);
}
`;

/** The GLSL of each: `Surface <paving>Paving(vec2 p, float v, float out1)`. */
export const pavingGlsl: Record<Paving, string> = {
	asphalt,
	tiles,
	stones,
	earth,
};
