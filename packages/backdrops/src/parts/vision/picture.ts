import { animeCel } from "./anime";
import { blockPictures, cubesPicture, type Blocky } from "./blocks";
import { fireColour, fireParts, fireShown } from "./fire";
import { hologramPicture } from "./hologram";
import type { Vision } from "./kinds";
import { mangaPage, mangaSketch } from "./manga";
import { visionPatterns } from "./patterns";
import { rustPicture } from "./rust";

/**
 * A whole picture painted anew from what it shows and how far off that is. The host puts these
 * before it, and `vUv`:
 *
 * - `vec3 reachAt(vec2 uv)`: from the eye to what is seen there, along the world's axes, in metres;
 * - `bool openAt(vec2 uv)`: nothing but sky there (`reachAt` is then any way out along the ray);
 * - `vec3 shownAt(vec2 uv)`: the picture's own colour there, 0 to 1;
 * - `COVERS_AT(uv)`, a macro, if the picture is laid over another: how much of that it hides there.
 */
const seen = /* glsl */ `
${visionPatterns}
/** One pixel of the picture; and how wide it is seen, in radians. */
uniform vec2 uTexel;
uniform float uAngle;
/** Its pixels to one of the page's: signs and nets are as large on every screen. */
uniform float uPixels;
/** Where the eye is, in two parts: within 512 metres, and the rest. */
uniform vec3 uLow;
uniform vec3 uHigh;
uniform vec3 uAhead;
uniform float uMoment;
/** How much of what is only painted is outlined: on the sky, and on things. */
uniform vec2 uPainted;
/** How far off lines have faded to a third, in metres. */
uniform float uWide;
/** How much of what is behind it a picture hides that is laid over another: all, unless a vision says less. */
float covers = 1.0;
#ifndef COVERS_AT
#define COVERS_AT(uv) 1.0
#endif

float lightAt(vec2 uv) {
	return dot(shownAt(uv), vec3(0.2126, 0.7152, 0.0722));
}
/** One over the depth: on anything flat it changes evenly over the picture. */
float nearAt(vec3 reach) {
	return 1.0 / max(dot(reach, uAhead), 1e-3);
}
struct Seen {
	vec3 reach;
	bool open;
	float far;
	/** How far one goes over it from this pixel to the next, across and up. */
	vec3 dx;
	vec3 dy;
	vec3 facing;
	/** An edge or an outline, 0 to 1. */
	float edge;
};
/** Of the neighbours on either side the one at the more even depth lies on the same thing (Turánszki 2019). */
Seen seenAt(vec2 uv) {
	Seen s;
	s.reach = reachAt(uv);
	s.open = openAt(uv);
	s.far = length(s.reach);
	vec2 t = uTexel;
	vec3 l = reachAt(uv - vec2(t.x, 0.0)), r = reachAt(uv + vec2(t.x, 0.0));
	vec3 d = reachAt(uv - vec2(0.0, t.y)), u = reachAt(uv + vec2(0.0, t.y));
	float k = nearAt(s.reach), kl = nearAt(l), kr = nearAt(r), kd = nearAt(d), ku = nearAt(u);
	s.dx = abs(kl - k) < abs(kr - k) ? s.reach - l : r - s.reach;
	s.dy = abs(kd - k) < abs(ku - k) ? s.reach - d : u - s.reach;
	vec3 n = cross(s.dx, s.dy);
	s.facing = dot(n, n) > 0.0 ? normalize(n) : -s.reach / s.far;
	if (dot(s.facing, s.reach) > 0.0) s.facing = -s.facing;
	// Past a rim the next pixel lies far behind: no farther than a very slanting face would.
	float px = s.far * uAngle;
	s.dx *= min(1.0, 24.0 * px / max(length(s.dx), 1e-6));
	s.dy *= min(1.0, 24.0 * px / max(length(s.dy), 1e-6));
	float bent = abs(kl + kr - 2.0 * k) + abs(kd + ku - 2.0 * k);
	s.edge = s.open ? 0.0 : clamp(bent / k * 6.0 - 0.06, 0.0, 1.0);
	if (s.edge > 0.0) {
		// Grass and leaves are all edges: there each counts for less.
		float busy = 0.0;
		for (int i = 0; i < 4; i++) {
			vec2 o = vec2(i < 2 ? -1.0 : 1.0, i == 0 || i == 3 ? -1.0 : 1.0) * t * 4.0;
			float a = nearAt(reachAt(uv + o)), b = nearAt(reachAt(uv + o * 1.6));
			busy += min(1.0, abs(a - b) / max(max(a, b), 1e-9) * 5.0) * 0.25;
		}
		s.edge *= mix(1.0, 0.38, smoothstep(0.2, 0.8, busy));
	}
	return s;
}
/** The outline of what is only painted: a step in its light, of more than that. */
float paintedAt(vec2 uv, float least) {
	vec2 t = uTexel * 1.2;
	float a = lightAt(uv + vec2(t.x, 0.0)) - lightAt(uv - vec2(t.x, 0.0));
	float b = lightAt(uv + vec2(0.0, t.y)) - lightAt(uv - vec2(0.0, t.y));
	return clamp((length(vec2(a, b)) - least) * 7.0, 0.0, 1.0);
}
float outlineAt(vec2 uv, Seen s) {
	float share = s.open ? uPainted.x : uPainted.y;
	// Things have a grain of their own, which is no outline.
	return share > 0.0 ? max(s.edge, paintedAt(uv, s.open ? 0.017 : 0.09) * share) : s.edge;
}
`;

