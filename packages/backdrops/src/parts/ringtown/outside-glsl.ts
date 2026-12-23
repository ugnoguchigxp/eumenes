import { boxVaryings } from "../megacity/box-glsl";
import { groundNoise, common } from "../climate/glsl";
import { bendGlsl } from "./bend";
import { Kind, LIFT, RING } from "./kinds";
import { Lies, Skin } from "./outside";
import { skyGlsl } from "./space-glsl";

const f = (n: number) => n.toFixed(4);
const is = (skin: keyof typeof Skin) => `skin == ${Skin[skin]}`;

/** From so far behind the eye to so far before it one looks through the ring's own glass into its rooms: they are built there. */
const CLEAR = [-40, 150] as const;

/** The rows of ./outside.ts, each stiff in its place round the ring. */
export const outsideVertex = /* glsl */ `
attribute vec4 aSpot;
attribute vec4 aSize;
attribute vec4 aTint;
/** Where round the ring the eye is, in metres. */
uniform float uStand;
varying vec3 vAt;
varying vec3 vNormal;
varying vec3 vWay;
varying vec3 vWorld;
varying vec4 vSize;
varying vec4 vTint;
/** How it lies (Lies, ./outside.ts). */
varying float vLies;
${bendGlsl}
void main() {
	float off = mod(aSpot.x - uStand + ${f(RING / 2)}, ${f(RING)}) - ${f(RING / 2)};
	vec3 size = aSize.xyz;
	vec3 p = position;
	vec3 n = normal;
#ifdef ROUND
	// Upright its size is thick, high, thick; it is laid down only once it is that long.
	if (aSpot.w > 0.5) size = aSpot.w > 1.5 ? size.xzy : size.yxz;
#endif
	p *= size;
	vAt = p;
	vNormal = n;
	vSize = vec4(size, aSize.w);
	vTint = aTint;
	vLies = aSpot.w;
#ifdef ROUND
	if (aSpot.w > ${f(Lies.across - 0.5)}) {
		p = vec3(p.x, -p.z, p.y - size.y * 0.5);
		n = vec3(n.x, -n.z, n.y);
	} else if (aSpot.w > ${f(Lies.along - 0.5)}) {
		// (Turned, not mirrored, or one would see its inner side.)
		p = vec3(p.y - size.y * 0.5, -p.x, p.z);
		n = vec3(n.y, -n.x, n.z);
	}
#endif
	float a = off / uRing.z;
	vec2 on = vec2(cos(a), sin(a));
	vec2 up = vec2(-on.y, on.x);
	float r = uRing.z - aSpot.y;
	vec2 foot = vec2(uRing.x + r * on.y, uRing.y + uRing.z - r * on.x);
	vWorld = vec3(foot + on * p.x + up * p.y, aSpot.z + p.z);
	vWay = vec3(on * n.x + up * n.y, n.z);
	gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
#ifndef AFAR
	if (abs(aSize.w - ${f(Skin.glazing)}) < 0.5 && off > ${f(CLEAR[0])} && off < ${f(CLEAR[1])}) gl_Position = vec4(0.0, 0.0, -2.0, 1.0);
#endif
}
`;

