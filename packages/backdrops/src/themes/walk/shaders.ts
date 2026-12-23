import { rangeGlsl } from "../../parts/mountains/glsl";
import { shadowGlsl } from "../../parts/sun-shadows";
import {
	common,
	groundNoise,
	landLight,
	skyAlong,
} from "../../parts/climate/glsl";
import { meadowGround, verge } from "../../parts/grass/glsl";
import { MEET } from "./ranges";
import { VERGE_END } from "./road";
import { walkShadowMap } from "./shadows";

/**
 * The walk's own drawing: the ground, the sea and what stands by the road (the road itself: ../../parts/paths). The light,
 * the haze, the season's colours and the weather are every land scene's (../../parts/climate/atmosphere.ts,
 * ../../parts/climate/glsl.ts), and so are the sky and the trees.
 *
 * Every position is kept relative to `uBase`, a point moved now and then with the walker, so the
 * numbers stay small; `vPlace` is the true place on the ground, for patterns that must not move.
 */
const place = /* glsl */ `
uniform vec2 uBase;
${groundNoise}
${shadowGlsl(walkShadowMap)}
${landLight}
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
${meadowGround(VERGE_END)}
${rangeGlsl({ meet: MEET, reach: 1, none: 0 })}
uniform vec2 uRangeAt;
varying vec3 vRange;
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
	float edge = ${VERGE_END.toFixed(2)};
	vec2 fp = max(fwidth(p), vec2(1e-3));
	float pixel = max(fp.x, fp.y);
	float patchy = fbm2(p / 35.0);
	float fine = noise2(p / 1.3);
	// The meadow: its turf near by, and its clumps' look where they are too far off to be drawn.
	Turf meadowHere = meadowGround(p, patchy, fine, pixel, forest, max(dot(view, n), 0.0), road, distance);
	vec3 grass = meadowHere.colour;
	float beyond = meadowHere.beyond;
	vec3 colour = grass;
	// Under the near trees, leaf litter in their shade; far off, the crowns seen from above.
	// Woods clothe the big mountains from the foot up, highest in the valleys, not on the steepest rock.
	float clad = vRange.x * (1.0 - smoothstep(420.0, 1050.0, h + 3.0 * relief)) * (1.0 - smoothstep(0.32, 0.42, slope));
	float wooded = smoothstep(0.25, 0.6, max(forest, 0.8 * clad) + (patchy - 0.5) * 0.3);
	if (wooded > 0.0) {
		// Undergrowth: bamboo grass and ferns, dark green, and the season's fallen leaves among them.
		vec3 litter = litterColour() * (0.8 + 0.3 * fine);
		float seenAbove = smoothstep(130.0, 320.0, distance);
		if (seenAbove > 0.0) {
			float crowns = fbm2(p / 8.0);
			float crownsSide = fbm2((p + uSunDir.xz * 1.5) / 8.0);
			float bump = mix(1.0, 0.8 + 0.7 * (crownsSide - crowns) + 0.25 * crowns, 1.0 - smoothstep(2.0, 8.0, pixel));
			litter = mix(litter, woods(p) * bump * (0.6 + 0.3 * fbm2(p / 60.0)), seenAbove);
		}
		colour = mix(colour, litter, wooded);
	}
	// Rock where it is steep; sprayed mortar or grass on the cuttings by the road.
	// Rock comes through in patches as the ground steepens, and is bare on a cliff.
	// (On the big mountains only the steepest faces are bare.)
	float steep = smoothstep(0.27, 0.33, slope - 0.09 * vRange.x + (fbm2(p / 9.0 + h / 12.0) - 0.5) * 0.14);
	if (steep > 0.0) colour = mix(colour, rockFace(p, h, n, slope, pixel), steep);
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
	// The verge's weeds and grass beside the road (the gutter is the road's, see ../../parts/paths/glsl.ts).
	float verge = 1.0 - smoothstep(edge, edge + 3.0, road);
	if (verge > 0.0) {
		vec3 weeds = mix(vergeTurf() * (0.82 + 0.36 * fbm2(p * 1.7)), grass, beyond);
		colour = mix(colour, weeds, verge * (1.0 - steep));
	}
	// Near by, the ground among the grass's blades. (How much of it a pixel covers is worked out from
	// the view and not from 'p', which would tell every triangle of the ground from the next.)
	float facing = max(dot(view, n), 0.02);
	float covers = 0.0008 * distance / facing;
	float close = matSeen(covers) * (1.0 - steep) * (1.0 - wooded);
	if (close > 0.0) colour = mix(colour, grassFloor(colour, p, covers), close);
	// Sand where the sea meets the land, darker where the waves wet it.
	float sand = smoothstep(0.15, 0.4, sea) * (1.0 - smoothstep(1.5, 3.6, h + (patchy - 0.5) * 1.5)) * (1.0 - steep);
	vec3 beach = vec3(0.72, 0.68, 0.59) * (0.9 + 0.14 * patchy);
	beach *= 1.0 - 0.3 * (1.0 - smoothstep(0.0, 0.7, h));
	colour = mix(colour, beach, sand);
	// Snow above the season's snow line, or lying everywhere after snowfall; less on steep rock.
	float snowy = snowAt(patchy, h) * smoothstep(0.35, 0.75, n.y + 0.15);
	colour = mix(colour, snowColour, snowy);
	colour *= 1.0 - 0.22 * uWet * (1.0 - snowy);
	// Micro-normal relief on bare rock, cuttings, and soil verges.
	vec3 dpdx = dFdx(vWorld);
	vec3 dpdy = dFdy(vWorld);
	float rockBump = steep > 0.0 ? fbm2(p / 2.6 + h / 4.5) * steep : 0.0;
	float vergeBump = verge > 0.0 ? fbm2(p * 1.4) * verge * 0.45 : 0.0;
	float cutBump = cutting > 0.0 ? cutting * (noise2(p * 1.8 + h * 0.7) * 0.6) : 0.0;
	float bumps = (rockBump * 0.55 + vergeBump * 0.3 + cutBump * 0.4) * (1.0 - snowy * 0.7);
	float bumpFade = 1.0 - smoothstep(10.0, 75.0, distance);
	vec3 lightN = normalize(mix(n, vec3(0.0, 1.0, 0.0), levelled(road) * smoothstep(0.8, 0.95, n.y)));
	vec3 shadeN = reliefNormal(lightN, dpdx, dpdy, dFdx(bumps), dFdy(bumps), 0.28 * bumpFade);
	colour *= lit(shadeN, vWorld);
	// Less of the sky reaches down into a valley.
	colour *= 1.0 + 0.3 * vRange.x * (smoothstep(-60.0, 60.0, relief) - 0.7);
	float sheen = uWet * pow(1.0 - max(dot(view, shadeN), 0.0), 3.0) * 0.4;
	// Standing grass does not mirror the sky as wet earth does.
	sheen *= 1.0 - beyond * meadowHere.cover * (1.0 - steep) * (1.0 - wooded);
	colour = mix(colour, skyAt(reflect(-view, shadeN)) * 0.8, sheen * 0.5);
	gl_FragColor = vec4(fogged(colour, distance, view), 1.0);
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
	colour += uSunColour * min(glint * uSunStrength, 0.5) * uGlint * (1.0 - uCloud * 0.85);
	vec3 bottom = vec3(0.6, 0.57, 0.48) * light;
	colour = mix(bottom, colour, smoothstep(0.0, 1.6, vDepth));
	// Surf: lines of foam that run in to the shore and fade.
	float surf = 0.25 + 0.2 * sin(uClock * 0.8 + p.x * 0.03 + p.y * 0.02);
	float foam = (1.0 - smoothstep(surf * 0.4, surf * 1.8, vDepth));
	foam += (1.0 - smoothstep(0.0, 0.12, abs(fract(vDepth * 0.6 - uClock * 0.12) - 0.5) - 0.3)) * (1.0 - smoothstep(0.5, 3.0, vDepth)) * 0.4;
	foam *= 0.75 + 0.25 * noise2(p * 0.8 + uClock * 0.3);
	colour = mix(colour, vec3(0.86, 0.88, 0.88) * light, clamp(foam, 0.0, 1.0) * 0.7);
	gl_FragColor = vec4(fogged(colour, distance, view), 1.0);
}
`;

/** The verge's weeds and grass, for the road's gravel to go over into (../../parts/paths/glsl.ts). */
export const vergeside = /* glsl */ `
${meadowGround(VERGE_END)}
${verge}`;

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
	gl_FragColor = vec4(fogged(colour, distance, view), 1.0);
}
`;

/** The sky, along the camera's ray through each pixel of a quad that covers the picture. */
export const skyVertex = /* glsl */ `
uniform mat4 uUnproject;
varying vec3 vRay;
varying vec2 vScreen;
void main() {
	vScreen = position.xy;
	vec4 far = uUnproject * vec4(position.xy, 1.0, 1.0);
	vRay = far.xyz / far.w;
	gl_Position = vec4(position.xy, 0.9999, 1.0);
}
`;

export const skyFragment = /* glsl */ `
${common}
varying vec2 vScreen;
${skyAlong}
varying vec3 vRay;
void main() {
	gl_FragColor = skyAlong(normalize(vRay));
}
`;
