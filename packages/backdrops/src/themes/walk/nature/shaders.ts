import { bounceGlsl } from "../../../parts/crags/glsl";
import {
	common,
	groundNoise,
	landLight,
	skyAlong,
} from "../../../parts/climate/glsl";
import { mapped, noiseMapGlsl } from "../../../parts/climate/noise-map";
import { meadowGround } from "../../../parts/grass/glsl";
import { rangeGlsl } from "../../../parts/mountains/glsl";
import { rockGlsl } from "../../../parts/rocks/glsl";
import { shadowGlsl } from "../../../parts/sun-shadows";
import {
	cobblesGlsl,
	litterGlsl,
	mossGlsl,
} from "../../../parts/woodland/floor";
import { walkShadowMap } from "../shadows";
import { MEET } from "./ranges";

/**
 * The drawing of the walk's natural land. Every position is kept relative to `uBase`, a point moved now and
 * then with the walker, so that the numbers stay small; patterns that must not move are drawn at the true
 * place.
 */

/** Metres from the path's middle to where its trodden edge ends and the meadow begins. */
export const VERGE = 1.9;
/** Metres off between which the last of the ground goes over into the sky: its outer ring ends there. */
const GONE = [4800, 8900] as const;

/** The light, the haze and the shadows, for what is lit by itself (../../../parts/). */
export const lighting = `${common}\n${groundNoise}\n${shadowGlsl(walkShadowMap)}\n${landLight}`;
/** For plants, too small for one to see how soft a shadow on them is. */
export const lightingPlants = `${common}\n${groundNoise}\n${shadowGlsl(walkShadowMap, 5)}\n${landLight}`;
/** The same as `lighting` with where the scene's origin lies. */
export const placed = `uniform vec2 uBase;\n${lighting}`;

export const groundVertex = /* glsl */ `
uniform vec2 uBase;
attribute vec4 aInfo;
attribute vec4 aGrown;
attribute vec4 aRange;
varying vec3 vWorld;
varying vec3 vNormal;
varying vec4 vInfo;
varying vec4 vGrown;
varying vec4 vRange;
varying vec2 vPlace;
void main() {
	vec4 world = modelMatrix * vec4(position, 1.0);
	vWorld = world.xyz;
	vPlace = world.xz + uBase;
	vNormal = normal;
	vInfo = aInfo;
	vGrown = aGrown;
	vRange = aRange;
	gl_Position = projectionMatrix * viewMatrix * world;
}
`;

/** Woods from above, rock faces and the mountains' own shape: what is seen from afar. */
const farGround = /* glsl */ `
${rangeGlsl({ meet: MEET, reach: 1, none: 0 })}
uniform vec2 uRangeAt;
/** The woods seen from above, far off, evergreen as far as those that stand there are: the others are bare in winter. */
vec3 crownsAt(vec2 p, float evergreen) {
	float broad = 1.0 - smoothstep(0.35, 0.65, evergreen + 0.5 * (noise2(p / 30.0) - 0.5));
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
	return mix(uEvergreen, broadleaf(crown), broad);
}
/** Rock seen on a plane: rc across it, h up it. */
vec3 stoneOn(vec2 rc, float h, float slope, float grain) {
	float tone = fbm2(rc / 45.0 + h / 90.0);
	vec3 stone = mix(vec3(0.47, 0.46, 0.44), vec3(0.5, 0.45, 0.38), smoothstep(0.35, 0.7, tone));
	// Layers, bent and broken, of harder and softer rock.
	float bent = h / 3.6 + 2.5 * noise2(rc / 70.0);
	stone *= 0.97 + 0.18 * (noise2(vec2(rc.x / 50.0, bent)) - 0.5) * grain;
	stone *= 0.85 + 0.3 * mix(0.5, fbm2(vec2(rc.x, h) / 1.4), grain) * 0.6;
	// Water's dark streaks down the face.
	return stone * (1.0 - 0.2 * mix(0.25, smoothstep(0.55, 0.85, noise2(vec2(rc.x * 0.35, h * 0.02))), grain) * smoothstep(0.3, 0.6, slope));
}
/** A rock face far off: drawn on the two upright planes and the flat one, each as much as it turns to it. */
vec3 rockFace(vec2 p, float h, vec3 n, float slope, float pixel) {
	float grain = 1.0 - smoothstep(0.7, 2.5, pixel);
	vec3 w = pow(abs(n), vec3(4.0));
	w /= w.x + w.y + w.z;
	vec3 stone = w.x * stoneOn(vec2(p.y, 0.0), h, slope, grain)
		+ w.z * stoneOn(vec2(p.x, 0.0), h, slope, grain)
		+ w.y * stoneOn(vec2(p.x, 0.0), p.y + h, slope, grain);
	// Grass where the face lies back into a ledge.
	float ledge = (1.0 - smoothstep(0.3, 0.5, slope)) * smoothstep(0.45, 0.75, noise2(p / 7.0 + h / 5.0));
	return mix(stone, grassColour(0.4) * 0.7, ledge * 0.7);
}
`;

