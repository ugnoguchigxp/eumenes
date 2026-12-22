/**
 * What the grass's cards (./shaders.ts) and the ground under and beyond them (`meadowGround`) draw
 * alike: the season's colours, where silver grass stands, how far off a clump is still drawn, the snow
 * that hides it, and what the meadow looks like from too far to draw its clumps.
 */

/** A far card is this much taller than a near one of the same clump. */
export const FAR_TALL = 1.15;
/**
 * Metres off that a card is still drawn, for each metre it stands tall; and the least and the most.
 * Past there the ground alone shows the meadow, plainly: cards further off are too low in the
 * picture to look like grass, and read as dark strokes lying on it.
 */
const REACH_PER_METRE = 45;
const REACH_MIN = 10;
/** Beds of flowers lie in squares of this side, one in each, as far beyond the verge's edge as this. */
const BED_CELL = 18;
const BED_OUT = 21.8;
export const REACH_MAX = 45;

/** The season's colours and flowers, as ./uniforms.ts hands them over. */
export const grassColours = /* glsl */ `
uniform float uSeason;
uniform float uGrassDry;
uniform float uGrassYoung;
uniform vec3 uGrassGreen;
uniform vec3 uGrassStraw;
/** The colour of a blade that has died, and how far one shows it. */
uniform vec4 uDeadBlade;
/** The colour of silver grass's plumes, and how far they are open. */
uniform vec4 uPlume;
/** How many of the dandelions, the foxtails and the fleabane are out. */
uniform vec3 uBloom;
/** The grass's colour, turning to straw from the tips down. */
vec3 grassColour(float up) {
	return mix(uGrassGreen, uGrassStraw, clamp(uGrassDry * (0.75 + 0.5 * up), 0.0, 1.0));
}
/** The mat of leaves and straws on the ground (see grassFloor) is on the mean this bright. */
const float AMONG = 0.82;
/** How far the mat shows at all, on ground of which a pixel of the picture covers this many metres. */
float matSeen(float pixel) {
	return 1.0 - smoothstep(0.02, 0.35, pixel);
}
`;

/** The ground among the grass's blades, seen near by. Needs common, groundNoise and grassColours. */
export const grassFloor = /* glsl */ `
/** A mat of blades lying every way (./mat.ts): their light, when each dies, the earth between them. */
uniform sampler2D uGrassFloor;
/**
 * Shaded under the grass, a mat of fine leaves and dead straws, bare earth showing in places. Where a pixel
 * covers more than some centimetres, straws and earth no longer stand out: the mat takes the meadow's own colour.
 */
vec3 grassFloor(vec3 colour, vec2 p, float pixel) {
	float near = 1.0 - smoothstep(0.006, 0.07, pixel);
	// The picture lies there twice, turned and of two sizes, by patches: so its repeating is not seen.
	float patches = noise2(p * 1.9 + 9.0);
	vec3 lying = mix(
		texture2D(uGrassFloor, p / 1.1).rgb,
		texture2D(uGrassFloor, vec2(p.x * 0.8 - p.y * 0.6, p.x * 0.6 + p.y * 0.8) / 1.4).rgb,
		smoothstep(0.42, 0.58, patches)
	);
	// What is dead or bare lies in the same shade as the leaves.
	float shade = min(1.0, dot(colour, vec3(0.95)));
	float dead = smoothstep(-0.1, 0.1, 0.02 + 0.9 * uGrassDry - lying.g);
	vec3 blades = mix(colour, vec3(0.57, 0.52, 0.41) * shade, 0.65 * dead * near);
	float bare = clamp(lying.b + 0.5 * smoothstep(0.62, 0.85, patches) * (1.0 - 0.5 * uGrassYoung), 0.0, 0.8);
	return mix(blades, vec3(0.42, 0.37, 0.3) * shade, bare * near) * (0.08 + 1.42 * mix(0.52, lying.r, 1.0 - 0.7 * smoothstep(0.01, 0.1, pixel)));
}
`;

/** A length as GLSL takes it. */
export const m = (metres: number) => metres.toFixed(1);

/**
 * Where the meadow's clumps stand and how it looks from afar. `verge`: metres from a path's middle to
 * where its verge ends and the meadow begins. Needs common, groundNoise and grassColours.
 */
