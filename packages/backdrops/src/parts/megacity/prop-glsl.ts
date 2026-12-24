import { LAMP_ARM, LAMPS, LAP, LOOP } from "./kinds";
import { GLOW_HIGH, streetLight } from "./light-glsl";
import { Stuff } from "./load";

/** What lies behind counts as so many times further off. */
export const BEHIND = 3;

/**
 * The modelled things (./load.ts), each put up where its block has it (./kinds.ts, `PropPlace`). Between
 * the two distances of `uMorph` each corner goes over to its place on the plainer shape (./morph.ts).
 */
export const propVertex = /* glsl */ `
attribute vec4 aPaint;
attribute vec4 aLook;
attribute vec3 aPositionTo;
attribute vec3 aNormalTo;
attribute vec4 aPaintTo;
attribute vec4 aLookTo;
uniform float uHere;
uniform vec2 uMorph;
/** The place and the turn; the scale and s; the paint and u. */
attribute vec4 aPlace;
attribute vec4 aScale;
attribute vec4 aTint;
varying vec3 vWorld;
varying vec3 vOwn;
/** The way it faces, on the thing itself and in the world. */
varying vec3 vPlain;
varying vec3 vFace;
varying vec4 vPaint;
varying vec3 vTint;
/** How much it shines, how open it lies, how much its own lamps light it, and how cool those are. */
varying vec4 vLook;
flat varying int vStuff;
varying vec2 vMiddle;
varying vec2 vAside;
#ifdef FOLLOWS
uniform highp sampler2D uSection;
vec4 row(float s, int at) {
	return texelFetch(uSection, ivec2(int(mod(s, ${LOOP}.0)), at), 0);
}
float ground(float s) {
	float i = floor(s);
	return mix(row(i, 0).z, row(i + 1.0, 0).z, s - i);
}
#endif
void main() {
	float ahead = mod(aScale.w - uHere + ${LAP * 1.5}.0, ${LAP}.0) - ${LAP / 2}.0;
	float plainer = smoothstep(uMorph.x, uMorph.y, max(ahead, -${BEHIND}.0 * ahead));
	vec3 p = mix(position, aPositionTo, plainer) * aScale.xyz;
	vec3 n = normalize(mix(normal, aNormalTo, plainer) / aScale.xyz + 1e-6);
	float c = cos(aPlace.w);
	float t = sin(aPlace.w);
	vec3 off = vec3(p.x * c + p.z * t, p.y, p.z * c - p.x * t);
#ifdef FOLLOWS
	// It goes up and down with the road.
	float heading = row(floor(aScale.w), 2).x;
	off.y += ground(aScale.w + dot(off.xz, vec2(cos(heading), sin(heading)))) - ground(aScale.w);
#endif
	vPlain = n;
	vFace = vec3(n.x * c + n.z * t, n.y, n.z * c - n.x * t);
	vOwn = p;
	// What it is of changes at once, halfway; colours only go over from like to like.
	vec4 look = vec4(plainer < 0.5 ? aLook.x : aLookTo.x, mix(aLook.yzw, aLookTo.yzw, plainer));
	// (Of a picture's stuff the paint says where in it one is: that goes over to no colour.)
	bool alike = floor(aLook.x + 0.01) == floor(aLookTo.x + 0.01) || (floor(aLook.x + 0.01) != ${Stuff.picture}.0 && floor(aLookTo.x + 0.01) != ${Stuff.picture}.0);
	vPaint = mix(aPaint, aPaintTo, alike ? plainer : step(0.5, plainer));
	vTint = aTint.rgb;
	vStuff = int(look.x + 0.01);
	vLook = vec4((look.x - float(vStuff)) * 16.0 / 15.0, look.yzw);
	vMiddle = vec2(aScale.w, aTint.w);
	vAside = off.xz;
	vWorld = (modelMatrix * vec4(off + aPlace.xyz, 1.0)).xyz;
	gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
}
`;

const is = (stuff: keyof typeof Stuff) => `vStuff == ${Stuff[stuff]}`;

