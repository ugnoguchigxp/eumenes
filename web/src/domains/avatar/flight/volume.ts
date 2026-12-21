import type { FlightCountry } from "./environment";
import { TILE, clouds } from "./ground";

/**
 * Clouds as a volume: a layer of cloud between two heights, thick where a coverage map says so,
 * shaped by 3D noise and lit by marching towards the sun. Both noises are made once on the GPU,
 * tile seamlessly, and are a whole number of times to a tile of ground, so the clouds have no seam.
 */

/** Metres one turn of the coverage map spans (four tiles), of the shape noise, and of the detail. */
export const COVER = TILE * 4;
export const SHAPE = 2048;
export const DETAIL = 256;
/** Texels of the coverage map along a side, and of the 3D noise. */
export const COVER_SIZE = 512;
export const NOISE_SIZE = 64;
/** Metres up to the cirrus. */
const CIRRUS = 9000;
const windGlsl = (() => {
	const [x, z] = clouds.wind;
	const l = Math.hypot(x, z);
	return `vec2(${(x / l).toFixed(4)}, ${(z / l).toFixed(4)})`;
})();

/** Each country's cloud: none over the desert's hard blue. */
export type CloudLayer = {
	/** The underside and the top, metres, and how far towers climb above the top. */
	base: number;
	top: number;
	towers: number;
	/** How much of the sky is cloud (0 to 1), and how dense the cloud is. */
	cover: number;
	density: number;
	/** 1: a deck, flat-topped and spreading; 0: heaped cumulus. */
	deck: number;
	/** How much thin, high cirrus streaks the sky above (0 to 1). */
	cirrus: number;
};
export const cloudLayers: Record<FlightCountry, CloudLayer | undefined> = {
	clouds: {
		base: clouds.base,
		top: clouds.top,
		towers: clouds.towers,
		cover: 0.9,
		density: 1,
		deck: 1,
		cirrus: 0.3,
	},
	ocean: {
		base: 700,
		top: 1500,
		towers: 500,
		cover: 0.26,
		density: 0.85,
		deck: 0,
		cirrus: 0.85,
	},
	desert: undefined,
	glacier: {
		base: 2100,
		top: 2900,
		towers: 600,
		cover: 0.34,
		density: 0.8,
		deck: 0,
		cirrus: 0.4,
	},
};

/** How far the noises are shifted for this tile and drift: whole turns fall away, so the numbers stay small. */
export function cloudOffsets(
	tile: readonly [number, number],
	drift: readonly [number, number],
) {
	const turn = (metres: number, period: number) => {
		const t = metres / period;
		return t - Math.floor(t);
	};
	const at = (period: number) =>
		[
			turn(tile[0] * TILE - drift[0], period),
			turn(tile[1] * TILE - drift[1], period),
		] as const;
	return { cover: at(COVER), shape: at(SHAPE), detail: at(DETAIL) };
}

const header = /* glsl */ `#version 300 es
precision highp float;
precision highp int;
precision highp sampler3D;
`;

/** One triangle over the whole target. */
export const fullVertex = /* glsl */ `${header}
out vec2 vUv;
void main() {
	vec2 corner = vec2(float((gl_VertexID & 1) * 4 - 1), float((gl_VertexID & 2) * 2 - 1));
	vUv = corner * 0.5 + 0.5;
	gl_Position = vec4(corner, 0.0, 1.0);
}
`;

