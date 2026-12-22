import { rangeGlsl } from "../mountains/glsl";
import { common, skyAlong } from "../train/shaders";
import { grassColour } from "./grass";
import { MEET } from "./ranges";
import { APRON, DITCH, HALF, VERGE } from "./road";

/**
 * The walk's own drawing: the ground, the sea, the asphalt and what stands by the road. The light,
 * the haze, the season's colours and the weather come from the train window's (../train/sky.ts,
 * ../train/shaders.ts), and so do the sky and the trees.
 *
 * Every position is kept relative to `uBase`, a point moved now and then with the walker, so the
 * numbers stay small; `vPlace` is the true place on the ground, for patterns that must not move.
 */
const place = /* glsl */ `
uniform vec2 uBase;
uniform sampler2D uShadowMap;
uniform mat4 uShadowMatrix;
uniform float uShadowStrength;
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
float shadowIgn(vec2 p) {
	return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715))));
}
/** 4-tap rotated Poisson PCF shadow test, spatial-only angle for reduced-motion determinism. */
float shadowAt(vec3 worldPos, vec3 n) {
	if (uShadowStrength <= 0.01) return 0.0;
	float ndl = max(dot(n, uSunDir), 0.0);
	float nOff = 0.04 + 0.05 * (1.0 - ndl);
	vec4 sp = uShadowMatrix * vec4(worldPos + n * nOff, 1.0);
	vec3 sc = sp.xyz / max(sp.w, 1e-4) * 0.5 + 0.5;
	if (sc.z >= 1.0 || sc.z <= 0.0) return 0.0;
	float edge = min(min(sc.x, 1.0 - sc.x), min(sc.y, 1.0 - sc.y));
	float fade = smoothstep(0.0, 0.06, edge);
	if (fade <= 0.0) return 0.0;
	float bias = max(0.0007, 0.002 * (1.0 - ndl));
	float ang = shadowIgn(gl_FragCoord.xy) * 6.2831853;
	float ca = cos(ang);
	float sa = sin(ang);
	mat2 rot = mat2(ca, -sa, sa, ca);
	float dist = length(cameraPosition - worldPos);
	float r = mix(1.05, 1.45, smoothstep(10.0, 48.0, dist)) / 512.0;
	float occ = 0.0;
	occ += step(texture2D(uShadowMap, sc.xy + rot * vec2(-0.62, -0.35) * r).r + bias, sc.z);
	occ += step(texture2D(uShadowMap, sc.xy + rot * vec2( 0.58, -0.28) * r).r + bias, sc.z);
	occ += step(texture2D(uShadowMap, sc.xy + rot * vec2(-0.24,  0.66) * r).r + bias, sc.z);
	occ += step(texture2D(uShadowMap, sc.xy + rot * vec2( 0.41,  0.54) * r).r + bias, sc.z);
	return occ * 0.25 * fade;
}
float sunLit(vec3 worldPos, vec3 n) {
	return 1.0 - shadowAt(worldPos, n) * uShadowStrength * 0.92;
}
float sunFacing(vec3 n) {
	float ndl = max(dot(n, uSunDir), 0.0);
	return ndl + 0.16 * smoothstep(0.0, 0.25, ndl) * (1.0 - ndl);
}
/** Perturbs surface normal from a procedural scalar height field using screen-space derivatives. */
vec3 reliefNormal(vec3 n, vec3 dpdx, vec3 dpdy, float dhx, float dhy, float strength) {
	vec3 r1 = cross(dpdy, n);
	vec3 r2 = cross(n, dpdx);
	float det = dot(dpdx, r1);
	if (abs(det) < 1e-6) return n;
	vec3 grad = sign(det) * (r1 * dhx + r2 * dhy);
	return normalize(abs(det) * n - grad * strength);
}
/** Diffuse light on a face with directional sun shadowing and cool sky occlusion in shade. */
vec3 litWith(vec3 n, float occ) {
	float sOcc = occ * uShadowStrength;
	float sunVis = 1.0 - sOcc * 0.92;
	vec3 ambient = mix(uGroundAmbient, uSkyAmbient, n.y * 0.5 + 0.5);
	ambient *= mix(vec3(1.0), vec3(0.70, 0.75, 0.84), sOcc);
	return ambient + uSunColour * (sunFacing(n) * uSunStrength * sunVis);
}
vec3 lit(vec3 n, vec3 worldPos) {
	return litWith(n, shadowAt(worldPos, n));
}
`;

/** A ring of ground tiles leaves a hole where the finer ring lies: x and z from, x and z to. */
const hole = /* glsl */ `
uniform vec4 uHole;
bool inHole(vec3 p) {
	return p.x > uHole.x && p.x < uHole.z && p.z > uHole.y && p.z < uHole.w;
}
`;

export const groundVertex = /* glsl */ `
uniform vec2 uBase;
attribute vec4 aInfo;
attribute vec3 aRange;
varying vec3 vRange;
varying vec3 vWorld;
varying vec3 vNormal;
varying vec4 vInfo;
varying vec2 vPlace;
void main() {
	vec4 world = modelMatrix * vec4(position, 1.0);
	vWorld = world.xyz;
	vPlace = world.xz + uBase;
	vNormal = normal;
	vInfo = aInfo;
	vRange = aRange;
	gl_Position = projectionMatrix * viewMatrix * world;
}
`;

