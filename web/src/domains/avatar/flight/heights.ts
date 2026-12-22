import { rangeGlsl } from "../mountains";
import type { FlightCountry } from "./environment";
import { SEA_CHOP, oceanSampleGlsl } from "./ocean";
import { iceShapeGlsl } from "./ice";
import { outcropGlsl, sandGlsl } from "./dunes";
import { oasisGlsl } from "./oasis";
import {
	TILE,
	desert,
	fjord,
	footing,
	ocean,
	plans,
	type MountainCountry,
	type Octave,
} from "./ground";

const f = (x: number) => (Number.isInteger(x) ? `${x}.0` : String(x));

/** GLSL shared by the ground's shaders: the noise with its slope, counted from the tile. */
export const noiseGlsl = /* glsl */ `
const float TILE = ${f(TILE)};
uniform ivec2 uNoiseTile;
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
/**
 * Gradient noise with m cells to a tile at q (metres into the noise's tile \`tile\`): value, then
 * slope per metre.
 */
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
/** A shape finer than about four grid steps is not drawn: it would only flicker and saw the ridges. */
float keep(int m, float spacing) {
	return smoothstep(3.0, 6.0, TILE / float(m) / spacing);
}
`;

/** Plain octaves summed into `name`, each left out once too fine for the grid. */
function plain(name: string, octaves: Octave[], kept = true) {
	return octaves
		.map(
			(o) =>
				`${name} += ${f(o.a)} * ${kept ? `keep(${o.m}, sEff) * ` : ""}noised(q, ${o.m});`,
		)
		.join("\n\t");
}

/**
 * The mountains with the flat land at their feet: `vec4 landAt(p, dx, dy)`, read as finely as the
 * step dx, dy asks for; height, slope in x and z, and how far it stands above the land round it.
 */
export const landGlsl = (land: MountainCountry) => /* glsl */ `
${rangeGlsl(plans[land])}
const float WATER = ${f(footing[land].water)};
vec4 landAt(vec2 p, vec2 dx, vec2 dy) {
	vec4 r = massifs(p, dx, dy);
	r.x -= ${f(footing[land].sunk)};
${footing[land].plain.map((o) => `	r.xyz += ${f(o.a)} * noised(p, ${o.m});\n`).join("")}	return r;
}
${land === "glacier" ? iceShapeGlsl : ""}`;

const mountainGlsl = (land: MountainCountry) => /* glsl */ `
${landGlsl(land)}
/** An iceberg on the water: its height above it, and slope. */
vec3 berg(vec2 q, float sEff, bool fine) {
	vec3 n = noised(q, ${fjord.berg.m}) + 0.25 * noised(q, 97) + 0.12 * noised(q, 6);
	float span = ${f(fjord.berg.to - fjord.berg.from)};
	float t = clamp((n.x - ${f(fjord.berg.from)}) / span, 0.0, 1.0);
	float mask = t * t * (3.0 - 2.0 * t);
	vec2 dm = 6.0 * t * (1.0 - t) / span * n.yz;
	vec3 r = fine ? ${f(fjord.berg.rough.a)} * keep(${fjord.berg.rough.m}, sEff) * noised(q, ${fjord.berg.rough.m}) : vec3(0.0);
	float tall = ${f(fjord.berg.height)} + r.x;
	return vec3(mask * tall, dm * tall + mask * r.yz);
}
/**
 * The mountains, and the sea in the valleys with icebergs on it (the glaciers are a mesh of their
 * own, ice-mesh.ts). mark.w: a berg's height above the water; the rest is unused, since the surface reads the land again for each picture element.
 */
vec3 ground(vec2 p, float sEff, out vec4 mark) {
	vec4 r = landAt(p, vec2(sEff, 0.0), vec2(0.0, sEff));
	mark = vec4(0.0);
	if (r.x >= WATER) return r.xyz;
${
	land === "clouds"
		? "	return vec3(WATER, 0.0, 0.0);"
		: `	float deep = smoothstep(${f(fjord.berg.deep)}, ${f(fjord.berg.deep + 12)}, WATER - r.x);
	vec3 b = berg(p, sEff, true) * deep;
	mark.w = b.x;
	return vec3(WATER, 0.0, 0.0) + b;`
}
}
/** The height alone, for the shadows. */
float coarse(vec2 q) {
	float h = landAt(q, vec2(16.0, 0.0), vec2(0.0, 16.0)).x;
	${land === "glacier" ? "vec2 ice = iceAt(q);\n\tif (ice.x > 0.0) return max(h, WATER + ice.y);" : ""}
	if (h >= WATER) return h;
${land === "clouds" ? "	return WATER;" : `	return WATER + berg(q, 1.0, false).x * smoothstep(${f(fjord.berg.deep)}, ${f(fjord.berg.deep + 12)}, WATER - h);`}
}
`;

