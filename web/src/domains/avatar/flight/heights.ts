import type { FlightCountry } from "./environment";
import { SEA_CHOP, oceanSampleGlsl } from "./ocean";
import {
	TILE,
	desert,
	fjord,
	mountains,
	ocean,
	sunk,
	type MountainOctave,
	type Octave,
} from "./ground";

const f = (x: number) => (Number.isInteger(x) ? `${x}.0` : String(x));
const v2 = (xy: readonly number[]) => `vec2(${f(xy[0]!)}, ${f(xy[1]!)})`;

/** GLSL shared by the ground's shaders: the noise with its slope, counted from the tile. */
export const noiseGlsl = /* glsl */ `
const float TILE = ${f(TILE)};
uniform ivec2 uNoiseTile;
/** How far this tile shifts the patterns laid along a heading (see lines in ground.ts). */
uniform vec3 uPhase;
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
/** The smooth larger of two heights (value and slope), meeting over about k metres. */
vec3 smax(vec3 a, vec3 b, float k) {
	float t = clamp(0.5 + 0.5 * (b.x - a.x) / k, 0.0, 1.0);
	vec3 h = mix(a, b, t);
	h.x += k * t * (1.0 - t);
	return h;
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
 * The range's layers as GLSL, the same sums as mountainHeights in ground.ts: `h` the height and
 * slope, `broad` the first layer, `crest` the second layer's ridge.
 */
function mountainLayers(octaves: MountainOctave[], kept: boolean) {
	return octaves
		.map((o, i) => {
			const ridge =
				o.ridge > 0
					? `v = vec3(1.0 - abs(n.x), -sign(n.x) * n.yz);${i === 1 ? " crest = v.x;" : ""}${
							o.ridge === 2 ? " v = vec3(v.x * v.x, 2.0 * v.x * v.yz);" : ""
						}`
					: "";
			return `{
		vec3 n = noised(q, ${o.m});
		vec3 v = n;
		${ridge}
		v.x -= ${f(o.mean)};
		D += v.yz * ${f(TILE / o.m)};
		h += ${f(o.a)} / (1.0 + ${f(mountains.damp)} * dot(D, D))${kept ? ` * keep(${o.m}, sEff)` : ""} * v;${
			i === 0 ? "\n\t\tbroad = h;" : ""
		}
	}`;
		})
		.join("\n\t");
}

const mountainGlsl = (land: "clouds" | "glacier") => /* glsl */ `
/** Rock: the range's height and slope; also its broad shape and the first layer's crest. */
vec3 rock(vec2 q, float sEff, out vec3 broad, out float crest) {
	vec3 h = vec3(0.0);
	vec2 D = vec2(0.0);
	broad = vec3(0.0);
	crest = 0.0;
	${mountainLayers(mountains.octaves, true)}
	return h;
}
float rockCoarse(vec2 q, out float broad, out float crest) {
	vec3 h = vec3(0.0);
	vec2 D = vec2(0.0);
	vec3 b = vec3(0.0);
	crest = 0.0;
	${mountainLayers(mountains.octaves.slice(0, 6), false).replaceAll("broad = h", "b = h")}
	broad = b.x;
	return h.x;
}
float iceDown(float crest) {
	return ${f(mountains.fill)} + ${f(mountains.fillCrest)} * crest * crest * crest * crest;
}
const float WATER = ${land === "glacier" ? f(fjord.water) : "-1e5"};
const float SUNK = ${f(sunk[land])};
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
 * Rock, the ice in its hollows, and the sea in the valleys with icebergs on it. mark: ice depth,
 * rock above its broad shape, water depth (below 0 on land), a berg's height.
 */