export const groundFragment = /* glsl */ `
${common}
${place}
${hole}
${grassColour}
${rangeGlsl({ meet: MEET, reach: 1, none: 0 })}
uniform vec2 uRangeAt;
varying vec3 vRange;
uniform float uSnowLine;
varying vec3 vWorld;
varying vec3 vNormal;
varying vec4 vInfo;
varying vec2 vPlace;
/** The woods seen from above, far off: evergreen and broadleaf in patches, bare in winter. */
vec3 woods(vec2 p) {
	float broad = smoothstep(0.35, 0.65, noise2(p / 90.0));
	// Each crown its own colour (in autumn): the nearest of points scattered about, so the crowns
	// are round patches and not squares.
	vec2 c = p / 11.0;
	vec2 i = floor(c);
	float best = 9.0;
	float crown = 0.0;
	for (int a = -1; a <= 1; a++)
		for (int b = -1; b <= 1; b++) {
			vec2 cell = i + vec2(float(a), float(b));
			vec2 at = cell + vec2(hash(vec3(cell, 41.0)), hash(vec3(cell, 43.0)));
			float d = dot(c - at, c - at);
			if (d < best) {
				best = d;
				crown = cell.x + cell.y * 31.0;
			}
		}
	vec3 leaves = broadleaf(crown);
	return mix(uEvergreen, leaves, broad);
}
/** Rock seen on a plane: rc across it, h up it (the height, or a second way across on the flat). */
vec3 stoneOn(vec2 rc, float h, float slope, float detail, float grain) {
	float tone = fbm2(rc / 45.0 + h / 90.0);
	vec3 stone = mix(vec3(0.47, 0.46, 0.44), vec3(0.5, 0.45, 0.38), smoothstep(0.35, 0.7, tone));
	// Layers, bent and broken, of harder and softer rock.
	float bent = h / 3.6 + 2.5 * noise2(rc / 70.0);
	float layer = noise2(vec2(rc.x / 50.0, bent));
	stone *= 0.97 + 0.18 * (layer - 0.5) * grain;
	// The face broken into blocks: dark cracks down it, and here and there along a layer.
	float down = abs(noise2(vec2(rc.x / 2.6, h / 14.0)) - 0.5);
	float across = abs(fract(bent) - 0.5);
	float joint = (1.0 - smoothstep(0.0, 0.03, across)) * smoothstep(0.58, 0.7, noise2(rc / 6.0 + h / 9.0));
	float crack = max(1.0 - smoothstep(0.0, 0.05, down), joint) * detail * smoothstep(0.3, 0.45, slope);
	stone *= 1.0 - 0.4 * crack;
	stone *= 0.85 + 0.3 * mix(0.5, fbm2(vec2(rc.x, h) / 1.4), grain) * (0.4 + 0.6 * detail);
	// Water's dark streaks down the face.
	stone *= 1.0 - 0.2 * mix(0.25, smoothstep(0.55, 0.85, noise2(vec2(rc.x * 0.35, h * 0.02))), grain) * smoothstep(0.3, 0.6, slope);
	return stone;
}

/**
 * A rock face: grey and brown rock in layers, cracked down its face, streaked dark where water
 * runs, moss and a little grass on its ledges. Drawn on the two upright planes and the flat one,
 * each as much as the face turns to it, so a cliff is not stretched up its height.
 */
vec3 rockFace(vec2 p, float h, vec3 n, float slope, float pixel) {
	float detail = 1.0 - smoothstep(0.08, 0.6, pixel);
	// Far off, what is finer than a picture element shows as its mean.
	float grain = 1.0 - smoothstep(0.7, 2.5, pixel);
	vec3 w = pow(abs(n), vec3(4.0));
	w /= w.x + w.y + w.z;
	vec3 stone = vec3(0.0);
	if (w.x > 0.02) stone += w.x * stoneOn(vec2(p.y, 0.0), h, slope, detail, grain);
	if (w.z > 0.02) stone += w.z * stoneOn(vec2(p.x, 0.0), h, slope, detail, grain);
	if (w.y > 0.02) stone += w.y * stoneOn(vec2(p.x, 0.0), p.y + h, slope, detail, grain);
	stone /= max(w.x * step(0.02, w.x) + w.y * step(0.02, w.y) + w.z * step(0.02, w.z), 1e-3);
	// Moss and grass where the face lies back into a ledge.
	float ledge = (1.0 - smoothstep(0.3, 0.5, slope)) * smoothstep(0.45, 0.75, noise2(p / 7.0 + h / 5.0));
	return mix(stone, grassColour(0.4) * 0.7, ledge * 0.7);
}
void main() {
	if (inHole(vWorld)) discard;
	vec3 n = normalize(vNormal);
	// The big mountains' own shape, finer than the grid: that carries their ridges and gullies far off.
	vec2 q = vWorld.xz + uRangeAt;
	vec2 qx = dFdx(q);
	vec2 qy = dFdy(q);
	// How far a place stands above the land round it (metres): a ridge, or below 0 a valley.
	float relief = 0.0;
	if (vRange.x > 0.001) {
		vec4 mountain = massifs(q, qx, qy);
		vec2 slopes = vRange.yz + vRange.x * mountain.yz;
		n = normalize(vec3(-slopes.x, 1.0, -slopes.y));
		relief = vRange.x * mountain.w;
	}
	vec3 toEye = cameraPosition - vWorld;
	float distance = length(toEye);
	vec3 view = toEye / distance;
	vec2 p = vPlace;
	float h = vWorld.y;
	float road = vInfo.x;
	float forest = vInfo.y;
	float cut = vInfo.z;
	float sea = vInfo.w;
	float slope = 1.0 - n.y;
	float edge = ${(HALF + VERGE).toFixed(2)};
	vec2 fp = max(fwidth(p), vec2(1e-3));
	float pixel = max(fp.x, fp.y);
	float patchy = fbm2(p / 35.0);
	float fine = noise2(p / 1.3);
	// Grass and scrub in the season's colour (the near blades', see grass.ts), worn to earth in places.
	vec3 grass = grassColour(0.6) * 0.86;
	grass *= 0.82 + 0.3 * patchy + 0.12 * (fine - 0.5) * (1.0 - smoothstep(0.5, 2.0, pixel));
	vec3 colour = mix(grass, vec3(0.48, 0.44, 0.37), smoothstep(0.62, 0.8, noise2(p / 9.0)) * 0.4);
	// Under the near trees, leaf litter in their shade; far off, the crowns seen from above.
	// Woods clothe the big mountains from the foot up, highest in the valleys, not on the steepest rock.
	float clad = vRange.x * (1.0 - smoothstep(420.0, 1050.0, h + 3.0 * relief)) * (1.0 - smoothstep(0.32, 0.42, slope));
	float wooded = smoothstep(0.25, 0.6, max(forest, 0.8 * clad) + (patchy - 0.5) * 0.3);
	// Undergrowth: bamboo grass and ferns, dark green, and the season's fallen leaves among them.
	vec3 litter = mix(uEvergreen * 0.8, vec3(0.36, 0.32, 0.25), 0.25 + 0.45 * uBare) * (0.8 + 0.3 * fine);
	float crowns = fbm2(p / 8.0);
	float crownsSide = fbm2((p + uSunDir.xz * 1.5) / 8.0);
	float bump = mix(1.0, 0.8 + 0.7 * (crownsSide - crowns) + 0.25 * crowns, 1.0 - smoothstep(2.0, 8.0, pixel));
	vec3 canopy = woods(p) * bump * (0.6 + 0.3 * fbm2(p / 60.0));
	colour = mix(colour, mix(litter, canopy, smoothstep(130.0, 320.0, distance)), wooded);
	// Rock where it is steep; sprayed mortar or grass on the cuttings by the road.
	// Rock comes through in patches as the ground steepens, and is bare on a cliff.
	// (On the big mountains only the steepest faces are bare.)
	float steep = smoothstep(0.27, 0.33, slope - 0.09 * vRange.x + (fbm2(p / 9.0 + h / 12.0) - 0.5) * 0.14);
	vec3 rock = rockFace(p, h, n, slope, pixel);
	colour = mix(colour, rock, steep);
	float cutting = smoothstep(0.6, 1.6, cut) * (1.0 - smoothstep(14.0, 26.0, road)) * smoothstep(0.25, 0.45, slope);
	if (cutting > 0.0) {
		// Sprayed or grassed by stretches, with rounded edges, not by squares of the map.
		float sprayed = smoothstep(0.54, 0.58, noise2(p / 80.0 + 13.0));
		// Most cuttings are grassed over, the earth showing through in thin places.
		vec3 earth = vec3(0.5, 0.45, 0.38) * (0.8 + 0.3 * fine);
		vec3 grassed = mix(grass * 0.95, earth, 0.35 * smoothstep(0.55, 0.8, fbm2(p / 4.0 + h / 3.0)));
		vec3 mortar = vec3(0.56, 0.55, 0.52) * (0.78 + 0.3 * fbm2(p / 3.0 + h));
		// Dark streaks where water runs down the mortar.
		mortar *= 1.0 - 0.18 * smoothstep(0.55, 0.8, noise2(vec2((p.x + p.y) * 0.6, h * 0.05)));
		colour = mix(colour, mix(grassed, mortar, sprayed), cutting);
	}
	// The verge's weeds and grass beside the road (the gutter is the road's, see roadFragment).
	vec3 weeds = grassColour(0.5) * 0.85 * (0.8 + 0.35 * fbm2(p * 1.7));
	float verge = 1.0 - smoothstep(edge, edge + 3.0, road);
	colour = mix(colour, weeds, verge * (1.0 - steep));
	// Near by, the ground among the grass's blades: shaded under them, a mat of fine leaves and dead
	// straws lying every way, bare earth showing in the gaps.
	float close = (1.0 - smoothstep(0.02, 0.12, pixel)) * (1.0 - steep) * (1.0 - wooded);
	if (close > 0.0) {
		vec2 q = p * 14.0;
		vec2 r = vec2(q.x * 0.8 - q.y * 0.6, q.x * 0.6 + q.y * 0.8);
		float mat = noise2(q) * 0.5 + noise2(r * vec2(2.5, 0.35)) * 0.3 + noise2(q * 3.1) * 0.2;
		float straw = smoothstep(0.62, 0.78, noise2(r * vec2(0.3, 3.0) + 5.0)) * (0.35 + 0.65 * uGrassDry);
		float gap = smoothstep(0.6, 0.85, noise2(p * 3.3 + 9.0)) * (1.0 - 0.5 * uGrassYoung);
		vec3 among = colour * (0.62 + 0.45 * mat);
		among = mix(among, vec3(0.55, 0.5, 0.4), straw * 0.6);
		among = mix(among, vec3(0.4, 0.35, 0.29) * (0.8 + 0.3 * mat), gap * 0.5);
		colour = mix(colour, among, close);
	}
	// Sand where the sea meets the land, darker where the waves wet it.
	float sand = smoothstep(0.15, 0.4, sea) * (1.0 - smoothstep(1.5, 3.6, h + (patchy - 0.5) * 1.5)) * (1.0 - steep);
	vec3 beach = vec3(0.72, 0.68, 0.59) * (0.9 + 0.14 * patchy);
	beach *= 1.0 - 0.3 * (1.0 - smoothstep(0.0, 0.7, h));
	colour = mix(colour, beach, sand);
	// Snow above the season's snow line, or lying everywhere after snowfall; less on steep rock.
	float line = uSnowLine + (patchy - 0.5) * 220.0;
	float snowy = max(smoothstep(line - 60.0, line + 60.0, h), uCover * (0.75 + 0.25 * patchy));
	snowy *= smoothstep(0.35, 0.75, n.y + 0.15);
	vec3 snowColor = vec3(0.86, 0.87, 0.9);
	colour = mix(colour, snowColor, snowy);
	colour *= 1.0 - 0.22 * uWet * (1.0 - snowy);
	// Micro-normal relief on bare rock, cuttings, and soil verges.
	vec3 dpdx = dFdx(vWorld);
	vec3 dpdy = dFdy(vWorld);
	float rockBump = fbm2(p / 2.6 + h / 4.5) * steep;
	float vergeBump = fbm2(p * 1.4) * verge * 0.45;
	float cutBump = cutting * (noise2(p * 1.8 + h * 0.7) * 0.6);
	float bumps = (rockBump * 0.55 + vergeBump * 0.3 + cutBump * 0.4) * (1.0 - snowy * 0.7);
	float bumpFade = 1.0 - smoothstep(10.0, 75.0, distance);
	vec3 shadeN = reliefNormal(n, dpdx, dpdy, dFdx(bumps), dFdy(bumps), 0.28 * bumpFade);
	colour *= lit(shadeN, vWorld);
	// Less of the sky reaches down into a valley.
	colour *= 1.0 + 0.3 * vRange.x * (smoothstep(-60.0, 60.0, relief) - 0.7);
	float sheen = uWet * pow(1.0 - max(dot(view, shadeN), 0.0), 3.0) * 0.4;
	colour = mix(colour, skyAt(reflect(-view, shadeN)) * 0.8, sheen * 0.5);
	gl_FragColor = vec4(sunFogged(colour, distance, view), 1.0);
}
`;

