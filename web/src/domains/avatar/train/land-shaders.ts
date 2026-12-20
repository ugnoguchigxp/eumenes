import { common } from "./shaders";
import { WATER } from "./land";

/**
 * The ground: town paving, roofs of the far town, fields and paddies, villages, woods, rock, sand
 * and snow, all from what each corner of the height grid says the land is (see terrain.ts).
 */
export const groundVertex = /* glsl */ `
attribute vec4 aLand;
attribute vec2 aExtra;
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
	gl_Position = projectionMatrix * viewMatrix * world;
}
`;

const ground = /* glsl */ `
uniform vec3 uField;
uniform float uFieldWater;
uniform float uRows;
uniform float uSnowLine;
float noise2(vec2 p) {
	vec2 i = floor(p);
	vec2 f = fract(p);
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
/** Leaves of a mixed wood at a place: evergreen and broadleaf in patches, bare in winter. */
vec3 woods(vec2 p) {
	float broad = smoothstep(0.35, 0.65, noise2(p / 90.0));
	vec3 leaves = broadleaf(floor(p.x / 13.0) + floor(p.y / 13.0) * 31.0);
	vec3 colour = mix(uEvergreen, leaves, broad);
	// Cherry in bloom here and there among the broadleaf trees.
	float cherry = step(0.8, noise2(p / 11.0 + 31.0)) * broad * uBlossom;
	return mix(colour, vec3(0.86, 0.76, 0.78), cherry * 0.8);
}
`;