/**
 * The ocean's swell as GLSL: `vec3 name(vec2 p, float size)`, the height and its slope at p, each
 * wave kept by `kept(wavelength)` (an expression in `size`). A crest is sharper and a trough
 * broader than a sine's: exp(s (sin - 1)), stretched back to -1..1.
 */
export function swellGlsl(name: string, kept: (wavelength: string) => string) {
	const waves = ocean.swell.map((w, i) => {
		const k = Math.hypot(...w.n) * ((2 * Math.PI) / TILE);
		const length = (2 * Math.PI) / k;
		const speed = Math.sqrt(9.81 * k);
		const low = Math.exp(-2 * w.s);
		const kv = `vec2(${((2 * Math.PI * w.n[0]) / TILE).toFixed(6)}, ${((2 * Math.PI * w.n[1]) / TILE).toFixed(6)})`;
		return `{ vec2 k = ${kv}; float ph = dot(k, p) - ${speed.toFixed(4)} * uTime + ${(i * 1.7).toFixed(2)};
		float e = exp(${f(w.s)} * (sin(ph) - 1.0));
		float a = ${((w.a * 2) / (1 - low)).toFixed(4)} * ${kept(length.toFixed(2))};
		sea += a * vec3(e - ${((1 + low) / 2).toFixed(4)}, ${f(w.s)} * cos(ph) * e * k); }`;
	});
	return `vec3 ${name}(vec2 p, float size) {
	vec3 sea = vec3(0.0);
	${waves.join("\n\t")}
	return sea;
}`;
}

/**
 * How rough the sea runs at p, 0 (calm) to 1, and how high that makes the wind's sea there, as a
 * share of the spectrum's, for a sea `depth` metres deep.
 */
export const seaStateGlsl = (() => {
	const { m, low, high } = ocean.roughSea;
	return /* glsl */ `
float seaState(vec2 p) {
	return smoothstep(-0.35, 0.35, noised(p, ${m[0]}).x + 0.35 * noised(p, ${m[1]}).x);
}
float seaAmount(float state, float depth) {
	return mix(${f(low)}, ${f(high)}, state) * mix(0.3, 1.0, smoothstep(1.0, 12.0, depth));
}`;
})();

const oceanGlsl = () => /* glsl */ `
uniform float uTime;
${swellGlsl("swellOf", (l) => `smoothstep(3.0, 6.0, ${l} / size)`)}
${seaStateGlsl}
${oceanSampleGlsl}
float islandOf(vec2 q, float sEff, out vec2 slope) {
	vec3 e = vec3(0.0);
	${plain("e", ocean.island)}
	slope = e.yz;
	return e.x - ${f(ocean.shore)};
}
/**
 * The swell and the wind's sea on it, or an island above them. mark.x: the island's height in
 * noise units, below 0 under water; mark.zw: how far the waves have shifted this point of the
 * sea sideways (metres).
 */
/** How much of the sea's waves show here: set for each point of the grid by its distance. */
float seaNear = 1.0;
vec3 ground(vec2 p, float sEff, out vec4 mark) {
	vec2 slope;
	float e = islandOf(p, sEff, slope);
	vec3 land = vec3(e, slope) * ${f(ocean.rise)};
	vec3 sea = swellOf(p, sEff) * seaNear;
	vec3 shift = seaNear > 0.0 ? seaShift(p, sEff, seaAmount(seaState(p), -e * ${f(ocean.fall)}) * seaNear) : vec3(0.0);
	sea.x += shift.y;
	bool dry = land.x > sea.x;
	mark = vec4(e, 0.0, dry ? vec2(0.0) : shift.xz * ${f(SEA_CHOP)});
	return dry ? land : sea;
}
float coarse(vec2 q) {
	vec3 e = vec3(0.0);
	${plain("e", ocean.island.slice(0, 4), false)}
	return max(0.0, (e.x - ${f(ocean.shore)}) * ${f(ocean.rise)});
}
`;