const tiling = /* glsl */ `
uvec3 h3(uvec3 v) {
	v = v * 1664525u + 1013904223u;
	v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
	v ^= v >> 16u;
	v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
	return v;
}
vec3 rand3(ivec3 c) {
	return vec3(h3(uvec3(c + 4096))) / 4294967295.0;
}
/** Cellular noise repeating every \`period\` cells: 1 at a cell's point, falling away from it. */
float worley(vec3 p, int period) {
	vec3 x = p * float(period);
	ivec3 c = ivec3(floor(x));
	vec3 f = x - floor(x);
	float best = 1e9;
	for (int k = -1; k <= 1; k++)
		for (int j = -1; j <= 1; j++)
			for (int i = -1; i <= 1; i++) {
				ivec3 o = ivec3(i, j, k);
				ivec3 w = (c + o + period * 64) % period;
				vec3 d = vec3(o) + rand3(w) - f;
				best = min(best, dot(d, d));
			}
	return 1.0 - clamp(sqrt(best), 0.0, 1.0);
}
/** Gradient noise repeating every \`period\` cells, about -1 to 1. */
float perlin(vec3 p, int period) {
	vec3 x = p * float(period);
	ivec3 c = ivec3(floor(x));
	vec3 f = x - floor(x);
	vec3 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
	float v[8];
	for (int n = 0; n < 8; n++) {
		ivec3 o = ivec3(n & 1, (n >> 1) & 1, (n >> 2) & 1);
		ivec3 w = (c + o + period * 64) % period;
		vec3 g = rand3(w + 777) * 2.0 - 1.0;
		v[n] = dot(g, f - vec3(o));
	}
	return mix(
		mix(mix(v[0], v[1], u.x), mix(v[2], v[3], u.x), u.y),
		mix(mix(v[4], v[5], u.x), mix(v[6], v[7], u.x), u.y),
		u.z
	) * 1.4;
}
float remap(float v, float a, float b, float c, float d) {
	return c + (v - a) / (b - a) * (d - c);
}
`;

/**
 * One slice of the 3D noise: red, billowing Perlin-Worley for the clouds' shape; green, blue and
 * alpha, finer cellular noise to wear their edges.
 */
export const noiseFragment = /* glsl */ `${header}
in vec2 vUv;
uniform float uSlice;
out vec4 colour;
${tiling}
void main() {
	vec3 p = vec3(gl_FragCoord.xy, uSlice + 0.5) / ${NOISE_SIZE}.0;
	float pn = 0.5 + 0.5 * (perlin(p, 4) * 0.6 + perlin(p, 8) * 0.28 + perlin(p, 16) * 0.12);
	float w1 = worley(p, 4);
	float w2 = worley(p, 8);
	float w3 = worley(p, 16);
	float wf = w1 * 0.625 + w2 * 0.25 + w3 * 0.125;
	float pw = clamp(remap(pn, wf - 1.0, 1.0, 0.0, 1.0), 0.0, 1.0);
	float d1 = worley(p, 8) * 0.625 + worley(p, 16) * 0.25 + worley(p, 32) * 0.125;
	colour = vec4(pw, w2, w3, d1);
}
`;

/** The coverage map: red, where cloud stands; green, how tall it grows there. */
export const coverFragment = /* glsl */ `${header}
in vec2 vUv;
out vec4 colour;
${tiling}
float fbm(vec2 uv, int period) {
	float s = 0.0;
	float a = 0.5;
	for (int i = 0; i < 5; i++) {
		s += a * perlin(vec3(uv, 0.37), period);
		a *= 0.5;
		period *= 2;
	}
	return s;
}
void main() {
	vec2 uv = gl_FragCoord.xy / ${COVER_SIZE}.0;
	float cells = worley(vec3(uv, 0.21), 24) * 0.7 + worley(vec3(uv, 0.63), 48) * 0.3;
	float broad = fbm(uv, 4);
	float cover = clamp(0.5 + 0.9 * broad + 0.55 * (cells - 0.55), 0.0, 1.0);
	float tall = clamp(0.5 + 1.1 * fbm(uv + 0.31, 8), 0.0, 1.0);
	colour = vec4(cover, tall, 0.0, 1.0);
}
`;