export const meadow = (verge: number) => /* glsl */ `
uniform float uGrassHeight;
/** The share of the field's clumps that have turned to winter stubble (see grassOf). */
uniform float uStubble;
uniform float uSnowLine;
/** The height of a card of silver grass, in metres. */
uniform float uReedCard;
/** The field's grass and the silver grass as they look from far off. */
uniform vec3 uFarGrass;
uniform vec3 uFarSilver;
const vec3 snowColour = vec3(0.86, 0.87, 0.9);
/** How much snow lies on level ground at height h: above the season's snow line, or everywhere after snowfall. */
float snowAt(float patchy, float h) {
	float line = uSnowLine + (patchy - 0.5) * 220.0;
	return max(smoothstep(line - 60.0, line + 60.0, h), uCover * (0.75 + 0.25 * patchy));
}
/** Silver grass grows where this is high. */
float colonies(vec2 p) {
	p /= 19.0;
	vec2 i = floor(p);
	vec2 f = fract(p);
	f = f * f * (3.0 - 2.0 * f);
	return mix(
		mix(hash(vec3(i, 11.0)), hash(vec3(i + vec2(1.0, 0.0), 11.0)), f.x),
		mix(hash(vec3(i + vec2(0.0, 1.0), 11.0)), hash(vec3(i + vec2(1.0, 1.0), 11.0)), f.x),
		f.y
	);
}
/** How bright the ground is among blades this high: tall grass stands in its own shade. */
float deepOf(float top) {
	return mix(1.0, 0.76, smoothstep(0.1, 0.32, top));
}
/** The ground near by takes on this much of that shade. */
const float UNDER_SHADE = 1.6;
/** The turf's own colour, before its finer pattern; and under trees, the undergrowth's with the season's leaves in it. */
vec3 turf(float patchy) {
	return grassColour(0.6) * 0.86 * (0.82 + 0.3 * patchy);
}
vec3 litterColour() {
	return mix(uEvergreen * 0.8, vec3(0.36, 0.32, 0.25), 0.25 + 0.45 * uBare);
}
/** How far the turf is worn to earth at p. */
const vec3 earthColour = vec3(0.48, 0.44, 0.37);
float wornAt(vec2 p) {
	return smoothstep(0.62, 0.8, noise2(p / 9.0)) * 0.4;
}
/** The height of a card of the field's grass, in metres. */
float fieldCard(float wooded) {
	return max(0.18, uGrassHeight * 1.18 + 0.12) * (1.0 - 0.32 * wooded);
}
/** The turf on the verge, beside the road. */
vec3 vergeTurf() {
	return grassColour(0.5) * 0.83 * mix(1.0, deepOf(0.5 * fieldCard(0.0)), UNDER_SHADE);
}
/** How far the light takes the ground for level, this far from the road's middle: there it meets the road's own edge. */
float levelled(float road) {
	return 1.0 - smoothstep(${m(verge)}, ${m(verge + 2)}, road);
}
/** How far off a clump whose card is this tall is still drawn, in metres. */
float reachOf(float card) {
	return clamp(card * ${(FAR_TALL * REACH_PER_METRE).toFixed(1)}, ${REACH_MIN}.0, ${REACH_MAX}.0);
}
/**
 * The beds of flowers beside the road (./flowers.ts), a value for each kind of bed. Plant: the picture, the
 * share of the clumps, their height and width. Far: the bed's colour from far off, and how much of it there is.
 */
uniform vec4 uBedPlant[4];
uniform vec4 uBedFar[4];
/**
 * The bed p lies in, this far from the road's middle: its kind, and how likely a clump there is a
 * flower, 0 to 1, less towards the bed's ragged edge.
 */
vec2 bedAt(vec2 p, float road) {
	// Drifts along the verge, while their flowers are up.
	if (uBedPlant[3].y > 0.0 && road < ${m(verge + 2.8)}) {
		float drift = smoothstep(0.42, 0.56, noise2(p / 7.0 + 31.0)) * (1.0 - smoothstep(${m(verge + 1)}, ${m(verge + 2.8)}, road));
		if (drift > 0.0) return vec2(3.0, drift);
	}
	if (road > ${m(verge + BED_OUT)}) return vec2(0.0);
	vec2 cell = floor(p / ${BED_CELL}.0);
	float pick = hash(vec3(cell, 21.0));
	// The three kinds by turns, so that none is ever far, some out of their turn.
	float kind = mod(cell.x + cell.y + step(0.75, pick), 3.0);
	if (uBedPlant[int(kind)].y <= 0.0) return vec2(kind, 0.0);
	vec2 middle = (cell + 0.5 + 0.2 * (fract(pick * vec2(17.3, 41.9)) - 0.5)) * ${BED_CELL}.0;
	float off = length(p - middle) / (6.4 + 1.8 * fract(pick * 7.3));
	if (off > 1.4) return vec2(kind, 0.0);
	off += 0.7 * (noise2(p / 2.7) - 0.5);
	float inside = (1.0 - smoothstep(0.7, 1.05, off)) * (1.0 - smoothstep(${m(verge + BED_OUT - 6)}, ${m(verge + BED_OUT)}, road));
	// Shrubs would lean over the pavement.
	if (kind > 1.5) inside *= smoothstep(${m(verge + 0.4)}, ${m(verge + 1)}, road);
	return vec2(kind, inside);
}
/** How far off a bed's clumps are drawn, in metres: low ones too a good way, for their colour. */
float bedReach(int kind) {
	return reachOf(max(uBedPlant[kind].z, 0.7));
}
struct Meadow {
	/** Its colour before the light. */
	vec3 colour;
	/** How much of the ground its blades hide, and how bright it is among them. */
	float cover;
	float deep;
	/** How far off its clumps are drawn, in metres. */
	float reach;
};
/**
 * The meadow at p as it looks from too far off to draw its clumps. mu is how steeply the eye looks
 * down on the ground: the flatter, and the taller the grass, the less of the ground shows.
 */
Meadow meadowFar(vec2 p, float patchy, float wooded, float mu) {
	float colony = smoothstep(0.52, 0.64, colonies(p)) * (1.0 - smoothstep(0.35, 0.45, wooded));
	float field = mix(fieldCard(wooded), 0.22, uStubble);
	// How high the blades stand in a card's picture, on the mean.
	float top = mix(field * mix(0.5, 0.22, uStubble), uReedCard * 0.68, 0.72 * colony);
	float cover = 1.0 - exp(-1.1 * top / max(mu, 0.03));
	float deep = deepOf(top);
	vec3 blades = mix(uFarGrass, uFarSilver, 0.72 * colony) * deep;
	vec3 colour = mix(turf(patchy), blades * (0.82 + 0.3 * patchy), cover) * (1.0 - 0.32 * wooded * cover);
	return Meadow(colour, cover, deep, reachOf(mix(field, uReedCard, colony)));
}
`;