const code = /* glsl */ `
${seen}
/** 0 to 1: how far the eye has turned towards x; the ground's columns run away from it. */
uniform float uTurn;
/** On the sky they hang all round, a full turn being 1: columns whose width halves fit it with no seam. */
float codeOnSky(vec3 way, float tone) {
	float level = max(length(way.xz), 0.05);
	vec2 at = vec2(atan(way.x, way.z) * 0.15915494 + 0.5, way.y / level * 0.15915494);
	vec2 foot = uAngle * 0.15915494 * vec2(1.0 / level, 1.0 / (level * level));
	return vCode(at, vec2(0.0), foot, 12.0 * uPixels, tone, uMoment * 0.6, 53.0) * (1.0 - smoothstep(0.80, 0.96, abs(way.y)));
}
vec3 vision(vec2 uv) {
	Seen s = seenAt(uv);
	float tone = pow(clamp(lightAt(uv), 0.0, 1.0), 0.85);
	float line = outlineAt(uv, s);
	if (s.open) {
		vec3 way = s.reach / s.far;
		return vCodeColour(codeOnSky(way, tone * mix(0.35, 1.3, uPainted.x)) + line * 0.7);
	}
	float signs = vCodeOn(s.reach + uLow, uHigh, s.facing, s.dx, s.dy, 9.0 * uPixels, tone, uMoment, uTurn);
	return vCodeColour(signs + line * 0.38 * (0.5 + tone));
}
`;

const net = /* glsl */ `
/** Of a net on the world's axes, the lines that lie across what is seen: about forty pixels apart. */
float netOn(Seen s) {
	vec3 foot = max(sqrt(s.dx * s.dx + s.dy * s.dy), vec3(s.far * uAngle * 0.02));
	float px = s.far * uAngle;
	// Seen at a slant the squares grow long, up to eight times, before the lines run together.
	vec3 want = log2(clamp(foot, px, px * 8.0) * 40.0 * uPixels);
	vec3 level = floor(want), over = want - level;
	vec3 low = s.reach + uLow;
	vec3 across = 1.0 - smoothstep(vec3(0.55), vec3(0.90), abs(s.facing));
	vec3 net = vec3(0.0);
	for (int i = 0; i < 2; i++) {
		vec3 cell = exp2(level + float(i));
		vec3 off = abs(fract(vOnNet(low, uHigh, cell) - 0.5) - 0.5) * cell / foot;
		vec3 on = 1.0 - smoothstep(vec3(0.35), vec3(1.25), off);
		on *= smoothstep(vec3(3.0), vec3(9.0), cell / foot);
		// The finer lines go as the next, twice as far apart, are left.
		net = max(net, on * (i == 0 ? 1.0 - over : vec3(1.0)));
	}
	net *= across;
	return max(net.x, max(net.y, net.z));
}
`;

const wireframe = /* glsl */ `
${seen}
${net}
vec3 vision(vec2 uv) {
	Seen s = seenAt(uv);
	float line = outlineAt(uv, s);
	if (s.open) return vLineColour(line * 0.8, 0.5);
	float tone = clamp(lightAt(uv), 0.0, 1.0);
	return vLineColour(max(netOn(s) * (0.35 + 0.45 * tone), line), exp(-s.far / uWide));
}
`;

/** How far something burns of itself, 0 to 1: nothing does, unless the host says so with a macro of its own, as for lava. */
const molten = /* glsl */ `
#ifndef MOLTEN_AT
#define MOLTEN_AT(uv) 0.0
#endif
`;

