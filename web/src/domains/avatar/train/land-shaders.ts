import { rangeGlsl } from "../mountains/glsl";
import { WATER } from "./land";
import { MEET } from "./ranges";
import { common } from "./shaders";

/**
 * The ground: town paving, roofs of the far town, fields and paddies, villages, woods, rock, sand
 * and snow, all from what each corner of the height grid says the land is (see terrain.ts).
 */
export const groundVertex = /* glsl */ `
attribute vec4 aLand;
attribute vec2 aExtra;
attribute vec3 aRange;
varying vec3 vRange;
varying vec3 vWorld;
varying vec3 vNormal;
varying vec4 vLand;
varying vec2 vExtra;
void main() {
	vec4 world = modelMatrix * vec4(position, 1.0);
	vWorld = world.xyz;
	vNormal = normal;
	vLand = aLand;
	vExtra = aExtra;
	vRange = aRange;
	gl_Position = projectionMatrix * viewMatrix * world;
}
`;

const ground = /* glsl */ `
uniform vec3 uField;
uniform float uFieldWater;
uniform float uRows;
uniform float uSnowLine;
uniform sampler2D uShadowMap;
uniform mat4 uShadowMatrix;
uniform float uShadowStrength;
float noise2(vec2 p) {
	vec2 i = floor(p);
	vec2 f = p - i;
	f = f * f * (3.0 - 2.0 * f);
	float a = hash(vec3(i, 4.0));
	float b = hash(vec3(i + vec2(1.0, 0.0), 4.0));
	float c = hash(vec3(i + vec2(0.0, 1.0), 4.0));
	float d = hash(vec3(i + vec2(1.0, 1.0), 4.0));
	return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}
float fbm2(vec2 p) {
	return 0.55 * noise2(p) + 0.3 * noise2(p * 2.1 + 3.1) + 0.15 * noise2(p * 4.3 + 7.7);
}
float landIgn(vec2 p) {
	return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715))));
}
/** 4-tap rotated Poisson PCF shadow test, spatial-only angle for reduced-motion determinism. */
float landShadowAt(vec3 worldPos, vec3 n) {
	if (uShadowStrength <= 0.01) return 0.0;
	vec4 sp = uShadowMatrix * vec4(worldPos + n * 0.15, 1.0);
	vec3 sc = sp.xyz / max(sp.w, 1e-4) * 0.5 + 0.5;
	if (sc.z >= 1.0 || sc.z <= 0.0) return 0.0;
	float edge = min(min(sc.x, 1.0 - sc.x), min(sc.y, 1.0 - sc.y));
	float fade = smoothstep(0.0, 0.06, edge);
	if (fade <= 0.0) return 0.0;
	float bias = max(0.001, 0.003 * (1.0 - max(dot(n, uSunDir), 0.0)));
	float ang = landIgn(gl_FragCoord.xy) * 6.2831853;
	float ca = cos(ang);
	float sa = sin(ang);
	mat2 rot = mat2(ca, -sa, sa, ca);
	const float r = 1.4 / 768.0;
	float occ = 0.0;
	occ += step(texture2D(uShadowMap, sc.xy + rot * vec2(-0.62, -0.35) * r).r + bias, sc.z);
	occ += step(texture2D(uShadowMap, sc.xy + rot * vec2( 0.58, -0.28) * r).r + bias, sc.z);
	occ += step(texture2D(uShadowMap, sc.xy + rot * vec2(-0.24,  0.66) * r).r + bias, sc.z);
	occ += step(texture2D(uShadowMap, sc.xy + rot * vec2( 0.41,  0.54) * r).r + bias, sc.z);
	return occ * 0.25 * fade;
}
/** Rich mixed mountain forest canopy: evergreen cedar blocks + broadleaf autumn patches. */
vec3 woods(vec2 p) {
	float cedarPatch = smoothstep(0.32, 0.68, noise2(p / 110.0 + 11.3));
	float treePick = 0.65 * noise2(p / 24.0 + 7.3) + 0.35 * noise2(p / 9.0 + 19.1);
	vec3 autumnMix = treePick < 0.28 ? vec3(0.58, 0.28, 0.20)
		: treePick < 0.54 ? vec3(0.68, 0.54, 0.26)
		: treePick < 0.78 ? vec3(0.56, 0.42, 0.28)
		: uLeaf;
	vec3 broadCol = mix(uLeaf, autumnMix, uAutumn);
	broadCol = mix(broadCol, vec3(0.36, 0.32, 0.29), uBare);
	vec3 cedarCol = uEvergreen * (0.85 + 0.28 * noise2(p / 22.0));
	vec3 colour = mix(broadCol, cedarCol, cedarPatch);
	float cherry = step(0.84, noise2(p / 12.0 + 31.0)) * (1.0 - cedarPatch) * uBlossom;
	return mix(colour, vec3(0.84, 0.72, 0.75), cherry * 0.75);
}
`;