/**
 * The meadow's ground, for a scene's own ground shader: it is one with the grass's cards (./three.ts),
 * whose feet go over into it. Takes the place of grassColours, grassFloor and meadow, and needs common
 * and groundNoise.
 */
export const meadowGround = (verge: number) => /* glsl */ `
${grassColours}
${grassFloor}
${meadow(verge)}
struct Turf {
	/** Its colour before the light. */
	vec3 colour;
	/** How far it already is the look of the clumps from afar, 0 to 1, and how much of the ground they hide there. */
	float beyond;
	float cover;
};
/**
 * The ground at p: patchy is fbm2(p / 35.0) and fine noise2(p / 1.3); pixel, how many metres a picture
 * element covers; wooded, how far it lies under trees; mu, how steeply the eye looks down on it; road,
 * how far it is from the path's middle; distance, from the eye.
 */
Turf meadowGround(vec2 p, float patchy, float fine, float pixel, float wooded, float mu, float road, float distance) {
	// Grass and scrub in the season's colour (the near blades'), worn to earth in places.
	vec3 grass = turf(patchy) + grassColour(0.6) * 0.1 * (fine - 0.5) * (1.0 - smoothstep(0.5, 2.0, pixel));
	// Beyond where the meadow's clumps are drawn the ground goes on with the look of them, clump by clump.
	Meadow meadowLook = meadowFar(p, patchy, clamp(wooded, 0.0, 1.0), mu);
	float beyond = smoothstep(0.35, 0.8, distance / meadowLook.reach);
	if (beyond > 0.0 && pixel < 2.2)
		// Stubble is mottled the more, in soft patches: no blade shows from so far.
		meadowLook.colour *= 1.0 + (mix(0.3, 1.1, uStubble) * (texture2D(uGrassFloor, p / 7.0, 3.5 * uStubble).r - 0.52) + 0.17 * (noise2(p / 4.5 + 17.0) - 0.5)) * (1.0 - smoothstep(0.6, 2.2, pixel));
	// So do the beds of flowers beside the road, as patches of their colour. (Nearer than this no bed's clumps end.)
	if (distance > 12.0 && distance < 240.0 && road < ${m(verge + BED_OUT)} && wooded < 0.6) {
		vec2 bed = bedAt(p, road);
		int kind = int(bed.x);
		float there = bed.y * uBedFar[kind].a;
		if (there > 0.0) {
			// Loosely strewn, the grass showing between: an even patch would look like water or bare ground.
			float strewn = pixel < 1.0 ? mix(noise2(p / 0.8), 0.5, smoothstep(0.25, 1.0, pixel)) : 0.5;
			there *= (0.3 + 0.9 * strewn) * smoothstep(0.35, 0.8, distance / bedReach(kind)) * (1.0 - smoothstep(140.0, 240.0, distance));
			meadowLook.colour = mix(meadowLook.colour, uBedFar[kind].rgb, there);
			beyond = max(beyond, there);
		}
	}
	// Worn to earth in places, which the blades hide from afar.
	float worn = wornAt(p);
	grass = mix(
		mix(grass, earthColour, worn) * mix(1.0, meadowLook.deep, UNDER_SHADE),
		mix(meadowLook.colour, earthColour, worn * (1.0 - meadowLook.cover)),
		beyond
	);
	return Turf(grass, beyond, meadowLook.cover);
}
`;

/** The verge beside a path as its edges take it in (../paths/glsl.ts). Needs `meadowGround`. */
export const verge = /* glsl */ `
vec3 pathside(vec2 p, float pixel) {
	vec3 weeds = vergeTurf();
	return mix(weeds, grassFloor(weeds, p, pixel), matSeen(pixel));
}
`;
