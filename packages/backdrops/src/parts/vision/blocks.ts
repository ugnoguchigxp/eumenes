import type { Vision } from "./kinds";

/**
 * A picture made of few large pieces: dots, as in games of old, or cubes. Both are painted from a
 * small picture of the scene, gathered first: for every block of pixels its colour, and how near it
 * is. A block on a rim takes the side that has more of it, so that rims stay sharp.
 *
 * - The dots lie on the screen. No one grid can hold still for near and far at once as the eye goes
 *   forward (Ebert 2026, "Texel Splatting"): the mean of a block's pixels, not one of them, is what
 *   keeps them from sparkling.
 * - The cubes lie in the world. Along each block's ray the cells of a net are gone through one by one
 *   (Amanatides and Woo 1987); one is solid where the flat piece of surface seen at its middle passes
 *   through it. Once found, a cube is kept in a table by its place in the world, and stays there in
 *   its colour while the eye moves and leaves sway.
 */
export type Blocky = Extract<Vision, "pixel" | "voxel">;
export const isBlocky = (vision: Vision): vision is Blocky =>
	vision === "pixel" || vision === "voxel";

/** How high the picture is in dots, about: what a face can still be read by. */
const dotsHigh = 240;
/** How wide a cube is, about, in the page's pixels. */
const cubeWide = 15;
/** The smallest cubes of a landscape, a quarter of a metre: two to the power of this. */
export const leastCube = -2;
/** The pixels of a block, and the size of the small picture, for a picture of that size. */
export function blocksOf(
	vision: Blocky,
	width: number,
	height: number,
	pixels: number,
) {
	const page = height / pixels;
	const block = Math.max(
		1,
		vision === "pixel"
			? Math.max(2, Math.round(page / dotsHigh)) * Math.round(pixels)
			: Math.round(3 * pixels),
	);
	return {
		block: [block / width, block / height] as const,
		size: [Math.ceil(width / block), Math.ceil(height / block)] as const,
		cube: cubeWide * pixels,
	};
}

/**
 * For the host to say (./picture.ts): from the eye to a place seen at ndc, z metres deep, along the
 * world's axes, it is uOut * (ndc * z, z); or, where a thing is as large however far off,
 * uOut * (ndc, z), and uLevel is 1, not 0.
 */
export const blockSight = /* glsl */ `
uniform mat3 uOut;
uniform float uLevel;
`;
/** After `seen`; all of them have these. */
const blockParts = /* glsl */ `
/** Of each block its colour, and how near it is: a thousand over its depth in metres, 0 for the sky. */
uniform sampler2D uGathered;
/** The flat piece of surface seen at each block: the way it faces, the longer the more of a piece it is; and how near. */
uniform sampler2D uPlanes;
/** How much of the picture a block is, each way. */
uniform vec2 uBlock;
/** How wide a cube is to be, in pixels. */
uniform float uCube;
/** The inverse of uOut. */
uniform mat3 uInto;
/** How slight a step in depth makes an outline: this times as slight as in a landscape. */
uniform float uKeen;
const float KILO = 1000.0;
/** Nothing at all is there: for a picture that is laid over another. */
bool bare = false;
ivec2 blockAt(vec2 uv) {
	return clamp(ivec2(floor(uv / uBlock)), ivec2(0), textureSize(uGathered, 0) - 1);
}
float nearIn(vec2 uv) {
	return openAt(uv) ? 0.0 : nearAt(reachAt(uv)) * KILO;
}
`;

/** `side`: how many places of a block are looked at each way. */
const gather = (side: number) => /* glsl */ `
${blockParts}
const int SIDE = ${side};
const int ALL = SIDE * SIDE;
vec2 placeIn(int i) {
	return min((floor(gl_FragCoord.xy) + (vec2(i % SIDE, i / SIDE) + 0.5) / float(SIDE)) * uBlock, vec2(0.9999));
}
vec4 vision(vec2 uv) {
	float near[ALL];
	float least = 1e9, most = 0.0;
	for (int i = 0; i < ALL; i++) {
		near[i] = nearIn(placeIn(i));
		least = min(least, near[i]);
		most = max(most, near[i]);
	}
	// A rim goes through it: only the larger side counts.
	float between = most > least * 1.12 ? (least + most) * 0.5 : -1.0;
	int front = 0;
	for (int i = 0; i < ALL; i++) if (near[i] > between) front++;
	bool ahead = front * 2 >= ALL;
	vec4 sum = vec4(0.0);
	float count = 0.0;
	for (int i = 0; i < ALL; i++) {
		if ((near[i] > between) != ahead) continue;
		sum += vec4(shownAt(placeIn(i)), near[i]);
		count += 1.0;
	}
	return sum / count;
}
`;