export const outsideFragment = /* glsl */ `
${common}
${groundNoise}
varying vec3 vAt;
varying vec3 vNormal;
varying vec3 vWay;
varying vec3 vWorld;
varying vec4 vSize;
varying vec4 vTint;
varying float vLies;
uniform vec3 uRoom;
/** The ways to the sun and to the planet from the turning ring. */
uniform vec3 uSunward;
/** The axis, in the scene. */
uniform vec2 uAxis;
uniform vec3 uEarthward;
/** Sheets of metal, large ones of small ones, each a little its own. */
vec3 sheets(vec3 colour, vec2 m, float px, float seed) {
	vec2 large = vec2(6.0, 4.0);
	vec2 small = vec2(1.5, 1.0);
	vec2 a = floor(m / large);
	vec2 b = floor(m / small);
	float seeA = 1.0 - smoothstep(0.8, 3.2, px);
	float seeB = 1.0 - smoothstep(0.2, 0.8, px);
	float pick = hash(vec3(a, seed));
	colour *= 1.0 + seeA * (0.18 * (pick - 0.5) - 0.18 * step(0.94, pick)) + seeB * 0.1 * (hash(vec3(b, seed + 3.0)) - 0.5);
	vec2 toA = min(fract(m / large), 1.0 - fract(m / large)) * large;
	vec2 toB = min(fract(m / small), 1.0 - fract(m / small)) * small;
	float cut = 1.0 - smoothstep(0.05, 0.08 + px, min(toA.x, toA.y));
	float fine = 1.0 - smoothstep(0.012, 0.02 + px, min(toB.x, toB.y));
	colour *= 1.0 - 0.45 * cut * seeA * min(1.0, 0.3 + 0.1 / px) - 0.22 * fine * seeB;
	return colour * (0.86 + 0.28 * noise2(m * 0.16 + seed));
}
void main() {
	int skin = int(vSize.w + 0.5);
	vec3 n = normalize(vNormal);
	vec3 way = normalize(vWay);
	vec3 toEye = cameraPosition - vWorld;
	float dist = length(toEye);
	vec3 view = toEye / dist;
	float seed = floor(vTint.w + 0.5);
	bool flatly = abs(n.y) > 0.5;
	bool ends = abs(n.x) > 0.5;
	vec2 size = flatly ? vSize.xz : vec2(ends ? vSize.z : vSize.x, vSize.y);
	vec2 m = flatly ? vAt.xz + size * 0.5 : vec2((ends ? vAt.z : vAt.x) + size.x * 0.5, vAt.y);
#ifdef ROUND
	if (!flatly) {
		size.x = 3.14159 * vSize.x;
		m.x = (atan(vAt.z, vAt.x) * 0.5 + 1.5708) * vSize.x;
	}
#endif
	// (Where an angle goes round once a step says nothing.)
	float px = min(max(length(dFdx(vWorld)), length(dFdy(vWorld))), 4.0 + dist * 0.004);
	vec3 colour = vTint.rgb;
	float sun = max(dot(way, uSunward), 0.0);
	// The sun; the mirrors at the axis, that send its light down on the ring wherever it is; the planet's light, and what the ring throws back.
	vec3 toAxis = vec3(normalize(uAxis - vWorld.xy + 1e-3), 0.0);
	vec3 mirrors = normalize(toAxis + vec3(0.0, 0.0, 0.55));
	vec3 light = vec3(0.92, 0.88, 0.8) * sun + vec3(0.62, 0.62, 0.61) * max(dot(way, mirrors), 0.0) + vec3(0.09, 0.14, 0.19) * max(dot(way, uEarthward), 0.0) + vec3(0.15, 0.156, 0.166) * (1.0 + 0.3 * dot(way, toAxis));
	float glint = pow(max(dot(reflect(-view, way), uSunward), 0.0), 48.0);
	vec3 shine = vec3(0.0);
	if (${is("lamp")}) {
		gl_FragColor = vec4(colour * 1.5, 1.0);
		return;
	}
	if (${is("beacon")}) {
		gl_FragColor = vec4(colour * (0.25 + 1.6 * smoothstep(0.86, 1.0, sin(uClock * 1.6 + seed))), 1.0);
		return;
	}
	if (${is("glazing")}) {
		// Panes between ribs, what grows and shines below them, and the sky on them.
		vec2 pane = vec2(1.9, 2.4);
		vec2 to = min(fract(m / pane), 1.0 - fract(m / pane)) * pane;
		float see = 1.0 - smoothstep(0.3, 1.1, px);
		float bar = mix(0.16, 1.0 - smoothstep(0.09, 0.12 + px, min(to.x, to.y)), see);
		float below = noise2(m * 0.45 + seed) * 0.6 + noise2(m * 1.3 + seed) * 0.4;
		vec3 room = mix(vec3(0.62), colour, 0.42) * (0.85 + 0.75 * below) * (0.2 + 1.05 * uRoom);
		colour = mix(room, vec3(0.3) * light, bar);
		shine = vec3(1.0, 0.95, 0.85) * glint * 1.6 + vec3(0.06, 0.08, 0.1) * pow(clamp(1.0 - dot(view, way), 0.0, 1.0), 3.0);
		gl_FragColor = vec4(colour + shine, 1.0);
		return;
	}
	if (${is("truss")}) {
		float high = min(size.x, size.y);
		vec2 q = size.x > size.y ? m : m.yx;
		float thick = high * 0.11;
		float run = abs(fract(q.x / (high * 2.0)) * 2.0 - 1.0) * high;
		float bar = min(min(q.y, high - q.y), min(abs(run - q.y) * 0.72, min(fract(q.x / high), 1.0 - fract(q.x / high)) * high));
		if (px < thick * 1.6 && bar > thick) discard;
		colour *= light * mix(1.0, 0.55, smoothstep(thick * 0.8, thick * 1.6, px));
		gl_FragColor = vec4(colour, 1.0);
		return;
	}
	if (${is("fins")}) {
		float see = 1.0 - smoothstep(0.12, 0.4, px);
		colour *= 0.86 + 0.2 * step(0.3, fract(m.x / 0.6)) * see;
		colour *= 1.0 - 0.4 * (1.0 - smoothstep(0.05, 0.1 + px, abs(fract(m.y / 2.6) - 0.5) * 2.6)) * (1.0 - smoothstep(0.5, 1.6, px));
	} else if (${is("cells")}) {
		vec2 cell = vec2(1.6, 2.4);
		vec2 to = min(fract(m / cell), 1.0 - fract(m / cell)) * cell;
		float see = 1.0 - smoothstep(0.3, 1.2, px);
		colour *= 0.85 + 0.3 * hash(vec3(floor(m / cell), seed)) * see;
		colour = mix(colour, vec3(0.42, 0.44, 0.46), mix(0.1, 1.0 - smoothstep(0.05, 0.07 + px, min(to.x, to.y)), see));
		shine = vec3(1.0, 0.95, 0.86) * glint * 0.9;
	} else {
		colour = sheets(colour, m, px, seed);
		shine = vec3(1.0, 0.95, 0.88) * glint * 0.1;
		if (${is("windows")} && !flatly) {
			// Storeys from the top down, dark bands between, and here and there somebody in.
			vec2 room = vec2(2.8, 3.6);
			vec2 q = vec2(m.x, size.y - m.y - 0.9) / room;
			vec2 at = fract(q);
			float in_ = step(0.0, q.y) * step(1.2, min(m.x, size.x - m.x)) * step(0.3, hash(vec3(floor(q.y), seed, 4.0)));
			float see = 1.0 - smoothstep(0.35, 1.3, px);
			float soft = px / 2.8;
			float pane = smoothstep(0.2 - soft, 0.2 + soft, at.x) * smoothstep(0.8 + soft, 0.8 - soft, at.x) * smoothstep(0.24 - soft, 0.24 + soft, at.y) * smoothstep(0.7 + soft, 0.7 - soft, at.y);
			pane = mix(0.26, pane, see) * in_;
			float lit = mix(0.42, step(0.58, hash(vec3(floor(q), seed))), see);
			vec3 glow = mix(vec3(0.95, 0.76, 0.5), vec3(0.72, 0.84, 0.92), step(0.7, hash(vec3(seed, 2.0, 1.0))));
			colour = mix(colour, vec3(0.06, 0.07, 0.085), pane);
			shine += glow * pane * lit * 0.78;
		}
	}
	// What stands close shades what lies below it.
	light *= vLies > 1.5 ? 1.0 : vLies > 0.5 ? 0.86 + 0.14 * dot(way, toAxis) : flatly ? 1.0 : 0.72 + 0.28 * smoothstep(9.0, 0.0, size.y - m.y);
	gl_FragColor = vec4(colour * light + shine, 1.0);
}
`;

