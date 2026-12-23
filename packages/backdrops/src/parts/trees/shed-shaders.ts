import { common } from "../climate/glsl";
import { createPast, heading, pastGlsl, windGlsl } from "../climate/wind";
import { falls, frame, PERIOD, PLACES, seen, shapes } from "./shed";
import { leafColorFn, num, treeVert } from "./shaders";

/** The rows of `falls` for the shaders: a shape's number picks its own. */
const table = shapes
	.map((shape) => {
		const { speed, many, grown } = falls[shape];
		return `vec4(${[...speed, many, grown].map(num).join(", ")})`;
	})
	.join(", ");
const is = (shape: (typeof shapes)[number]) =>
	`shape < ${num(shapes.indexOf(shape) + 0.5)}`;

/**
 * Petals and leaves on their way down from a tree. Each of a tree's places for them lets one go every PERIOD
 * seconds, from another sprig every time. Where it is follows from how long it has been falling, and from
 * nothing else: it does not jump when the trees are listed anew or the scene's origin is moved.
 */
export const shedVertex = /* glsl */ `
${common}
${treeVert}
${leafColorFn}
${windGlsl}
${pastGlsl(createPast(PERIOD).rows)}
/** The seconds that the wind is late at this tree, what falls (./shed.ts, \`shapes\`), and from how long to how long. */
attribute vec4 aShed;
/** How wide it is for its length. */
attribute float aWide;
uniform highp sampler2D uPlaces;
/** How much each kind lets go now, 0 to 1. */
uniform float uShedding[16];
/** Where the places are in their PERIOD, and how many have gone by. */
uniform float uShedAt;
uniform float uShedGone;
/** Where the wind's waves stand. */
uniform vec3 uGusts;
/** From here on none are seen: nearer than usual where there are too many trees. */
uniform float uShedReach;
uniform float uViewHeight;
varying vec3 vUvShape;
varying vec4 vShed;

const vec4 FALLS[${shapes.length}] = vec4[${shapes.length}](${table});

/** Three numbers from 0 to 1 for the \`use\`th time that this one is asked for some. */
uvec3 stirred(uvec3 v) {
	v = v * 1664525u + 1013904223u;
	v.x += v.y * v.z;
	v.y += v.z * v.x;
	v.z += v.x * v.y;
	v ^= v >> 16u;
	v.x += v.y * v.z;
	v.y += v.z * v.x;
	v.z += v.x * v.y;
	return v;
}
vec3 chances(uvec3 which, uint use) {
	return vec3(stirred(which + uvec3(use << 12u, 0u, 0u)) >> 8u) / 16777216.0;
}

void main() {
	gl_Position = vec4(0.0, 0.0, -2.0, 1.0);
	float shape = aShed.y;
	vec4 fall = FALLS[int(shape + 0.5)];
	if (position.z >= fall.z) return;
	uint tree = floatBitsToUint(aLook.x) ^ (uint(aLook.y + 0.5) * 2654435769u);
	uint place = uint(position.z + 0.5);
	// What is the same every time it lets go: when in the PERIOD, and from how near it is worth drawing.
	vec3 always = chances(uvec3(place, tree, 77u), 0u);
	float at = uShedAt + always.x;
	uvec3 which = uvec3(place, tree, uint(uShedGone + floor(at) + 0.5));
	float age = fract(at) * ${num(PERIOD)};

	// Let go or not: the harder it blew then, the more. A gust has the blossom come down all at once. What
	// has been let go keeps to the weather it was let go in: it neither turns back nor is gone when that changes.
	vec2 then = weatherThen(age);
	float wind = then.x;
	float falling = then.y;
	vec3 waves = uGusts - GUST_RATES * aShed.x;
	float gust = gustThen(waves, age) * wind / 1.5;
	float loose = uShedding[int(aLook.w + 0.5)] * min(1.0, 0.2 + 0.5 * gust * gust);
	vec3 a = chances(which, 1u);
	float there = clamp((loose - a.x) / 0.04, 0.0, 1.0);
	// Fewer of them further off, so that no tree comes in or goes with all it has in the air.
	float off = distance(cameraPosition.xz, (modelMatrix * vec4(aTree.xyz, 1.0)).xz);
	float nearby = mix(1.0, ${num(seen.share)}, smoothstep(${num(seen.all)}, ${num(seen.few)}, off))
		* (1.0 - smoothstep(0.7 * uShedReach, uShedReach, off));
	there *= clamp((nearby - always.y) / 0.08, 0.0, 1.0);
	if (there <= 0.0) return;

	// Out of the middle of a sprig that still has some.
	vec3 b = chances(which, 2u);
	vec3 c = chances(which, 3u);
	vec4 phase = spRow(aLook.w, 0);
	float apart = (own(aLook.y + 0.37) - 0.5) * 1.1;
	float left = ${is("petal")} ? 1.0 : 1.0 - (phase.x + apart * phase.x * (1.0 - phase.x));
	vec4 sprig = texelFetch(uPlaces, ivec2(int(a.y * ${num(PLACES - 0.01)} * clamp(left, 0.02, 1.0)), int(aLook.w + 0.5)), 0);
	vec3 st;
	vec3 p = rotY(varyPoint(sprig.xyz + (b - 0.5) * 2.0 * sprig.w, aLook.y, st), aLook.x) * aTree.w;
	// Down past the tree's foot, in time, and on below it where the land falls away. The ground hides what has
	// reached it, wherever it lies.
	float high = p.y + 3.0;
	float speed = max(mix(fall.x, fall.y, c.x) * (1.0 + 0.2 * falling), high / ${num(PERIOD - 1)});
	float fallen = speed * (age - 0.25 * (1.0 - exp(-4.0 * age)));
	there *= clamp(high + 7.0 - fallen, 0.0, 1.0) * clamp((${num(PERIOD)} - age) * 2.0, 0.0, 1.0);
	if (there <= 0.0) return;
	p.y -= fallen;
	p.xz += vec2(${heading.map(num).join(", ")}) * wind * goneSince(waves, age) * mix(0.65, 0.95, c.y) * (1.0 - exp(-2.0 * age));

	// Each in its own way: which way its tip points, and where its upper side looks.
	float calm = 1.0 - 0.5 * falling;
	float start = c.z * 6.2831853;
	float hand = b.x < 0.5 ? -1.0 : 1.0;
	vec3 way;
	vec3 up;
	vec2 aside;
	if (${is("petal")}) {
		float turn = start + hand * mix(4.0, 9.0, b.y) * calm * age;
		vec3 axis = normalize(vec3(cos(start * 3.0), 0.9 * (b.z - 0.5), sin(start * 3.0)));
		vec3 level = normalize(cross(axis, vec3(0.13, 1.0, 0.07)));
		way = cos(turn) * level + sin(turn) * cross(axis, level);
		up = cross(way, axis);
		float slow = turn * 0.31;
		aside = vec2(cos(slow), sin(slow * 0.83)) * 0.22 * calm;
	} else if (${is("palm")}) {
		float turn = start + hand * mix(1.2, 2.6, b.y) * calm * age;
		up = normalize(vec3(0.5 * cos(turn), 1.0, 0.5 * sin(turn)));
		float about = turn * 1.7 + b.z * 6.28;
		way = normalize(cross(up, vec3(cos(about), 0.0, sin(about))));
		aside = vec2(cos(turn), sin(turn)) * mix(0.2, 0.42, b.z) * calm;
	} else if (${is("fan")}) {
		float turn = start + hand * mix(4.0, 8.0, b.y) * calm * age;
		way = normalize(vec3(0.55 * cos(turn * 0.21), 1.0, 0.55 * sin(turn * 0.21)));
		up = normalize(cross(way, vec3(cos(turn), 0.0, sin(turn))));
		aside = vec2(cos(turn * 0.27), sin(turn * 0.27)) * 0.2 * calm;
	} else {
		float swing = start + mix(2.4, 3.8, b.y) * calm * age;
		vec3 across = vec3(cos(start * 5.0), 0.0, sin(start * 5.0));
		up = normalize(vec3(0.0, 1.0, 0.0) + across * 1.25 * cos(swing));
		way = normalize(cross(up, vec3(-across.z, 0.0, across.x)) + 0.35 * vec3(-across.z, 0.0, across.x));
		aside = across.xz * sin(swing) * 0.32 * calm;
	}
	p.xz += aside * (1.0 - exp(-1.5 * age));
	p.y += 0.12 * calm * sin(start + 2.1 * age) * (1.0 - exp(-age));

	vec3 centre = (modelMatrix * vec4(p + aTree.xyz, 1.0)).xyz;
	// (Most are behind the eye or beside the picture.)
	vec4 middle = projectionMatrix * viewMatrix * vec4(centre, 1.0);
	if (any(greaterThan(abs(middle.xy), vec2(middle.w + 0.6)))) return;
	vec3 toEye = cameraPosition - centre;
	float dist = length(toEye);
	vec3 view = toEye / max(dist, 0.001);
	// Never thinner than two pixels: what is too small to be seen is drawn as large, and fainter.
	float pixel = 2.0 * dist / (projectionMatrix[1][1] * uViewHeight);
	float size = mix(aShed.z, aShed.w, a.z) * aTree.w * mix(1.0, fall.w, smoothstep(2.0, 7.0, dist));
	float drawn = max(size, 2.0 * pixel);
	float wide = max(size * aWide, 2.0 * pixel);
	float share = (size * size * aWide) / (drawn * wide);
	vec3 right = cross(up, way);
	float along = position.y * ${num(1 + frame.before + frame.past)} - ${num(frame.before)};
	float beside = position.x * ${num(frame.aside)};
	vec3 corner = way * (along - 0.5) * drawn + right * beside * 0.5 * wide + up * abs(beside) * 0.16 * wide;
	vec4 world = vec4(centre + corner, 1.0);

	// Lit from either side: by the day it faces, or by what comes through it.
	vec3 n = dot(up, view) < 0.0 ? -up : up;
	float sun = dot(normalize(n + right * position.x * 0.3), uSunDir);
	vec3 light = mix(uGroundAmbient, uSkyAmbient, n.y * 0.3 + 0.6);
	vec3 colour;
	if (${is("petal")}) {
		colour = spRow(aLook.w, 6).rgb * mix(vec3(0.92, 0.79, 0.85), vec3(1.0, 0.95, 0.97), a.z);
		light = mix(light, vec3(dot(light, vec3(0.3, 0.59, 0.11))), 0.5) * 1.25;
		light += uSunColour * uSunStrength * (0.16 + 0.42 * max(sun, 0.0) + 0.34 * max(-sun, 0.0));
	} else {
		float turned = phase.y + apart * phase.y * (1.0 - phase.y);
		colour = leafColour(aLook.w, turned, own(aLook.y), 0.35 * b.z, a.z);
		float through = spRow(aLook.w, 1).w;
		light += uSunColour * uSunStrength * (0.14 + 0.8 * max(sun, 0.0) + (0.3 + through) * max(-sun, 0.0));
	}
	vShed.rgb = fogged(colour * aLook.z * light, dist, view);
	vShed.a = there * pow(share, 0.35) * smoothstep(0.3, 0.9, dist);
	vUvShape = vec3(position.x * 0.5 + 0.5, position.y, shape);
	gl_Position = projectionMatrix * viewMatrix * world;
}
`;

export const shedFragment = /* glsl */ `
uniform sampler2DArray uShapes;
varying vec3 vUvShape;
varying vec4 vShed;
void main() {
	float alpha = texture(uShapes, vec3(vUvShape.xy, floor(vUvShape.z + 0.5))).r * vShed.a;
	if (alpha < 0.01) discard;
	gl_FragColor = vec4(vShed.rgb, alpha);
}
`;