/** Which way a broken face looks: noise in the round, `vec3 facets(vec3 p)`, from -1 to 1. */
const facetsGlsl = /* glsl */ `
float solid(vec3 p) {
	vec3 i = floor(p);
	vec3 w = p - i;
	w = w * w * (3.0 - 2.0 * w);
	float a = i.z * 37.0;
	float b = a + 37.0;
	vec4 low = vec4(hash(vec3(i.xy, a)), hash(vec3(i.xy + vec2(1.0, 0.0), a)), hash(vec3(i.xy + vec2(0.0, 1.0), a)), hash(vec3(i.xy + 1.0, a)));
	vec4 high = vec4(hash(vec3(i.xy, b)), hash(vec3(i.xy + vec2(1.0, 0.0), b)), hash(vec3(i.xy + vec2(0.0, 1.0), b)), hash(vec3(i.xy + 1.0, b)));
	vec4 m = mix(low, high, w.z);
	return mix(mix(m.x, m.y, w.x), mix(m.z, m.w, w.x), w.y);
}
vec3 facets(vec3 p) {
	float here = solid(p);
	return (vec3(solid(p + vec3(0.3, 0.0, 0.0)), solid(p + vec3(0.0, 0.3, 0.0)), solid(p + vec3(0.0, 0.0, 0.3))) - here) * -3.2;
}
/** Rock broken into blocks, dark in its joints, green on its ledges. */
vec3 blocks(vec3 rock, vec3 at, vec3 n, float much, float patchy, inout vec3 own) {
	vec3 q = at * vec3(1.0, 1.7, 1.0);
	vec3 bent = facets(q / 5.0) + 0.8 * facets(q / 1.7 + 9.0);
	// Beds, and in each its own upright joints: along the face, wherever it looks.
	float bed = at.y / 1.5 + 1.1 * solid(at / 4.5 + 5.0);
	float row = floor(bed);
	vec2 level = normalize(vec2(-n.z, n.x) + 1e-4);
	float along = dot(at.xz, level) / 2.3 + 7.0 * hash(vec3(row, 3.0, 9.0)) + 0.5 * solid(at / 2.6 + 15.0);
	vec2 edge = vec2(0.5 - abs(fract(bed) - 0.5), 0.5 - abs(fract(along) - 0.5));
	float weak = solid(at / 1.9 + 25.0);
	float joint = max(smoothstep(0.05, 0.0, edge.x) * smoothstep(0.3, 0.6, weak), smoothstep(0.035, 0.0, edge.y) * smoothstep(0.35, 0.65, solid(at / 2.2 + 35.0)));
	rock *= 0.88 + 0.24 * hash(vec3(row, floor(along), 11.0));
	float hollow = smoothstep(0.24, 0.76, solid(q / 1.7 + 9.0) * 0.6 + solid(q / 0.6 + 3.0) * 0.4);
	vec3 broken = rock * (0.62 + 0.8 * hollow) * (1.0 - 0.45 * joint);
	float ledge = smoothstep(-0.05, 0.45, bent.y + 0.5 * n.y + 1.2 * (patchy - 0.5));
	broken = mix(broken, mix(vec3(0.13, 0.17, 0.06), vec3(0.24, 0.28, 0.12), hollow), 0.85 * ledge);
	own = normalize(n + 0.8 * much * bent);
	return mix(rock, broken, much);
}
`;

