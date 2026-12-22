import { common, groundNoise } from "../climate/glsl";
import { shadowGlsl, type ShadowMap } from "../sun-shadows";
import { GRASS_FINE, TILE } from "./strokes";
import { FAR_TALL, grassColours, m, meadow, REACH_MAX } from "./glsl";

/** Cells to a side of the map of the ground under each ring of grass. */
export const MAP_CELLS = 96;
export const NEAR_FIELD = 44;
export const NEAR_SPACING = 0.72;
export const NEAR_SHIFT = 12;
export const NEAR_MAP_CELL = 0.65;

/** Wide enough for all that is in view within REACH_MAX, whichever way one looks. */
export const FAR_FIELD = 72;
export const FAR_SPACING = 1.95;
export const FAR_SHIFT = 20;
export const FAR_MAP_CELL = 1.15;

/** How often a card shows its picture side by side: a wide far one twice, or its blades would be broader. */
const times = /* glsl */ `
#ifdef FAR_RING
const float TIMES = 2.0;
#else
const float TIMES = 1.0;
#endif
`;

/** What `grassVertex` is given and hands on, how it reads the ground, and what its flowers look like now. */
const clump = /* glsl */ `
uniform vec2 uBase;
uniform vec2 uEye;
uniform vec2 uForward;
uniform float uRain;
#ifdef PLACED
attribute vec4 aPlace;
attribute float aWhere;
#else
uniform float uField;
uniform float uSpacing;
uniform float uRingShift;
uniform float uMapCell;
uniform vec2 uCenterFold;
uniform vec2 uMapOrigin;
uniform sampler2D uMap;
attribute vec2 aOffset;
attribute float aSeed;
#endif
${times}
/** (u 0..1, v 0..1, cardAngle rad, outwardTilt) */
attribute vec4 aCard;
varying vec3 vWorld;
varying vec2 vUv;
varying vec3 vGroundN;
varying vec3 vCardN;
varying float vTile;
varying float vFade;
/** The ground the clump stands on, turning to the meadow's far picture as it ends; and how much of it all its height takes. */
varying vec4 vGround;
/**
 * The clump's own brightness; the shade at its foot; what brings its picture's plumes or flowers
 * to 1 (0: it has none); and one over the share of its height that goes over into the ground.
 */
varying vec4 vShade;
/** The colour of its plumes or flowers, and how far they are out. */
varying vec4 vTint;
/** The colour of its flowers' eyes, and of its leaves; where the last is 0, they are as the grass is. */
varying vec4 vEye;
varying vec4 vLeaf;
/** The leaves and the flowers of each kind of bed (./flowers.ts); how far these are out. */
uniform vec4 uBedLeaf[4];
uniform vec4 uBedPetal[4];
uniform vec4 uBedOther[4];
uniform vec4 uBedEye[4];

/**
 * Each clump turns to stubble, and back, at its own time: below 0 it is the field's grass, above 0
 * stubble, and at 0 it has sunk to change.
 */
float stubbleTurn(float seed) {
	return clamp((uStubble - 0.08 - 0.84 * fract(seed * 37.7)) / 0.08, -1.0, 1.0);
}
#ifndef PLACED
vec4 mapCell(vec2 c) {
	return texture2D(uMap, (clamp(c, 0.0, ${MAP_CELLS - 1}.0) + 0.5) / ${MAP_CELLS}.0);
}
vec4 mapAt(vec2 p) {
	vec2 c = (p - uMapOrigin) / uMapCell - 0.5;
	vec2 i = floor(c);
	vec2 f = c - i;
	vec4 a = mapCell(i);
	vec4 b = mapCell(i + vec2(1.0, 0.0));
	vec4 d = mapCell(i + vec2(0.0, 1.0));
	vec4 e = mapCell(i + vec2(1.0, 1.0));
	return mix(mix(a, b, f.x), mix(d, e, f.x), f.y);
}
#endif
void cull() {
	gl_Position = vec4(0.0, 0.0, 2.0, 1.0);
	vWorld = vec3(0.0);
	vUv = vec2(0.0);
	vGroundN = vec3(0.0, 1.0, 0.0);
	vCardN = vec3(0.0, 1.0, 0.0);
	vTile = 0.0;
	vFade = 0.0;
	vGround = vec4(0.0);
	vShade = vec4(0.0);
	vTint = vec4(0.0);
	vEye = vec4(0.0);
	vLeaf = vec4(0.0);
}
/** What the picture's plumes or flowers look like now: their colour, and how far they are out. */
vec4 accentOf(float tile, float seed) {
	// No two clumps of silver grass are of quite the same silver: some still reddish, some bleached.
	if (tile < 3.5) return vec4(uPlume.rgb * mix(vec3(0.97, 0.92, 0.87), vec3(1.04, 1.04, 1.03), fract(seed * 3.7)), uPlume.a);
	if (tile < 4.5) {
		// Dandelions, some gone to seed.
		float own = fract(seed * 2.3);
		float clock = smoothstep(0.7, 0.84, uSeason + (own - 0.5) * 0.25 + 0.3 * step(0.8, own));
		return vec4(mix(vec3(0.83, 0.72, 0.28), vec3(0.8, 0.8, 0.76), clock), uBloom.x);
	}
	if (tile < 5.5) return vec4(mix(vec3(0.46, 0.53, 0.32), vec3(0.62, 0.54, 0.37), smoothstep(1.9, 2.65, uSeason)), uBloom.y);
	// Fleabane comes out, and goes over, clump by clump.
	return vec4(0.78, 0.76, 0.72, smoothstep(0.0, 0.15, uBloom.z * 1.15 - fract(seed * 5.3)));
}
`;