const planes = /* glsl */ `
${blockParts}
/** 0 where there is nothing, or no more picture. */
float nearOf(ivec2 id) {
	ivec2 size = textureSize(uGathered, 0);
	return id.x < 0 || id.y < 0 || id.x >= size.x || id.y >= size.y ? 0.0 : texelFetch(uGathered, id, 0).a;
}
vec4 vision(vec2 uv) {
	ivec2 id = ivec2(floor(gl_FragCoord.xy));
	float want = nearOf(id);
	if (want == 0.0) return vec4(0.0);
	/*
	 * The flat piece that fits best to all that is as wide as a cube, and not what single pixels do:
	 * a meadow then lies level whatever its blades do, and clouds, whose depth is never quite still,
	 * keep their cubes. Over a flat piece the nearness goes evenly across the picture, so what lies as
	 * far to either side is taken together: where one of the two is on something else, neither counts.
	 * At the rim of the picture it is the piece a little further in that goes on.
	 */
	ivec2 mid = clamp(id, ivec2(2), textureSize(uGathered, 0) - 3);
	float middle = nearOf(mid);
	vec3 across = vec3(0.0);
	vec2 slope = vec2(0.0);
	float sum = middle, count = 1.0;
	for (int i = 13; i < 25; i++) {
		ivec2 o = ivec2(i % 5, i / 5) - 2;
		float on = nearOf(mid + o), back = nearOf(mid - o);
		if (on == 0.0 || back == 0.0 || abs(on + back - 2.0 * middle) > 0.1 * middle) continue;
		vec2 f = vec2(o);
		across += vec3(f.x * f.x, f.y * f.y, f.x * f.y);
		slope += f * (on - back) * 0.5;
		sum += on + back;
		count += 2.0;
	}
	float whole = across.x * across.y - across.z * across.z;
	float near = sum / count;
	if (whole > 0.5) {
		slope = vec2(slope.x * across.y - slope.y * across.z, slope.y * across.x - slope.x * across.z) / whole / (2.0 * uBlock);
		near += dot(slope, vec2(id - mid) * uBlock * 2.0);
	}
	if (whole > 0.5 && (id == mid || abs(near - want) < 0.05 * want)) {
		vec2 ndc = (vec2(id) + 0.5) * uBlock * 2.0 - 1.0;
		vec3 facing = normalize(vec3(slope, near - dot(slope, ndc)) * uInto) * (0.5 + 0.5 * count / 25.0);
		return vec4(dot(facing, uOut * vec3(ndc, 1.0)) > 0.0 ? -facing : facing, near);
	}
	// Of a few places in the block, one that lies on what the block was given to.
	vec2 best = vec2(0.5);
	float off = 1e9;
	for (int i = 0; i < 5; i++) {
		vec2 o = i == 0 ? vec2(0.5) : vec2(i < 3 ? 0.2 : 0.8, (i & 1) == 0 ? 0.2 : 0.8);
		float d = abs(nearIn((vec2(id) + o) * uBlock) - want);
		if (d < off * 0.9) {
			off = d;
			best = o;
		}
	}
	return vec4(seenAt((vec2(id) + best) * uBlock).facing * 0.5, want);
}
`;

const pixel = /* glsl */ `
${blockParts}
vec3 toLab(vec3 c) {
	c = pow(c, vec3(2.2));
	vec3 l = pow(mat3(0.4122, 0.2119, 0.0883, 0.5363, 0.6807, 0.2817, 0.0515, 0.1074, 0.6300) * c, vec3(1.0 / 3.0));
	return mat3(0.2105, 1.9780, 0.0259, 0.7936, -2.4286, 0.7828, -0.0041, 0.4506, -0.8087) * l;
}
vec3 fromLab(vec3 c) {
	vec3 l = mat3(1.0, 1.0, 1.0, 0.3963, -0.1056, -0.0895, 0.2158, -0.0639, -1.2915) * c;
	c = mat3(4.0767, -1.2684, -0.0042, -3.3077, 2.6098, -0.7034, 0.2310, -0.3413, 1.7076) * (l * l * l);
	return pow(clamp(c, 0.0, 1.0), vec3(1.0 / 2.2));
}
/** -0.5 to 0.5, four by four. */
float bayer(ivec2 p) {
	int x = p.x & 3, y = p.y & 3, z = x ^ y;
	return (float(((z & 1) << 3) | ((y & 1) << 2) | (z & 2) | ((y & 2) >> 1)) + 0.5) / 16.0 - 0.5;
}
/** A colour of a small palette, or two of them by turns. */
vec3 ofPalette(vec3 colour, ivec2 id) {
	vec3 lab = toLab(colour);
	float turn = bayer(id);
	lab.x = floor(lab.x * 15.0 + 0.5 + turn * 0.42) / 15.0;
	lab.yz = floor(lab.yz * 40.0 + 0.5) / 40.0;
	return fromLab(lab);
}
vec4 dotAt(ivec2 id) {
	return texelFetch(uGathered, clamp(id, ivec2(0), textureSize(uGathered, 0) - 1), 0);
}
vec3 vision(vec2 uv) {
	ivec2 id = blockAt(uv);
	vec4 me = dotAt(id);
	bare = me.a == 0.0;
	vec4 l = dotAt(id - ivec2(1, 0)), r = dotAt(id + ivec2(1, 0));
	vec4 d = dotAt(id - ivec2(0, 1)), u = dotAt(id + ivec2(0, 1));
	// The nearer of two things has the line, one dot wide.
	float line = 0.0;
	if (me.a > 0.0) {
		float rim = max(max(me.a - l.a, me.a - r.a), max(me.a - d.a, me.a - u.a));
		float bent = max(2.0 * me.a - l.a - r.a, 2.0 * me.a - d.a - u.a);
		line = smoothstep(0.10, 0.30, min(rim, bent) / me.a * uKeen);
		// In a landscape what the air has made alike has none.
		vec4 far = me.a - l.a == rim ? l : me.a - r.a == rim ? r : me.a - d.a == rim ? d : u;
		if (uKeen == 1.0) line *= smoothstep(0.03, 0.16, distance(far.rgb, me.rgb));
	}
	return ofPalette(me.rgb * mix(1.0, 0.52, line), id);
}
`;