/** The cloud's density at a point, and its light and shadow: shared by the march and the ground. */
export const cloudGlsl = /* glsl */ `
float remap(float v, float a, float b, float c, float d) {
	return c + (v - a) / (b - a) * (d - c);
}
uniform sampler2D uCover;
uniform sampler3D uNoise;
uniform vec2 uCoverOff;
uniform vec2 uShapeOff;
uniform vec2 uDetailOff;
/** base, top, towers, cover; then density, deck. */
uniform vec4 uLayer;
uniform vec2 uLayerLook;
uniform float uCirrus;
float cloudTop() {
	return uLayer.y + uLayer.z;
}
/**
 * The high cirrus seen from \`from\` along d: its light and how much of what is behind it it hides.
 * Thin patches on a plane far up, drawn out into fibres along the wind. soft (0 to 1) blurs
 * them, as a rough sea mirrors them: no fibres, a broad edge.
 */
vec4 cirrusAt(vec3 from, vec3 d, float soft) {
	if (uCirrus <= 0.0 || d.y < 0.015) return vec4(0.0);
	float t = (${CIRRUS}.0 - from.y) / d.y;
	vec2 q = from.xz + d.xz * t;
	vec2 w = ${windGlsl};
	vec2 u = vec2(dot(q, w), dot(q, vec2(-w.y, w.x)));
	// How many metres one picture element spans up there, across the fibres.
	float far = t * 0.0017 / max(d.y, 0.1);
	vec3 s1 = vec3(u.x / 14000.0, u.y / 7000.0, 0.37) + vec3(uShapeOff.x, uShapeOff.y, 0.0) * 0.15;
	vec4 a = textureLod(uNoise, s1, log2(max(far / ${(7000 / NOISE_SIZE).toFixed(1)}, 1.0)));
	// The fibres wander, bent by the larger noise, and break off: not lines to the horizon.
	vec3 s2 = vec3(u.x / 3000.0, u.y / 1600.0, 0.71) + a.gba * 0.45;
	vec4 b = textureLod(uNoise, s2, log2(max(far / ${(1600 / NOISE_SIZE).toFixed(2)}, 1.0)));
	float spread = smoothstep(0.64 - 0.2 * soft, 0.9 + 0.1 * soft, a.r + 0.3 * (a.g - 0.5));
	float fibre = mix(0.25 + 0.75 * smoothstep(0.4, 0.8, b.g + 0.35 * (b.r - 0.5)), 0.6, soft);
	float cover = spread * fibre * uCirrus * smoothstep(0.015, 0.12, d.y);
	float mu = dot(d, uSunDir);
	float forward = (1.0 - 0.36) / pow(1.0 + 0.36 - 1.2 * mu, 1.5);
	vec3 lit = sunLight() * (0.3 + 0.12 * forward) + uSkyAmbient * 1.3;
	return vec4(lit, cover * 0.75);
}
/** How much cloud stands over this place (0 to 1) and how far up its top is (metres). */
vec2 coverAt(vec2 xz) {
	vec4 c = texture(uCover, xz / ${COVER}.0 + uCoverOff);
	vec4 c2 = texture(uCover, xz / ${(COVER / 4).toFixed(1)} + uCoverOff * 4.0 + 0.37);
	float cover = clamp(mix(c.r, c2.r, 0.35) + (uLayer.w - 0.5) * 1.4, 0.0, 1.0);
	float rise = uLayer.y - uLayer.x;
	// Heaped cloud stands taller the deeper into its patch: a dome, not a wall. A deck's top rolls
	// a little; here and there a tower climbs out of it.
	float dome = sqrt(smoothstep(0.04, 0.8, cover));
	float deck = 0.72 + 0.28 * c.g;
	float heap = dome * (0.35 + 0.65 * c.g);
	// A tower is a rounded heap on a broad base, never a spire on a small cloud.
	float tower = smoothstep(0.55, 0.9, c2.g) * (1.0 - uLayerLook.y);
	tower *= (2.0 - tower) * smoothstep(0.35, 0.75, cover);
	float top = uLayer.x + rise * mix(heap, deck, uLayerLook.y) + uLayer.z * tower * dome;
	return vec2(cover, top);
}
/** How thick the cloud's edge is, metres: thin over a flat-topped deck, deep round heaped cloud. */
float cloudScale() {
	return uLayerLook.y > 0.5 ? 120.0 : 230.0;
}
/**
 * Cloud at p (metres into the tile), 0 to 1: inside the bank under the local top, its boundary
 * thrown in and out by billowing noise, so the edges come sharp (after claude-3d-worlds, MIT;
 * see THIRD-PARTY-LICENSES.txt). \`fine\` also wears the edges;
 * \`far\` is how many metres one picture element spans there, so the noise is read no finer.
 */
float cloudAt(vec3 p, vec2 cov, bool fine, float far) {
	bool deck = uLayerLook.y > 0.5;
	float scale = cloudScale();
	// Heaped cloud's underside is flat, but not one plane: it stands higher and lower by some tens
	// of metres from cloud to cloud.
	float belly = uLayer.x + (deck ? 0.0 : 90.0 * (cov.x - 0.5));
	float bank = min((cov.y - p.y) / scale, (p.y - belly) / (deck ? 60.0 : 110.0));
	bank -= (1.0 - smoothstep(0.0, 0.3, cov.x)) * 2.0;
	if (bank < -1.2) return 0.0;
	float k = deck ? 3.0 : 2.0;
	vec3 s = (p / ${SHAPE}.0 + vec3(uShapeOff.x, 0.0, uShapeOff.y)) * k;
	vec4 a = textureLod(uNoise, s, log2(max(far * k / ${SHAPE / NOISE_SIZE}.0, 1.0)));
	float billow = dot(a.gba, vec3(0.65, 0.25, 0.1));
	float boundary = bank + (a.r - 0.6) * 1.3 + (billow - 0.5) * 1.2;
	// Heaped cloud's underside sags and lifts in lumps.
	if (!deck) boundary += (1.0 - smoothstep(0.0, 1.2, (p.y - belly) / 110.0)) * (a.g - 0.5) * 1.6;
	if (fine && boundary > -0.5) {
		float kd = deck ? 2.0 : 1.0;
		vec3 e = (p / ${DETAIL}.0 + vec3(uDetailOff.x, 0.0, uDetailOff.y)) * kd + a.r * 0.18;
		float lod = log2(max(far * kd / ${DETAIL / NOISE_SIZE}.0, 1.0));
		vec4 wear = textureLod(uNoise, e, lod);
		boundary += 0.32 * (dot(wear.gba, vec3(0.57, 0.28, 0.15)) - 0.5) * (1.0 - smoothstep(3.0, 5.0, lod));
	}
	return smoothstep(-0.16, 0.26, boundary);
}
/** How much sunlight passes the clouds above a point of the ground. */
float cloudShadow(vec3 p) {
	if (uSunDir.y < 0.02 || p.y > cloudTop()) return 1.0;
	float depth = 0.0;
	for (int i = 0; i < 4; i++) {
		float y = mix(uLayer.x, uLayer.y, (float(i) + 0.5) / 4.0);
		if (y < p.y) continue;
		vec3 s = p + uSunDir * ((y - p.y) / uSunDir.y);
		vec2 cov = coverAt(s.xz);
		depth += cloudAt(s, cov, false, 0.0);
	}
	return mix(0.3, 1.0, exp(-depth * 3.0 * uLayerLook.x / max(uSunDir.y, 0.25)));
}
`;