export const groundFragment = /* glsl */ `
${common}
${ground}
${rangeGlsl({ meet: MEET, reach: 1, none: 0 })}
uniform vec2 uRangeAt;
varying vec3 vRange;
varying vec3 vWorld;
varying vec3 vNormal;
varying vec4 vLand;
varying vec2 vExtra;
void main() {
	vec3 n = normalize(vNormal);
	// The mountains' own shape, finer than the grid: that carries their ridges and gullies far off.
	vec2 q0 = vWorld.xz + uRangeAt;
	vec2 qx = dFdx(q0);
	vec2 qy = dFdy(q0);
	// How far a place stands above the land round it (metres): a ridge, or below 0 a valley.
	float standing = 0.0;
	if (vRange.x > 0.001) {
		vec4 mountain = massifs(q0, qx, qy);
		vec2 slopes = vRange.yz + vRange.x * mountain.yz;
		n = normalize(vec3(-slopes.x, 1.0, -slopes.y));
		standing = vRange.x * mountain.w;
	}
	vec3 toEye = cameraPosition - vWorld;
	float distance = length(toEye);
	vec3 view = toEye / distance;
	float along = vExtra.y;
	vec2 p = vec2(along, vWorld.z);
	float h = vWorld.y;
	float d = -vWorld.z;
	float town = vLand.x;
	float forest = vLand.y;
	float farm = vLand.z;
	float village = vLand.w;
	float sea = vExtra.x;
	float slope = 1.0 - n.y;
	// Pixel sizes, before any branch.
	vec2 fp = max(fwidth(p), vec2(1e-3));
	float pixel = max(fp.x, fp.y);
	// Grass and scrub, the colour of the season.
	float patchy = fbm2(p / 35.0);
	vec3 colour = mix(uLeaf * 0.88, vec3(0.46, 0.43, 0.35), 0.32 + 0.5 * uBare) * (0.82 + 0.34 * patchy);
	// Woods: multi-scale rounded crown clusters with directional slope shading for deep Japanese mountains.
	float crowns = fbm2(p / 7.5);
	float crownsBig = fbm2(p / 26.0 + 5.1);
	float crownsSide = fbm2((p + vec2(2.2, 0.0)) / 7.5);
	float bump = mix(1.0, 0.70 + 0.62 * (crowns - crownsSide) * sign(uSunDir.x + 0.001) + 0.28 * crowns + 0.14 * crownsBig, 1.0 - smoothstep(2.0, 8.0, pixel));
	vec3 canopy = woods(p) * bump * (0.58 + 0.32 * crownsBig) * (0.82 + 0.24 * fbm2(p / 13.0));
	float wooded = smoothstep(0.32, 0.56, forest + (patchy - 0.5) * 0.36);
	colour = mix(colour, canopy, wooded);
	// Fields: uneven plots, varied crop types (paddy, dry crop, fallow earth, grass) and furrow directions.
	vec2 q = p + 14.0 * vec2(noise2(p / 70.0) - 0.5, noise2(p.yx / 70.0 + 7.0) - 0.5);
	vec2 size = vec2(34.0, 22.0);
	vec2 plot = floor(q / size);
	vec2 inPlot = fract(q / size);
	float kindRoll = hash(vec3(plot, 5.0));
	float paddy = step(kindRoll, 0.62);
	float fallow = step(0.62, kindRoll) * step(kindRoll, 0.78);
	float dryVeg = step(0.78, kindRoll);
	vec3 soil = mix(vec3(0.46, 0.40, 0.32), uField, 0.35 + 0.5 * paddy);
	vec3 dryCol = mix(uLeaf * 0.78, vec3(0.56, 0.50, 0.34), uBare * 0.6);
	vec3 crop = mix(uField, vec3(0.48, 0.42, 0.34), fallow * 0.75);
	crop = mix(crop, dryCol, dryVeg * 0.65);
	crop *= 0.88 + 0.22 * hash(vec3(plot, 6.0));
	// Furrows alternate direction plot by plot.
	float flipFurrow = step(0.5, hash(vec3(plot, 8.0)));
	float furrowCoord = mix(q.x, q.y, flipFurrow);
	float furrowPx = mix(fp.x, fp.y, flipFurrow);
	float rows = mix(1.0, 0.84 + 0.16 * step(0.5, fract(furrowCoord / 0.95)), uRows * (1.0 - smoothstep(0.3, 0.8, furrowPx / 0.95)));
	float wind = 1.0 + 0.06 * sin(along * 0.045 + vWorld.z * 0.03 - uClock * 1.4) * (1.0 - uFieldWater);
	vec3 field = crop * rows * wind;
	vec3 mirror = skyAt(reflect(-view, vec3(0.0, 1.0, 0.0))) * 0.72;
	float flooded = uFieldWater * paddy;
	field = mix(field, mix(soil, mirror, 0.58), flooded * (1.0 - uRows * 0.5));
	vec2 edge = min(inPlot, 1.0 - inPlot) * size;
	float ridge = 1.0 - smoothstep(0.6, 0.6 + 2.0 * pixel, min(edge.x, edge.y));
	field = mix(field, mix(field, uLeaf * 0.82 + vec3(0.04), 0.6), ridge * (1.0 - smoothstep(1.0, 4.0, pixel)));
	float ditch = step(mod(plot.x, 5.0), 0.5) * (1.0 - smoothstep(0.4, 0.4 + pixel, edge.x)) * (1.0 - smoothstep(1.0, 3.0, pixel));
	field = mix(field, mirror * 0.8, ditch * 0.8);
	float road = step(hash(vec3(plot.y, 0.0, 12.0)), 0.2) * (1.0 - smoothstep(1.4, 1.4 + pixel, edge.y));
	field = mix(field, vec3(0.48, 0.46, 0.42), road * (1.0 - smoothstep(1.5, 5.0, pixel)));
	field *= 1.0 - 0.22 * step(0.1, slope) * (1.0 - smoothstep(0.0, 0.18, fract(h / 2.4)));
	colour = mix(colour, field, smoothstep(0.2, 0.45, farm) * (1.0 - village));
	// Villages: yards of beaten earth, asphalt lanes, and garden green.
	vec3 yard = mix(colour, vec3(0.48, 0.45, 0.39), 0.2 + 0.24 * smoothstep(0.5, 0.8, noise2(p / 5.0)));
	float vLane = (1.0 - smoothstep(1.2, 1.8, min(abs(fract(p.x / 46.0) - 0.5) * 46.0, abs(fract(p.y / 38.0) - 0.5) * 38.0))) * (1.0 - smoothstep(1.5, 5.0, pixel));
	yard = mix(yard, vec3(0.36, 0.37, 0.38), vLane * 0.6);
	colour = mix(colour, yard, smoothstep(0.2, 0.6, village));
	// Far hamlet roofs.
	vec2 lot = floor(p / 24.0);
	vec2 inLot = fract(p / 24.0) - 0.5 + 0.12 * (vec2(hash(vec3(lot, 21.0)), hash(vec3(lot, 22.0))) - 0.5);
	float roof = step(hash(vec3(lot, 20.0)), 0.55) * step(abs(inLot.x), 0.22) * step(abs(inLot.y), 0.16);
	vec3 tile = mix(vec3(0.32, 0.35, 0.39), vec3(0.48, 0.40, 0.36), step(0.8, hash(vec3(lot, 23.0))));
	colour = mix(colour, tile, roof * smoothstep(0.45, 0.7, village) * smoothstep(300.0, 340.0, d));
	// Town paving with asphalt grain, curbs, subtle road blocks, and far roofs.
	vec2 block = floor(p / 13.0);
	float grain = noise2(p * 0.75) - 0.5;
	vec2 tCell = fract(p / 28.0);
	float tRoad = step(tCell.x, 0.14) + step(tCell.y, 0.14);
	float tCurb = step(0.14, tCell.x) * step(tCell.x, 0.17) + step(0.14, tCell.y) * step(tCell.y, 0.17);
	vec3 paving = vec3(0.34, 0.35, 0.36) * (0.94 + 0.12 * grain);
	paving = mix(vec3(0.44, 0.44, 0.42), paving, clamp(tRoad, 0.0, 1.0) * 0.7 + 0.25);
	paving = mix(paving, vec3(0.54, 0.54, 0.52), clamp(tCurb, 0.0, 1.0) * 0.45 * (1.0 - smoothstep(1.0, 4.0, pixel)));
	vec3 roofs = mix(vec3(0.40, 0.41, 0.43), vec3(0.52, 0.47, 0.44), hash(vec3(block, 2.0))) * (0.82 + 0.26 * hash(vec3(block, 3.0)));
	vec2 inBlock = fract(p / 13.0);
	roofs *= 0.65 + 0.35 * step(0.08, min(min(inBlock.x, inBlock.y), min(1.0 - inBlock.x, 1.0 - inBlock.y)));
	float lights = step(hash(vec3(floor(p / 4.0), 9.0)), 0.25 * uLit) * uNight;
	vec3 townColour = mix(paving, roofs, smoothstep(330.0, 420.0, d));
	colour = mix(colour, townColour, smoothstep(0.25, 0.5, town));
	// Bare rock only on genuinely steep cliffs (keeps Japanese mountains lush and forested).
	float steepMask = smoothstep(0.54, 0.78, slope + (patchy - 0.5) * 0.14);
	vec2 strataUv = vec2(along * 0.14, h * 0.22);
	float strataBand = 0.5 + 0.5 * sin(h * 0.28 + fbm2(strataUv * 0.45) * 5.2);
	float rockGrain = fbm2(strataUv * 1.6);
	vec3 rock = vec3(0.42, 0.41, 0.39) * (0.72 + 0.36 * rockGrain + 0.08 * strataBand);
	colour = mix(colour, rock, steepMask);
	float sand = smoothstep(0.1, 0.3, sea) * (1.0 - smoothstep(1.0, 2.6, h - ${WATER.toFixed(1)}));
	colour = mix(colour, vec3(0.70, 0.65, 0.56) * (0.92 + 0.12 * patchy), sand);
	// Snow: above the season's snow line, or lying everywhere after snowfall; less on steep rock.
	float line = uSnowLine + (patchy - 0.5) * 220.0;
	float snowy = max(smoothstep(line - 60.0, line + 60.0, h), uCover * (0.75 + 0.25 * patchy));
	snowy *= smoothstep(0.35, 0.75, n.y + 0.15);
	colour = mix(colour, vec3(0.86, 0.87, 0.9), snowy);
	colour *= 1.0 - 0.22 * uWet * (1.0 - snowy);
	// Gentle derivative normal relief on cliffs only (avoids facet hatching on lower slopes).
	vec3 dpdx = dFdx(vWorld);
	vec3 dpdy = dFdy(vWorld);
	float relief = (rockGrain * 0.85 + strataBand * 0.15) * steepMask * (1.0 - snowy * 0.7);
	vec3 r1 = cross(dpdy, n);
	vec3 r2 = cross(n, dpdx);
	float det = dot(dpdx, r1);
	vec3 shadeN = abs(det) > 1e-6 && steepMask > 0.05
		? normalize(abs(det) * n - sign(det) * (r1 * dFdx(relief) + r2 * dFdy(relief)) * 0.06)
		: n;
	float occ = landShadowAt(vWorld, shadeN);
	float sOcc = occ * uShadowStrength;
	float sun = max(dot(shadeN, uSunDir), 0.0) * uSunStrength * (1.0 - sOcc * 0.90);
	vec3 ambient = mix(uGroundAmbient, uSkyAmbient, shadeN.y * 0.5 + 0.5) * mix(vec3(1.0), vec3(0.74, 0.78, 0.86), sOcc);
	vec3 light = ambient + uSunColour * sun;
	colour *= light;
	// Less of the sky reaches down into a valley.
	colour *= 1.0 + 0.3 * vRange.x * (smoothstep(-35.0, 35.0, standing) - 0.7);
	float puddle = uWet * step(0.68, fbm2(p / 5.0)) * smoothstep(0.2, 0.5, max(town, village)) * (1.0 - snowy);
	float sheen = uWet * pow(1.0 - max(dot(view, shadeN), 0.0), 3.0) * (0.3 + 0.5 * town) + puddle;
	colour = mix(colour, skyAt(reflect(-view, shadeN)) * 0.8, sheen * 0.5);
	float townMask = smoothstep(0.35, 0.8, town);
	vec2 lampGrid = abs(fract(p / 16.0) - 0.5) * 16.0;
	float streetPool = exp(-dot(lampGrid, lampGrid) * 0.085);
	colour += vec3(0.08, 0.065, 0.04) * uNight * townMask;
	colour += vec3(0.36, 0.28, 0.18) * streetPool * uNight * townMask * (1.0 - smoothstep(220.0, 360.0, d)) * (0.65 + 0.45 * uWet);
	colour += vec3(0.84, 0.72, 0.52) * lights * smoothstep(330.0, 420.0, d) * smoothstep(0.3, 0.55, town) * 0.81;
	gl_FragColor = vec4(sunFogged(colour, distance, view), 1.0);
}
`;

