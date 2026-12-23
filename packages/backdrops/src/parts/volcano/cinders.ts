import { TILE, hash } from "../noise";
import { smooth } from "../vector";

/**
 * Cinder cones on the low land between volcanoes: small ones of loose cinders with a bowl on top,
 * each within its own cell of a grid laid in the noise's tiles. Written twice, as ../noise.ts: here
 * for the heights the page asks for, and in GLSL for what is drawn.
 */

/** Cells to a tile; the share of them that hold a cone; and how many metres up a mountain, from the land it stands on, all of them stand below and none above. */
const CELLS = 3;
const SHARE = 0.46;
const low = [80, 220] as const;
/** A cone's bowl, as a share of its width, and how deep it is, of the cone's height. */
const BOWL = 0.3;
const DEEP = 0.34;
const cell = TILE / CELLS;

const part = (bits: number) => (bits & 0xffff) / 65535;
/** The cone's height at a place, metres, `up` metres up a mountain. */
export function cinderAt(
	x: number,
	z: number,
	tx: number,
	tz: number,
	up: number,
) {
	if (up >= low[1]) return 0;
	const i = Math.floor(x / cell);
	const j = Math.floor(z / cell);
	const a = hash(i + tx * CELLS + 977, j + tz * CELLS - 331);
	if (part(a) >= SHARE) return 0;
	const b = hash(i + tx * CELLS - 613, j + tz * CELLS + 271);
	const wide = 120 + 210 * part(b >>> 16) ** 1.5;
	const dx = (x - (i + 0.28 + 0.44 * part(a >>> 16)) * cell) / wide;
	const dz = (z - (j + 0.28 + 0.44 * part(b)) * cell) / wide;
	const r = Math.hypot(dx, dz);
	if (r >= 1) return 0;
	const turn = part(a) * 97;
	const lean = Math.min(
		1,
		Math.max(0, (dx * Math.cos(turn) + dz * Math.sin(turn)) / BOWL),
	);
	const tall = wide * 0.42 * (1 - 0.3 * lean);
	const shape =
		r < BOWL ? 1 - DEEP * (1 - (r / BOWL) ** 2) : ((1 - r) / (1 - BOWL)) ** 1.2;
	return tall * shape * (1 - smooth(low[0], low[1], up));
}

const f = (x: number) => (Number.isInteger(x) ? `${x}.0` : String(x));
/**
 * The same for the shaders, which hold the land's noise: `vec3 cinderAt(vec2 q, vec3 up)`, its
 * height and slope, where the mountain has the height and slope `up`; it leaves in `cinder` how far within a cone q lies (0 at its foot, 1 on its
 * rim and in its bowl) and a number of that cone's own.
 */
export const cinderGlsl = /* glsl */ `
vec2 cinder = vec2(0.0);
float cinderShape(vec2 d, float turn) {
	float r = length(d);
	float lean = clamp(dot(d, vec2(cos(turn), sin(turn))) / ${f(BOWL)}, 0.0, 1.0);
	float bowl = r / ${f(BOWL)};
	return (1.0 - 0.3 * lean) * (r < ${f(BOWL)} ? 1.0 - ${f(DEEP)} * (1.0 - bowl * bowl) : pow(max(1.0 - r, 0.0) / ${f(1 - BOWL)}, 1.2));
}
vec3 cinderAt(vec2 q, vec3 up) {
	cinder = vec2(0.0);
	if (up.x >= ${f(low[1])}) return vec3(0.0);
	vec2 k = floor(q / ${cell.toFixed(6)});
	ivec2 c = ivec2(k) + uNoiseTile * ${CELLS};
	uint a = hash2(c + ivec2(977, -331));
	float own = float(a & 0xffffu) / 65535.0;
	if (own >= ${f(SHARE)}) return vec3(0.0);
	uint b = hash2(c + ivec2(-613, 271));
	float wide = 120.0 + 210.0 * pow(float(b >> 16u) / 65535.0, 1.5);
	vec2 middle = (k + 0.28 + 0.44 * vec2(float(a >> 16u), float(b & 0xffffu)) / 65535.0) * ${cell.toFixed(6)};
	vec2 d = (q - middle) / wide;
	float r = length(d);
	if (r >= 1.0) return vec3(0.0);
	float turn = own * 97.0;
	float t = clamp((up.x - ${f(low[0])}) / ${f(low[1] - low[0])}, 0.0, 1.0);
	float stands = 1.0 - t * t * (3.0 - 2.0 * t);
	cinder = vec2(min((1.0 - r) / ${f(1 - BOWL)}, 1.0) * stands, own / ${f(SHARE)});
	const float e = 0.01;
	float s = cinderShape(d, turn);
	vec3 h = stands * 0.42 * vec3(wide * s, (cinderShape(d + vec2(e, 0.0), turn) - s) / e, (cinderShape(d + vec2(0.0, e), turn) - s) / e);
	h.yz -= 0.42 * wide * s * 6.0 * t * (1.0 - t) / ${f(low[1] - low[0])} * up.yz;
	return h;
}
`;