const flame = /* glsl */ `
${seen}
${molten}
${fireParts}
${fireColour}
${fireShown}
vec3 vision(vec2 uv) {
	vec3 reach = reachAt(uv);
	bool open = openAt(uv);
	float far = length(reach);
	vec3 way = reach / far;
	float near = nearAt(reach);
	float tone = clamp(lightAt(uv), 0.0, 1.0);
	vec4 air = texture2D(uAir, uv);
	float light = air.w;
	// The things themselves: charred, lit by what burns near by, and smouldering here and there.
	float size = exp2(floor(log2(max(far, 0.5)) + 0.5) - 3.0);
	vec3 at = open ? way * 5.0 : (reach + uLow + mod(uHigh, 8192.0)) / size;
	vec3 body = vec3(1.0, 0.24, 0.045) * (0.004 + pow(tone, 1.1) * (0.045 + 1.3 * light));
	if (open) {
		float smoke = vFbm(way * vec3(4.0, 3.0, 4.0) + vec3(0.0, -uMoment * 0.12, uMoment * 0.05));
		body = vec3(1.0, 0.25, 0.05) * (0.006 + smoke * smoke * (0.03 + 0.5 * light) + tone * tone * uPainted.x * 0.6);
	} else {
		// Where it burned, its cracks still glow.
		if (light > 0.08) {
			float crack = pow(1.0 - abs(vFbm(at * 3.0) * 2.0 - 1.0), 6.0);
			body += vSoot(0.35 + 0.3 * light) * 0.25 * crack * smoothstep(0.08, 0.5, light);
		}
		float own = MOLTEN_AT(uv);
		body += mix(vec3(1.0, 0.16, 0.02), vec3(1.0, 0.42, 0.09), own) * own * 1.5;
	}
	// No light, no fire near by: most of a picture is done here.
	if (light < 0.0004) return min(vExposed(body), 0.95);
	// The fire is before it, if what burns is not behind.
	vec2 flame = vFlameAt(uv);
	float before = smoothstep(0.1, 0.4, flame.y / max(near, 1e-9));
	body *= 1.0 - 0.75 * smoothstep(0.30, 0.80, flame.x) * before;
	vec3 sparks = light > 0.04 ? vSparks(uv) : vec3(0.0);
	return min(vExposed(body + vFlameLight(flame.x) * before + sparks), 0.95);
}
`;

/**
 * A figure that is made of embers already (its materials say so), with its flames round it. They rise
 * from its outline, and it is laid over what is behind it: its light hides as much of that as it is bright.
 */
export const burningFigure = /* glsl */ `
${seen}
${fireParts}
${fireColour}
${fireShown}
vec3 vision(vec2 uv) {
	float there = COVERS_AT(uv), around = texture2D(uAir, uv).w;
	// Brought to the screen again below, together with the fire.
	vec3 body = there > 0.0 ? -log(1.0 - pow(min(shownAt(uv), 0.97), vec3(1.35))) : vec3(0.0);
	vec3 fire = vec3(0.0);
	if (around > 0.0004) {
		// Before the figure itself it is thin, or nobody would know the face.
		float thin = openAt(uv) ? 1.0 : 0.22;
		fire = vFlameLight(vFlameAt(uv).x) * thin + vec3(1.0, 0.30, 0.05) * around * 0.22 * thin;
		if (around > 0.04) fire += vSparks(uv) * thin;
	}
	vec3 lit = vExposed(fire);
	covers = 1.0 - (1.0 - there) * (1.0 - clamp(max(lit.r, max(lit.g, lit.b)), 0.0, 1.0));
	// At its rim there is only some of it: that much of the pixel is the figure, the rest fire alone.
	return min(mix(lit, vExposed(body + fire), there) / max(covers, 0.01), 0.97);
}
`;

/** What of a figure burns: its outline, in patches that wander up it, and faintly the rims within it. */
export const figureFuel = /* glsl */ `
${seen}
uniform float uMetre;
vec4 vision(vec2 uv) {
	Seen s = seenAt(uv);
	if (s.open) return vec4(0.0, 0.0, 0.0, 1.0);
	// As wide as goes with the flames, of which uMetre says how large a metre is.
	vec2 wide = 0.012 * uMetre * vec2(uTexel.x / uTexel.y, 1.0);
	float outer = 0.0;
	for (int i = 0; i < 8; i++) {
		float a = float(i) * 0.7853982;
		outer += openAt(uv + vec2(cos(a), sin(a)) * wide) ? 0.25 : 0.0;
	}
	vec3 at = s.reach + uLow;
	float patch_ = smoothstep(0.24, 0.50, vFbm(at * 7.0 - vec3(0.0, uMoment * 0.5, uMoment * 0.35)));
	float spot = smoothstep(0.30, 0.75, vNoise(at * 34.0 - vec3(0.0, uMoment * 1.6, uMoment * 1.1)));
	float fuel = max(min(outer, 1.0), s.edge * 0.3) * patch_ * (0.45 + 0.75 * spot);
	return vec4(fuel, nearAt(s.reach), 0.0, 1.0);
}
`;

