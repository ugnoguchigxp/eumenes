import { common, groundNoise } from "../climate/glsl";
import { shadowGlsl, type ShadowMap } from "../sun-shadows";
import { LAMP_ARM, lampAt, LAMPS, LAP, LOOP } from "./kinds";

/** The street round the eye, a texel to 3.9 cm. */
export const streetShadowMap: ShadowMap = {
	size: 2048,
	half: 40,
	away: 110,
	far: 220,
	soft: 0.06,
	lift: 0.03,
	bias: 0.03,
};
/** Metres of wall the pictures of its light show, from the ground up, and how fine they are. */
export const GLOW_HIGH = 24;
export const GLOW_WIDE_TEXELS = 2048;
export const GLOW_HIGH_TEXELS = 64;
/** The houses' mean height, for how much sky is left between them. */
const EAVES = 36;

const f = (n: number) => n.toFixed(5);

/**
 * The light in a street between tall houses, for every material of it: what the sky leaves, the
 * shops and boards on both walls, the street lamps, the sun over the roofs, and the haze. The walls'
 * light is read from a picture of each wall (./strip.ts), so any number of signs costs the same.
 * Places are `s`, `u` and `h` (./kinds.ts). Declares `vWorld`, the place in the scene.
 */
export const streetLight = /* glsl */ `
${common}
${groundNoise}
${shadowGlsl(streetShadowMap, 8)}
varying vec3 vWorld;
/** What each wall gives off: along it (${LOOP} m, and round again) and up. */
uniform sampler2D uGlowLeft;
uniform sampler2D uGlowRight;
/** The road, a column a metre (./strip.ts). */
uniform highp sampler2D uSection;
/** Stains, grit, streaks and scratches, laid without a seam (./grime.ts). */
uniform sampler2D uGrime;
/** Where the eye is along the road, less whole laps; how far on the city is made; its road's height. */
uniform float uHere;
uniform float uMade;
uniform float uFloor;
/** How far the lamps are on: 0 by day, 1 by night. */
uniform float uLamps;
/** The haze, with the city's own light in it, and the metres it takes. */
uniform vec3 uHaze;
uniform float uHazeDistance;
/** The light of the whole open sky, and the sun's. */
uniform vec3 uFill;
uniform vec3 uSunlight;
const vec3 lampColour = vec3(0.93, 0.72, 0.42);

vec4 roadRow(float s, int row) {
	return texelFetch(uSection, ivec2(int(mod(s, ${LOOP}.0)), row), 0);
}
/** Metres to the left and the right houses, the road's height, and its open side (its sign) and what is there: 1 a road, 2 water, 3 nothing but houses. */
vec4 sectionAt(float s) {
	return roadRow(floor(s), 0);
}
/** How far it is roofed over, thinning out over the last metre, and its grade. */
vec2 coverAt(float s) {
	float i = floor(s - 0.5);
	return mix(roadRow(i, 1).xy, roadRow(i + 1.0, 1).xy, s - 0.5 - i);
}
/** Metres to the houses, changing slowly where a new district begins. */
vec2 softAt(float s) {
	float i = floor(s - 0.5);
	return mix(roadRow(i, 1).zw, roadRow(i + 1.0, 1).zw, s - 0.5 - i);
}
float groundAt(float s) {
	float i = floor(s);
	return mix(roadRow(i, 0).z, roadRow(i + 1.0, 0).z, s - i);
}
/** The way on, in x and z. */
vec2 wayAt(float s) {
	float i = floor(s);
	float heading = mix(roadRow(i, 2).x, roadRow(i + 1.0, 2).x, s - i);
	return vec2(cos(heading), sin(heading));
}
/** How far beyond the eye, whatever the lap. */
float aheadOf(float s) {
	float d = s - uHere;
	return d - ${LAP}.0 * floor(d / ${LAP}.0 + 0.5);
}
/** A wall's light at h, taken from ever wider round there as lod grows. */
vec3 wallLight(float side, float s, float h, float lod) {
	vec2 at = vec2(s / ${LOOP}.0, clamp(h, 0.2, ${GLOW_HIGH}.0 - 0.2) / ${GLOW_HIGH}.0);
	return side < 0.5 ? textureLod(uGlowLeft, at, lod).rgb : textureLod(uGlowRight, at, lod).rgb;
}
/** How much light the sky and the pale walls leave between the houses. */
float openness(float s, float u, float h) {
	vec2 w = softAt(s);
	float up = max(${EAVES}.0 - h, 0.0);
	float l = max(u + w.x, 0.0);
	float r = max(w.y - u, 0.0);
	float seen = 0.5 * (l / sqrt(l * l + up * up + 1e-3) + r / sqrt(r * r + up * up + 1e-3));
	return mix(0.46, 0.34, uLamps) + 0.8 * seen;
}
/** Metres from the middle to the lamps' posts, on the open side. */
float lampRow(vec4 section) {
	float beyond = abs(section.w);
	return beyond < 1.5 ? ${f(lampAt("avenue"))} : beyond < 2.5 ? ${f(lampAt("quay"))} : min(section.x, section.y) - 0.45;
}
/** What the street lamps throw on the ground. */
float lampPool(float s, float u) {
	vec4 section = sectionAt(s);
	float ds = s - ${LAMPS}.0 * floor(s / ${LAMPS}.0 + 0.5);
	float du = u - sign(section.w) * (lampRow(section) - ${f(LAMP_ARM)});
	return exp(-(ds * ds + du * du) / 7.0);
}
/** What both walls throw on a face there, n being its way along s, along u and up. */
vec3 wallsOn(float s, float u, float h, vec3 n) {
	vec2 w = softAt(s);
	float l = max(u + w.x, 0.35);
	float r = max(w.y - u, 0.35);
	float at = h * 0.6 + 1.8;
	vec3 left = wallLight(0.0, s, at, clamp(log2(l * 4.8) + 0.6, 1.0, 6.0)) * (0.42 + 0.58 * max(-n.y, 0.0) + 0.22 * n.z) / (1.0 + l * 0.09);
	vec3 right = wallLight(1.0, s, at, clamp(log2(r * 4.8) + 0.6, 1.0, 6.0)) * (0.42 + 0.58 * max(n.y, 0.0) + 0.22 * n.z) / (1.0 + r * 0.09);
	vec3 light = left + right;
	return max(mix(vec3(dot(light, vec3(0.33))), light, 1.1), 0.0) * 2.9;
}
/** Whether the sun comes over the roofs of the side it stands on, 27 to 53 m up. */
float overRoofs(float s, float u, float h, vec2 way) {
	float across = dot(uSunDir.xz, vec2(-way.y, way.x));
	float along = dot(uSunDir.xz, way);
	vec2 w = softAt(s);
	float wall = across > 0.0 ? w.y : -w.x;
	float t = (wall - u) / (abs(across) < 0.02 ? (across < 0.0 ? -0.02 : 0.02) : across);
	if (t < 0.0) return 1.0;
	float roof = 27.0 + 26.0 * hash(vec3(floor((s + along * t) / 11.0), across > 0.0 ? 1.0 : 0.0, 6.0));
	return smoothstep(-0.4, 0.4, h + uSunDir.y * t - roof);
}
/** All the light on a face turned to 'face' (in the world). */
vec3 lightAt(float s, float u, float h, vec3 face) {
	float hidden = shadowAt(vWorld, face);
	vec2 way = wayAt(s);
	vec3 n = vec3(dot(face.xz, way), dot(face.xz, vec2(-way.y, way.x)), face.y);
	float at = clamp(u, -40.0, 40.0);
	vec3 light = uFill * (0.6 + 0.4 * n.z) * openness(s, at, h);
	light += wallsOn(s, at, h, n) * mix(0.3, 1.0, uLamps);
	light += lampColour * lampPool(s, u) * 0.35 * uLamps * smoothstep(6.0, 0.0, h);
	float facing = max(dot(face, uSunDir), 0.0);
	if (facing > 0.0 && uSunlight.r > 0.0)
		light += uSunlight * facing * (n.z > 0.5 ? 0.5 : 1.0) * overRoofs(s, at, h, way) * (1.0 - hidden);
	return light;
}
/** A colour seen through dist metres of the city's air. What is not made yet lies behind it. */
vec3 hazed(vec3 colour, float dist) {
	float thick = min(1.0 - exp(-pow(dist / uHazeDistance, 1.25)), 0.93);
	thick = max(thick, smoothstep(1010.0, 1300.0, dist));
	return mix(colour, uHaze * (0.92 + 0.3 * smoothstep(0.0, 60.0, vWorld.y - uFloor)), thick);
}
/** Snow lying on what faces up. */
vec3 snowed(vec3 colour, vec3 light, vec3 face, float s) {
	float lies = uCover * smoothstep(0.45, 0.85, face.y) * (1.0 - coverAt(s).x);
	return mix(colour, vec3(0.8, 0.82, 0.86) * light, lies);
}
`;