export const waterVertex = /* glsl */ `
uniform vec2 uBase;
attribute float aDepth;
varying vec3 vWorld;
varying float vDepth;
varying vec2 vPlace;
void main() {
	vec4 world = modelMatrix * vec4(position, 1.0);
	vWorld = world.xyz;
	vPlace = world.xz + uBase;
	vDepth = aDepth;
	gl_Position = projectionMatrix * viewMatrix * world;
}
`;

/** The sea: waves, the sky in them, the road of light to the sun or the moon, the shallows and the surf. */
export const waterFragment = /* glsl */ `
${common}
${place}
${hole}
uniform float uWaves;
uniform float uRain;
varying vec3 vWorld;
varying float vDepth;
varying vec2 vPlace;
vec2 wave(vec2 p, vec2 k, float a, float w) {
	return a * k * cos(dot(p, k) - uClock * w);
}
void main() {
	if (vDepth < 0.0 || inHole(vWorld)) discard;
	vec3 toEye = cameraPosition - vWorld;
	float distance = length(toEye);
	vec3 view = toEye / distance;
	vec2 p = vPlace;
	float calm = 1.0 / (1.0 + distance / 300.0);
	vec2 g = vec2(0.0);
	g += wave(p, vec2(0.11, 0.07), 0.9, 0.8);
	g += wave(p, vec2(-0.07, 0.13), 0.7, 0.9);
	g += wave(p, vec2(0.31, -0.19), 0.25, 1.7);
	g += wave(p, vec2(-0.43, -0.29), 0.15, 2.3);
	g += wave(p, vec2(0.9, 0.6), 0.05, 3.1);
	g += wave(p, vec2(-1.7, 1.1), 0.02, 4.3);
	g *= (0.35 + uWaves) * calm;
	vec2 cellA = floor(p / 1.5);
	vec2 jitterA = vec2(hash(vec3(cellA, 11.0)), hash(vec3(cellA, 12.0))) - 0.5;
	vec2 inA = fract(p / 1.5) - 0.5 - jitterA * 0.35;
	float phaseA = fract(uClock * 0.72 + hash(vec3(cellA, 13.0)));
	float dA = length(inA);
	float ringA = sin(dA * 38.0 - phaseA * 28.0) * (1.0 - phaseA) * step(dA, phaseA * 0.48);
	vec2 qB = p + vec2(0.73, 1.19);
	vec2 cellB = floor(qB / 2.3);
	vec2 jitterB = vec2(hash(vec3(cellB, 17.0)), hash(vec3(cellB, 18.0))) - 0.5;
	vec2 inB = fract(qB / 2.3) - 0.5 - jitterB * 0.35;
	float phaseB = fract(uClock * 0.58 + hash(vec3(cellB, 19.0)));
	float dB = length(inB);
	float ringB = sin(dB * 34.0 - phaseB * 25.0) * (1.0 - phaseB) * step(dB, phaseB * 0.46);
	g += (inA * ringA * 0.48 + inB * ringB * 0.38) * uRain * calm;
	vec3 n = normalize(vec3(-g.x, 1.0, -g.y));
	vec3 r = reflect(-view, n);
	r.y = abs(r.y);
	float fresnel = 0.04 + 0.96 * pow(1.0 - max(dot(view, n), 0.0), 5.0);
	vec3 light = uSkyAmbient + uSunColour * uSunStrength * max(uSunDir.y, 0.0);
	vec3 deep = mix(vec3(0.12, 0.2, 0.24), vec3(0.2, 0.3, 0.3), smoothstep(30.0, 2.0, vDepth)) * light;
	vec3 colour = mix(deep, skyAt(r), clamp(fresnel + 0.25, 0.0, 1.0));
	float glint = pow(max(dot(r, uSunDir), 0.0), 240.0) * 3.0 + pow(max(dot(r, uSunDir), 0.0), 20.0) * 0.12;
	colour += uSunColour * min(glint * uSunStrength, 0.5) * (1.0 - uCloud * 0.85);
	vec3 bottom = vec3(0.6, 0.57, 0.48) * light;
	colour = mix(bottom, colour, smoothstep(0.0, 1.6, vDepth));
	// Surf: lines of foam that run in to the shore and fade.
	float surf = 0.25 + 0.2 * sin(uClock * 0.8 + p.x * 0.03 + p.y * 0.02);
	float foam = (1.0 - smoothstep(surf * 0.4, surf * 1.8, vDepth));
	foam += (1.0 - smoothstep(0.0, 0.12, abs(fract(vDepth * 0.6 - uClock * 0.12) - 0.5) - 0.3)) * (1.0 - smoothstep(0.5, 3.0, vDepth)) * 0.4;
	foam *= 0.75 + 0.25 * noise2(p * 0.8 + uClock * 0.3);
	colour = mix(colour, vec3(0.86, 0.88, 0.88) * light, clamp(foam, 0.0, 1.0) * 0.7);
	gl_FragColor = vec4(sunFogged(colour, distance, view), 1.0);
}
`;