/**
 * Card-cluster vertex shader shared by:
 * - near ring (3 crossed 2-segment tilted planes, 0..31 m shifted forward)
 * - mid-far ring (`FAR_RING`: 2 crossed wide planes, from 15 m as far as each clump's height is worth
 *   drawing, at most REACH_MAX, shifted forward)
 * - those put one by one (`PLACED`: out to REACH_MAX, along a path's cracks, kerb and verges)
 * No clump stands where snow lies. `verge`: see `meadow` in ./glsl.ts.
 */
export const grassVertex = (verge: number) => /* glsl */ `
${common}
${groundNoise}
${grassColours}
${meadow(verge)}
${clump}
void main() {
	float seed;
	vec2 at;
	float ground;
	float wooded = 0.0;
	vec3 groundN = vec3(0.0, 1.0, 0.0);
	float open = 1.0;
	float fade = 1.0;
	float road = 0.0;
	vec2 fwd = normalize(uForward + vec2(1e-5, 0.0));
	vec2 rightVec = vec2(-fwd.y, fwd.x);
#ifdef PLACED
	vec3 stand = (modelMatrix * vec4(aPlace.xyz, 1.0)).xyz;
	at = stand.xz;
	ground = stand.y;
	seed = aPlace.w;
	open = aWhere;
	vec2 rel = at - uEye;
	float ahead = dot(rel, fwd);
	float sideD = abs(dot(rel, rightVec));
	float far = length(rel);
	if (ahead < -4.0 || (ahead > 5.0 && sideD > ahead * 1.25 + 8.0) || far > ${REACH_MAX}.0) {
		cull();
		return;
	}
	fade = 1.0 - smoothstep(${(REACH_MAX * 0.7).toFixed(1)}, ${REACH_MAX}.0, far);
#else
	vec2 center = uEye + fwd * uRingShift;
	at = center + mod(aOffset - uCenterFold + uField * 0.5, uField) - uField * 0.5;
	vec2 jitter = vec2(fract(aSeed * 13.7), fract(aSeed * 7.31)) - 0.5;
	at += jitter * (uSpacing * 0.88);
	seed = aSeed;
	vec2 rel = at - uEye;
	float ahead = dot(rel, fwd);
	float sideD = abs(dot(rel, rightVec));
	float far = length(rel);
	if (ahead < -4.5 || (ahead > 5.0 && sideD > ahead * 1.22 + 7.5)) {
		cull();
		return;
	}
#ifdef FAR_RING
	fade = smoothstep(15.0, 24.0, far);
#else
	fade = 1.0 - smoothstep(21.0, 31.0, far);
#endif
	if (fade < 0.02) {
		cull();
		return;
	}
	vec4 m = mapAt(at);
	if (m.w < 0.35) {
		cull();
		return;
	}
	ground = m.x;
	wooded = m.z;
	road = m.y;
	fade *= smoothstep(0.35, 0.8, m.w);
	float hx = mapAt(at + vec2(uMapCell, 0.0)).x;
	float hz = mapAt(at + vec2(0.0, uMapCell)).x;
	groundN = normalize(vec3(ground - hx, uMapCell, ground - hz));
#endif
	vec2 place = at + uBase;
	float patchy = fbm2(place / 35.0);
	// Grass sinks away as the ground whitens; none stands where snow lies.
	float snowy = snowAt(patchy, ground);
	fade *= 1.0 - smoothstep(0.1, 0.6, snowy);
	if (fade < 0.02) {
		cull();
		return;
	}

	float r = fract(seed * 53.1);
	float tile = mod(floor(seed * 23.0), 3.0);
	float vary = 0.72 + 0.56 * fract(seed * 31.1);
	float width = 0.0;
	float tall = 0.0;
	float turn = stubbleTurn(seed);
	float changing = smoothstep(0.0, 1.0, abs(turn));
	// The verge's ground (see vergeTurf), its mat of leaves and straws seen near by.
	vec3 verge = vergeTurf();
	vec3 under = verge * AMONG;
	float toFar = 0.0;

	// In a bed of flowers clump by clump turns into one, and back: sinks, and comes up as the other.
	vec2 bed = vec2(0.0);
#ifdef PLACED
	if (open > 0.5) bed = bedAt(place, ${m(verge - 0.2)});
#else
	if (wooded < 0.6) bed = bedAt(place, road);
#endif
	int kind = int(bed.x);
	float up = clamp((uBedPlant[kind].y - 0.08 - 0.84 * fract(seed * 67.3)) / 0.08, -1.0, 1.0);
	bool flower = uBedPlant[kind].y > 0.0 && fract(seed * 83.9) < uBedOther[kind].a * bed.y;
	if (flower) changing *= smoothstep(0.0, 1.0, abs(up));
	flower = flower && up > 0.0;

#ifdef PLACED
	if (open < 0.5) {
		// Paving cracks and kerb joints: compact low broadleaf/verge weeds.
		if (r < 0.24 * uBloom.x) tile = 4.0;
		else if (r < 0.68) tile = 6.0;
		else tile = 2.0;
		width = (0.30 + 0.16 * fract(seed * 19.3));
		tall = (0.14 + 0.20 * (0.45 + 0.55 * uGrassHeight / 0.55)) * vary;
	} else {
		// Lush roadside verges & gravel lip: dense grass, broadleaf, seasonal accents.
		if (r < 0.20 * uBloom.x) tile = 4.0;
		else if (r < 0.38 * uBloom.y) tile = 5.0;
		else if (r < 0.62) tile = 6.0;
		else if (r < 0.84) tile = 2.0;
		else tile = 0.0;
		if (turn > 0.0) tile = 7.0;
		width = (0.46 + 0.22 * fract(seed * 19.3));
		tall = (0.24 + 0.34 * max(0.32, uGrassHeight / 0.55)) * vary * changing;
	}
#endif
	if (flower) {
		vec4 plant = uBedPlant[kind];
		tile = plant.x;
		width = plant.w * (0.84 + 0.32 * fract(seed * 19.3));
		tall = plant.z * (0.8 + 0.36 * fract(seed * 31.1)) * smoothstep(0.0, 1.0, up);
	}
#ifndef PLACED
	else
	// Silver grass thins out towards the edge of its colonies; in spring dandelions flower among it.
	if (r < 0.72 * smoothstep(0.54, 0.62, colonies(place)) && r > 0.08 * uBloom.x && wooded < 0.4) {
		tile = 3.0;
		width = 0.92 * vary;
		tall = uReedCard * vary * (bed.y > 0.0 ? changing : 1.0);
	} else if (turn > 0.0) {
		tile = 7.0;
		width = 0.72 * vary;
		tall = (0.16 + 0.12 * fract(seed * 11.3)) * vary * changing;
	} else {
		if (r < 0.18 * uBloom.x) tile = 4.0;
		else if (r < 0.28 * uBloom.y) tile = 5.0;
#ifndef FAR_RING
		// Broad leaves among the blades: from afar all is blades.
		else if (r > 0.95) tile = 6.0;
#endif
		width = (0.76 + 0.32 * fract(seed * 19.3)) * vary;
		// Young grass is slender.
		width *= mix(0.75, 1.0, smoothstep(0.25, 0.5, fieldCard(0.0)));
		tall = fieldCard(wooded) * vary * changing;
	}
	// The lower the grass, the sooner the ground takes over from it.
	float reach = flower ? bedReach(kind) : reachOf(tall);
	fade *= 1.0 - smoothstep(0.8 * reach, reach, far);
	if (fade < 0.02) {
		cull();
		return;
	}
	// Its foot goes over into the ground it stands on; and towards there all of it into the look of
	// the meadow from afar, in which the ground goes on.
	vec3 seen = normalize(cameraPosition - vec3(at.x, ground, at.y));
	float mu = max(dot(seen, groundN), 0.0);
	Meadow meadowLook = meadowFar(place, patchy, wooded, mu);
	meadowLook.colour = mix(meadowLook.colour, uBedFar[kind].rgb, uBedFar[kind].a * bed.y);
	under = mix(turf(patchy), earthColour, wornAt(place)) * mix(1.0, meadowLook.deep, UNDER_SHADE);
	under = mix(under, litterColour() * 0.95, smoothstep(0.25, 0.6, wooded + (patchy - 0.5) * 0.3));
	under = mix(under, verge, 1.0 - smoothstep(${m(verge)}, ${m(verge + 3)}, road));
	under *= mix(1.0, AMONG, matSeen(0.0008 * far / max(mu, 0.02)));
	toFar = smoothstep(0.5, 0.95, far / reach);
	under = mix(under, meadowLook.colour, toFar);
#ifdef FAR_RING
	width *= 2.25;
	tall *= ${FAR_TALL};
#endif
#endif
	vGround = vec4(mix(under * (1.0 - 0.22 * uWet), snowColour, snowy), 0.9 * toFar);
	// Low grass is light to its foot, as is dead grass, which lets the light through; the foot goes over
	// into the ground within some 10 cm above its roots.
	vShade = vec4(
		(0.86 + 0.28 * fract(seed * 17.9)) * (1.0 - 0.32 * wooded),
		mix(0.74, mix(0.5, 0.74, uGrassDry * uGrassDry), smoothstep(0.25, 0.6, tall)),
		0.0,
		1.0 / (0.07 + 0.1 / max(tall, 0.3))
	);
	// In the cracks of the paving there is no ground to go over into.
	if (open < 0.5) vShade.yw = vec2(mix(0.5, 0.8, uGrassDry), 1000.0);
#ifdef FAR_RING
	vShade.w = 2.2;
#endif
	// Smoothly sink cards into the terrain at LOD edges instead of popping.
	tall *= mix(0.16, 1.0, fade);
	width *= mix(0.75, 1.0, fade);

	float u = aCard.x;
	float v = aCard.y;
	float yaw = aCard.z + seed * 6.2831853;
	float tilt = aCard.w;
	vec2 dirX = vec2(cos(yaw), sin(yaw));
	vec2 dirZ = vec2(-dirX.y, dirX.x);

	// Travelling wind gust waves bending upper segments smoothly.
	float gust = sin(uClock * 1.3 - dot(place, vec2(0.19, 0.12))) * 0.5 + 0.5;
	float wind = (sin(uClock * 1.7 + place.x * 0.32 + place.y * 0.2) * 0.45 + gust * 0.55) * (0.6 + 0.4 * gust);
	vec2 sway = vec2(0.72, 0.32) * wind * (0.28 + 0.4 * uRain) * tall * v * v;

	// A clump's blades spread from its foot: in the paving's cracks from one root.
#ifdef PLACED
	float foot = open < 0.5 ? 0.45 : 0.5;
#else
	float foot = 0.88;
#endif
	float aside = (u - 0.5) * width * mix(foot, 1.0, v);
	vec2 offsetXZ = dirX * aside + dirZ * (tilt * tall * v) + sway;
	// The card's foot lies along the ground's slope, a little under it.
	float lie = -dot(groundN.xz, dirX) * aside / max(groundN.y, 0.6);
#ifdef PLACED
	// Paving is flat; the gravel may slope away under the card.
	float sink = open < 0.5 ? 0.008 : 0.03;
#else
	float sink = 0.018;
#endif
	float rise = v * tall + lie - sink;
	vec3 world = vec3(at.x + offsetXZ.x, ground + rise, at.y + offsetXZ.y);

	vWorld = world;
	// Half the clumps show their picture mirrored.
	vUv = vec2(mix(u, 1.0 - u, step(0.5, fract(seed * 91.7))) * TIMES, v);
	vGroundN = groundN;
#ifndef PLACED
	vGroundN = normalize(mix(groundN, vec3(0.0, 1.0, 0.0), levelled(road) * smoothstep(0.8, 0.95, groundN.y)));
#endif
	vCardN = normalize(vec3(dirZ.x, 0.45, dirZ.y));
	vTile = tile;
	vFade = fade;
	bool flowers = tile > 2.5 && tile < 6.5;
	vEye = tile > 5.5 ? vec4(0.74, 0.64, 0.34, 1.0) : vec4(0.0);
	vLeaf = vec4(0.0);
	bool spike = tile < 3.5 || (tile > 4.5 && tile < 5.5);
	if (flowers) vShade.z = 1.0 / (spike ? 0.57 : 0.91);
	vTint = flowers ? accentOf(tile, seed) : vec4(0.0);
	// Flowers go before their clump does, or they would hang over the plain ground.
	if (tile > 3.5) vTint.a *= 1.0 - smoothstep(0.0, 0.5, toFar);
	// (Not those of a bed: there the ground goes on in their colour.)
	if (flower) {
		vec4 petal = uBedPetal[kind];
		vShade.z = 1.0 / 0.91;
		vTint.rgb = mix(petal.rgb, uBedOther[kind].rgb, fract(seed * 41.9));
		// Clump after clump comes into flower, and goes over.
		float flowering = smoothstep(0.0, 0.15, petal.a * 1.15 - fract(seed * 5.3));
		vLeaf = uBedLeaf[kind];
		vEye = vec4(uBedEye[kind].rgb, 1.0);
		float heads = uBedEye[kind].a;
		vTint = vec4(mix(vTint.rgb, vLeaf.rgb * 1.12, heads * (1.0 - flowering)), max(flowering, heads));
	}
	gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
}
`;