/** What burns, and one over its depth: the rims of things and here and there their faces, in patches that wander. */
export const fuelPicture = /* glsl */ `
${seen}
${molten}
vec4 vision(vec2 uv) {
	Seen s = seenAt(uv);
	float size = exp2(floor(log2(max(s.far, 0.5)) + 0.5) - 1.0);
	vec3 at = s.open ? s.reach / s.far * 6.0 : (s.reach + uLow + mod(uHigh, 8192.0)) / size;
	float patch_ = smoothstep(0.32, 0.52, vFbm(at + vec3(0.0, uMoment * 0.05, uMoment * 0.11)));
	float own = MOLTEN_AT(uv);
	if (patch_ == 0.0 && own == 0.0) return vec4(0.0, s.open ? 0.0 : nearAt(s.reach), 0.0, 1.0);
	// It burns from spots, each with a tongue of its own.
	float spot = smoothstep(0.35, 0.75, vNoise(at * 7.0 + vec3(0.0, 0.0, uMoment * 0.9)));
	float fine = smoothstep(0.35, 0.7, vNoise(at * 19.0 - vec3(0.0, uMoment * 0.8, uMoment)));
	float line = outlineAt(uv, s);
	float face = s.open ? 0.0 : 0.5 * (1.0 - smoothstep(0.3, 0.7, abs(s.facing.y)));
	float fuel = max(patch_ * max(line * (0.5 + 0.7 * spot), face * 1.5 * spot * fine), own * spot);
	return vec4(fuel, s.open ? 0.0 : nearAt(s.reach), 0.0, 1.0);
}
`;

/** What dots and cubes are painted from, small, in the order they are made. */
export const blockSteps: Record<Blocky, readonly string[]> = {
	pixel: blockPictures.pixel.first.map((one) => seen + one),
	voxel: blockPictures.voxel.first.map((one) => seen + one),
};

/** What a manga's page and a cel are drawn from: made first, and kept for the next frame. */
export const sketchPicture = seen + mangaSketch;

/** The whole shader that tells the cubes, once those are made; what keeps them is keepCubes (./blocks.ts). */
export const cubesStep = seen + cubesPicture;

/** The last picture of each vision; all but lines, code, light and rust need others made first. */
export const visionPictures: Record<Exclude<Vision, "none">, string> = {
	anime: seen + animeCel,
	manga: seen + mangaPage,
	hologram: seen + net + hologramPicture,
	wireframe,
	code,
	flame,
	pixel: seen + blockPictures.pixel.shown,
	voxel: seen + blockPictures.voxel.shown,
	rust: seen + rustPicture,
};

/** How each is brought to the screen: what glows of it, and from how bright on. */
export const visionBloom: Record<
	Exclude<Vision, "none">,
	{ bloomStrength: number; bloomThreshold: number }
> = {
	anime: { bloomStrength: 0, bloomThreshold: 1 },
	manga: { bloomStrength: 0, bloomThreshold: 1 },
	hologram: { bloomStrength: 0.45, bloomThreshold: 0.5 },
	wireframe: { bloomStrength: 0, bloomThreshold: 1 },
	code: { bloomStrength: 0.5, bloomThreshold: 0.5 },
	flame: { bloomStrength: 0.5, bloomThreshold: 0.45 },
	pixel: { bloomStrength: 0, bloomThreshold: 1 },
	voxel: { bloomStrength: 0, bloomThreshold: 1 },
	rust: { bloomStrength: 0.18, bloomThreshold: 0.8 },
};

/** As vOnNet has it (./patterns). */
const KEPT = 512;
/** The numbers the pictures need of the eye: `eye` in metres in the world, `ahead` the way it looks. */
export function eyeParts(eye: ArrayLike<number>, ahead: ArrayLike<number>) {
	// Exactly a multiple: were it less by a hair, vOnNet would take it for a square further.
	const high = [0, 1, 2].map((i) => Math.floor(eye[i]! / KEPT) * KEPT);
	const level = Math.hypot(ahead[0]!, ahead[2]!) || 1;
	const across = Math.abs(ahead[0]!) / level;
	const t = Math.min(1, Math.max(0, (across - 0.6) / 0.22));
	return {
		low: high.map((part, i) => eye[i]! - part),
		high,
		turn: t * t * (3 - 2 * t),
	};
}