/**
 * What is known of the cubes, by where they are in the world: a table of so many places each way
 * (after Binder et al. 2019, "Massively Parallel Path Space Filtering"). Each cube has two places in
 * it, and takes the second where the first is held by one that was seen just now.
 */
export const knownWide = 1024;
const placeOf = /* glsl */ `
int placeOf(uvec2 name, uint way) {
	uint h = name.x * 0x9e3779b1u ^ (name.y & 0x1fffffu) * 0x85ebca77u;
	h = (h ^ h >> 15) * (way == 0u ? 0x2c1b3c6du : 0x297a2d39u);
	return int((h ^ h >> 13) & ${knownWide * knownWide - 1}u);
}
`;
const shownBy = /* glsl */ `
uniform highp usampler2D uKnown;
uvec4 heldAt(int place) {
	return texelFetch(uKnown, ivec2(place % ${knownWide}, place / ${knownWide}), 0);
}
/** The one to be shown there; none: all 0. */
uvec4 shownBy(uvec4 told) {
	int place = int(told.w >> 9) - 1;
	return place < 0 ? uvec4(0u) : heldAt(place);
}
`;
const asKnown = /* glsl */ `
${placeOf}
${shownBy}
/** Which picture this is, up to 65535. */
uniform int uCount;
bool seenJustNow(uvec4 held) {
	return held.y >> 21 == uint(uEra) && ((uint(uCount) - (held.w >> 8)) & 0xffffu) < 4u;
}
/** What the table has of a cube, one state however many blocks see it; way: which of its places is its own. */
uvec4 asKnown(uvec4 cube, out uint way) {
	way = 0u;
	uvec4 held = heldAt(placeOf(cube.xy, 0u));
	if (held.xy != cube.xy) {
		uvec4 other = heldAt(placeOf(cube.xy, 1u));
		if (other.xy == cube.xy || seenJustNow(held) && !seenJustNow(other)) way = 1u;
		held = other;
	}
	return held.xy == cube.xy ? uvec4(held.xyz, held.w & 255u) : cube;
}
uvec4 asKnown(uvec4 cube) {
	uint way;
	return asKnown(cube, way);
}
`;
/** For so many pictures at most one is still there that one sees right through: a third of those it was seen in, so what goes by leaves no trail. */
const patience = 12;
/**
 * Only once seen in so many pictures is one shown. By then all its blocks know of it, and it comes
 * whole: what one knows goes 3 and 9 blocks on with each picture, and by turns 27 and 1, which fills
 * the gaps.
 */
const ripe = 4;
/** So often is a picture's step for the cubes to be done where nothing is known yet: they are whole at once. */
export const firstTurns = ripe;

/**
 * After blockParts. A cube is told in four numbers: x, y: which one it is; z: its colour, and in how
 * many pictures it has been seen; w: in how many since then one saw right through it. A cube that is
 * new has been seen in none, and seen through in one. Above its lowest eight bits w tells more: in the
 * table which picture it was last seen in; in the pictures of them which of its two places it takes,
 * and from the ninth on which place has the one to be shown there, plus one.
 */