/** What the ground is from near by: the woods' floor, a brook's shingle, bare rock. Tilts it as it goes. */
const nearGround = /* glsl */ `
${rockGlsl("granite")}
${mossGlsl}
${litterGlsl}
${cobblesGlsl}
/** The floor of the woods: leaves, moss in cushions, and where the undergrowth is too far off to be drawn its look. */
vec3 floorAt(vec2 p, vec3 n, float covers, float rough, float away, out vec2 tilt) {
	Litter lying = forestFloor(p, covers);
	float moss = smoothstep(0.56, 0.72, 0.7 * fbm2(p / 2.4 + 4.0) + 0.3 * fbm2(p * 2.6) + 0.35 * (1.0 - n.y) + 0.06 * (1.0 - smoothstep(1.0, 3.4, vInfo.x)) + 0.12 * (1.0 - smoothstep(1.0, 7.0, vInfo.z)));
	// None is left where one treads; leaves have fallen on it.
	moss *= smoothstep(1.3, 2.4, vInfo.x + 0.9 * (rough - 0.5));
	moss *= 1.0 - 0.75 * smoothstep(0.55, 0.62, noise2(p * 7.0)) * smoothstep(0.35, 0.6, fbm2(p * 0.9 + 21.0));
	vec3 colour = mix(lying.colour, mossColour(p, covers), moss * 0.92);
	float brush = smoothstep(0.38, 0.6, 0.6 * fbm2(p / 5.5) + 0.4 * noise2(p * 1.7)) * smoothstep(9.0, 26.0, away) * smoothstep(2.0, 5.0, vInfo.x);
	colour = mix(colour, mix(vec3(0.13, 0.19, 0.075), vec3(0.24, 0.31, 0.13), noise2(p * 2.9)) * (0.75 + 0.4 * noise2(p * 7.0)), brush * 0.85);
	float here = noise2(p * 7.0);
	vec2 cushion = vec2(here - noise2(p * 7.0 + vec2(0.35, 0.0)), here - noise2(p * 7.0 + vec2(0.0, 0.35))) * 1.3 * (1.0 - smoothstep(0.02, 0.09, covers));
	tilt = mix(lying.tilt, cushion, moss);
	return colour;
}
/** Rounded stones beside the water, wet at its edge, moss on them higher up. */
vec3 shingleAt(vec2 p, float covers, float bank, out vec2 tilt) {
	vec2 there;
	vec4 c = strewnStones(p, 0.46, covers, 61.0, there);
	vec3 stone = mix(vec3(0.33, 0.325, 0.31), vec3(0.47, 0.45, 0.41), c.y) * c.x;
	stone = mix(vec3(0.25, 0.235, 0.21) * (0.8 + 0.4 * noise2(p * 9.0)), stone, max(there.x, there.y));
	stone = mix(stone, mossColour(p, covers) * 0.9, 0.55 * smoothstep(0.55, 0.75, fbm2(p * 0.8 + 9.0)) * smoothstep(-0.2, 0.7, bank));
	tilt = c.zw * 0.8;
	return stone * mix(0.5, 1.0, smoothstep(-0.1, 0.5, bank));
}
/** Bare ground: shingle and sand by the sea, and the gravel of the heights. */
vec3 bareAt(vec2 p, float covers, float h, float patchy, out vec2 tilt) {
	float high = smoothstep(5.0, 9.0, h);
	vec2 there;
	vec4 c = strewnStones(p, mix(0.27, 0.2, high), covers, 71.0, there);
	vec3 stone = mix(mix(vec3(0.46, 0.44, 0.4), vec3(0.62, 0.58, 0.51), c.y), mix(vec3(0.42, 0.4, 0.37), vec3(0.54, 0.51, 0.46), c.y), high) * c.x;
	float fine = 1.0 - smoothstep(0.004, 0.03, covers);
	vec3 sand = mix(vec3(0.6, 0.55, 0.46), vec3(0.45, 0.4, 0.33), high) * (0.86 + 0.16 * patchy + 0.12 * (noise2(p * 60.0) - 0.5) * fine + 0.1 * (noise2(p * 3.1) - 0.5));
	float strewn = max(there.x, there.y) * smoothstep(0.34, 0.56, fbm2(p * 0.6 + 31.0) + 0.1 * there.x);
	tilt = c.zw * 0.7 * strewn;
	vec3 colour = mix(sand, stone, strewn);
	// Wet where the waves reach.
	return colour * (1.0 - 0.42 * (1.0 - smoothstep(0.15, 0.8, h + 0.4 * (patchy - 0.5))) * (1.0 - high));
}
`;