export const groundFragment = /* glsl */ `
${common}
${ground}
varying vec3 vWorld;
varying vec3 vNormal;
varying vec4 vLand;
varying vec2 vExtra;
void main() {
	vec3 n = normalize(vNormal);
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
	vec3 colour = mix(uLeaf * 0.9, vec3(0.5, 0.47, 0.38), 0.35 + 0.5 * uBare) * (0.85 + 0.3 * patchy);
	// Woods: crowns as bumps lit from one side, so the canopy has depth.
	float crowns = fbm2(p / 9.0);
	float crownsSide = fbm2((p + vec2(1.5, 0.0)) / 9.0);
	float bump = mix(1.0, 0.75 + 0.6 * (crowns - crownsSide) * sign(uSunDir.x + 0.001) + 0.25 * crowns, 1.0 - smoothstep(1.5, 6.0, pixel));
	// From afar the woods are crowns in their own shade: darker than the grass, mottled.
	vec3 canopy = woods(p) * bump * (0.62 + 0.3 * fbm2(p / 60.0)) * (0.8 + 0.25 * fbm2(p / 14.0));
	float wooded = smoothstep(0.4, 0.62, forest + (patchy - 0.5) * 0.4);
	colour = mix(colour, canopy, wooded);
	// Fields: plots of uneven shape, ridges between them, a ditch now and then, a farm road.
	vec2 q = p + 14.0 * vec2(noise2(p / 70.0) - 0.5, noise2(p.yx / 70.0 + 7.0) - 0.5);
	vec2 size = vec2(34.0, 22.0);
	vec2 plot = floor(q / size);
	vec2 inPlot = fract(q / size);
	float paddy = step(hash(vec3(plot, 5.0)), 0.75);
	vec3 soil = mix(vec3(0.5, 0.45, 0.37), uField, 0.5 + 0.5 * paddy);
	vec3 crop = uField * (0.9 + 0.18 * hash(vec3(plot, 6.0)));
	// Seedlings in rows, and the stalks swaying in waves of wind.
	float rows = mix(1.0, 0.86 + 0.14 * step(0.5, fract(q.x / 0.9)), uRows * (1.0 - smoothstep(0.3, 0.8, fp.x / 0.9)));
	float wind = 1.0 + 0.06 * sin(along * 0.045 + vWorld.z * 0.03 - uClock * 1.4) * (1.0 - uFieldWater);
	vec3 field = crop * rows * wind;
	// Flooded paddies mirror the sky.
	vec3 mirror = skyAt(reflect(-view, vec3(0.0, 1.0, 0.0))) * 0.72;
	float flooded = uFieldWater * paddy;
	field = mix(field, mix(soil, mirror, 0.6), flooded * (1.0 - uRows * 0.5));
	vec2 edge = min(inPlot, 1.0 - inPlot) * size;
	float ridge = 1.0 - smoothstep(0.6, 0.6 + 2.0 * pixel, min(edge.x, edge.y));
	field = mix(field, mix(field, uLeaf * 0.85 + vec3(0.04), 0.6), ridge * (1.0 - smoothstep(1.0, 4.0, pixel)));
	float ditch = step(mod(plot.x, 5.0), 0.5) * (1.0 - smoothstep(0.4, 0.4 + pixel, edge.x)) * (1.0 - smoothstep(1.0, 3.0, pixel));
	field = mix(field, mirror * 0.8, ditch * 0.8);
	float road = step(hash(vec3(plot.y, 0.0, 12.0)), 0.2) * (1.0 - smoothstep(1.4, 1.4 + pixel, edge.y));
	field = mix(field, vec3(0.52, 0.5, 0.45), road * (1.0 - smoothstep(1.5, 5.0, pixel)));
	// Terraces where fields climb a slope.
	field *= 1.0 - 0.25 * step(0.1, slope) * (1.0 - smoothstep(0.0, 0.18, fract(h / 2.4)));
	colour = mix(colour, field, smoothstep(0.2, 0.45, farm) * (1.0 - village));
	// Villages: yards of beaten earth and garden green.
	// Yards: the grass worn to earth in places, a little.
	vec3 yard = mix(colour, vec3(0.5, 0.47, 0.41), 0.2 + 0.25 * smoothstep(0.5, 0.8, noise2(p / 5.0)));
	colour = mix(colour, yard, smoothstep(0.2, 0.6, village));
	// Past the houses built whole, a hamlet is its roofs among the yards: dark tiles, a few
	// brighter tin ones, each house a little turned.
	vec2 lot = floor(p / 24.0);
	vec2 inLot = fract(p / 24.0) - 0.5 + 0.12 * (vec2(hash(vec3(lot, 21.0)), hash(vec3(lot, 22.0))) - 0.5);
	float roof = step(hash(vec3(lot, 20.0)), 0.55) * step(abs(inLot.x), 0.22) * step(abs(inLot.y), 0.16);
	vec3 tile = mix(vec3(0.34, 0.36, 0.4), vec3(0.5, 0.42, 0.38), step(0.8, hash(vec3(lot, 23.0))));
	colour = mix(colour, tile, roof * smoothstep(0.45, 0.7, village) * smoothstep(300.0, 340.0, d));
	// The town: paving near, and further back the roofs of a town too far to build one by one.
	vec2 block = floor(p / 13.0);
	vec3 paving = vec3(0.4, 0.4, 0.41) * (0.9 + 0.2 * hash(vec3(floor(p / 9.0), 1.0)));
	vec3 roofs = mix(vec3(0.42, 0.42, 0.43), vec3(0.55, 0.5, 0.46), hash(vec3(block, 2.0))) * (0.8 + 0.3 * hash(vec3(block, 3.0)));
	vec2 inBlock = fract(p / 13.0);
	roofs *= 0.65 + 0.35 * step(0.08, min(min(inBlock.x, inBlock.y), min(1.0 - inBlock.x, 1.0 - inBlock.y)));
	float lights = step(hash(vec3(floor(p / 4.0), 9.0)), 0.25 * uLit) * uNight;
	vec3 townColour = mix(paving, roofs, smoothstep(330.0, 420.0, d));
	colour = mix(colour, townColour, smoothstep(0.25, 0.5, town));
	// Bare rock on steep slopes using elevation-aware strata coords; sand where the sea meets the land.
	float steepMask = smoothstep(0.28, 0.58, slope + (patchy - 0.5) * 0.22);
	vec2 strataUv = vec2(along * 0.18, h * 0.35);
	float strataBand = 0.5 + 0.5 * sin(h * 0.65 + fbm2(strataUv * 0.35) * 4.5);
	float rockGrain = fbm2(strataUv * 1.4);
	vec3 rock = vec3(0.47, 0.45, 0.42) * (0.68 + 0.42 * rockGrain + 0.18 * strataBand);
	colour = mix(colour, rock, steepMask);
	float sand = smoothstep(0.1, 0.3, sea) * (1.0 - smoothstep(1.0, 2.6, h - ${WATER.toFixed(1)}));
	colour = mix(colour, vec3(0.72, 0.68, 0.59) * (0.92 + 0.12 * patchy), sand);
	// Snow: above the season's snow line, or lying everywhere after snowfall; less on steep rock.
	float line = uSnowLine + (patchy - 0.5) * 220.0;
	float snowy = max(smoothstep(line - 60.0, line + 60.0, h), uCover * (0.75 + 0.25 * patchy));
	snowy *= smoothstep(0.35, 0.75, n.y + 0.15);
	colour = mix(colour, vec3(0.86, 0.87, 0.9), snowy);
	// Wet ground is darker and shines with the sky.
	colour *= 1.0 - 0.22 * uWet * (1.0 - snowy);
	// Derivative normal micro-relief hides coarse facet shading on steep mountain slopes.
	vec3 dpdx = dFdx(vWorld);
	vec3 dpdy = dFdy(vWorld);
	float relief = (rockGrain * 0.7 + strataBand * 0.3) * steepMask * (1.0 - snowy * 0.65);
	vec3 r1 = cross(dpdy, n);
	vec3 r2 = cross(n, dpdx);
	float det = dot(dpdx, r1);
	vec3 shadeN = abs(det) > 1e-6
		? normalize(abs(det) * n - sign(det) * (r1 * dFdx(relief) + r2 * dFdy(relief)) * 0.32)
		: n;
	float sun = max(dot(shadeN, uSunDir), 0.0) * uSunStrength;
	vec3 light = mix(uGroundAmbient, uSkyAmbient, shadeN.y * 0.5 + 0.5) + uSunColour * sun;
	colour *= light;
	// Puddles on the paving and in the yards after rain: patches that mirror the sky.
	float puddle = uWet * step(0.68, fbm2(p / 5.0)) * smoothstep(0.2, 0.5, max(town, village)) * (1.0 - snowy);
	float sheen = uWet * pow(1.0 - max(dot(view, shadeN), 0.0), 3.0) * (0.3 + 0.5 * town) + puddle;
	colour = mix(colour, skyAt(reflect(-view, shadeN)) * 0.8, sheen * 0.5);
	// Lamps along the streets, and the far town's windows (slightly HDR at night for bloom).
	colour += vec3(0.08, 0.065, 0.04) * uNight * smoothstep(0.35, 0.8, town);
	colour += vec3(0.84, 0.72, 0.52) * lights * smoothstep(330.0, 420.0, d) * smoothstep(0.3, 0.55, town) * 0.81;
	gl_FragColor = vec4(fogged(colour, distance), 1.0);
}
`;