const cubeParts = /* glsl */ `
precision highp int;
/** Another one wherever what was known no longer holds: 1 to 255. */
uniform int uEra;
/** How large the smallest are, as a power of two. */
uniform int uLeast;
float sizeOf(int level) {
	return level < 0 ? 1.0 / float(1 << -level) : float(1 << level);
}
/**
 * Where the eye is on the net of the cubes of a size. Water, roads and clouds often lie at round
 * heights: that is a third of a cube off, and not between two, where the last digit of a depth would
 * decide. By turns one and two thirds, so that two of a size fill just one of the next, and a road
 * never goes up where its cubes grow larger.
 */
vec3 eyeOn(int level) {
	return vOnNet(uLow, uHigh, vec3(sizeOf(level))) + vec3(0.0, (level & 1) == 0 ? 0.33333333 : 0.66666667, 0.0);
}
/** How large the cubes are there, as a power of two: the same all over a patch of eight by eight by eight. */
int levelAt(vec3 reach) {
	float wide = uAngle * uCube;
	// Of the two sizes that may do, the patches are those of the larger: so they never overlap.
	int larger = max(int(floor(log2(length(reach) * wide) + 1.0)), uLeast);
	float patch_ = sizeOf(larger + 3);
	vec3 eye = eyeOn(larger + 3);
	vec3 middle = (floor(eye + reach / patch_) + 0.5 - eye) * patch_;
	return larger > uLeast && length(middle) * wide < 0.70710678 * sizeOf(larger) ? larger - 1 : larger;
}
/** The first of the net's cells of which eyeOn counts. */
ivec3 baseOf(float size) {
	return ivec3(floor(uHigh / size));
}
uvec2 nameOf(ivec3 cell, int level) {
	uvec3 at = uvec3(cell) & 0xffffu;
	return uvec2(at.x | at.z << 16, at.y | uint(level + 8) << 16 | uint(uEra) << 21);
}
/** Not so where there is only the sky. */
bool isCube(uvec4 cube) {
	return (cube.y >> 16 & 31u) > 0u;
}
int levelOf(uvec4 cube) {
	return int(cube.y >> 16 & 31u) - 8;
}
/** Its middle, from the eye. */
vec3 middleOf(uvec4 cube, float size) {
	ivec3 cell = ivec3(uvec3(cube.x, cube.y, cube.x >> 16) & 0xffffu) - baseOf(size);
	return (vec3(((cell + 32768) & 65535) - 32768) + 0.5 - eyeOn(levelOf(cube))) * size;
}
vec3 colourOf(uvec4 cube) {
	return vec3(uvec3(cube.z, cube.z >> 8, cube.z >> 16) & 255u) / 255.0;
}
/** How far along the ray it is, or 1e9; side: the one that is seen. */
float hitBy(vec3 ray, vec3 middle, float size, out vec3 side) {
	vec3 per = 1.0 / mix(ray, vec3(1e-9), lessThan(abs(ray), vec3(1e-9)));
	vec3 a = (middle - 0.5 * size) * per, b = (middle + 0.5 * size) * per;
	vec3 low = min(a, b), high = max(a, b);
	float from = max(low.x, max(low.y, low.z));
	side = low.x == from ? vec3(-sign(ray.x), 0.0, 0.0) : low.y == from ? vec3(0.0, -sign(ray.y), 0.0) : vec3(0.0, 0.0, -sign(ray.z));
	return from > 0.0 && from <= min(high.x, min(high.y, high.z)) ? from : 1e9;
}
vec2 seenIn(vec3 reach) {
	vec3 q = uInto * reach;
	return q.z > 0.0 ? q.xy / q.z * 0.5 + 0.5 : vec2(-1.0);
}
bool outside(vec2 at) {
	return at.x <= 0.0 || at.y <= 0.0 || at.x >= 1.0 || at.y >= 1.0;
}
/** A little beside the picture what is seen at its rim goes on. */
vec2 heldIn(vec2 at) {
	vec2 rim = 0.5 * uBlock;
	return all(lessThan(abs(at - 0.5), vec2(0.7))) ? clamp(at, rim, 1.0 - rim) : at;
}
/** The flat piece seen there; w: 0 where there is none. */
vec4 planeAt(vec2 at) {
	return outside(at) ? vec4(0.0) : texelFetch(uPlanes, blockAt(at), 0);
}
/** The surface seen there: known at the middle of its block, elsewhere in it a floor seen at a slant lies centimetres off. */
vec3 surfaceAt(vec2 at, float near) {
	return uOut * vec3((vec2(blockAt(at)) + 0.5) * uBlock * 2.0 - 1.0, 1.0) * (KILO / near);
}
/** Whether it is all of one piece there, and not ragged. */
bool evenAt(vec4 plane) {
	return length(plane.xyz) > 0.8;
}
/**
 * The more level a surface lies, a floor or a ceiling, the further from the eye its cubes are than
 * itself, at most by one: so none stands up out of the ground, and where the next are twice as large
 * it goes down, and not up.
 */
float beyond(vec4 plane) {
	return smoothstep(0.5, 0.95, abs(normalize(plane.xyz).y));
}
/** Whether there is a cube in a cell where that is seen; seen: where its surface is. */
bool inPiece(vec3 middle, float size, vec4 plane, out vec2 seen) {
	// The surface seen at its middle goes through it.
	middle.y -= sign(middle.y) * size * beyond(plane);
	seen = heldIn(seenIn(middle));
	plane = planeAt(seen);
	if (plane.w == 0.0) return false;
	vec3 facing = normalize(plane.xyz);
	vec3 there = surfaceAt(seen, plane.w);
	vec3 a = abs(facing);
	float off = distance(there, middle);
	return off < 0.5 * size || (off < 14.0 * size && abs(dot(facing, there - middle)) <= 0.5 * size * max(a.x, max(a.y, a.z)));
}
`;