/** What the street looks like in a thing's shining face. */
const mirrored = /* glsl */ `
vec3 streetIn(vec3 ray, vec2 way, float s, float u, float h, float rough) {
	float along = dot(ray.xz, way);
	float across = dot(ray.xz, vec2(-way.y, way.x));
	vec4 here = sectionAt(s);
	float side = step(0.0, across);
	float gap = max(side > 0.5 ? here.y - u : u + here.x, 0.3);
	float t = min(gap / max(abs(across), 0.05), 45.0);
	float up = h + ray.y * t;
	float lod = clamp(log2(max(t * rough * 1.3, 0.1) * 4.0), 0.0, 6.0);
	vec3 wall = wallLight(side, s + along * t, max(up, 0.2), lod) * 2.3 * mix(0.35, 1.0, lampsOn()) + uFill * 0.07;
	vec3 below = uFill * 0.05 + wallLight(side, s + along * t * 0.4, 1.6, 4.0) * 0.45 * mix(0.35, 1.0, lampsOn());
	float soft = 0.25 + rough * 2.5;
	vec3 seen = mix(below, wall, smoothstep(-soft, soft, up));
	vec3 over = mix(skyAt(vec3(ray.x, max(ray.y, 0.02), ray.z)) + uHaze * 0.3 * lampsOn(), airThere(), indoors);
	vec2 top = mix(vec2(${GLOW_HIGH - 4}.0, ${GLOW_HIGH + 14}.0), vec2(11.0, 14.0), indoors);
	seen = mix(seen, over, smoothstep(top.x, top.y, up));
	// The street lamps, one every ${LAMPS} m.
	if (ray.y > 0.05 && abs(here.w) < 7.5) {
		float k = (5.2 - h) / ray.y;
		float s1 = s + along * k;
		float ds = s1 - ${LAMPS}.0 * floor(s1 / ${LAMPS}.0 + 0.5);
		float du = u + across * k - sign(here.w) * (lampRow(here) - ${LAMP_ARM.toFixed(2)});
		float wide = 0.12 + k * rough * 0.7;
		seen += lampColour * 3.2 * lampsOn() * exp(-(ds * ds + du * du) / (wide * wide)) * min(1.0, 0.16 / (wide * wide)) * step(0.0, k);
	}
	return seen;
}
`;

