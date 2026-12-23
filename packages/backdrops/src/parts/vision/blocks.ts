import type { Vision } from "./kinds";

/**
 * A picture made of few large pieces: dots, as in games of old, or cubes. Both are painted from a
 * small picture of the scene, gathered first: for every block of pixels its colour, and how near it
 * is. A block on a rim takes the side that has more of it, so that rims stay sharp.
 *
 * - The dots lie on the screen. No one grid can hold still for near and far at once as the eye goes
 *   forward (Ebert 2026, "Texel Splatting"): the mean of a block's pixels, not one of them, is what
 *   keeps them from sparkling.
 * - The cubes lie in the world. Along each pixel's ray the cells of a net are gone through one by one
 *   (Amanatides and Woo 1987); one is solid where the flat piece of surface seen at its middle passes
 *   through it. So they have sides and corners of their own, and stay where they are as the eye moves.
 */
export type Blocky = Extract<Vision, "pixel" | "voxel">;
export const isBlocky = (vision: Vision): vision is Blocky =>
	vision === "pixel" || vision === "voxel";

/** How high the picture is in dots, about: what a face can still be read by. */
const dotsHigh = 240;
/** How wide a cube is, about, in the page's pixels. */
const cubeWide = 15;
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
/** The flat piece of surface seen at each block: the way it faces, and how near it is. */
uniform sampler2D uPlanes;
/** How much of the picture a block is, each way. */
uniform vec2 uBlock;
/** How wide a cube is to be, in pixels; or, if not 0, in metres, wherever it is. */
uniform float uCube;
uniform float uSize;
/** Where all is as large however far off one would see only fronts: it is looked at from that much aside and above, turned about what is so deep. */
uniform vec3 uLean;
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
/** How large a pixel is that deep, in metres. */
float pixelAt(float depth) {
	return uAngle * mix(depth, 1.0, uLevel);
}
float nearIn(vec2 uv) {
	return openAt(uv) ? 0.0 : nearAt(reachAt(uv)) * KILO;
}
`;

const gather = /* glsl */ `
${blockParts}
vec4 vision(vec2 uv) {
	vec2 from = floor(gl_FragCoord.xy) * uBlock;
	float near[16];
	float least = 1e9, most = 0.0;
	for (int i = 0; i < 16; i++) {
		vec2 at = min(from + (vec2(i & 3, i >> 2) + 0.5) * 0.25 * uBlock, vec2(0.9999));
		near[i] = nearIn(at);
		least = min(least, near[i]);
		most = max(most, near[i]);
	}
	// A rim goes through it: only the larger side counts.
	float between = most > least * 1.12 ? (least + most) * 0.5 : -1.0;
	int front = 0;
	for (int i = 0; i < 16; i++) if (near[i] > between) front++;
	bool ahead = front >= 8;
	vec4 sum = vec4(0.0);
	float count = 0.0;
	for (int i = 0; i < 16; i++) {
		if ((near[i] > between) != ahead) continue;
		vec2 at = min(from + (vec2(i & 3, i >> 2) + 0.5) * 0.25 * uBlock, vec2(0.9999));
		sum += vec4(shownAt(at), near[i]);
		count += 1.0;
	}
	return sum / count;
}
`;

const planes = /* glsl */ `
${blockParts}
vec4 vision(vec2 uv) {
	ivec2 id = ivec2(floor(gl_FragCoord.xy));
	float want = texelFetch(uGathered, id, 0).a;
	if (want == 0.0) return vec4(0.0);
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
	return vec4(seenAt((vec2(id) + best) * uBlock).facing, want);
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
	float l = dotAt(id - ivec2(1, 0)).a, r = dotAt(id + ivec2(1, 0)).a;
	float d = dotAt(id - ivec2(0, 1)).a, u = dotAt(id + ivec2(0, 1)).a;
	// The nearer of two things has the line, one dot wide.
	float rim = me.a > 0.0 ? max(max(me.a - l, me.a - r), max(me.a - d, me.a - u)) / me.a : 0.0;
	float bent = me.a > 0.0 ? (2.0 * me.a - l - r) / me.a : 0.0;
	bent = max(bent, me.a > 0.0 ? (2.0 * me.a - d - u) / me.a : 0.0);
	float line = smoothstep(0.10, 0.30, min(rim, bent) * uKeen);
	vec3 lab = me.rgb * mix(1.0, 0.52, line);
	return ofPalette(lab, id);
}
`;

const voxel = /* glsl */ `
${blockParts}
/** How large the cubes are there: the same all over a patch of eight by eight by eight. */
float cubeAt(vec3 reach) {
	if (uSize > 0.0) return uSize;
	float wide = uAngle * uCube;
	float patch_ = exp2(floor(log2(length(reach) * wide) + 0.5) + 3.0);
	vec3 eye = vOnNet(uLow, uHigh, vec3(patch_));
	vec3 middle = (floor(eye + reach / patch_) + 0.5 - eye) * patch_;
	return exp2(floor(log2(max(length(middle), patch_ * 0.25) * wide) + 0.5));
}
/** Where the eye is on the net of the cubes. Water and roads often lie at height 0: that is within a cube, not between two. */
vec3 eyeOn(float size) {
	return vOnNet(uLow, uHigh, vec3(size)) + vec3(0.0, 0.41, 0.0);
}
vec2 seenIn(vec3 reach) {
	vec3 q = uInto * reach;
	return q.z > 0.0 ? q.xy / mix(q.z, 1.0, uLevel) * 0.5 + 0.5 : vec2(-1.0);
}
/** Whether the surface seen at the middle of a cell goes through it. */
bool solid(vec3 middle, float size) {
	vec2 at = seenIn(middle);
	if (at.x <= 0.0 || at.y <= 0.0 || at.x >= 1.0 || at.y >= 1.0) return false;
	vec4 plane = texelFetch(uPlanes, blockAt(at), 0);
	if (plane.w == 0.0) return false;
	float depth = KILO / plane.w;
	vec3 there = uOut * vec3((at * 2.0 - 1.0) * mix(depth, 1.0, uLevel), depth);
	vec3 a = abs(plane.xyz);
	return abs(dot(plane.xyz, there - middle)) <= 0.5 * size * max(a.x, max(a.y, a.z)) && distance(there, middle) < size * 14.0;
}
struct Cube {
	bool there;
	float size;
	/** Its middle, from the eye. */
	vec3 middle;
	/** The side one looks at, and where on it, 0 to 1. */
	vec3 side;
	vec2 on;
	float depth;
	/** Where in the picture its surface is seen. */
	vec2 seen;
};
/** The first cube on the ray from there, about as deep as the plane; with sure, at the latest the one the surface itself is in. */
Cube cubeOn(vec3 from, vec3 ray, vec4 plane, bool sure) {
	Cube cube;
	float depth = KILO / plane.w;
	float size = cubeAt(from + ray * depth);
	vec3 eye = eyeOn(size);
	vec3 start = eye + from / size;
	vec3 way = ray / size;
	vec3 last = floor(start + way * depth);
	// Over ground seen at a slant the cubes stand up into the ray long before it.
	float back = 1.0 / max(abs(dot(plane.xyz, normalize(ray))), 0.085) + 1.0;
	float z = max(depth - back * size / length(ray), depth * 0.3);
	vec3 p = start + way * z;
	vec3 cell = floor(p);
	vec3 go = sign(way);
	vec3 each = 1.0 / max(abs(way), vec3(1e-9));
	vec3 next = mix(p - cell, cell + 1.0 - p, step(0.0, way)) * each;
	vec3 a = abs(plane.xyz);
	vec3 side = a.y >= max(a.x, a.z) ? vec3(0.0, sign(plane.y), 0.0) : a.x > a.z ? vec3(sign(plane.x), 0.0, 0.0) : vec3(0.0, 0.0, sign(plane.z));
	float gone = 0.0;
	cube.there = false;
	for (int i = 0; i < 18; i++) {
		cube.middle = (cell + 0.5 - eye) * size;
		vec3 off = abs(cell - last);
		cube.seen = seenIn(cube.middle);
		if (solid(cube.middle, size) || (sure && max(off.x, max(off.y, off.z)) < 0.5)) {
			cube.there = true;
			break;
		}
		vec3 least = step(next, min(next.yzx, next.zxy));
		if (least.x > 0.0) least = vec3(1.0, 0.0, 0.0);
		else if (least.y > 0.0) least = vec3(0.0, 1.0, 0.0);
		gone = dot(next, least);
		next += least * each;
		cell += least * go;
		side = -least * go;
	}
	vec3 at = p + way * gone - cell;
	cube.size = size;
	cube.side = side;
	cube.on = side.y != 0.0 ? at.xz : side.x != 0.0 ? at.zy : at.xy;
	cube.depth = z + gone;
	return cube;
}
/**
 * Whether a cell is in a thing by itself: at its surface or a little behind it. Behind something that
 * stands out before the rest, the rest goes on as it does where the ray came by; seen: where that is.
 */