/**
 * The cubes: of each block the first on its ray. One that was there stays, in the colour it has, until
 * one has seen right through it for a while, the longer the longer it was there: leaves and grass are
 * never seen twice alike, and made anew each time their cubes would come and go all the while.
 */
const cubes = /* glsl */ `
${blockParts}
${cubeParts}
${asKnown}
/** What this picture was before. */
uniform highp usampler2D uBefore;
/** Five places on what is so wide there and so far off: its middle, and round it. */
vec2 about(int i, float wide, float depth) {
	return i == 0 ? vec2(0.0) : vec2(i < 3 ? -1.0 : 1.0, (i & 1) == 0 ? -1.0 : 1.0) * wide / (depth * uAngle) * uTexel;
}
bool within(vec3 at, vec3 middle, float size) {
	vec3 off = abs(at - middle);
	return max(off.x, max(off.y, off.z)) <= 0.5 * size;
}
bool goneBy(uvec4 cube) {
	return cube.w > min((cube.z >> 24) / 3u, ${patience}u);
}
/** Whether there is a cube in a cell of which nothing is known. */
bool solid(vec3 middle, float size, ivec3 cell, int level) {
	vec2 at = seenIn(middle);
	vec4 plane = planeAt(heldIn(at));
	if (evenAt(plane)) {
		if (!inPiece(middle, size, plane, at)) return false;
		// One layer is enough: where a cube right behind it is known, that is the surface's.
		vec3 a = abs(plane.xyz);
		ivec3 in_ = a.y >= max(a.x, a.z) ? ivec3(0, 1, 0) : a.x > a.z ? ivec3(1, 0, 0) : ivec3(0, 0, 1);
		uvec4 behind = asKnown(uvec4(nameOf(cell - in_ * ivec3(sign(plane.xyz)), level), 0u, 1u));
		return goneBy(behind);
	}
	// Of what is ragged, any of it has to be in it.
	float depth = dot(middle, uAhead);
	for (int i = 0; i < 5; i++) {
		vec2 one = at + about(i, 0.3 * size, depth);
		if (outside(one)) continue;
		float near = texelFetch(uGathered, blockAt(one), 0).a;
		if (near == 0.0) continue;
		if (within(surfaceAt(one, near), middle, size)) return true;
	}
	return false;
}
/** What is known of it after this picture as well; surface: the one seen in this block, of the colour own. */
uvec4 seenNow(uvec4 cube, vec3 surface, vec3 own, bool first) {
	float size = sizeOf(levelOf(cube));
	vec3 middle = middleOf(cube, size);
	float depth = dot(middle, uAhead);
	vec2 at = seenIn(middle);
	vec4 sum = vec4(0.0);
	int inside = 0, through = 0;
	for (int i = 0; i < 5; i++) {
		vec2 one = at + about(i, 0.3 * size, depth);
		if (outside(one)) continue;
		inside++;
		vec4 seen = texelFetch(uGathered, blockAt(one), 0);
		float off = seen.a == 0.0 ? 1e9 : KILO / seen.a - depth;
		if (off > size) through++;
		else if (off > -2.0 * size) sum += vec4(seen.rgb, 1.0) * (within(surfaceAt(one, seen.a), middle, size) ? 16.0 : 1.0);
	}
	uint times = cube.z >> 24;
	bool here = within(surface, middle, size);
	if (inside > 0 && through == inside && times > 0u && !here) {
		cube.w++;
		return cube;
	}
	if (here || sum.a == 0.0) sum += vec4(own, 1.0) * 16.0;
	// It soon keeps its colour, but for what goes on changing it: the hour, or a lamp.
	vec3 colour = mix(colourOf(cube), sum.rgb / sum.a, max(1.0 / float(times + 1u), 0.04));
	uvec3 told = uvec3(clamp(colour, 0.0, 1.0) * 255.0 + 0.5);
	cube.z = told.r | told.g << 8 | told.b << 16 | min(first ? ${ripe}u : times + 1u, 255u) << 24;
	cube.w = 0u;
	return cube;
}
/** The first cube on the ray that is known, or is one, about as deep as the plane; far: how far that is. */
uvec4 cubeOn(vec3 ray, vec4 plane, inout float far) {
	float depth = KILO / plane.w;
	int level = levelAt(ray * depth);
	float size = sizeOf(level);
	vec3 eye = eyeOn(level);
	ivec3 base = baseOf(size);
	vec3 way = ray / size;
	vec3 facing = normalize(plane.xyz);
	// Seen at a slant, cubes of a wall stand out into the ray long before it.
	float back = abs(facing.y) > 0.9 ? 1.5 : 1.0 / max(abs(dot(facing, normalize(ray))), 0.085) + 1.0;
	float z = max(depth - back * size / length(ray), depth * 0.3);
	vec3 p = eye + way * z;
	vec3 cell = floor(p);
	vec3 each = 1.0 / max(abs(way), vec3(1e-9));
	vec3 next = mix(p - cell, cell + 1.0 - p, step(0.0, way)) * each;
	float gone = 0.0;
	for (int i = 0; i < 22 && z + gone < far; i++) {
		vec3 middle = (cell + 0.5 - eye) * size;
		// Where they are of another size, others stand.
		if (levelAt(middle) == level) {
			ivec3 whole = ivec3(cell) + base;
			uvec4 fresh = uvec4(nameOf(whole, level), 0u, 1u), cube = asKnown(fresh);
			bool known = !goneBy(cube);
			if (known || solid(middle, size, whole, level)) {
				far = z + gone;
				return known ? cube : fresh;
			}
		}
		vec3 least = next.x <= min(next.y, next.z) ? vec3(1.0, 0.0, 0.0) : next.y <= next.z ? vec3(0.0, 1.0, 0.0) : vec3(0.0, 0.0, 1.0);
		gone = dot(next, least);
		next += least * each;
		cell += least * sign(way);
	}
	return uvec4(0u);
}
/** How far along the ray a cube known before is, or 1e9 where it is no longer. */
float stillAt(vec3 ray, uvec4 cube) {
	if (!isCube(cube) || cube.y >> 21 != uint(uEra) || goneBy(cube)) return 1e9;
	float size = sizeOf(levelOf(cube));
	vec3 middle = middleOf(cube, size), side;
	return levelAt(middle) == levelOf(cube) ? hitBy(ray, middle, size, side) : 1e9;
}
uvec4 cubeHere() {
	ivec2 id = ivec2(floor(gl_FragCoord.xy)), last = textureSize(uBefore, 0) - 1;
	vec2 uv = (vec2(id) + 0.5) * uBlock;
	vec2 ndc = uv * 2.0 - 1.0;
	vec3 ray = uOut * vec3(ndc, 1.0);
	// Of those seen here before, the nearest that still lies on the ray; and of those shown.
	uvec4 cube = uvec4(0u), shown = uvec4(0u), one, two = uvec4(0u);
	float far = 1e9, shownFar = 1e9;
	one = texelFetch(uBefore, id, 0);
	bool first = one.y >> 21 != uint(uEra), open = !first && one.w >> 9 == 0u;
	int near = 0;
	uint place = 0u;
	for (int i = 0; i < 27 && !first; i++) {
		ivec2 off = (ivec2(i % 3, i / 3 % 3) - 1) * (i < 9 ? 3 : i < 18 ? 9 : (uCount & 1) == 0 ? 1 : 27);
		one = texelFetch(uBefore, clamp(id + off, ivec2(0), last), 0);
		if (i < 9 && one.w >> 9 != two.w >> 9) {
			two = shownBy(one);
			two.w &= 255u;
			float from = two.xy == shown.xy ? 1e9 : stillAt(ray, two);
			if (from < shownFar) {
				shown = two;
				shownFar = from;
				place = one.w >> 9;
			}
			two = one;
		}
		if (one.xy == cube.xy) {
			if (i < 9) near++;
			continue;
		}
		one = asKnown(uvec4(one.xyz, one.w & 255u));
		float from = stillAt(ray, one);
		if (from < far) {
			cube = one;
			far = from;
			near = i < 9 ? 1 : 0;
		}
	}
	vec4 own = texelFetch(uPlanes, blockAt(uv), 0);
	// The cubes of something nearer stand out beyond its rim: nearer than this surface itself comes there.
	vec4 front = own;
	vec3 flat_ = own.xyz * uOut;
	float here = dot(flat_, vec3(ndc, 1.0));
	for (int i = 0; i < 8; i++) {
		float turn = float(i) * 0.7853982;
		vec2 at = uv + vec2(cos(turn), sin(turn)) * uTexel * uCube * ((i & 1) == 0 ? 0.8 : 0.5);
		if (outside(at)) continue;
		vec4 one = texelFetch(uPlanes, blockAt(at), 0);
		float goesOn = own.w * (here < 0.0 ? max(dot(flat_, vec3(at * 2.0 - 1.0, 1.0)) / here, 0.0) : 1.0);
		if (one.w > max(front.w, goesOn) * 1.1) front = one;
	}
	uvec4 found = front.w > own.w ? cubeOn(ray, front, far) : uvec4(0u);
	if (found.y == 0u && own.w > 0.0) found = cubeOn(ray, own, far);
	if (found.y > 0u) {
		if (found.xy != cube.xy) near = 0;
		cube = found;
	}
	// However thin a thing is, a wire or a stalk, what is seen of it is in a cube.
	bool sky = own.w == 0.0;
	vec3 surface = sky ? vec3(1e9) : ray * KILO / own.w;
	int level = sky ? 0 : levelAt(surface);
	float size = sizeOf(level);
	if (!sky && !evenAt(own) && (cube.y == 0u || far > KILO / own.w + size)) {
		vec3 at = surface / size;
		at.y += sign(at.y) * beyond(own);
		ivec3 cell = ivec3(floor(eyeOn(level) + at)) + baseOf(size);
		uvec4 fresh = uvec4(nameOf(cell, level), 0u, 1u);
		if (levelAt(middleOf(fresh, size)) == level) {
			cube = asKnown(fresh);
			if (goneBy(cube)) cube = fresh;
			near = 0;
			far = KILO / own.w;
		}
	}
	if (cube.y == 0u) return uvec4(0u, uint(uEra) << 21, 0u, 0u);
	uint way;
	asKnown(cube, way);
	cube = seenNow(cube, surface, texelFetch(uGathered, id, 0).rgb, first);
	/*
	 * What is not ripe stands back behind what is; but where nothing else is known it is shown, and so
	 * is what goes by before the sky or in the sea, if it is not large. One that was hidden till now may
	 * be ripe while few of its blocks know: if it is large, some of those about this one have to.
	 */
	float wide = sizeOf(levelOf(cube)) * uAngle / (uCube * far);
	bool all = first || near > 2 || wide < 2.5;
	bool now = cube.z >> 24 >= ${ripe}u && all && far <= shownFar || shown.y == 0u && !sky && (!open || wide < 4.0);
	if (now) place = uint(placeOf(cube.xy, way) + 1);
	cube.w = min(cube.w, 255u) | way << 8 | place << 9;
	return cube;
}
out uvec4 told;
void main() {
	told = cubeHere();
}
`;