export const grassFragment = (shadow: ShadowMap) => /* glsl */ `
${common}
${grassColours}
${times}
uniform highp sampler2DArray uGrassAtlas;
varying vec3 vWorld;
varying vec2 vUv;
varying vec3 vGroundN;
varying vec3 vCardN;
varying float vTile;
varying float vFade;
varying vec4 vGround;
varying vec4 vShade;
varying vec4 vTint;
varying vec4 vEye;
varying vec4 vLeaf;
${shadowGlsl(shadow, 6)}
void main() {
	float tile = floor(vTile + 0.5);
	// The picture holds each value times its cover (see ./atlas.ts).
	vec4 tex = texture(uGrassAtlas, vec3(vUv.x, clamp(vUv.y, 0.002, 0.998), tile));
	vec2 cx = dFdx(vUv) * ${TILE}.0;
	vec2 cy = dFdy(vUv) * ${TILE}.0;
	// Most of a card is the empty picture between the blades: done with here, as below it would be.
	if (tex.a < 0.04) discard;
	float own = 1.0 / tex.a;
	// The light among the blades: nearly as the thinning small copies have it, which is the depth of
	// a meadow further off. Fresh or dead is the blade's own, however far.
	float bright = tex.r * mix(1.0, own, 0.1);
	float kind = tex.g * own;
	// Far off a card's picture runs together into an even veil: let its sides go, not end square.
	float texels = min(dot(cx, cx), dot(cy, cy));
	float level = 0.5 * log2(max(texels, 1.0));
	float side = mix(0.03, 0.3, smoothstep(1.0, 4.0, level));
	// Near by, where the picture is enlarged, its soft edges are drawn in to a pixel's width.
	float crisp = inversesqrt(clamp(texels * ${(GRASS_FINE ** 2).toFixed(1)}, 0.11, 1.0));
	float cover = clamp((tex.a - 0.5) * crisp * mix(1.6, 1.0, smoothstep(1.5, 3.5, level)) + 0.5, 0.0, 1.0) * smoothstep(0.0, side, vUv.x) * smoothstep(0.0, side, TIMES - vUv.x);

	vec3 toEye = cameraPosition - vWorld;
	float distance = length(toEye);
	vec3 view = toEye / max(distance, 1e-3);

	// Distance-aware alpha boost keeps mid-far grass silhouettes lush through mipmaps.
	float alpha = clamp(cover * (1.0 + smoothstep(10.0, 60.0, distance) * 0.65) * vFade, 0.0, 1.0);
	// Seasonal plumes and flowers are packed into the picture's B, and hidden out of season. Their share
	// is of what is drawn here, not of the whole pixel: else a head's thin edges are taken for leaves,
	// and stay as a dotted outline when the head is out of season.
	float head = tex.b * vShade.z;
	alpha *= mix(1.0, vTint.a, smoothstep(0.25, 0.75, head * own));
	if (alpha < 0.08) discard;

	vec3 base = mix(grassColour(vUv.y), vLeaf.rgb * (0.86 + 0.24 * vUv.y), vLeaf.a);
	vec3 youngTint = vec3(0.46, 0.56, 0.31);
	base = mix(base, youngTint, smoothstep(0.42, 0.16, kind) * 0.42 * (1.0 - uGrassDry * 0.7));
	// Dead blades are bleached, or still reddish.
	vec3 dead = uDeadBlade.rgb * mix(vec3(1.12, 1.1, 1.06), vec3(1.0, 0.9, 0.79), smoothstep(0.78, 0.94, kind));
	base = mix(base, dead, smoothstep(0.56, 0.88, kind) * uDeadBlade.a);
	base *= (0.58 + 0.56 * bright) * vShade.x;
	// Far off, where a pixel holds a head and the blades round it, it takes their colour: distant plumes
	// are not to stand out.
	float accent = smoothstep(0.25, 0.75, head * mix(own, 1.0, smoothstep(0.0, 1.5, level)));
	if (accent > 0.0) {
		// What the picture marks there as "dry" is a flower's eye, or a stalk, which looks like a blade.
		vec3 tint = mix(vTint.rgb, mix(base, vEye.rgb, vEye.a), smoothstep(0.62, 0.85, kind));
		base = mix(base, tint * (0.5 + 0.54 * bright), 0.92 * accent);
	}

	// Blend card normal toward terrain normal, anchoring roots firmly to ground shading.
	vec3 cardN = normalize(vCardN);
	if (dot(cardN, view) < 0.0) cardN = -cardN;
	vec3 groundN = normalize(vGroundN);
	vec3 n = normalize(mix(groundN, cardN, 0.38 * smoothstep(0.0, 0.4, vUv.y)));

	float contactAo = mix(vShade.y, 1.0, smoothstep(0.0, 0.65, vUv.y));
	float occ = shadowAt(vWorld, groundN);
	float sOcc = occ * uShadowStrength;
	float sunVis = 1.0 - sOcc * 0.92;
	vec3 sunDir = normalize(uSunDir);
	float sun = uSunStrength * (0.58 + 0.42 * max(sunDir.y, 0.0)) * sunVis;
	float groundFace = max(dot(groundN, sunDir), 0.0);
	float groundEff = groundFace + 0.16 * smoothstep(0.0, 0.25, groundFace) * (1.0 - groundFace);
	float lit = mix(groundEff, clamp(dot(n, sunDir) * 0.55 + 0.45, 0.0, 1.0), 0.42 * smoothstep(0.0, 0.35, vUv.y));
	float through = pow(max(dot(-view, sunDir), 0.0), 3.5) * 0.58 * smoothstep(0.15, 0.85, vUv.y) * mix(1.0 - 0.65 * uGrassDry, 1.0, accent);
	vec3 h = normalize(sunDir + view);
	float sheen = pow(max(dot(n, h), 0.0), 26.0) * (0.04 + 0.22 * uWet) * smoothstep(0.2, 0.8, vUv.y);

	// In shade a plume still gathers the light of the open sky round it.
	vec3 inShade = mix(vec3(0.70, 0.75, 0.84), vec3(1.3, 1.22, 1.12), accent);
	vec3 ambient = mix(uGroundAmbient, uSkyAmbient, 0.5 + 0.5 * n.y) * contactAo * mix(vec3(1.0), inShade, sOcc);
	vec3 light = ambient + uSunColour * sun * (lit * contactAo + through * vec3(1.04, 1.1, 0.76));
	vec3 colour = base * light + uSunColour * sun * sheen;
	colour *= 1.0 - 0.24 * uWet;
	// The ground's own colour is lit as plain ground is, so that the two meet unseen.
	vec3 onGround = mix(uGroundAmbient, uSkyAmbient, 0.5 + 0.5 * groundN.y) * mix(vec3(1.0), vec3(0.70, 0.75, 0.84), sOcc)
		+ uSunColour * (groundEff * uSunStrength * sunVis);
	float foot = clamp(1.0 - vUv.y * vShade.w, 0.0, 1.0);
	colour = mix(colour, vGround.rgb * onGround, max(vGround.a, 0.9 * foot * foot));

	gl_FragColor = vec4(fogged(colour, distance, view), alpha);
}
`;