export const propFragment = /* glsl */ `
${streetLight}
uniform sampler2D uArt;
varying vec3 vOwn;
varying vec3 vPlain;
varying vec3 vFace;
varying vec4 vPaint;
varying vec3 vTint;
varying vec4 vLook;
flat varying int vStuff;
varying vec2 vMiddle;
varying vec2 vAside;
${mirrored}
/** 'n' leaning by the slope of a height that is known at every picture element. */
vec3 bumped(vec3 n, float high) {
	vec3 dx = dFdx(vWorld);
	vec3 dy = dFdy(vWorld);
	vec3 r1 = cross(dy, n);
	vec3 r2 = cross(n, dx);
	float det = dot(dx, r1);
	vec3 slope = sign(det) * (dFdx(high) * r1 + dFdy(high) * r2);
	return normalize(max(abs(det), 1e-9) * n - slope);
}
void main() {
	vec3 view = cameraPosition - vWorld;
	float dist = length(view);
	view /= dist;
	vec3 plain = normalize(vPlain);
	vec3 face = normalize(vFace);
	vec2 way = wayAt(vMiddle.x);
	float s = vMiddle.x + dot(vAside, way);
	float u = vMiddle.y + dot(vAside, vec2(-way.y, way.x));
	float h = vWorld.y - groundAt(s, u);
	indoors = indoorsAt(s, h);
	float fine = 1.0 - smoothstep(7.0, 20.0, dist);
	float close = 1.0 - smoothstep(2.5, 8.0, dist);

	vec3 own = vPaint.rgb * mix(vec3(1.0), vTint, vPaint.a);
	bool flatly = abs(plain.y) > 0.6;
	vec2 at = flatly ? vOwn.xz : vec2(vOwn.x + vOwn.z, vOwn.y);
	vec2 from = vMiddle * vec2(0.13, 0.29);
	vec4 dirt = texture2D(uGrime, at / 1.7 + from);
	vec4 small = texture2D(uGrime, at / 0.43 + from.yx);
	// How sharply the face turns here: the bevels and brims, where paint goes first.
	float curve = length(fwidth(vPlain)) / max(length(fwidth(vOwn)), 1e-5);
	float brim = smoothstep(26.0, 70.0, curve) * fine;

	float rough = 0.5;
	float metal = 0.0;
	float shiny = 1.0;
	float high = 0.0;
	float soiled = 1.0;
	float through = 0.0;
	if (${is("paint")}) {
		rough = 0.36 + 0.3 * dirt.r;
		// Rust in runs from above, where a face is old; chips along the brims with bare metal in them.
		float old = smoothstep(0.5, 0.78, texture2D(uGrime, at / 4.3 + from.yx).r);
		float run = smoothstep(0.62, 0.9, dirt.b) * (flatly ? 0.35 : 1.0) * old;
		own = mix(own, vec3(0.4, 0.25, 0.17) * (0.7 + 0.6 * small.r), run * 0.62);
		float chip = smoothstep(0.52, 0.6, small.r * 0.75 + dirt.a * 0.25 + 0.16 * brim) * max(brim, 0.55 * smoothstep(0.66, 0.74, dirt.r));
		own = mix(own, mix(vec3(0.42, 0.4, 0.4), vec3(0.34, 0.22, 0.16), old), chip * 0.8);
		own *= 1.0 + 0.22 * brim;
		rough = mix(rough, 0.6, max(run, chip));
		high = (small.g - 0.5) * 0.00018 - chip * 0.0012;
	} else if (${is("metal")}) {
		metal = 0.85;
		rough = 0.34 + 0.34 * dirt.r;
		float brushed = texture2D(uGrime, vec2(at.x / 0.6 + at.y / 0.05, at.y / 0.9)).b;
		own *= 0.93 + 0.14 * brushed + 0.3 * brim;
		own = mix(own, vec3(0.36, 0.23, 0.16), smoothstep(0.6, 0.85, dirt.r) * 0.5);
		high = (small.g - 0.5) * 0.00012;
	} else if (${is("steel")}) {
		metal = 1.0;
		rough = 0.14 + 0.2 * smoothstep(0.35, 0.8, dirt.r);
		soiled = 0.5;
	} else if (${is("wood")} || ${is("woodUp")}) {
		vec2 grain = ${is("wood")} ? vec2(vOwn.y + vOwn.z * 1.3, vOwn.x) : vec2(vOwn.x + vOwn.z * 1.3, vOwn.y);
		float bend = (texture2D(uGrime, grain.yx / 1.3).r - 0.5) * 0.05;
		float wide = texture2D(uGrime, vec2((grain.x + bend) / 0.5, grain.y / 3.1)).b;
		float thin = texture2D(uGrime, vec2((grain.x + bend) / 0.11, grain.y / 1.9)).b;
		own *= 0.56 + 0.55 * wide + 0.34 * mix(0.5, thin, fine);
		own = mix(own, own * vec3(1.25, 1.18, 1.1), brim * 0.6);
		rough = 0.42 + 0.3 * wide;
		high = (thin - 0.5) * 0.0009;
	} else if (${is("cloth")}) {
		rough = 0.95;
		shiny = 0.35;
		through = 0.55;
		vec2 thread = vOwn.xy * 520.0 + vOwn.z * 260.0;
		own *= 1.0 + 0.12 * sin(thread.x) * sin(thread.y) * close;
		own *= 0.8 + 0.4 * dirt.r;
		high = (dirt.r - 0.5) * 0.004;
	} else if (${is("plastic")}) {
		rough = 0.26 + 0.24 * dirt.r;
		soiled = 0.6;
	} else if (${is("rubber")}) {
		rough = 0.72;
		shiny = 0.6;
		soiled = 0.7;
	} else if (${is("glass")}) {
		rough = 0.06;
		shiny = 1.5;
		soiled = 0.25;
		own *= 0.72 + 0.5 * max(dot(view, face), 0.0);
	} else if (${is("leaf")}) {
		rough = 0.5;
		shiny = 0.55;
		soiled = 0.3;
		through = 0.5;
		own = mix(own, uEvergreen * (0.55 + 0.9 * vPaint.g), 0.55);
	} else if (${is("picture")}) {
		vec4 picture = texture2D(uArt, vec2(vPaint.r, 1.0 - vPaint.g));
		if (picture.a < 0.5) discard;
		own = picture.rgb;
		rough = vLook.x > 0.2 ? 0.16 : 0.45;
		soiled = vLook.x > 0.2 ? 0.2 : 0.8;
	} else {
		rough = 0.88;
		shiny = 0.6;
		own *= 0.78 + 0.32 * small.r + 0.24 * small.g;
		own *= 1.0 + 0.14 * brim;
		high = (small.r - 0.5) * 0.002 + (small.g - 0.5) * 0.0016;
	}
	if (fine > 0.0) face = bumped(face, high * fine);

	float worn = 0.8 + 0.34 * dirt.r + 0.09 * (dirt.b - 0.5) * (flatly ? 0.3 : 1.0) + (0.1 * (small.g - 0.5) + 0.26 * (dirt.a - 0.5)) * fine;
	own *= mix(1.0, worn, soiled);
	// Dirt stays in the corners.
	float open = vLook.y;
	own *= mix(vec3(1.0), mix(vec3(0.66, 0.6, 0.55), vec3(1.0), smoothstep(0.15, 0.7, open)), soiled * 0.75);
	// And splashes up from the ground.
	own *= 1.0 - 0.34 * soiled * (1.0 - smoothstep(0.0, 0.35 + 0.3 * dirt.r, h)) * (0.6 + 0.8 * small.r);
	float shade = mix(0.16, 1.0, open);

	float film = uWet * (1.0 - coverAt(s).x) * smoothstep(-0.4, 0.7, face.y) * smoothstep(0.25, 0.7, open);
	own *= 1.0 - 0.22 * film * (1.0 - metal);
	rough = mix(rough, 0.09, 0.75 * film);

	vec3 light = lightAt(s, u, h, face);
	if (through > 0.0) light = mix(light, max(light, lightAt(s, u, h, -face)), through);
	light *= shade;
	vec3 lampOwn = mix(vec3(0.94, 0.75, 0.52), vec3(0.7, 0.8, 0.84), vLook.w) * mix(0.35, 1.0, lampsOn());
	light += lampOwn * vLook.z * 1.55;
	vec3 colour = own * light * (1.0 - 0.72 * metal);

	float facing = max(dot(view, face), 0.0);
	vec3 first = mix(vec3(0.045 * shiny + 0.03 * film), own * 1.35, metal);
	vec3 glint = first + (max(vec3(1.0 - rough), first) - first) * pow(1.0 - facing, 5.0) * shiny;
	vec3 ray = reflect(-view, face);
	vec3 seen = streetIn(ray, way, s, u, h, rough) * smoothstep(0.05, 0.75, open);
	// Its own lamps hang over it; and the sun.
	seen += lampOwn * vLook.z * pow(max(ray.y * 0.8 + 0.2, 0.0), mix(24.0, 3.0, rough)) * mix(3.2, 0.9, rough);
	float sun = max(dot(ray, uSunDir), 0.0);
	if (uSunlight.r > 0.0 && sun > 0.6)
		seen += uSunlight * pow(sun, 2.0 / (rough * rough * rough + 0.002)) * min(0.5 / (rough * rough + 0.02), 9.0) * overRoofs(s, u, h, way) * (1.0 - shadowAt(vWorld, face)) * (1.0 - indoors);
	colour += seen * glint;

	colour = snowed(colour, light, face, s);
	// By day a lamp is only a pale pane; at night its middle is the brightest.
	vec3 shine = own * mix(0.55, 1.25 + 0.55 * facing * smoothstep(0.8, 1.0, vLook.x), lampsOn());
	colour = mix(colour, shine + seen * glint * 0.5, vLook.x * mix(0.45, 1.0, lampsOn()));
	gl_FragColor = vec4(hazed(colour, dist), 1.0);
}
`;

