import { common, groundNoise } from "../climate/glsl";
import { shadowGlsl, type ShadowMap } from "../sun-shadows";
import {
	DECK,
	FLOOD,
	FLOODS,
	LAMP_ARM,
	lampAt,
	LAMPS,
	LAP,
	LOOP,
	sections,
} from "./kinds";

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
/** The roofs the sun comes over: metres from the houses' mean height to the lowest, and from there to the highest. */
uniform vec2 uRoofs;
const vec3 lampColour = vec3(0.93, 0.72, 0.42);
/** 0 to 1: how far within a hall the place lies that is being drawn. A material of the city says it first (indoorsAt). */
float indoors = 0.0;
/** How far the lamps are on there: in a hall they are so by day too. */
float lampsOn() {
	return max(uLamps, 0.8 * indoors);
}

vec4 roadRow(float s, int row) {
	return texelFetch(uSection, ivec2(int(mod(s, ${LOOP}.0)), row), 0);
}
/** Metres to the left and the right houses, the road's height, and its open side (its sign) and which street it is: 1 an avenue, its road there, 2 a quay, its water there, and with houses there 3 a back street, 4 a neon street, 5 a market; 7 is a bridge, water on both its sides; within a building 8 is an arcade and 9 a platform, its tracks there. */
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
/** How high a bridge stands there over the level of its banks. */
float liftAt(float s) {
	float i = floor(s);
	return mix(roadRow(i, 2).z, roadRow(i + 1.0, 2).z, s - i);
}
/** The ground's height, off the road too: beside a bridge the banks and the water keep their level. */
float groundAt(float s, float u) {
	return groundAt(s) - liftAt(s) * step(${f(DECK)}, abs(u));
}
/** The way on, in x and z. */
vec2 wayAt(float s) {
	float i = floor(s);
	float heading = mix(roadRow(i, 2).x, roadRow(i + 1.0, 2).x, s - i);
	return vec2(cos(heading), sin(heading));
}
/** The houses' mean height, changing slowly where a new district begins. */
float eavesAt(float s) {
	float i = floor(s - 0.5);
	return mix(roadRow(i, 2).y, roadRow(i + 1.0, 2).y, s - 0.5 - i);
}
/** 0 to 1: how far it lies within a hall, below its roof. */
float indoorsAt(float s, float h) {
	float i = floor(s - 0.5);
	vec2 roofs = vec2(roadRow(i, 2).w, roadRow(i + 1.0, 2).w);
	vec2 under = step(0.5, roofs) * step(vec2(h), roofs);
	return mix(under.x, under.y, s - 0.5 - i);
}
/** The place just before a face: a hall's own front stands where it begins, and looks out. */
float before(float s, vec3 face) {
	return s + 0.6 * dot(face.xz, wayAt(s));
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
	float up = max(eavesAt(s) - h, 0.0);
	float l = max(u + w.x, 0.0);
	float r = max(w.y - u, 0.0);
	float seen = 0.5 * (l / sqrt(l * l + up * up + 1e-3) + r / sqrt(r * r + up * up + 1e-3));
	// By lamplight the open sky gives little: a wide street is hardly lighter than a narrow one.
	float open_ = mix(0.3, 0.2, uLamps) + mix(0.6, 0.25, uLamps) * seen;
	if (indoors <= 0.0) return open_;
	// Into an arcade it falls through the glass, into a station only at its ends.
	return mix(open_, abs(sectionAt(s).w) < 8.5 ? mix(0.42, 0.14, uLamps) : 0.05, indoors);
}
/** What a hall's own rows of lamps under its roof throw on a face there, 'up' being how far it looks up. */
vec3 roomLight(float s, float up) {
	if (indoors <= 0.0) return vec3(0.0);
	vec3 tint = abs(sectionAt(s).w) < 8.5 ? vec3(0.5, 0.41, 0.33) : vec3(0.84, 0.77, 0.66);
	return tint * indoors * (0.78 + 0.22 * up);
}
/** Metres from the middle to the lamps' posts, on the open side; where theirs are globes over the post, an arm more. */
float lampRow(vec4 section) {
	float beyond = abs(section.w);
	return beyond < 1.5 ? ${f(lampAt("avenue"))} : beyond < 2.5 ? ${f(lampAt("quay"))} : beyond > 6.5 ? ${f(lampAt("bridge"))} : min(section.x, section.y) - (beyond < 3.5 || beyond > 4.5 ? 0.45 : ${f(sections.neon.right - lampAt("neon") - LAMP_ARM)});
}
/** What the street lamps throw on the ground. */
float lampPool(float s, float u) {
	vec4 section = sectionAt(s);
	if (abs(section.w) > 7.5) return 0.0;
	float ds = s - ${LAMPS}.0 * floor(s / ${LAMPS}.0 + 0.5);
	float du = u - sign(section.w) * (lampRow(section) - ${f(LAMP_ARM)});
	return exp(-(ds * ds + du * du) / 7.0);
}
/** What the floodlights over the wharf beyond a canal throw on it, on the wall there and on the cargo. */
float floodlit(float s, float u, float h, vec3 n) {
	vec4 section = sectionAt(s);
	float beyond = abs(section.w);
	bool spans = beyond > 6.5 && beyond < 7.5;
	if (beyond < 1.5 || (beyond > 2.5 && !spans) || h > ${f(FLOOD)}) return 0.0;
	float off = spans ? min(section.x + u, section.y - u) : (section.w > 0.0 ? section.y : section.x) - u * sign(section.w);
	float ds = s - ${f(FLOODS)} * floor(s / ${f(FLOODS)} + 0.5);
	float down = ${f(FLOOD)} - h;
	// Right below a lamp the wall is bright, and the light spreads as it falls.
	float wide = 0.8 + down * 0.7;
	return exp(-ds * ds / (wide * wide)) / (0.55 + 0.16 * down) * smoothstep(8.0, 1.0, off) * (0.75 + 0.35 * n.z);
}
/** What a wall's own lamps and boards throw on it, and on what stands before it, below them. */
vec3 washed(float s, float u, float h) {
	vec2 w = softAt(s);
	float l = u + w.x;
	float r = w.y - u;
	float side = step(r, l);
	float on = smoothstep(1.8, 0.4, min(l, r));
	if (on <= 0.0) return vec3(0.0);
	vec3 light = wallLight(side, s, h + 0.9, 1.6) * 0.7 + wallLight(side, s, h + 1.9, 2.4) * 1.05 + wallLight(side, s, h + 3.0, 3.0) * 0.6;
	// (Under a row of boards it is no whiter than under one.)
	return light * on / (1.0 + 1.1 * max(light.r, max(light.g, light.b)));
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
	return max(mix(vec3(dot(light, vec3(0.33))), light, 1.1), 0.0) * mix(2.9, 1.8, lampsOn());
}
/** The light of the shops and the boards on the ground right before them. */
vec3 spill(float s, float u) {
	vec4 section = sectionAt(s);
	float l = max(u + section.x, 0.0);
	float r = max(section.y - u, 0.0);
	vec3 low = wallLight(0.0, s, 1.6, 3.2) * exp(-l * 0.42) + wallLight(1.0, s, 1.6, 3.2) * exp(-r * 0.42);
	vec3 high = wallLight(0.0, s, 6.0, 4.6) * exp(-l * 0.12) + wallLight(1.0, s, 6.0, 4.6) * exp(-r * 0.12);
	return (low + high * 0.36) * 2.1 * mix(0.15, 1.0, lampsOn());
}
/** Whether the sun comes over the roofs of the side it stands on. */
float overRoofs(float s, float u, float h, vec2 way) {
	float across = dot(uSunDir.xz, vec2(-way.y, way.x));
	float along = dot(uSunDir.xz, way);
	vec2 w = softAt(s);
	float wall = across > 0.0 ? w.y : -w.x;
	float t = (wall - u) / (abs(across) < 0.02 ? (across < 0.0 ? -0.02 : 0.02) : across);
	if (t < 0.0) return 1.0;
	float roof = eavesAt(s) + uRoofs.x + uRoofs.y * hash(vec3(floor((s + along * t) / 11.0), across > 0.0 ? 1.0 : 0.0, 6.0));
	return smoothstep(-0.4, 0.4, h + uSunDir.y * t - roof);
}
/** All the light on a face turned to 'face' (in the world). */
vec3 lightAt(float s, float u, float h, vec3 face) {
	float hidden = shadowAt(vWorld, face);
	vec2 way = wayAt(s);
	vec3 n = vec3(dot(face.xz, way), dot(face.xz, vec2(-way.y, way.x)), face.y);
	float at = clamp(u, -40.0, 40.0);
	vec3 light = uFill * (0.6 + 0.4 * n.z) * openness(s, at, h) + roomLight(s, n.z);
	light += wallsOn(s, at, h, n) * mix(0.3, 1.0, lampsOn());
	light += lampColour * lampPool(s, u) * 0.6 * lampsOn() * smoothstep(6.0, 0.0, h);
	light += (lampColour * floodlit(s, u, h, n) + washed(s, at, h) * (1.0 - 0.6 * abs(n.z))) * lampsOn();
	if (n.z > 0.5 && h < 0.5) light += spill(s, at);
	float facing = max(dot(face, uSunDir), 0.0);
	if (facing > 0.0 && uSunlight.r > 0.0)
		light += uSunlight * facing * (n.z > 0.5 ? 0.5 : 1.0) * overRoofs(s, at, h, way) * (1.0 - hidden) * (1.0 - indoors);
	return light;
}
/** The air as it looks there: in a hall it has its lamps' light, and little of the sky's. */
vec3 airThere() {
	return mix(uHaze, uHaze * 0.22 + vec3(0.15, 0.125, 0.115), indoors);
}
/** A colour seen through dist metres of the city's air. What is not made yet lies behind it. */
vec3 hazed(vec3 colour, float dist) {
	float thick = min(1.0 - exp(-pow(dist / uHazeDistance, 1.25)), 0.93);
	thick = max(thick, smoothstep(1010.0, 1300.0, dist));
	return mix(colour, airThere() * (0.92 + 0.3 * smoothstep(0.0, 60.0, vWorld.y - uFloor)), thick);
}
/** Snow lying on what faces up. */
vec3 snowed(vec3 colour, vec3 light, vec3 face, float s) {
	float lies = uCover * smoothstep(0.45, 0.85, face.y) * (1.0 - coverAt(s).x);
	return mix(colour, vec3(0.8, 0.82, 0.86) * light, lies);
}
`;