/** The sea and the rivers: multi-scale noise ripples, physical Fresnel, GGX glint, broken foam. */
export const waterVertex = /* glsl */ `
attribute float aDepth;
attribute float aAlong;
varying vec3 vWorld;
varying float vDepth;
varying float vAlong;
void main() {
	vec4 world = modelMatrix * vec4(position, 1.0);
	vWorld = world.xyz;
	vDepth = aDepth;
	vAlong = aAlong;
	gl_Position = projectionMatrix * viewMatrix * world;
}
`;

export const waterFragment = /* glsl */ `
${common}
uniform float uWaves;
uniform float uRain;
varying vec3 vWorld;
varying float vDepth;
varying float vAlong;
vec2 wave(vec2 p, vec2 k, float a, float w) {
	return a * k * cos(dot(p, k) - uClock * w);
}
float wNoise(vec2 p) {
	vec2 i = floor(p);
	vec2 f = p - i;
	f = f * f * (3.0 - 2.0 * f);
	float a = hash(vec3(i, 6.0));
	float b = hash(vec3(i + vec2(1.0, 0.0), 6.0));
	float c = hash(vec3(i + vec2(0.0, 1.0), 6.0));
	float d = hash(vec3(i + vec2(1.0, 1.0), 6.0));
	return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}
void main() {
	if (vDepth < 0.0) discard;
	vec3 toEye = cameraPosition - vWorld;
	float distance = length(toEye);
	vec3 view = toEye / distance;
	vec2 p = vec2(vAlong, vWorld.z);
	float calm = 1.0 / (1.0 + distance / 260.0);
	// Soft broad swell + two layers of scrolling noise ripples eliminate parallel sine striping.
	vec2 g = vec2(0.0);
	g += wave(p, vec2(0.07, 0.05), 0.35, 0.7);
	g += wave(p, vec2(-0.06, 0.09), 0.28, 0.85);
	vec2 r1 = p * 0.28 + vec2(uClock * 0.22, -uClock * 0.14);
	vec2 r2 = p * 0.68 + vec2(-uClock * 0.31, uClock * 0.26);
	float h0 = wNoise(r1);
	float h1 = wNoise(r2);
	g += vec2(wNoise(r1 + vec2(0.18, 0.0)) - h0, wNoise(r1 + vec2(0.0, 0.18)) - h0) * 1.15;
	g += vec2(wNoise(r2 + vec2(0.18, 0.0)) - h1, wNoise(r2 + vec2(0.0, 0.18)) - h1) * 0.85;
	g *= uWaves * calm;
	// Staggered two-scale rain rings.
	vec2 cellA = floor(p / 1.5);
	vec2 jitterA = vec2(hash(vec3(cellA, 11.0)), hash(vec3(cellA, 12.0))) - 0.5;
	vec2 inA = fract(p / 1.5) - 0.5 - jitterA * 0.35;
	float phaseA = fract(uClock * 0.72 + hash(vec3(cellA, 13.0)));
	float dA = length(inA);
	float ringA = sin(dA * 38.0 - phaseA * 28.0) * (1.0 - phaseA) * step(dA, phaseA * 0.48);
	vec2 qB = p + vec2(0.83, 1.37);
	vec2 cellB = floor(qB / 2.4);
	vec2 jitterB = vec2(hash(vec3(cellB, 17.0)), hash(vec3(cellB, 18.0))) - 0.5;
	vec2 inB = fract(qB / 2.4) - 0.5 - jitterB * 0.35;
	float phaseB = fract(uClock * 0.58 + hash(vec3(cellB, 19.0)));
	float dB = length(inB);
	float ringB = sin(dB * 34.0 - phaseB * 25.0) * (1.0 - phaseB) * step(dB, phaseB * 0.46);
	g += (inA * ringA * 0.48 + inB * ringB * 0.38) * uRain * calm;
	vec3 n = normalize(vec3(-g.x, 1.0, -g.y));
	vec3 r = reflect(-view, n);
	r.y = abs(r.y);
	// Physical Fresnel preserves deep teal-blue sea colour instead of washing into flat grey.
	float fresnel = 0.02 + 0.98 * pow(1.0 - max(dot(view, n), 0.0), 5.0);
	vec3 light = uSkyAmbient + uSunColour * uSunStrength * max(uSunDir.y, 0.0);
	vec3 shallowCol = vec3(0.16, 0.34, 0.36) * light;
	vec3 deepCol = vec3(0.05, 0.14, 0.24) * light;
	vec3 waterBody = mix(shallowCol, deepCol, smoothstep(0.6, 5.5, vDepth));
	vec3 colour = mix(waterBody, skyAt(r), clamp(fresnel * 0.88, 0.0, 0.92));
	// GGX-style micro-facet sun/moon glitter with soft cap.
	vec3 H = normalize(view + uSunDir);
	float NdotH = max(dot(n, H), 0.0);
	float rough = mix(0.08, 0.24, uWaves);
	float a2 = rough * rough;
	float denom = NdotH * NdotH * (a2 - 1.0) + 1.0;
	float glint = (a2 / max(3.14159 * denom * denom, 1e-4)) * 0.08;
	glint += pow(max(dot(r, uSunDir), 0.0), 22.0) * 0.12;
	colour += uSunColour * min(glint * uSunStrength, 0.52) * (1.0 - uCloud * 0.85);
	// Sandy bottom visible right at the waterline, plus noise-broken double foam line.
	vec3 bottom = vec3(0.56, 0.53, 0.44) * light;
	colour = mix(bottom, colour, smoothstep(0.0, 0.9, vDepth));
	float fNoise = wNoise(p * 0.32 + vec2(uClock * 0.15, 0.0));
	float surf1 = 0.26 + 0.18 * sin(uClock * 1.1 + vAlong * 0.05 + fNoise * 3.0);
	float surf2 = 0.85 + 0.24 * sin(uClock * 0.8 + vAlong * 0.035 + fNoise * 4.2);
	float foam1 = (1.0 - smoothstep(surf1 * 0.35, surf1 * 1.5, vDepth)) * smoothstep(0.25, 0.7, fNoise + 0.2);
	float foam2 = (1.0 - smoothstep(0.0, 0.22, abs(vDepth - surf2))) * smoothstep(0.45, 0.8, fNoise);
	colour = mix(colour, vec3(0.86, 0.89, 0.90) * light, clamp(foam1 * 0.72 + foam2 * 0.38, 0.0, 0.8));
	gl_FragColor = vec4(sunFogged(colour, distance, view), 1.0);
}
`;