/**
 * Puts the cubes of a picture down in the table of what is known: a point for each block, twice. Those
 * that are seen come after those that one sees through, so that a single block is enough to keep one.
 */
export const keepCubes = {
	vertex: /* glsl */ `
precision highp int;
uniform highp usampler2D uCubes;
uniform int uCount;
${placeOf}
flat out uvec4 vCube;
void main() {
	ivec2 size = textureSize(uCubes, 0);
	vCube = texelFetch(uCubes, ivec2(gl_VertexID % size.x, gl_VertexID / size.x % size.y), 0);
	bool second = gl_VertexID >= size.x * size.y, seen = (vCube.w & 255u) == 0u;
	int place = placeOf(vCube.xy, vCube.w >> 8 & 1u);
	bool none = (vCube.y >> 16 & 31u) == 0u || seen != second;
	gl_PointSize = 1.0;
	gl_Position = none ? vec4(2.0, 2.0, 2.0, 1.0) : vec4((vec2(place % ${knownWide}, place / ${knownWide}) + 0.5) / ${knownWide / 2}.0 - 1.0, 0.0, 1.0);
	vCube.w = vCube.w & 255u | uint(uCount & 0xffff) << 8;
}
`,
	fragment: /* glsl */ `
precision highp int;
flat in uvec4 vCube;
out uvec4 told;
void main() {
	told = vCube;
}
`,
};