bool within(vec3 middle, vec3 ray, out vec2 seen_) {
	seen_ = seenIn(middle);
	if (seen_.x <= 0.0 || seen_.y <= 0.0 || seen_.x >= 1.0 || seen_.y >= 1.0) return false;
	float depth = dot(middle, uAhead);
	float near = texelFetch(uPlanes, blockAt(seen_), 0).w;
	if (near == 0.0) return false;
	float behind = depth - KILO / near;
	if (behind < 2.5 * uSize) return behind > -0.5 * uSize;
	if (behind > 0.35) return false;
	seen_ = seenIn(middle - ray * (behind + uSize));
	near = texelFetch(uPlanes, blockAt(seen_), 0).w;
	behind = depth - KILO / max(near, 1e-3);
	return near > 0.0 && behind > -0.5 * uSize && behind < 2.5 * uSize;
}
/** The first cube of a thing by itself, looked at from aside and above. */
Cube leaning(vec2 ndc) {
	Cube cube;
	cube.there = false;
	cube.size = uSize;
	vec3 aside = normalize(uOut[0]) * uLean.x - normalize(uOut[1]) * uLean.y;
	vec3 ray = uOut[2] + aside;
	vec3 from = uOut * vec3(ndc, 0.0) - aside * uLean.z;
	const float stride = 0.055;
	float z = uLean.z - 0.5;
	int i = 0;
	for (; i < 18; i++) {
		vec2 at = seenIn(from + ray * (z + stride));
		float near = texelFetch(uPlanes, blockAt(at), 0).w;
		if (near > 0.0 && KILO / near < z + stride + uSize) break;
		z += stride;
	}
	if (i == 18) return cube;
	z -= uSize * 2.0;
	vec3 eye = eyeOn(uSize);
	vec3 way = ray / uSize;
	vec3 p = eye + from / uSize + way * z;
	vec3 cell = floor(p);
	vec3 go = sign(way);
	vec3 each = 1.0 / max(abs(way), vec3(1e-9));
	vec3 next = mix(p - cell, cell + 1.0 - p, step(0.0, way)) * each;
	vec3 side = -uOut[2];
	float gone = 0.0;
	for (i = 0; i < 22; i++) {
		cube.middle = (cell + 0.5 - eye) * uSize;
		if (within(cube.middle, ray, cube.seen)) {
			cube.there = true;
			break;
		}
		vec3 least = next.x <= min(next.y, next.z) ? vec3(1.0, 0.0, 0.0) : next.y <= next.z ? vec3(0.0, 1.0, 0.0) : vec3(0.0, 0.0, 1.0);
		gone = dot(next, least);
		next += least * each;
		cell += least * go;
		side = -least * go;
	}
	vec3 at = p + way * gone - cell;
	cube.side = side;
	cube.on = abs(side.y) > 0.5 ? at.xz : abs(side.x) > 0.5 ? at.zy : at.xy;
	cube.depth = z + gone;
	return cube;
}
/** The colour of the surface in it. */
vec3 colourOf(Cube cube, vec2 uv) {
	vec4 sum = vec4(0.0);
	vec4 it = texelFetch(uGathered, blockAt(cube.seen), 0);
	float near = uLean.z > 0.0 ? it.a : KILO / max(dot(cube.middle, uAhead), 1e-3);
	float unlike = uLean.z > 0.0 ? 0.012 : 0.25;
	vec2 step_ = 0.25 * cube.size / pixelAt(cube.depth) * uTexel;
	for (int i = 0; i < 5; i++) {
		vec2 o = i == 0 ? vec2(0.0) : vec2(i < 3 ? -1.0 : 1.0, (i & 1) == 0 ? -1.0 : 1.0);
		vec4 one = texelFetch(uGathered, blockAt(cube.seen + o * step_), 0);
		if (abs(one.a - near) < near * unlike) sum += vec4(one.rgb, 1.0);
	}
	return sum.a > 0.0 ? sum.rgb / sum.a : texelFetch(uGathered, blockAt(uv), 0).rgb;
}
/** The sky is a wall of squares all round, too far off to have sides. */
vec3 skyAt(vec3 ray, vec2 uv) {
	vec3 a = abs(ray);
	float most = max(a.x, max(a.y, a.z));
	float size = exp2(floor(log2(uAngle * uCube) + 0.5));
	vec3 on = ray / most;
	vec3 middle = mix((floor(on / size) + 0.5) * size, sign(ray), step(most, a));
	vec2 at = seenIn(middle);
	vec4 there = all(greaterThan(at, vec2(0.0))) && all(lessThan(at, vec2(1.0))) ? texelFetch(uGathered, blockAt(at), 0) : vec4(1.0);
	return there.a == 0.0 ? there.rgb : texelFetch(uGathered, blockAt(uv), 0).rgb;
}
vec3 vision(vec2 uv) {
	vec2 ndc = uv * 2.0 - 1.0;
	vec3 ray = uOut * vec3(ndc * (1.0 - uLevel), 1.0);
	vec3 from = uOut * vec3(ndc * uLevel, 0.0);
	vec4 own = texelFetch(uPlanes, blockAt(uv), 0);
	// The cubes of something nearer stand out beyond its rim.
	vec4 front = own;
	for (int i = 0; i < 8; i++) {
		float turn = float(i) * 0.7853982;
		vec2 at = uv + vec2(cos(turn), sin(turn)) * uTexel * uCube * ((i & 1) == 0 ? 0.8 : 0.5);
		if (at.x <= 0.0 || at.y <= 0.0 || at.x >= 1.0 || at.y >= 1.0) continue;
		vec4 one = texelFetch(uPlanes, blockAt(at), 0);
		if (one.w > front.w) front = one;
	}
	Cube cube;
	cube.there = false;
	if (uLean.z > 0.0) cube = leaning(ndc);
	else if (front.w > own.w * 1.1) cube = cubeOn(from, ray, front, false);
	if (!cube.there && own.w > 0.0 && uLean.z == 0.0) cube = cubeOn(from, ray, own, true);
	bare = !cube.there && (own.w == 0.0 || uLean.z > 0.0);
	if (!cube.there) return own.w > 0.0 ? texelFetch(uGathered, blockAt(uv), 0).rgb : skyAt(ray, uv);
	vec3 colour = colourOf(cube, uv);
	float light = cube.side.y > 0.5 ? 1.08 : cube.side.y < -0.5 ? 0.62 : abs(cube.side.x) > 0.5 ? 0.78 : 0.93;
	// A thin seam between one and the next.
	float px = pixelAt(cube.depth) / cube.size / max(abs(dot(cube.side, normalize(ray))), 0.3);
	vec2 rim = min(cube.on, 1.0 - cube.on);
	float seam = 1.0 - smoothstep(0.4 * px, 1.6 * px, min(rim.x, rim.y));
	return min(colour * light * (1.0 - 0.22 * seam * smoothstep(0.5, 0.15, px)), 0.97);
}
`;

/** Of each: the pictures made first, in this order, and what is shown. */
export const blockPictures = { gather, planes, pixel, voxel };