export const roadVertex = /* glsl */ `
attribute vec4 aRoad;
attribute vec4 aEdge;
varying vec3 vWorld;
varying vec3 vNormal;
varying vec4 vRoad;
varying vec4 vEdge;
void main() {
	vec4 world = modelMatrix * vec4(position, 1.0);
	vWorld = world.xyz;
	vNormal = normal;
	vRoad = aRoad;
	vEdge = aEdge;
	gl_Position = projectionMatrix * viewMatrix * world;
}
`;

/**
 * The road across (see roadside.ts profileOf), band by band.
 *
 * The asphalt: stones of the aggregate in their black binder, near by each its own grey and some
 * catching the sun; further off the surface's mottling, older stretches faded pale and newer ones
 * dark; cracks and the black seals over them, mended patches; the tyres' two tracks in each lane,
 * darker and smoother, with the oil drips between them; the white edge lines and the centre line
 * (broken white, whole yellow where overtaking is not allowed, now and then whole white), worn as
 * old paint is. Beyond it the concrete aprons of the gutters with a grate now and then, the kerb,
 * the pavement of blocks or of finer asphalt, the ditch open or under lids, the gravel lip. Rain
 * darkens all of it and makes the asphalt a mirror; snow lies but in the tracks.
 */
export const roadFragment = /* glsl */ `
${common}
${place}
varying vec3 vWorld;
varying vec3 vNormal;
varying vec4 vRoad;
varying vec4 vEdge;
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
void main() {
	vec3 n = normalize(vNormal);
	vec3 toEye = cameraPosition - vWorld;
	float distance = length(toEye);
	vec3 view = toEye / distance;
	if (!gl_FrontFacing) n = -n;
	float u = vRoad.x;
	float s = vRoad.y;
	// The centre line: whole or broken, and yellow or white (two numbers that each switch cleanly).
	float solid = step(0.5, vRoad.z);
	float yellow = step(0.5, vEdge.w);
	float part = floor(vEdge.x + 0.5);
	float lidded = step(0.5, vEdge.y);
	float depth = vEdge.z;
	// The road's own patterns lie along it and across: small numbers however far one has gone.
	vec2 p = vec2(s, u);
	float du = max(fwidth(u), 1e-3);
	float ds = max(fwidth(s), 1e-3);
	float pixel = max(du, ds);
	// How much of the fine detail a pixel can still show: none past a few centimetres a pixel.
	float fine = 1.0 - smoothstep(0.004, 0.02, pixel);
	float middling = 1.0 - smoothstep(0.02, 0.09, pixel);
	vec3 colour;
	float gloss = 0.0;
	float tracks = 0.0;
	float relief = 0.0;
	vec3 dpdx = dFdx(vWorld);
	vec3 dpdy = dFdy(vWorld);
	if (part < 0.5) {
		// Stretches laid at different times: faded pale with age, or still dark.
		float age = smoothstep(0.25, 0.75, noise2(vec2(s / 380.0, 1.7)));
		vec3 binder = mix(vec3(0.21, 0.21, 0.22), vec3(0.3, 0.3, 0.3), age);
		mat2 rotA = mat2(0.8, -0.6, 0.6, 0.8);
		mat2 rotB = mat2(0.45, 0.89, -0.89, 0.45);
		vec2 big = stones(rotA * p, 68.0, pixel);
		vec2 small = stones(rotB * (p + 0.37), 145.0, pixel);
		float ageTint = mix(0.75, 1.0, age);
		vec3 stoneAvg = vec3(0.47, 0.46, 0.445) * ageTint;
		vec3 stone = mix(vec3(0.34, 0.33, 0.32), vec3(0.6, 0.59, 0.57), big.x) * ageTint;
		vec3 grains = mix(binder, stone, big.y * 0.85);
		grains = mix(grains, mix(binder, stoneAvg * 0.9, 0.6), small.y * 0.5);
		// Mean stone colour stays strictly free of cellular grid hash so distant asphalt never moirés.
		vec3 even = mix(binder, stoneAvg, 0.38);
		float midGrain = (noise2(p * 11.0) - 0.5) * 0.09 * (1.0 - smoothstep(0.018, 0.055, pixel));
		colour = mix(even, grains, fine) * (0.9 + 0.1 * fbm2(p / 2.2) + 0.08 * (noise2(p * 3.1) - 0.5) * middling + midGrain);
		// Mended patches: newer, darker asphalt with sealed edges, here and there.
		vec2 lot = floor(vec2(s / 7.0, (u + 6.0) / 2.6));
		float patchy = step(0.88, hash(vec3(lot, 5.0)));
		vec2 within = vec2(fract(s / 7.0), fract((u + 6.0) / 2.6));
		float inPatch = patchy * band(within.x, 0.12, 0.82, ds / 7.0) * band(within.y, 0.15, 0.85, du / 2.6);
		colour = mix(colour, even * 0.7, inPatch * 0.9);
		// Cracks: wandering lines along the road and across it, most sealed with black tar.
		float warp = noise2(p * 0.9) * 1.6;
		float along = abs(fract(u * 0.37 + warp * 0.3) - 0.5);
		float acrossCrack = abs(fract(s / 13.0 + warp * 0.08) - 0.5) * 13.0;
		float crackLine = (1.0 - smoothstep(0.0, 0.012 + du, along / 0.37)) * step(0.55, noise2(vec2(s / 23.0, u)));
		crackLine = max(crackLine, (1.0 - smoothstep(0.0, 0.02 + ds, acrossCrack)) * step(0.7, hash(vec3(floor(s / 13.0), 3.0, 1.0))));
		float sealed = (1.0 - smoothstep(0.0, 0.035 + du, along / 0.37)) * step(0.55, noise2(vec2(s / 23.0, u + 9.0))) * step(0.45, age);
		colour = mix(colour, vec3(0.08, 0.08, 0.09), sealed * 0.85 * middling);
		colour = mix(colour, colour * 0.45, crackLine * fine * age);
		gloss += sealed * 0.4;
		relief -= crackLine * 0.14 * fine * age;
		// The tyres' tracks in each lane: darker and polished, the oil drips between them.
		float lane = abs(u);
		tracks = band(abs(lane - 1.48), 0.48, 1.02, du);
		float oil = band(abs(lane - 1.48), 0.0, 0.22, du);
		colour *= 1.0 - 0.12 * tracks - 0.1 * oil * (0.6 + 0.4 * noise2(vec2(s * 0.8, u)));
		colour = mix(colour, even * 0.85, tracks * 0.3);
		gloss += tracks * 0.35;
		// Paint: the edge lines; the centre line as the road's rules have it.
		float white = band(lane, 2.95, 3.1, du);
		float dash = band(fract(s / 10.0), 0.0, 0.5, ds / 10.0);
		float centre = band(u, -0.075, 0.075, du) * mix(dash, 1.0, solid);
		float worn = 0.62 + 0.38 * noise2(vec2(s * 0.7, u * 3.0));
		worn *= 1.0 - 0.6 * tracks * band(lane, 2.95, 3.1, du);
		vec3 paint = yellow > 0.5 && lane < 0.3 ? vec3(0.76, 0.66, 0.42) : vec3(0.82, 0.82, 0.8);
		float painted = max(white, centre) * worn * (1.0 - 0.45 * crackLine);
		colour = mix(colour, paint * (0.92 + 0.08 * big.y * fine), painted);
		// Glass beads in the paint and stone faces: now and then a glint of the sun.
		gloss += painted * 0.3;
	} else if (part < 1.5) {
		// The gutters' concrete aprons, sand gathered against the kerb, joints every 2 m; on the
		// pavement's side a grate every 20 m.
		colour = vec3(0.55, 0.54, 0.51) * (0.88 + 0.12 * fbm2(p * 2.0) + 0.06 * (noise2(p * 20.0) - 0.5) * fine);
		float gutterJoint = joints(s, 2.0, 0.006, ds);
		float gutterVis = 1.0 - smoothstep(0.16, 0.4, ds / 2.0);
		colour *= 1.0 - 0.25 * gutterJoint;
		relief -= gutterJoint * 0.12 * gutterVis;
		float sand = smoothstep(${HALF.toFixed(2)} + 0.12, ${HALF.toFixed(2)} + 0.3, abs(u));
		colour = mix(colour, vec3(0.5, 0.47, 0.41), sand * 0.45 * noise2(p * 3.0));
		float grate = step(0.0, u) * band(fract(s / 20.0) * 20.0, 0.0, 0.6, ds) * band(abs(u), ${(HALF + 0.03).toFixed(2)}, ${(HALF + 0.27).toFixed(2)}, du);
		float slots = joints(s, 0.04, 0.01, ds);
		colour = mix(colour, mix(vec3(0.22, 0.22, 0.23), vec3(0.04), slots), grate);
		gloss += grate * 0.3;
	} else if (part < 2.5) {
		// The kerbstones, a metre each; dirt along their foot.
		colour = vec3(0.6, 0.59, 0.56) * (0.88 + 0.12 * fbm2(p * 3.0) + 0.05 * (noise2(p * 30.0) - 0.5) * fine);
		colour *= 1.0 - 0.3 * joints(s, 1.0, 0.004, ds);
		colour *= 1.0 - 0.25 * (1.0 - smoothstep(0.0, 0.3, n.y)) * smoothstep(0.4, 0.0, fract(vWorld.y * 7.0));
	} else if (part < 3.5) {
		// The pavement: blocks laid in courses in some stretches, finer, paler asphalt in others.
		float blocks = step(0.45, noise2(vec2(s / 520.0, 8.3)));
		float tint = noise2(vec2(s / 700.0, 2.2));
		vec3 stone = mix(vec3(0.56, 0.54, 0.5), vec3(0.6, 0.5, 0.46), tint);
		float course = floor((u - ${(HALF + APRON).toFixed(2)}) / 0.1);
		float brick = floor((s + 0.1 * mod(course, 2.0)) / 0.2);
		float own = hash(vec3(course, brick, 21.0));
		float brickVis = (1.0 - smoothstep(0.16, 0.4, du / 0.1)) * (1.0 - smoothstep(0.16, 0.4, ds / 0.2));
		float staggerVis = 1.0 - smoothstep(0.16, 0.36, du / 0.1);
		vec3 laid = stone * mix(0.96, 0.86 + 0.2 * own, brickVis);
		float uJoint = joints(u - ${(HALF + APRON).toFixed(2)}, 0.1, 0.004, du);
		float sJoint = mix(joints(s, 0.2, 0.004, ds), joints(s + 0.1 * mod(course, 2.0), 0.2, 0.004, ds), staggerVis);
		float gap = 1.0 - (1.0 - uJoint) * (1.0 - sJoint);
		laid = mix(laid, mix(vec3(0.25, 0.25, 0.23), uLeaf * 0.5, 0.35), gap * 0.8);
		relief -= gap * 0.12 * blocks * brickVis;
		vec2 grit = stones(mat2(0.8, -0.6, 0.6, 0.8) * p, 120.0, pixel);
		vec3 fineAsphalt = mix(vec3(0.31, 0.31, 0.31), vec3(0.5, 0.49, 0.47), grit.y * 0.6) * (0.92 + 0.12 * fbm2(p / 1.6));
		colour = mix(fineAsphalt, laid, blocks);
		colour *= 0.94 + 0.08 * fbm2(p / 3.0);
	} else if (part < 4.5 && (lidded < 0.5 || depth < 0.5)) {
		// The open ditch: concrete walls darker going down, damp and leaf-strewn along its floor.
		vec3 concrete = vec3(0.55, 0.54, 0.51) * (0.88 + 0.12 * fbm2(p * 2.5));
		colour = concrete * (1.0 - 0.55 * depth);
		float floorOf = smoothstep(0.85, 1.0, depth) * step(0.9, n.y);
		vec3 litter = mix(vec3(0.24, 0.22, 0.18), uLeaf * 0.55, 0.4) * (0.7 + 0.5 * noise2(p * 6.0));
		colour = mix(colour, litter, floorOf * 0.7);
		gloss += floorOf * (0.2 + 0.8 * uWet);
	} else if (part > 4.5) {
		// The lip: gravel and grit down to the verge.
		vec2 grit = stones(mat2(0.8, -0.6, 0.6, 0.8) * p, 45.0, pixel);
		colour = mix(vec3(0.42, 0.4, 0.36), vec3(0.58, 0.56, 0.52), mix(0.3, grit.x, grit.y)) * (0.85 + 0.25 * noise2(p * 4.0));
	} else {
		// The ditch's lids: concrete slabs of 60 cm with their lifting notches; every eighth a
		// steel grate.
		float slab = floor(s / 0.6);
		float f = fract(s / 0.6) * 0.6;
		float slabVis = 1.0 - smoothstep(0.16, 0.4, ds / 0.6);
		float slabJoint = joints(s, 0.6, 0.006, ds);
		colour = vec3(0.57, 0.56, 0.52) * (0.86 + 0.1 * fbm2(p * 2.5) + mix(0.04, 0.08 * hash(vec3(slab, 2.0, 3.0)), slabVis));
		colour *= 1.0 - 0.45 * slabJoint;
		relief -= slabJoint * 0.14 * slabVis;
		float notch = band(f, 0.27, 0.33, ds) * band(abs(abs(u) - ${(HALF + APRON + DITCH / 2).toFixed(2)}), 0.13, 0.17, du);
		colour *= 1.0 - 0.6 * notch * middling;
		float grate = step(7.5, mod(slab, 8.0));
		float slots = joints(s, 0.0333, 0.0075, ds);
		colour = mix(colour, mix(vec3(0.24, 0.24, 0.25), vec3(0.05), slots), grate);
		gloss += grate * 0.3;
	}
	// Snow: organic patchy wheel ruts warped by multi-scale noise with glistening slush edges.
	float rutDist = abs(abs(abs(u) - 1.48) - 0.75);
	float snowNoise = fbm2(vec2(s * 0.22, u * 0.95));
	float snowPatch = fbm2(vec2(s * 0.08 + 4.3, u * 0.35 + 1.7));
	float snowFine = noise2(vec2(s * 2.1, u * 3.2));
	float rutWarp = rutDist + (snowNoise - 0.5) * 0.28;
	float rutSoft = exp(-pow(max(rutWarp, 0.0) / 0.36, 2.0));
	float cleared = smoothstep(0.28, 0.78, rutSoft * (0.45 + 0.95 * snowNoise) + (snowPatch - 0.48) * 0.42 + (snowFine - 0.5) * 0.18);
	float roadSnow = 1.0 - cleared * 0.88;
	float slush = smoothstep(0.16, 0.52, cleared) * (1.0 - smoothstep(0.52, 0.9, cleared)) * uCover * (part < 0.5 ? 1.0 : 0.0);
	float snowy = uCover * (part < 0.5 ? roadSnow * (0.88 + 0.12 * snowNoise) : 1.0) * smoothstep(0.3, 0.8, n.y);
	colour = mix(colour, vec3(0.86, 0.87, 0.9), clamp(snowy, 0.0, 1.0));
	colour *= 1.0 - 0.28 * slush;
	colour *= 1.0 - 0.32 * uWet * (1.0 - snowy);
	float bumpFade = 1.0 - smoothstep(8.0, 48.0, distance);
	vec3 shadeN = reliefNormal(n, dpdx, dpdy, dFdx(relief), dFdy(relief), 0.35 * bumpFade * (1.0 - snowy * 0.7));
	float occ = shadowAt(vWorld, shadeN);
	float sunVis = 1.0 - occ * uShadowStrength * 0.92;
	colour *= litWith(shadeN, occ);
	// The sun caught by a stone, a bead of paint, a polished track (occluded in shadow).
	vec3 halfway = normalize(uSunDir + view);
	float sparkVis = 1.0 - smoothstep(0.14, 0.32, pixel * 68.0);
	float spark = step(0.985, hash(vec3(floor((mat2(0.8, -0.6, 0.6, 0.8) * p) * 68.0), 9.0))) * sparkVis * (part < 0.5 ? 1.0 : 0.3);
	float shine = pow(max(dot(shadeN, halfway), 0.0), 60.0) * (gloss * 0.4 + spark * 3.0);
	colour += uSunColour * uSunStrength * shine * sunVis * (1.0 - uCloud * 0.8) * (1.0 - snowy);
	// Wet ground is a dark mirror for the sky, strongest looking along it, and in slush edges.
	float wetBase = max(uWet, slush * 0.55);
	float wetMirror = wetBase * (0.25 + 0.75 * pow(1.0 - max(dot(view, shadeN), 0.0), 4.0)) * (1.0 - snowy * 0.85) * step(0.5, n.y);
	wetMirror *= (0.65 + 0.35 * smoothstep(0.4, 0.7, noise2(p / 2.0))) * (part < 0.5 ? 1.0 + 0.4 * tracks : 0.7) * mix(0.55, 1.0, sunVis);
	colour = mix(colour, skyAt(reflect(-view, shadeN)) * 0.7, clamp(wetMirror * 0.55, 0.0, 0.8));
	gl_FragColor = vec4(sunFogged(colour, distance, view), 1.0);
}
`;