/** `near`: seen from so near by that one tells its leaves and stones apart. */
export const groundFragment = (near: boolean, last = false) => /* glsl */ `
varying vec3 vWorld;
varying vec3 vNormal;
varying vec4 vInfo;
varying vec4 vGrown;
varying vec4 vRange;
varying vec2 vPlace;
/** Where the finer ring lies: x and z from, x and z to. */
uniform vec4 uHole;
/** How many of the white, violet and yellow flowers are out, and how far the silver grass is in plume or dead. */
uniform vec3 uFlowering;
uniform float uSilver;
${placed}
${meadowGround(VERGE)}
${noiseMapGlsl}
/** The turf's patches, which its blades have too (../../../parts/grass/shaders.ts). */
float patchesAt(vec2 p) {
	return fbm2(p / 35.0);
}
${mapped(`${farGround}
${bounceGlsl}
${facetsGlsl}
${near ? nearGround : ""}
${groundMain(near, last)}`)}`;

const groundMain = (near: boolean, last: boolean) => /* glsl */ `
void main() {
	if (vWorld.x > uHole.x && vWorld.x < uHole.z && vWorld.z > uHole.y && vWorld.z < uHole.w) discard;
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
	float slope = 1.0 - n.y;
	float mu = max(dot(view, n), 0.0);
	vec2 fp = max(fwidth(p), vec2(1e-3));
	float pixel = max(fp.x, fp.y);
	// (What a picture element covers, from the view and not from p, which tells one triangle from the next.)
	float covers = 0.0008 * distance / max(mu, 0.02);
	float patchy = patchesAt(p);
	float rough = fbm2(p / 2.2);
	vec2 tilt = vec2(0.0);
	// Woods clothe the big mountains from the foot up, highest in the valleys, not on the steepest rock.
	float clad = vRange.x * (1.0 - smoothstep(420.0, 1050.0, h + 3.0 * relief)) * (1.0 - smoothstep(0.32, 0.42, slope));
	float wooded = smoothstep(0.3, 0.62, max(vInfo.y, 0.85 * clad) + 0.3 * (rough - 0.5));
	// Rock comes through in patches as the ground steepens. (On the big mountains only the steepest is bare.)
	// (In the woods moss and roots hold on longer.)
	float held = (0.13 + 0.07 * wooded) * (1.0 - vRange.x);
	float steep = smoothstep(0.28, 0.42, slope - 0.09 * vRange.x - held + 0.2 * (fbm2(p * mix(0.7, 0.11, smoothstep(40.0, 200.0, distance)) + h * 0.12) - 0.5));
	// (Only what shows is worked out: the turf not under the woods' floor, neither where all is rock.)
	Turf turfHere = Turf(vec3(0.0), 0.0, 0.0);
	vec3 colour = vec3(0.0);
	if (wooded < 1.0 && steep < 1.0) {
		turfHere = meadowGround(p, patchy, noise2(p / 1.3), pixel, vInfo.y, mu, vInfo.x, distance);
		colour = mix(turfHere.colour, grassFloor(turfHere.colour, p, covers), matSeen(covers));
		// Flowers and silver grass as they look where they are too far off, or too many, to be told apart.
		float apart = smoothstep(16.0, 46.0, distance);
		float strewn = mix(0.75 + 0.5 * (noise2(p / 0.9) + noise2(p / 2.7) - 1.0), 0.75, smoothstep(0.4, 1.6, pixel));
		colour = mix(colour, mix(vec3(0.31, 0.33, 0.17), vec3(0.62, 0.55, 0.43), uSilver) * (0.72 + 0.4 * noise2(p / 3.1)), vGrown.w * mix(0.45, 0.82, apart));
		colour = mix(colour, vec3(0.72, 0.75, 0.66), clamp(vGrown.x * strewn * uFlowering.x * apart * 0.5, 0.0, 1.0));
		colour = mix(colour, vec3(0.49, 0.44, 0.6), clamp(vGrown.y * strewn * uFlowering.y * apart * 0.52, 0.0, 1.0));
		colour = mix(colour, vec3(0.62, 0.59, 0.23), clamp(vGrown.z * strewn * uFlowering.z * apart * 0.5, 0.0, 1.0));
	}
	if (wooded > 0.0 && steep < 1.0) {
		float above = smoothstep(130.0, 320.0, distance);
		vec3 floor_ = litterColour() * (0.62 + 0.42 * noise2(p * 0.8));
		${near ? "if (above < 1.0) floor_ = floorAt(p, n, covers, rough, distance, tilt);" : ""}
		if (above > 0.0) {
			float crowns = fbm2(p / 8.0);
			float aside = fbm2((p + uSunDir.xz * 1.5) / 8.0);
			float bump = mix(1.0, 0.8 + 0.7 * (aside - crowns) + 0.25 * crowns, 1.0 - smoothstep(2.0, 8.0, pixel));
			floor_ = mix(floor_, crownsAt(p, vRange.w) * bump * (0.6 + 0.3 * fbm2(p / 60.0)), above);
		}
		colour = mix(colour, floor_, wooded);
		tilt *= wooded;
	}
${
	near
		? `	float bareness = smoothstep(0.35, 0.65, vInfo.w + 0.5 * (rough - 0.5));
	if (bareness > 0.0 && steep < 1.0) {
		vec2 own;
		colour = mix(colour, bareAt(p, covers, h, patchy, own), bareness);
		tilt = mix(tilt, own, bareness);
	}
	if (vInfo.z < 2.7 && steep < 1.0) {
		float there = 1.0 - smoothstep(0.7, 1.9, vInfo.z + 1.4 * (rough - 0.5));
		vec2 own;
		colour = mix(colour, shingleAt(p, covers, vInfo.z, own), there);
		tilt = mix(tilt, own, there);
	}`
		: `	colour = mix(colour, vec3(0.57, 0.53, 0.45) * (0.9 + 0.14 * patchy), smoothstep(0.35, 0.65, vInfo.w));`
}
	if (steep > 0.0) {
		vec3 rock = vec3(0.0);
		vec3 own = n;
		// (On an upright face p hardly changes from one picture element to the next: go by the distance.)
		float grain = max(pixel, 0.0011 * distance);
		float afar = ${near ? "smoothstep(40.0, 90.0, distance)" : "1.0"};
		if (afar > 0.0) rock = rockFace(p, h, n, slope, grain);
${
	near
		? `		if (afar < 1.0) {
			Rock at = rockAt(vec3(p.x, h, p.y) * 2.2, n, h, 3.0, 1.0, covers * 2.2);
			rock = mix(at.colour, rock, afar);
			own = normalize(mix(at.normal, n, afar));
		}`
		: ""
}
		// Its blocks and ledges, as far off as they can be told apart. (The big mountains have their own.)
		float broken = (1.0 - smoothstep(0.5, 2.2, grain)) * (1.0 - vRange.x);
		if (broken > 0.0) rock = blocks(rock, vec3(p.x, h, p.y), own, broken, patchy, own);
		colour = mix(colour, rock, steep);
		n = normalize(mix(n, own, steep));
	}
	// Snow above the season's snow line, or lying everywhere after snowfall; less on steep rock.
	float snowy = snowAt(patchy, h) * smoothstep(0.35, 0.75, n.y + 0.1);
	n = normalize(n + vec3(tilt.x, 0.0, tilt.y) * (1.0 - steep) * (1.0 - 0.8 * snowy));
	n = normalize(mix(n, vec3(0.0, 1.0, 0.0), levelled(vInfo.x) * 0.7 * (1.0 - steep)));
	colour = mix(colour, snowColour, snowy);
	colour *= 1.0 - 0.26 * uWet * (1.0 - snowy);
	colour *= litWith(n, shadowAt(vWorld, n)) + bounced(n) * steep;
	// Less of the sky reaches down into a valley.
	colour *= 1.0 + 0.3 * vRange.x * (smoothstep(-60.0, 60.0, relief) - 0.7);
	// Standing grass and leaves do not mirror the sky as wet earth does.
	float sheen = uWet * pow(1.0 - max(dot(view, n), 0.0), 3.0) * 0.2 * (1.0 - snowy);
	sheen *= 1.0 - max(turfHere.beyond * turfHere.cover, wooded) * (1.0 - steep);
	colour = mix(colour, skyAt(reflect(-view, n)) * 0.8, sheen);
	colour = fogged(colour, distance, view);
${last ? `	colour = mix(colour, skyAt(-view), smoothstep(${GONE[0]}.0, ${GONE[1] - 500}.0, distance));` : ""}
	gl_FragColor = vec4(colour, ${last ? `1.0 - smoothstep(${GONE[1] - 700}.0, ${GONE[1]}.0, distance)` : "1.0"});
}
`;