export const cloudMarchFragment = (air: string) => /* glsl */ `${header}
in vec2 vUv;
uniform sampler2D uScene;
uniform mat4 uSkyRay;
uniform vec3 uCam;
uniform float uVisibility;
uniform float uTurn;
out vec4 colour;
${air}
${cloudGlsl}
#define SIGMA (0.1 * uLayerLook.x)
float hg(float c, float g) {
	return (1.0 - g * g) / pow(1.0 + g * g - 2.0 * g * c, 1.5);
}
/**
 * How much cloud lies between p and the sun, near by in short steps and one look farther. This
 * and the light below follow claude-3d-worlds (MIT; see THIRD-PARTY-LICENSES.txt).
 */
float towardSun(vec3 p, float far, int steps) {
	float ds = 4.0;
	float s = 0.0;
	float total = 0.0;
	for (int i = 0; i < 6; i++) {
		if (i >= steps) break;
		vec3 q = p + uSunDir * (s + 0.5 * ds);
		total += cloudAt(q, coverAt(q.xz), i < 3, far) * ds;
		s += ds;
		ds *= 1.82;
	}
	vec3 q = p + uSunDir * 260.0;
	total += cloudAt(q, coverAt(q.xz), false, far) * 120.0;
	return total * SIGMA;
}
void main() {
	vec3 d = normalize((uSkyRay * vec4(vUv * 2.0 - 1.0, 1.0, 1.0)).xyz);
	float scene = texture(uScene, vUv).a;
	// The cirrus behind all the rest, where the sky shows (it stands far past any ground).
	vec4 high = scene > 50000.0 ? cirrusAt(uCam, d, 0.0) : vec4(0.0);
	vec4 bare = vec4(high.rgb * high.a, 1.0 - high.a);
	float low = uLayer.x;
	float top = cloudTop();
	// Where the ray is between the layer's floor and ceiling.
	float t0 = 0.0;
	float t1 = 1e9;
	if (abs(d.y) < 1e-4) {
		if (uCam.y < low || uCam.y > top) { colour = bare; return; }
	} else {
		float a = (low - uCam.y) / d.y;
		float b = (top - uCam.y) / d.y;
		t0 = max(0.0, min(a, b));
		t1 = max(a, b);
	}
	t1 = min(t1, min(scene, 42000.0));
	if (t1 <= t0) { colour = bare; return; }
	float jitter = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))) + uTurn);
	float mu = dot(d, uSunDir);
	vec3 sun = sunLight() * 1.7;
	vec3 sky = uSkyAmbient * 1.5;
	vec3 under = mix(uGroundAmbient, uSkyAmbient, 0.5) * (uLayerLook.y > 0.5 ? 0.8 : 1.15);
	float T = 1.0;
	vec3 light = vec3(0.0);
	float t = t0 + (2.0 + t0 * 0.014) * jitter;
	float scale = cloudScale();
	for (int i = 0; i < 200; i++) {
		if (t >= t1 || T < 0.01) break;
		float ds = 2.0 + t * 0.014;
		vec3 p = uCam + d * t;
		vec2 cov = coverAt(p.xz);
		// Above the cloud here: going down, straight on to its top; level or rising, in long
		// strides, so the far deck is still reached along the horizon.
		if (p.y > cov.y + scale * 1.2) {
			t += d.y < -0.01 ? clamp((p.y - cov.y - scale) / -d.y, ds, 200.0 + t * 0.05) : ds * 3.0;
			continue;
		}
		float far = t * 0.0017;
		float dens = cloudAt(p, cov, true, far);
		if (dens > 0.002) {
			// Inside the cloud, steps no longer than a part of its edge, so the edge does not come
			// out in grains.
			ds = min(ds, 1.5 + scale * 0.12 + t * 0.004);
			float rho = dens * SIGMA;
			// Far off, the near steps toward the sun are finer than a picture element: fewer of them.
			float tau = towardSun(p, far, t > 2500.0 ? 3 : 6);
			// Light scattered many times, as fainter, wider copies of the first.
			float energy = 0.0;
			float atten = 1.0;
			float contrib = 1.0;
			float ecc = 1.0;
			for (int j = 0; j < 4; j++) {
				float phase = mix(hg(mu, 0.78 * ecc), hg(mu, -0.25 * ecc), 0.28);
				energy += 0.495 * contrib * exp(-tau * atten) * (0.67 + 0.33 * phase);
				atten *= 0.52;
				contrib *= 0.55;
				ecc *= 0.5;
			}
			float powder = 1.0 - exp(-18.0 * rho);
			float h = clamp((p.y - low) / max(cov.y - low, 1.0), 0.0, 1.0);
			vec3 ambient = mix(under, sky, smoothstep(0.0, 1.0, h)) * (0.6 + 0.4 * exp(-tau * 0.28));
			// Deep in the cloud the light has come through by many scatterings: grey, not dark; and
			// round the eye when it is inside a deck's upper part, with the sun just above, bright.
			float round = 0.2 * h * h * uLayerLook.y * exp(-t / 150.0);
			vec3 lit = ambient + sun * (energy * (0.57 + 0.43 * powder) + 0.04 + round);
			// Far off, the cloud goes into the haze like the ground.
			lit = mix(lit, skyColour(d), 1.0 - exp(-t / (uVisibility * 1.4)));
			float through = exp(-rho * ds);
			light += T * (1.0 - through) * lit;
			T *= through;
		}
		t += ds;
	}
	colour = vec4(light + T * bare.rgb, T * bare.a);
}
`;