export const fixtureVertex = /* glsl */ `
attribute vec3 aColour;
attribute float aKind;
varying vec3 vWorld;
varying vec3 vNormal;
varying vec3 vColour;
varying float vKind;
void main() {
	vec4 world = modelMatrix * vec4(position, 1.0);
	vWorld = world.xyz;
	vNormal = normal;
	vColour = aColour;
	vKind = aKind;
	gl_Position = projectionMatrix * viewMatrix * world;
}
`;

/**
 * What stands by the road (see roadside.ts): painted steel that shines a little, concrete, the
 * convex mirrors at the hairpins with the sky in them, and the reflectors that catch the light.
 */
export const fixtureFragment = /* glsl */ `
${common}
${place}
varying vec3 vWorld;
varying vec3 vNormal;
varying vec3 vColour;
varying float vKind;
void main() {
	vec3 n = normalize(vNormal);
	vec3 toEye = cameraPosition - vWorld;
	float distance = length(toEye);
	vec3 view = toEye / distance;
	if (!gl_FrontFacing) n = -n;
	float occ = shadowAt(vWorld, n);
	float sunVis = 1.0 - occ * uShadowStrength * 0.92;
	vec3 light = litWith(n, occ);
	vec3 colour = vColour * light;
	float kind = floor(vKind + 0.5);
	if (kind == 1.0) {
		// Painted steel: a soft highlight (occluded in shadow) and the sky along its face.
		vec3 h = normalize(uSunDir + view);
		colour += uSunColour * uSunStrength * pow(max(dot(n, h), 0.0), 40.0) * 0.25 * sunVis;
		colour = mix(colour, skyAt(reflect(-view, n)) * 0.75, 0.12 * pow(1.0 - max(dot(view, n), 0.0), 2.0));
	} else if (kind == 2.0) {
		// A convex mirror: the sky and the ground round it, small and bent.
		vec3 r = reflect(-view, n);
		colour = mix(uGroundAmbient * 0.6, skyAt(r), smoothstep(-0.2, 0.3, r.y)) * 0.85;
	} else if (kind == 3.0) {
		// A reflector throws back the light shone on it: toward the eye, as headlights would.
		colour = vColour * (light + vec3(0.25) * max(dot(n, view), 0.0) * (0.3 + uNight));
	}
	colour = weathered(colour, n, view, light, 0.6);
	gl_FragColor = vec4(sunFogged(colour, distance, view), 1.0);
}
`;

/** The sky, along the camera's ray through each pixel of a quad that covers the picture. */
export const skyVertex = /* glsl */ `
uniform mat4 uUnproject;
varying vec3 vRay;
void main() {
	vec4 far = uUnproject * vec4(position.xy, 1.0, 1.0);
	vRay = far.xyz / far.w;
	gl_Position = vec4(position.xy, 0.9999, 1.0);
}
`;

export const skyFragment = /* glsl */ `
${common}
${skyAlong}
varying vec3 vRay;
void main() {
	gl_FragColor = vec4(skyAlong(normalize(vRay)), 1.0);
}
`;