/**
 * What the earth path's edges go over into, and what lies on it: leaves in the woods, grass in the open, shingle by
 * the sea. The land's own four numbers along it: woods, sand, how wet, and nothing yet.
 */
export const pathBeside = (paved: boolean) => /* glsl */ `
${meadowGround(VERGE)}
${noiseMapGlsl}
// (From here on, the path's own surface too.)
#define noise2 mappedNoise
#define fbm2 mappedFbm
${litterGlsl}
vec3 pathside(vec2 p, float pixel) {
	vec3 weeds = vergeTurf();
	vec3 colour = mix(weeds, grassFloor(weeds, p, pixel), matSeen(pixel));
	if (vOwn.x > 0.0) colour = mix(colour, forestFloor(p, pixel).colour, vOwn.x);
	return mix(colour, vec3(0.47, 0.425, 0.35) * (0.75 + 0.4 * noise2(p * 9.0)), vOwn.y * smoothstep(0.3, 0.6, fbm2(p * 1.6 + 7.0)));
}
vec3 strewn(vec3 colour, vec2 p, float pixel) {
${
	paved
		? `	// Years of sun and rain: paler, patched, dark where water has stood.
	colour *= 0.88 + 0.14 * fbm2(p * 0.21) + 0.16 * (noise2(p * 42.0) - 0.5) * (1.0 - smoothstep(0.005, 0.03, pixel)) + 0.08 * noise2(p * 7.0);
	colour = mix(colour, vec3(0.33, 0.29, 0.23), 0.6 * smoothstep(1.15, 1.9, abs(p.y) + 0.8 * (fbm2(p * vec2(0.8, 2.0)) - 0.4)));