/** The sea and the rivers: waves, the sky in them, the road of light to the sun or the moon, foam at the edge. */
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
/** One wave's slope: amplitude a, direction k, speed w. */
vec2 wave(vec2 p, vec2 k, float a, float w) {
	return a * k * cos(dot(p, k) - uClock * w);
}
void main() {
	if (vDepth < 0.0) discard;
	vec3 toEye = cameraPosition - vWorld;
	float distance = length(toEye);
	vec3 view = toEye / distance;
	vec2 p = vec2(vAlong, vWorld.z);
	// Waves of several lengths, calmer to the eye far off, where they would only shimmer.
	float calm = 1.0 / (1.0 + distance / 250.0);
	vec2 g = vec2(0.0);
	g += wave(p, vec2(0.11, 0.07), 0.9, 0.8);
	g += wave(p, vec2(-0.07, 0.13), 0.7, 0.9);
	g += wave(p, vec2(0.31, -0.19), 0.25, 1.7);
	g += wave(p, vec2(-0.43, -0.29), 0.15, 2.3);
	g += wave(p, vec2(0.9, 0.6), 0.05, 3.1);
	g *= uWaves * calm;
	// Rain makes staggered two-scale rings that spread and fade without visible grid repetition.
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
	float fresnel = 0.04 + 0.96 * pow(1.0 - max(dot(view, n), 0.0), 5.0);
	vec3 light = uSkyAmbient + uSunColour * uSunStrength * max(uSunDir.y, 0.0);
	vec3 deep = vec3(0.15, 0.22, 0.25) * light;
	vec3 colour = mix(deep, skyAt(r), clamp(fresnel + 0.3, 0.0, 1.0));
	// The road of light: bright glints on the waves towards the sun or the moon, never glaring.
	float glint = pow(max(dot(r, uSunDir), 0.0), 220.0) * 3.0 + pow(max(dot(r, uSunDir), 0.0), 18.0) * 0.12;
	colour += uSunColour * min(glint * uSunStrength, 0.5) * (1.0 - uCloud * 0.85);
	// Shallows show the sandy bottom; foam breaks along the edge and moves.
	vec3 bottom = vec3(0.6, 0.57, 0.48) * light;
	colour = mix(bottom, colour, smoothstep(0.0, 1.4, vDepth));
	float surf = 0.2 + 0.15 * sin(uClock * 0.9 + vAlong * 0.04 + vWorld.z * 0.02);
	float foam = 1.0 - smoothstep(surf * 0.4, surf * 1.6, vDepth);
	colour = mix(colour, vec3(0.86, 0.88, 0.88) * light, foam * 0.7);
	gl_FragColor = vec4(fogged(colour, distance), 1.0);
}
`;