const voxel = /* glsl */ `
${blockParts}
${cubeParts}
${shownBy}
uniform highp usampler2D uCubes;
/** How far the eye goes in a 24th of a second, in metres along the world's axes. */
uniform vec3 uPast;
/** The sky is a wall of squares all round, too far off to have sides. */
vec3 skyAt(vec3 ray, vec2 uv) {
	vec3 a = abs(ray);
	float most = max(a.x, max(a.y, a.z));
	float size = exp2(floor(log2(uAngle * uCube) + 0.5));
	vec3 on = ray / most;
	vec3 middle = mix((floor(on / size) + 0.5) * size, sign(ray), step(most, a));
	vec2 at = seenIn(middle);
	vec4 there = outside(at) ? vec4(1.0) : texelFetch(uGathered, blockAt(at), 0);
	return there.a == 0.0 ? there.rgb : texelFetch(uGathered, blockAt(uv), 0).rgb;
}
vec3 vision(vec2 uv) {
	vec3 ray = uOut * vec3(uv * 2.0 - 1.0, 1.0);
	ivec2 id = blockAt(uv), last = textureSize(uCubes, 0) - 1;
	// The nearest of the cubes in the blocks about this pixel.
	uvec4 cube = uvec4(0u);
	float depth = 1e9, size = 1.0;
	vec3 side = vec3(0.0), middle = vec3(0.0);
	for (int i = 0; i < 9; i++) {
		uvec4 one = shownBy(texelFetch(uCubes, clamp(id + ivec2(i % 3, i / 3) - 1, ivec2(0), last), 0));
		if (!isCube(one) || one.xy == cube.xy) continue;
		float wide = sizeOf(levelOf(one));
		vec3 at = middleOf(one, wide), way;
		float from = hitBy(ray, at, wide, way);
		if (from >= depth) continue;
		cube = one;
		depth = from;
		size = wide;
		middle = at;
		side = way;
	}
	/*
	 * Far off, cubes lie closer than blocks, and not all were found. Where a side is seen that has a
	 * cube before it, or nothing, one like it is there.
	 */
	bool between = cube.y == 0u;
	if (side.x + side.z != 0.0) {
		vec3 next = middle + side * size;
		vec2 seen = seenIn(next);
		// What lies beside the picture is as what is seen here.
		vec4 plane = outside(seen) ? texelFetch(uPlanes, id, 0) : planeAt(seen);
		between = plane.w > 0.0 && evenAt(plane) && abs(plane.y) > max(abs(plane.x), abs(plane.z)) && (inPiece(next, size, plane, seen) || outside(seen));
		if (between) side = vec3(0.0, -sign(ray.y), 0.0);
	} else if (between) {
		cube = shownBy(texelFetch(uCubes, id, 0));
		vec4 own = texelFetch(uGathered, id, 0);
		if (own.a == 0.0) return skyAt(ray, uv);
		if (cube.y == 0u) return own.rgb * 0.93;
		vec3 a = abs(texelFetch(uPlanes, id, 0).xyz);
		side = a.y >= max(a.x, a.z) ? vec3(0.0, -sign(ray.y), 0.0) : a.x > a.z ? vec3(1.0, 0.0, 0.0) : vec3(0.0, 0.0, 1.0);
	}
	vec3 colour = colourOf(cube);
	float light = side.y > 0.5 ? 1.08 : side.y < -0.5 ? 0.7 : abs(side.x) > 0.5 ? 0.78 : 0.93;
	float slant = abs(dot(side, normalize(ray)));
	// Of a floor so far off that its cubes are lower than a block only some rows are found, and others in each picture: there it is the mean of all.
	vec4 mean = texelFetch(uGathered, id, 0);
	vec3 facing = texelFetch(uPlanes, id, 0).xyz;
	if (mean.a > 0.0 && (side.y != 0.0 || abs(facing.y) > 0.97 * length(facing))) {
		float high = (between ? uCube : size / (uAngle * depth)) * abs(ray.y) / length(ray) / (uCube * 0.2);
		high = smoothstep(0.7, 1.7, high);
		colour = mix(mean.rgb, colour, high);
		light = mix(1.0, light, high);
	}
	if (between) return min(colour * light, 0.97);
	// A thin seam between one and the next: slight on what is bright, which flying by would else flash.
	float dark = 0.22 * (1.0 - 0.75 * smoothstep(0.35, 0.85, dot(colour, vec3(0.3, 0.6, 0.1))));
	float px = uAngle * depth / size / max(slant, 0.3);
	vec3 rim = 0.5 - abs(ray * depth - middle) / size + abs(side);
	// Those that go nearly half a cube on from one picture to the next, or more, would only flicker.
	vec3 seams = (1.0 - smoothstep(vec3(0.4 * px), vec3(1.6 * px), rim)) * (1.0 - smoothstep(0.2, 0.5, abs(uPast) / size));
	float seam = max(seams.x, max(seams.y, seams.z));
	return min(colour * light * (1.0 - dark * seam * smoothstep(0.5, 0.15, px)), 0.97);
}
`;

/** Whether the cubes of a picture drawn at `last`, in seconds, are still known at `now`: not in one that stands still. */
export const stillKnown = (now: number, last: number | undefined) =>
	last !== undefined && now > last && now - last < 5;
/** How far the eye goes in a 24th of a second, at the pace it came from `before`: the same however long a picture took. */
export const pastOf = (
	eye: readonly number[],
	before: readonly number[],
	seconds: number,
) => eye.map((part, i) => (part - before[i]!) / seconds / 24);
/** What uEra becomes where they are not. */
export const nextEra = (era: number) => (era % 255) + 1;

/** Of each: the pictures made first, in this order, and what is shown; of cubes also what tells them, which has an output of its own. */
export const blockPictures = {
	pixel: { first: [gather(4)], shown: pixel },
	// Its blocks are three pixels wide only.
	voxel: { first: [gather(2), planes], shown: voxel },
} satisfies Record<Blocky, { first: string[]; shown: string }>;
export const cubesPicture = cubes;