`
		: `	// Darker and browner under trees, pale by the sea.
	float trodden = 1.0 - smoothstep(0.66, 0.92, abs(p.y) + 0.3 * (fbm2(p * 5.0) - 0.5));
	colour *= mix(vec3(1.0), vec3(1.02, 0.9, 0.74), (0.55 + 0.45 * vOwn.x) * trodden);
	colour = mix(colour, vec3(0.6, 0.56, 0.48) * (0.72 + 0.42 * fbm2(p * 3.0)), 0.55 * vOwn.y);
	colour *= 1.0 - 0.3 * vOwn.z;
`
}	float drift = smoothstep(0.46, 0.7, fbm2(p * 0.7 + 3.0) + 0.3 * abs(p.y) - 0.12) * vOwn.x;
	return drift > 0.0 ? mix(colour, forestFloor(p + 40.0, pixel).colour, drift * 0.95) : colour;
}
`;
/** Clouds lying in the valleys, seen from over them. `aOver`: metres they lie over the ground. */
export const cloudsVertex = /* glsl */ `
uniform vec2 uBase;
attribute float aOver;
varying float vOver;
varying vec3 vWorld;
varying vec2 vPlace;
void main() {
	vec4 world = modelMatrix * vec4(position, 1.0);
	vWorld = world.xyz;
	vPlace = world.xz + uBase;
	vOver = aOver;
	gl_Position = projectionMatrix * viewMatrix * world;
}
`;
export const cloudsFragment = /* glsl */ `
${common}
${groundNoise}
uniform float uClouds;
varying float vOver;
varying vec3 vWorld;
varying vec2 vPlace;
float swell(vec2 p) {
	vec2 drift = vec2(uClock * 0.9, uClock * 0.35);
	return 0.6 * fbm2((p + drift) / 210.0) + 0.28 * fbm2((p + drift * 1.4) / 62.0) + 0.12 * noise2((p + drift * 2.0) / 19.0);
}
void main() {
	vec3 toEye = cameraPosition - vWorld;
	float dist = length(toEye);
	vec3 view = toEye / dist;
	float here = swell(vPlace);
	float a = uClouds * smoothstep(0.0, 16.0, vOver + 22.0 * (here - 0.5));
	if (a < 0.01) discard;
	vec2 to = uSunDir.xz / max(length(uSunDir.xz), 0.05);
	float rise = (here - swell(vPlace + to * 26.0)) * 5.0;
	float lit = clamp(0.62 + rise, 0.0, 1.3);
	vec3 colour = vec3(0.88, 0.9, 0.93) * (uSkyAmbient * (0.72 + 0.4 * here) + uSunColour * uSunStrength * 0.52 * lit);
	gl_FragColor = vec4(fogged(colour, dist, view), a);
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
