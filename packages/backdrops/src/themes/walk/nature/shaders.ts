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
import { canopyGlsl } from "../../../parts/woodland/canopy";
import {
	cobblesGlsl,
	litterGlsl,
	mossGlsl,
} from "../../../parts/woodland/floor";
import { walkShadowMap } from "../shadows";
import { PATH_HALF, ROAD_HALF } from "./lies";
import { MEET } from "./ranges";
import { SEEN } from "./trees";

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
${canopyGlsl}
/**
 * The colour of a wood's crown, too far off for a tree to be drawn. Evergreen as far as those that stand there are:
 * the others are bare in winter.
 */
vec3 crownColour(Canopy crown, vec2 p, float evergreen) {
	float broad = smoothstep(0.38, 0.62, 1.0 - evergreen + 0.6 * (noise2((p + crown.middle) / 34.0) - 0.5) + 0.3 * (crown.own - 0.5) * crown.told);
	// (In autumn as gold as the trees near by, each a little redder or greener.)
	vec3 leaves = mix(mix(broadleaf(0.5), broadleaf(floor(crown.own * 97.0)), crown.told), vec3(0.67, 0.47, 0.23), 0.62 * uAutumn * (1.0 - uBare));
	// (Deeper than one leaf: as the trees near by.)
	leaves *= mix(vec3(0.8, 0.86, 0.62), vec3(0.86, 0.78, 0.76), uBare);
	return mix(uEvergreen * vec3(0.62, 0.84, 0.6), leaves, broad) * (1.0 + 0.4 * (crown.own - 0.5) * crown.told);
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

/** Plants on the ground too far off for them to be drawn: they stand up from it, and hide what lies behind their feet. */
const standingGlsl = /* glsl */ `
float tufts(vec2 q) {
	return 0.4 * noise2(q / 2.1 + 9.0) + 0.38 * noise2(q / 0.62) + 0.22 * noise2(q / 0.23 + 5.0);
}
/** The place whose plants, so tall at most, one sees looking at p along view; and how far up on them, 0 to 1. */
vec3 standing(vec2 p, vec2 view, float mu, float tall) {
	float rise = max(mu, 0.13);
	vec2 back = view * tall / rise;
	float over = 1.0;
	float before = 1.0;
	for (int i = 0; i < 9; i++) {
		float up = 1.0 - float(i) / 8.0;
		float here = up - tufts(p + back * up);
		if (here <= 0.0) {
			up += 0.125 * here / (here - before);
			return vec3(p + back * up, up);
		}
		before = here;
	}
	return vec3(p, 0.0);
}
`;

/** Bare rock on a hill's side: beds of it, broken into blocks that stand out from the face, each so far. */
const ledgesGlsl = /* glsl */ `
/** How far they stand out at the most, in metres. */
const float OUT = 0.85;
struct Ledge {
	/** How far it stands out there, 0 to 1. */
	float out_;
	/** The block's own chance, and how near one is to its edge, 0 in the joint. */
	float own;
	float whole;
};
/** What stands at at on the face, so far along it and so high. */
Ledge ledgeAt(vec2 at) {
	// Blocks of every size, none in a row with another, the face of each leaning its own way.
	vec2 q = at / vec2(2.9, 2.1) + 0.8 * (vec2(noise2(at / 2.6), noise2(at / 2.6 + 17.0)) - 0.5) + 0.7 * (vec2(noise2(at / 7.0 + 31.0), noise2(at / 7.0 + 47.0)) - 0.5);
	q.x += 0.4 * q.y;
	vec2 from = floor(q);
	vec2 best = vec2(9.0);
	vec2 off = vec2(0.0);
	vec2 key = vec2(0.0);
	for (int a = -1; a <= 1; a++)
		for (int b = -1; b <= 1; b++) {
			vec2 cell = from + vec2(float(a), float(b));
			vec2 d = q - cell - 0.5 - 0.85 * (vec2(hash(vec3(cell, 3.0)), hash(vec3(cell, 5.0))) - 0.5);
			float away = length(d) + 0.3 * hash(vec3(cell, 7.0));
			if (away < best.x) {
				best = vec2(away, best.x);
				off = d;
				key = cell;
			} else best.y = min(best.y, away);
		}
	float own = hash(vec3(key, 11.0));
	vec2 lean = vec2(hash(vec3(key, 13.0)), hash(vec3(key, 17.0))) - 0.5;
	float rough = fbm2(at / 0.7 + own * 9.0);
	// (Not every block is parted from the next all round, or they would look laid.)
	float parted = smoothstep(0.3, 0.6, noise2(at / vec2(3.7, 2.3) + 23.0));
	float whole = mix(1.0, smoothstep(0.0, 0.1, best.y - best.x + 0.24 * (rough - 0.5)), parted);
	return Ledge(clamp((0.2 + 0.5 * own + 1.1 * dot(off, lean)) * (0.76 + 0.24 * whole) + 0.24 * rough, 0.0, 1.0), own, whole);
}
/**
 * The rock one sees looking at a face from afar as it stands out, rock its own colour: darker in its joints, green
 * on its ledges. fine: metres a picture element covers.
 */
vec3 ledges(vec3 rock, vec3 at, vec3 n, vec3 view, float mu, float much, float patchy, float fine, inout vec3 own) {
	// Along the face by whichever way it runs the more: where that changes, one block ends and another begins.
	bool by = abs(n.x) > abs(n.z);
	vec3 along = by ? vec3(0.0, 0.0, 1.0) : vec3(1.0, 0.0, 0.0);
	vec2 place = vec2(by ? at.z : at.x, at.y);
	vec2 back = vec2(by ? view.z : view.x, view.y) * OUT / max(mu, 0.2);
	float before = 1.0;
	vec2 seen = place;
	for (int i = 0; i < 9; i++) {
		float up = 1.0 - float(i) / 8.0;
		seen = place + back * up;
		float here = up - ledgeAt(seen).out_;
		if (here <= 0.0) {
			seen += back * 0.125 * here / (here - before);
			break;
		}
		before = here;
	}
	Ledge there = ledgeAt(seen);
	float step_ = max(0.1, 2.0 * fine);
	vec2 slopes = vec2(ledgeAt(seen + vec2(step_, 0.0)).out_, ledgeAt(seen + vec2(0.0, step_)).out_) - there.out_;
	slopes = clamp(slopes * OUT / step_, -1.0, 1.0) * (0.25 + 0.75 * there.whole);
	own = normalize(n - much * (along * slopes.x + vec3(0.0, slopes.y, 0.0)));
	float chips = noise2(seen / 0.06) * (1.0 - smoothstep(0.02, 0.06, fine));
	vec3 broken = rock * (0.8 + 0.36 * there.own + 0.2 * (chips - 0.5)) * mix(0.66, 1.0, there.whole) * (0.72 + 0.5 * there.out_);
	// Grass and moss have a hold on what looks up, and in some of the joints.
	float held = smoothstep(0.3, 0.75, own.y + 0.9 * (patchy - 0.5) + 1.3 * (fbm2(seen / 1.3 + 5.0) - 0.5) + 0.2 * (1.0 - there.whole));
	vec3 green = mix(vec3(0.13, 0.17, 0.06), grassColour(0.4) * 0.8, 0.3 + 0.6 * fbm2(seen / 0.33)) * (0.7 + 0.5 * fbm2(seen / 0.08 + 3.0)) * mix(0.5, 1.0, there.whole);
	return mix(rock, mix(broken, green, 0.9 * held), much);
}
`;

/** What the ground is from near by: the woods' floor, a brook's shingle, bare rock. Tilts it as it goes. */
/** What the turf looks like, its mat of blades seen near by: for the ground, and for the path's edges that go over into it. */
const turfGlsl = /* glsl */ `
/** How far the silver grass is in plume or dead, and how high it stands of its summer's height. */
uniform vec2 uSilver;
/** The ground where that stands, by its share. */
vec3 silvered(vec3 colour, vec2 p, float share) {
	return mix(colour, mix(vec3(0.31, 0.33, 0.17), vec3(0.62, 0.55, 0.43), uSilver.x) * (0.72 + 0.4 * noise2(p / 3.1)), share * smoothstep(0.2, 0.7, uSilver.y));
}
vec3 matted(Turf turf, vec2 p, float covers) {
	return mix(turf.colour, grassFloor(turf.colour, p, covers), matSeen(covers));
}
`;
const shingleGlsl = /* glsl */ `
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
/** How far they lie there, so many metres from the water. */
float shingleBy(float bank, float rough) {
	return 1.0 - smoothstep(0.7, 1.9, bank + 1.4 * (rough - 0.5));
}
`;
const nearGround = /* glsl */ `
${rockGlsl("granite")}
${mossGlsl}
${litterGlsl}
${cobblesGlsl}
/** The floor of the woods: leaves, moss in cushions, and where the undergrowth is too far off to be drawn its look. */
vec3 floorAt(vec2 p, vec3 n, Litter lying, float covers, float rough, float away, out vec2 tilt) {
	float moss = smoothstep(0.56, 0.72, 0.7 * fbm2(p / 2.4 + 4.0) + 0.3 * fbm2(p * 2.6) + 0.35 * (1.0 - n.y) + 0.06 * (1.0 - smoothstep(1.0, 3.4, vInfo.x)) + 0.12 * (1.0 - smoothstep(1.0, 7.0, vInfo.z)));
	// None is left where one treads; leaves have fallen on it.
	moss *= smoothstep(1.3, 2.4, vInfo.x + 0.9 * (rough - 0.5));
	moss *= 1.0 - 0.75 * smoothstep(0.55, 0.62, noise2(p * 7.0)) * smoothstep(0.35, 0.6, fbm2(p * 0.9 + 21.0));
	// (In winter moss is dull, and more of last year's leaves lie on it.)
	vec3 colour = mix(lying.colour, mossColour(p, covers) * mix(vec3(1.0), vec3(1.05, 0.86, 0.78), uBare), moss * (0.92 - 0.42 * uBare));
	float brush = smoothstep(0.38, 0.6, 0.6 * fbm2(p / 5.5) + 0.4 * noise2(p * 1.7)) * smoothstep(9.0, 26.0, away) * smoothstep(2.0, 5.0, vInfo.x);
	colour = mix(colour, mix(mix(vec3(0.13, 0.19, 0.075), vec3(0.24, 0.31, 0.13), noise2(p * 2.9)), mix(vec3(0.2, 0.155, 0.1), vec3(0.34, 0.27, 0.18), noise2(p * 2.9)), 0.85 * uBare) * (0.75 + 0.4 * noise2(p * 7.0)), brush * 0.85);
	float here = noise2(p * 7.0);
	vec2 cushion = vec2(here - noise2(p * 7.0 + vec2(0.35, 0.0)), here - noise2(p * 7.0 + vec2(0.0, 0.35))) * 1.3 * (1.0 - smoothstep(0.02, 0.09, covers));
	tilt = mix(lying.tilt, cushion, moss);
	return colour;
}
${shingleGlsl}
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
/** How many of the white, violet and yellow flowers are out. */
uniform vec3 uFlowering;
${placed}
${meadowGround(VERGE)}
${turfGlsl}
${noiseMapGlsl}
/** The turf's patches, which its blades have too (../../../parts/grass/shaders.ts). */
float patchesAt(vec2 p) {
	return fbm2(p / 35.0);
}
${mapped(`${farGround}
${standingGlsl}
${bounceGlsl}
${ledgesGlsl}
${near ? nearGround : ""}
${groundMain(near, last)}`)}`;

const groundMain = (near: boolean, last: boolean) => /* glsl */ `
/**
 * Whether a tree stands at p, above 0, where the ground has so much of woods: far off the grid is too coarse to tell,
 * and the edge of a wood would show its corners. It runs in bays there, the longer the further.
 */
float wooding(vec2 p, float grove, float distance) {
	float bays = fbm2(p / 34.0 + 3.0) - 0.5;
	float broad = fbm2(p / 150.0 + 11.0) - 0.5;
	float wide = smoothstep(400.0, 1100.0, distance);
	return grove - 0.46 + mix(0.35, 1.0, smoothstep(120.0, 260.0, distance)) * mix(1.1 * bays, 0.5 * bays + 1.1 * broad, wide);
}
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
	// Laid on from above, turf and leaves would run out into streaks down a steep side: there they are laid on aslant,
	// from the side that it looks to the most, and are drawn out by less than half at any slope.
	vec2 aside = abs(n.x) > abs(n.z) + 0.3 * (rough - 0.5) ? vec2(sign(n.x), 0.0) : vec2(0.0, sign(n.z));
	vec2 hung = slope > 0.06 + 0.05 * (rough - 0.5) ? aside : vec2(0.0);
	vec2 lies = p - hung * h;
	vec2 seen = view.xz - hung * view.y;
	// (Nearer by the grass itself stands there; too far off no tuft is told from the next; none on the path or in the water.)
	float grown = smoothstep(7.0, 24.0, distance) * (1.0 - smoothstep(90.0, 260.0, distance)) * smoothstep(1.6, 3.4, vInfo.x) * smoothstep(0.2, 1.2, vInfo.z);
	vec3 stands = vec3(lies, 0.5);
	// (In the woods it is ferns and low bushes.)
	float tall = mix(clamp(fieldCard(0.0) * 0.8, 0.12, 0.45), 0.36, clamp(vInfo.y, 0.0, 1.0));
	if (grown > 0.0) stands = standing(lies, seen, mu, grown * tall);
	// Woods clothe the big mountains from the foot up, highest in the valleys, not on the steepest rock.
	float clad = vRange.x * (1.0 - smoothstep(420.0, 1050.0, h + 3.0 * relief)) * (1.0 - smoothstep(0.32, 0.42, slope));
	float grove = max(vInfo.y, 0.85 * clad);
	float wooded = smoothstep(0.3, 0.62, grove + 0.3 * (rough - 0.5));
	// Where no trees are drawn any more the ground shows the crowns of the woods, each of them there or not.
	float above = smoothstep(${SEEN.from - 14}.0, ${SEEN.to}.0, distance);
	Canopy crown = Canopy(vec2(0.0), 0.5, vec3(0.0), 0.5, 0.5, 0.0);
	float shaded = 0.0;
	if (above > 0.0 && grove > 0.0) {
		// (On a steep side one sees the crowns over one another: there they stand on the upright plane.)
		bool upright = slope > 0.27 + 0.14 * (rough - 0.5);
		vec2 across = 1.0 - abs(aside);
		crown = canopyAt(upright ? vec2(dot(across, p), h) : p, upright ? vec2(dot(across, view.xz), view.y) : view.xz, mu, 0.0011 * distance, uBare * (1.0 - vRange.w));
		if (upright) {
			crown.middle = across * crown.middle.x;
			crown.n = vec3(across * crown.n.x + aside * crown.n.z, crown.n.y + 0.45).xzy;
		} else crown.n = crown.n.xzy + 0.7 * (n - vec3(0.0, 1.0, 0.0));
		float far = wooding(p + crown.middle, grove, distance);
		// (A wood throws its shade on the meadow before it, and its last crowns do not reach the next.)
		shaded = above * smoothstep(0.0, 0.05, wooding(p + uSunDir.xz * 7.0 / max(uSunDir.y, 0.35), grove, distance));
		far = mix(smoothstep(-0.14, 0.14, far), step(0.0, far) * smoothstep(0.02, 0.2, crown.high + 0.7 * max(far, 0.0)), crown.told);
		wooded = mix(wooded, far, above);
	}
	// Rock comes through in patches as the ground steepens. (On the big mountains only the steepest is bare.)
	// (In the woods moss and roots hold on longer.)
	float held = (0.13 + 0.07 * wooded) * (1.0 - vRange.x);
	// (Its edge is the grass that hangs over it.)
	float steep = smoothstep(0.28, 0.42, slope - 0.09 * vRange.x - held + 0.2 * (fbm2(p * mix(0.7, 0.11, smoothstep(40.0, 200.0, distance)) + h * 0.12) - 0.5));
	steep = mix(steep, smoothstep(0.3, 0.55, steep + 0.5 * (0.5 - stands.z)), grown);
	// (Only what shows is worked out: the turf not under the woods' floor, neither where all is rock.)
	Turf turfHere = Turf(vec3(0.0), 0.0, 0.0);
	vec3 colour = vec3(0.0);
	if (wooded < 1.0 && steep < 1.0) {
		turfHere = meadowGround(stands.xy, patchy, noise2(stands.xy / 1.3), pixel, vInfo.y, mu, vInfo.x, distance);
		colour = matted(turfHere, stands.xy, covers);
		// Flowers and silver grass as they look where they are too far off, or too many, to be told apart.
		float apart = smoothstep(12.0, 30.0, distance);
		float strewn = mix(0.75 + 0.5 * (noise2(lies / 0.9) + noise2(lies / 2.7) - 1.0), 0.75, smoothstep(0.4, 1.6, pixel));
		strewn *= mix(0.3 + 1.2 * smoothstep(0.35, 0.8, noise2(lies / 0.13)), 0.8, smoothstep(0.05, 0.17, pixel));
		colour = silvered(colour, p, vGrown.w * mix(0.45, 0.82, apart));
		colour = mix(colour, vec3(0.72, 0.75, 0.62), clamp(vGrown.x * strewn * uFlowering.x * apart * 0.3, 0.0, 1.0));
		colour = mix(colour, vec3(0.47, 0.4, 0.62), clamp(vGrown.y * strewn * uFlowering.y * apart * 0.28, 0.0, 1.0));
		colour = mix(colour, vec3(0.62, 0.59, 0.23), clamp(vGrown.z * strewn * uFlowering.z * apart * 0.36, 0.0, 1.0));
	}
${
	near
		? `	// The trees' leaves lie on the grass under them too: gold and red in autumn, brown until spring.
	float fallen = max(uAutumn * (1.0 - uBare), 0.85 * uBare) * smoothstep(0.02, 0.4, vInfo.y) * (1.0 - vRange.w) * (1.0 - vRange.x) * (1.0 - steep);
	Litter lying = Litter(vec3(0.0), vec2(0.0));
	if (fallen > 0.02 || (wooded > 0.0 && steep < 1.0 && distance < ${SEEN.to}.0)) lying = forestFloor(lies, covers);`
		: ""
}
	if (wooded > 0.0 && steep < 1.0) {
		vec3 floor_ = litterColour() * (0.62 + 0.42 * noise2(lies * 0.8));
		${near ? "if (above < 1.0) floor_ = floorAt(lies, n, lying, covers, rough, distance, tilt);" : ""}
		if (above > 0.0) {
			// Taller trees here, lower ones there: the roof of the woods is not even either.
			float swell = fbm2((p + uSunDir.xz * 9.0) / 46.0) - fbm2(p / 46.0);
			float deep = mix(0.62, mix(mix(0.16, 0.52, uBare * (1.0 - vRange.w)), 1.06, smoothstep(0.05, 1.0, crown.open)), crown.told);
			floor_ = mix(floor_, crownColour(crown, p, vRange.w) * deep * (0.74 + 0.36 * fbm2(p / 60.0) + 1.1 * swell * uSunStrength), above);
			n = normalize(mix(n, crown.n, above * wooded * crown.told * (1.0 - steep)));
		}
		colour = mix(colour, floor_, wooded);
		tilt *= wooded;
	}
${
	near
		? `	if (fallen > 0.02) {
		float drifts = smoothstep(0.72, 0.4, fbm2(lies / 1.9 + 17.0) + 0.25 * (1.0 - fallen));
		colour = mix(colour, lying.colour * mix(vec3(1.0), vec3(1.32, 1.2, 0.92), 1.0 - uBare), 0.9 * drifts * min(1.0, 1.6 * fallen));
		tilt = mix(tilt, lying.tilt, drifts * fallen);
	}
	float bareness = smoothstep(0.35, 0.65, vInfo.w + 0.5 * (rough - 0.5));
	if (bareness > 0.0 && steep < 1.0) {
		vec2 own;
		colour = mix(colour, bareAt(lies, covers, h, patchy, own), bareness);
		tilt = mix(tilt, own, bareness);
	}
	if (vInfo.z < 2.7 && steep < 1.0) {
		float there = shingleBy(vInfo.z, rough);
		vec2 own;
		colour = mix(colour, shingleAt(lies, covers, vInfo.z, own), there);
		tilt = mix(tilt, own, there);
	}`
		: `	colour = mix(colour, vec3(0.57, 0.53, 0.45) * (0.9 + 0.14 * patchy), smoothstep(0.35, 0.65, vInfo.w));`
}
	// Between the tufts it is dark, and each has its sunny side.
	if (grown > 0.0) colour *= mix(1.0, 0.64 + 0.62 * smoothstep(0.1, 0.75, stands.z) + 0.8 * uSunStrength * (tufts(stands.xy) - tufts(stands.xy + 0.16 * uSunDir.xz)) + 0.7 * (noise2(stands.xy / 0.085 + 9.0 * stands.z) - 0.5) * (1.0 - smoothstep(24.0, 70.0, distance)), grown * smoothstep(0.0, 0.4, tall) * (1.0 - smoothstep(0.35, 0.65, vInfo.w)));
	if (steep > 0.0) {
		vec3 rock = vec3(0.0);
		vec3 own = n;
		// (On an upright face p hardly changes from one picture element to the next: go by the distance.)
		float grain = max(pixel, 0.0011 * distance);
		// (Seen nearly along it a face is still told by how it goes away across the view.)
		float fine = 0.0008 * distance / max(mu, 0.35);
		float afar = ${near ? "smoothstep(70.0, 140.0, distance)" : "1.0"};
		if (afar > 0.0) rock = rockFace(p, h, n, slope, grain);
${
	near
		? `		if (afar < 1.0) {
			Rock at = rockAt(vec3(p.x, h, p.y) * 2.2, n, h, 3.0, 1.0, fine * 2.2);
			rock = mix(at.colour, rock, afar);
			own = normalize(mix(at.normal, n, afar));
		}`
		: ""
}
		// Its blocks and ledges, as far off as they can be told apart. (The big mountains have their own.)
		float broken = (1.0 - smoothstep(0.5, 2.2, grain)) * (1.0 - vRange.x);
		if (broken > 0.0) rock = ledges(rock, vec3(p.x, h, p.y), own, view, mu, broken, patchy, fine, own);
		colour = mix(colour, rock, steep);
		n = normalize(mix(n, own, steep));
	}
	// Snow above the season's snow line, or lying everywhere after snowfall; less on steep rock.
	float snowy = snowAt(patchy, h) * smoothstep(0.35, 0.75, n.y + 0.1);
	vec3 tilts = vec3(tilt.x, -dot(tilt, hung), tilt.y);
	n = normalize(n + tilts * (1.0 - steep) * (1.0 - 0.8 * snowy));
	n = normalize(mix(n, vec3(0.0, 1.0, 0.0), levelled(vInfo.x) * 0.92 * (1.0 - steep)));
	colour = mix(colour, snowColour, snowy);
	colour *= 1.0 - 0.26 * uWet * (1.0 - snowy);
	colour *= litWith(n, max(shadowAt(vWorld, n), 0.75 * shaded * (1.0 - wooded))) + bounced(n) * steep;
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
 * What the path's edges go over into, the same as the ground there, and what lies on it: leaves in the woods, grass
 * in the open, shingle by the sea and by water. The land's own four numbers along it: woods, sand or,
 * below 0, silver grass, how wet, and how
 * much nearer than 3 m water is, on its right and, below 0, on its left.
 */
export const pathBeside = (paved: boolean) => /* glsl */ `
uniform vec2 uBase;
${meadowGround(VERGE)}
${turfGlsl}
float patchesAt(vec2 p) {
	return fbm2(p / 35.0);
}
${noiseMapGlsl}
// (From here on, the path's own surface too.)
#define noise2 mappedNoise
#define fbm2 mappedFbm
${mossGlsl}
${litterGlsl}
${cobblesGlsl}
${shingleGlsl}
vec3 pathside(vec2 p, float pixel) {
	vec3 toEye = cameraPosition - vWorld;
	float distance = length(toEye);
	float mu = max(toEye.y / distance, 0.02);
	float covers = 0.0008 * distance / mu;
	vec2 q = vWorld.xz + uBase;
	vec3 colour = matted(meadowGround(q, patchesAt(q), noise2(q / 1.3), pixel, 0.0, mu, abs(p.y)${paved ? ` - ${(ROAD_HALF - PATH_HALF).toFixed(2)}` : ""}, distance), q, covers);
	colour = silvered(colour, q, 0.45 * max(-vOwn.y, 0.0));
	float bank = 3.0 - vOwn.w * sign(p.y);
	if (bank < 2.7) {
		vec2 tilt;
		colour = mix(colour, shingleAt(q, covers, bank, tilt), shingleBy(bank, fbm2(q / 2.2)));
	}
	if (vOwn.x > 0.0) colour = mix(colour, forestFloor(p, pixel).colour, vOwn.x);
	return mix(colour, vec3(0.47, 0.425, 0.35) * (0.75 + 0.4 * noise2(p * 9.0)), max(vOwn.y, 0.0) * smoothstep(0.3, 0.6, fbm2(p * 1.6 + 7.0)));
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
	colour = mix(colour, vec3(0.6, 0.56, 0.48) * (0.72 + 0.42 * fbm2(p * 3.0)), 0.55 * max(vOwn.y, 0.0));
	colour *= 1.0 - 0.3 * vOwn.z;
`
}	float drift = smoothstep(0.46, 0.7, fbm2(p * 0.7 + 3.0) + 0.3 * abs(p.y) - 0.12) * vOwn.x;
	return drift > 0.0 ? mix(colour, forestFloor(p + 40.0, pixel).colour, drift * 0.95) : colour;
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