/**
 * The sand sea with its rocks and lakes: `vec3 desertAt(p, dx, dy, bare, shore, dunes)`, read as
 * finely as the step dx, dy asks for: height and slope; how far the rock stands above the sand
 * (below 0 under it), the way to the nearest shore, and the dunes' height over their floor.
 */
export const desertLandGlsl = /* glsl */ `
${sandGlsl}
${outcropGlsl}
${oasisGlsl}
const float BANK = 5.0;
vec3 desertAt(vec2 p, vec2 dx, vec2 dy, out float bare, out float shore, out float dunes) {
	vec3 low = noised(p, ${desert.floor.m});
	vec2 warp = vec2(${desert.warp.map(({ m, a }) => `${f(a)} * noised(p, ${m}).x`).join(", ")});
	vec2 border = vec2(${desert.border.map(({ m, a }) => `${f(a)} * ${m === desert.floor.m ? "low" : `noised(p, ${m})`}.x`).join(", ")});
	vec4 s = sandAt(p + warp, p + border, dx, dy);
	float left = sandLeft(p);
	vec4 rock = massifs(p, dx, dy);
	vec3 h = ${f(desert.floor.a)} * low + s.xyz * left;
	dunes = s.x * left;
	bare = rock.x - h.x;
	// Sand banks up against the rock over a few metres.
	float t = clamp(0.5 + 0.5 * bare / BANK, 0.0, 1.0);
	h = mix(h, rock.xyz, t) + vec3(BANK * t * (1.0 - t), 0.0, 0.0);
	return hollowed(p, h, shore);
}
`;

const desertGlsl = () => /* glsl */ `
${desertLandGlsl}
/** The marks are unused: the surface reads the land again for each picture element. */
vec3 ground(vec2 p, float sEff, out vec4 mark) {
	float bare;
	float shore;
	float dunes;
	mark = vec4(0.0);
	followCrests = true;
	vec3 h = desertAt(p, vec2(sEff, 0.0), vec2(0.0, sEff), bare, shore, dunes);
	if (bare > -BANK || shore < 40.0) crest.z = 0.0;
	return h;
}
/**
 * A corner of a grid \`s\` metres apart, at p, where the ground was last read as h and the way to
 * the crest as c: put on the crest if one runs by within half a step, so the grid's edges run
 * along the crest and do not cut it off. The way is told from the slopes at p, so the ground is
 * read again where it leads. \`soft\`: let go little by little past half a step, not at once.
 */
vec3 cornerAt(vec2 p, vec3 h, vec3 c, float s, float sEff, bool soft) {
	vec3 as = vec3(p.x, h.x, p.y);
	if (c.z <= 0.0) return as;
	vec2 n = normalize(c.xy + 1e-6);
	// The grid's triangles have edges along x, along z and from (0, 0) to (1, 1). A crest that runs
	// the other way aslant has none along it: corners from both its sides go on it, by turns.
	vec2 go = n.x * n.y > 0.0 ? vec2(1.0) : abs(n.x) > abs(n.y) ? vec2(1.0, 0.0) : vec2(0.0, 1.0);
	float way = length(c.xy) / dot(n, go);
	if (abs(way) > 0.75 * s) return as;
	vec4 mark;
	vec3 g = ground(p + way * go, sEff, mark);
	if (crest.z > 0.0) {
		float more = dot(crest.xy, crest.xy) / dot(crest.xy, go);
		if (abs(more) < 0.5 * s) {
			way += more;
			g.x += dot(g.yz, more * go);
		}
	}
	vec3 on = vec3(p.x + way * go.x, g.x, p.y + way * go.y);
	if (soft) return mix(on, as, smoothstep(0.5, 0.75, abs(way) / s));
	return abs(way) > 0.5 * s ? as : on;
}
/** (Twice as smooth as the map's own texels: a sharp crest between two would throw a toothed shadow.) */
float coarse(vec2 q) {
	vec4 mark;
	return ground(q, 34.0, mark).x;
}
`;

/**
 * GLSL for the chosen country's ground: \`vec3 ground(vec2 p, float sEff, out vec4 mark)\` gives
 * the height and its slope and marks for the surface; \`float coarse(vec2 q)\` the height alone,
 * a little coarser, for the sun's shadows.
 */
export function groundGlsl(land: FlightCountry) {
	if (land === "ocean") return oceanGlsl();
	if (land === "desert") return desertGlsl();
	return mountainGlsl(land);
}