vec3 ground(vec2 p, float sEff, out vec4 mark) {
	vec2 q = p;
	vec3 broad;
	float crest;
	vec3 r = rock(q, sEff, broad, crest);
	r.x -= SUNK;
	broad.x -= SUNK;
	vec3 ice = broad - vec3(iceDown(crest), 0.0, 0.0);
	ice += 4.0 * keep(61, sEff) * noised(q, 61);
	vec3 h = smax(r, ice, ${f(mountains.bank)});
	mark = vec4(ice.x - r.x, r.x - broad.x, WATER - h.x, 0.0);
	if (h.x >= WATER) return h;
	float deep = smoothstep(${f(fjord.berg.deep)}, ${f(fjord.berg.deep + 12)}, WATER - h.x);
	vec3 b = berg(q, sEff, true) * deep;
	mark.w = b.x;
	return vec3(WATER, 0.0, 0.0) + b;
}
/** The height alone, a little coarser, for the shadows. */
float coarse(vec2 q) {
	float broad;
	float crest;
	float r = rockCoarse(q, broad, crest) - SUNK;
	broad -= SUNK;
	float ice = broad - iceDown(crest);
	float t = clamp(0.5 + 0.5 * (ice - r) / ${f(mountains.bank)}, 0.0, 1.0);
	float h = mix(r, ice, t) + ${f(mountains.bank)} * t * (1.0 - t);
	if (h >= WATER) return h;
	return WATER + berg(q, 1.0, false).x * smoothstep(${f(fjord.berg.deep)}, ${f(fjord.berg.deep + 12)}, WATER - h);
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

function desertGlsl() {
	const s = desert.small;
	return /* glsl */ `
const float CREST = ${f(desert.crest)};
/** The dune's profile over one length and its slope there. */
vec2 dune(float u) {
	float fr = fract(u);
	if (fr < CREST) {
		float s = fr / CREST;
		return vec2(0.6 * s + 0.4 * s * s * (3.0 - 2.0 * s), (0.6 + 2.4 * s * (1.0 - s)) / CREST);
	}
	float s = (fr - CREST) / (1.0 - CREST);
	return vec2(1.0 - s * s * (3.0 - 2.0 * s), -6.0 * s * (1.0 - s) / (1.0 - CREST));
}
/** A smooth step and its slope. */
vec2 sstep(float a, float b, float x) {
	float w = max(b - a, 1e-4);
	float t = clamp((x - a) / w, 0.0, 1.0);
	return vec2(t * t * (3.0 - 2.0 * t), 6.0 * t * (1.0 - t) / w);
}
/**
 * The rock before it meets the sand, below 0 where there is none (as desertRock in ground.ts);
 * \`tier\` is how far up its profile the point is (0 at the foot of the scree, 1 on the top). The
 * cliffs are made no sharper than the grid can hold, so they do not saw.
 */
vec3 stone(vec2 q, float sEff, int layers, out float tier) {
	const float FROM = ${f(desert.mesa.from)};
	tier = 0.0;
	vec3 p = ${f(desert.mesa.at[0]!.a)} * noised(q, ${desert.mesa.at[0]!.m}) + ${f(desert.mesa.at[1]!.a)} * noised(q, ${desert.mesa.at[1]!.m});
	// Far from any mesa (the finer noises could not lift it so far): no need to add them.
	if (p.x < FROM - ${f(desert.mesa.talus + 0.8 * desert.mesa.at.slice(2).reduce((s, o) => s + o.a, 0))}) return vec3(-${f(desert.mesa.foot)}, 0.0, 0.0);
	${desert.mesa.at
		.slice(2)
		.map(
			(o, i) =>
				`if (layers > ${i + 2}) p += ${f(o.a)} * keep(${o.m}, sEff) * noised(q, ${o.m});`,
		)
		.join("\n\t")}
	if (p.x < FROM - ${f(desert.mesa.talus)}) return vec3(-${f(desert.mesa.foot)}, 0.0, 0.0);
	float cliff = min(max(${f(desert.mesa.cliff)}, sEff * 0.002), ${f(desert.mesa.upper * 0.45)});
	vec2 scree = sstep(FROM - ${f(desert.mesa.talus)}, FROM, p.x);
	vec2 c1 = sstep(FROM, FROM + cliff, p.x);
	vec2 bench = sstep(FROM + cliff, FROM + ${f(desert.mesa.upper)}, p.x);
	vec2 c2 = sstep(FROM + ${f(desert.mesa.upper)}, FROM + ${f(desert.mesa.upper)} + cliff, p.x);
	${(() => {
		const [a, b, c, d] = desert.mesa.shares;
		return `float shape = ${f(a)} * scree.x * scree.x + ${f(b)} * c1.x + ${f(c)} * bench.x + ${f(d)} * c2.x;
	float dShape = ${f(a)} * 2.0 * scree.x * scree.y + ${f(b)} * c1.y + ${f(c)} * bench.y + ${f(d)} * c2.y;`;
	})()}
	tier = shape;
	vec3 hb = noised(q, ${desert.mesa.heightBy.m});
	float tall = ${f(desert.mesa.height)} * (0.75 + 0.4 * hb.x);
	return vec3(tall * shape - ${f(desert.mesa.foot)}, tall * dShape * p.yz + ${f(desert.mesa.height * 0.4)} * hb.yz * shape);
}
/** The sand sea's shape: dunes (their profile too) over a rolling floor, flat on the gravel plains. */
vec3 sand(vec2 q, float sEff, bool fine, out float profile, out float field) {
	vec3 h = vec3(0.0);
	${plain("h", desert.base)}
	vec3 warp = vec3(0.0);
	${desert.warp.map((o) => `warp += ${f(o.a)} * noised(q, ${o.m});`).join("\n\t")}
	vec2 wind = ${v2(desert.wind)};
	float u = (uPhase.x + dot(q, wind) + warp.x) / ${f(desert.length)};
	vec2 du = (wind + warp.yz) / ${f(desert.length)};
	vec3 fd = noised(q, ${desert.field.m});
	float span = ${f(desert.field.to - desert.field.from)};
	float ft = clamp((fd.x - ${f(desert.field.from)}) / span, 0.0, 1.0);
	field = ft * ft * (3.0 - 2.0 * ft);
	vec2 dField = 6.0 * ft * (1.0 - ft) / span * fd.yz;
	float fieldAmp = 0.15 + 0.85 * field;
	vec3 hb = noised(q, ${desert.heightBy.m});
	float amp = ${f(desert.height)} * (0.6 + 0.5 * hb.x) * fieldAmp;
	vec2 dAmp = ${f(desert.height)} * (0.5 * hb.yz * fieldAmp + (0.6 + 0.5 * hb.x) * 0.85 * dField);
	vec2 pr = dune(u);
	float k = smoothstep(1.6, 3.2, ${f(desert.length)} / sEff);
	profile = pr.x;
	float shape = mix(0.47, pr.x, k);
	h += vec3(amp * shape, dAmp * shape + amp * pr.y * k * du);
	if (!fine) return h + vec3(${f(s.height)}, 0.0, 0.0);
	vec3 warp2 = ${f(s.warp.a)} * noised(q, ${s.warp.m});
	vec2 wind2 = ${v2(s.wind)};
	float u2 = (uPhase.y + dot(q, wind2) + warp2.x) / ${f(s.length)};
	vec2 du2 = (wind2 + warp2.yz) / ${f(s.length)};
	vec3 hb2 = noised(q, ${s.heightBy.m});
	float amp2 = ${f(s.height)} * (0.5 + 0.5 * hb2.x) * (0.4 + 0.6 * shape) * (0.3 + 0.7 * field);
	vec2 pr2 = dune(u2);
	float k2 = smoothstep(1.6, 3.2, ${f(s.length)} / sEff);
	float shape2 = mix(0.47, pr2.x, k2);
	h += vec3(amp2 * shape2, amp2 * pr2.y * k2 * du2);
	return h;
}
/** Sand and rock. mark: rock above the sand, the dune's profile, the sand sea (1) or gravel (0), how far up a mesa. */
vec3 ground(vec2 p, float sEff, out vec4 mark) {
	vec2 q = p;
	float profile;
	float field;
	vec3 s = sand(q, sEff, true, profile, field);
	float tier;
	vec3 r = stone(q, sEff, ${desert.mesa.at.length}, tier);
	mark = vec4(r.x - s.x, profile, field, tier);
	return smax(s, r, ${f(desert.bank)});
}
float coarse(vec2 q) {
	float sEff = 1.0;
	float profile;
	float field;
	float tier;
	float s = sand(q, sEff, false, profile, field).x;
	float r = stone(q, sEff, 3, tier).x;
	float t = clamp(0.5 + 0.5 * (r - s) / ${f(desert.bank)}, 0.0, 1.0);
	return mix(s, r, t) + ${f(desert.bank)} * t * (1.0 - t);
}
`;
}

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