/** Steam: a card turned to the eye about the upright, its soft puffs going up. */
export const steamVertex = /* glsl */ `
/** The place, and how high it gets; a number of its own. */
attribute vec4 aVent;
attribute float aSeed;
varying vec3 vWorld;
varying vec2 vAcross;
varying float vSeed;
void main() {
	vec3 foot = (modelMatrix * vec4(aVent.xyz, 1.0)).xyz;
	vec2 away = normalize(foot.xz - cameraPosition.xz + 1e-4);
	float wide = aVent.w * 0.75;
	vWorld = foot + vec3(-away.y * position.x * wide, position.y * aVent.w, away.x * position.x * wide);
	vAcross = vec2(position.x + 0.5, position.y);
	vSeed = aSeed;
	gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
}
`;
export const steamFragment = /* glsl */ `
${streetLight}
uniform vec3 uSteam;
varying vec2 vAcross;
varying float vSeed;
void main() {
	float dist = length(cameraPosition - vWorld);
	float up = vAcross.y;
	// It widens and leans as it goes up.
	float lean = (noise2(vec2(uClock * 0.13 + vSeed, up * 1.7)) - 0.5) * 0.45 * up;
	float from = abs(vAcross.x - 0.5 - lean) / (0.1 + 0.34 * up);
	vec2 puff = vec2(vAcross.x * 2.6 + vSeed, up * 2.3 - uClock * 0.42);
	float thick = fbm2(puff + 0.6 * noise2(puff * 1.7));
	float there = smoothstep(1.0, 0.15, from) * smoothstep(0.34, 0.72, thick + 0.22 * (1.0 - up));
	// No hard line where it meets the ground, the top of the card or the eye.
	there *= smoothstep(0.0, 0.12, up) * smoothstep(1.0, 0.45, up) * smoothstep(1.5, 5.0, dist) * smoothstep(60.0, 40.0, dist);
	gl_FragColor = vec4(hazed(uSteam, dist), there * 0.6);
}
`;

/** The city's own light in the air before the open sky, most of it low down. */
export const urbanVertex = /* glsl */ `
varying vec3 vRay;
void main() {
	vec4 far = inverse(projectionMatrix) * vec4(position.xy, 1.0, 1.0);
	vRay = transpose(mat3(viewMatrix)) * (far.xyz / far.w);
	gl_Position = vec4(position.xy, 0.9999, 1.0);
}
`;
export const urbanFragment = /* glsl */ `
uniform vec3 uUrban;
varying vec3 vRay;
void main() {
	gl_FragColor = vec4(uUrban * (1.0 - 0.65 * smoothstep(0.0, 0.6, normalize(vRay).y)), 1.0);
}
`;