/** All that is not in the ring: the stars and the planet, wherever nothing else is. */
export const backdropVertex = /* glsl */ `
varying vec3 vRay;
void main() {
	vec4 far = inverse(projectionMatrix) * vec4(position.xy, 1.0, 1.0);
	vRay = transpose(mat3(viewMatrix)) * (far.xyz / far.w);
	gl_Position = vec4(position.xy, 0.9999995, 1.0);
}
`;
export const backdropFragment = /* glsl */ `
${common}
${groundNoise}
${skyGlsl}
varying vec3 vRay;
void main() {
	gl_FragColor = vec4(skyFrom(normalize(vRay), uAround.x + uAround.y), 1.0);
}
`;

/** The panes one looks through, with ./wall-glsl.ts's vertices: a little of the room on them, dust, and their frames. */
export const paneFragment = /* glsl */ `
${common}
${groundNoise}
${boxVaryings}
varying vec3 vWorld;
uniform vec3 uRoom;
void main() {
	if (abs(vSize.w - ${f(Kind.glass)}) > 0.5) discard;
	vec3 n = normalize(vNormal);
	bool flatly = abs(n.y) > 0.5;
	bool along = abs(n.z) > 0.5;
	vec2 size = flatly ? vSize.xz : vec2(along ? vSize.x : vSize.z, vSize.y);
	vec2 m = flatly ? vAt.xz + size * 0.5 : vec2((along ? vAt.x : vAt.z) + size.x * 0.5, vAt.y);
	vec2 fw = max(fwidth(m), vec2(1e-4));
	vec3 view = normalize(vWorld - cameraPosition);
	float grazing = pow(max(1.0 - abs(dot(view, normalize(vFace))), 0.0), 4.0);
	// Its bars: a stout one round it, a thin one every other metre and a half or so.
	// (The tanks' panes have the stout one only.)
	vec2 parts = vBend.y > 0.5 ? vec2(1.0) : max(floor(size / 2.6 + 0.5), 1.0);
	vec2 part = size / parts;
	vec2 to = min(m, size - m);
	vec2 in_ = min(fract(m / part), 1.0 - fract(m / part)) * part;
	vec2 bar = max(1.0 - smoothstep(vec2(0.07), vec2(0.08) + fw, to), 1.0 - smoothstep(vec2(0.022), vec2(0.03) + fw, in_));
	float frame = max(bar.x, bar.y);
	vec3 sheen = uRoom * (0.014 + 0.2 * grazing) * (0.65 + 0.7 * noise2(m * 0.7));
	float dull = 0.05 + 0.3 * grazing;
	if (vBend.y > ${f(LIFT - 0.5)}) {
		// The two rows of lamps under the ceiling lie on it as long gleams, and it is a little green on edge.
		vec3 back = reflect(view, normalize(vFace));
		float row = abs(abs(back.z) / max(back.y, 0.02) - 0.75);
		float gleam = smoothstep(0.16, 0.05, row) * step(0.0, back.y) + 0.35 * smoothstep(0.75, 0.2, row) * step(0.0, back.y);
		sheen = uRoom * vec3(0.86, 0.97, 0.98) * (0.55 + 0.6 * gleam);
		dull = 0.08 + 0.4 * grazing + 0.3 * gleam;
	}
	gl_FragColor = vec4(mix(sheen, vec3(0.2, 0.205, 0.215) * (0.12 + uRoom), frame), mix(dull, 1.0, frame));
}
`;
