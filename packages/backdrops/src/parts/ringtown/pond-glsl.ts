/**
 * The lake of the water works: the shared water (../waters) under a ceiling. What it mirrors is worked out
 * from the hall it lies in: its rows of lamps, its glass, its walls, its tanks and the falls.
 */
import { boxVaryings } from "../megacity/box-glsl";
import { streetLight } from "../megacity/light-glsl";
import { tiledNoiseGlsl } from "../noise";
import { waterGlsl } from "../waters";
import { REPEAT, type Water } from "../waters/kinds";
import { bendGlsl, roomLit } from "./bend";
import { aside } from "./falling";
import {
	AREA,
	FALL,
	LAKE,
	RADIUS,
	VAT,
	accents,
	ceilings,
	skylights,
	type District,
} from "./kinds";

const f = (n: number) => n.toFixed(3);
const vec3 = (c: readonly number[]) => `vec3(${c.map(f).join(", ")})`;
const here: District = "water";
const glass = skylights[here];

/** Clean water in a basin, under no more wind than the ring's fans make: ripples a finger high. */
export const basin = {
	wind: { speed: 1.5, fetch: 1500, angle: 0.5 },
	chop: 1,
	cascades: [
		{
			size: REPEAT / 256,
			turn: [1, 0, 1],
			from: 1e9,
			to: 0.56,
			reach: 160,
			lit: 1,
		},
		{
			size: REPEAT / 800,
			turn: [3, 4, 5],
			from: 0.56,
			to: 0.18,
			reach: 60,
			lit: 0.8,
		},
	],
	reach: { near: 90, low: 0.6, far: 200 },
	ripples: { to: 0.05, calm: 0.0006, gust: 0.0016 },
	gusts: [211, 487],
	absorbs: [0.21, 0.085, 0.07],
	deep: [0.016, 0.026, 0.031],
	clear: 12,
	caustics: { cells: [4561, 3571], pace: 0.35, bright: 1.2, sinks: 4 },
	glitter: 0.35,
} satisfies Water;

export const pondFragment = roomLit(/* glsl */ `
${streetLight}
${boxVaryings}
${bendGlsl}
/** How bright the ceiling's lamps burn at that time of day. */
uniform vec3 uHouse;
uniform float uTime;
/** Where the eye is on the water: along the ring from the corner of the noise's tile uNoiseTile. */
uniform vec3 uCam;
uniform ivec2 uNoiseTile;
/** What is so where one looks, set before the water is worked out: its light, the way to the sun over it, and its place: from its area's bulkhead, and towards the lake's back. */
vec3 pondSun, pondSky, pondSunward;
vec2 pondAt;
vec3 linear(vec3 c) { return pow(max(c, vec3(0.0)), vec3(2.2)); }
${tiledNoiseGlsl(REPEAT)}
vec3 noised(vec2 p, int m) { return noisedIn(p, m, uNoiseTile); }
float shows(float wavelength, float footprint) { return 1.0 - smoothstep(0.15, 0.35, footprint / wavelength); }
vec3 sunLight() { return pondSun; }
vec3 skyLight() { return pondSky; }
vec3 ambientOn(vec3 n) { return pondSky * (0.7 + 0.3 * n.y); }
/** A row of lamps under the ceiling, seen over the metres soft. */
float lampRow(float off, float wide, float soft) {
	return min(1.0, 2.0 * wide / (wide + soft)) * smoothstep(wide + soft, max(wide - soft, 0.0), abs(off));
}
vec3 mirrored(vec3 r) {
	// How far to the ceiling, to the walls at both sides, and to the bulkheads.
	float up = (${f(ceilings[here] - LAKE.up)}) / max(r.y, 0.02);
	float side = (r.z > 0.0 ? ${f(LAKE.back)} - pondAt.y : pondAt.y + 6.0) / max(abs(r.z), 1e-3);
	float end = (r.x > 0.0 ? ${AREA}.0 - pondAt.x : pondAt.x) / max(abs(r.x), 1e-3);
	float t = min(up, min(side, end));
	vec3 hit = vec3(pondAt.x, ${f(LAKE.up)}, pondAt.y) + r * t;
	vec2 wide = clamp(fwidth(pondAt.yx + r.zx * up), 0.02, 3.0);
	vec3 seen;
	if (t == up) {
		float in_ = smoothstep(wide.x + 0.1, -wide.x, abs(hit.z - ${f(glass.aside)}) - ${f(glass.half)});
		float rib = lampRow(mod(hit.x + 3.0, 6.0) - 3.0, 0.15, wide.y);
		seen = mix(uRoom * 0.42, mix(vec3(0.05, 0.055, 0.065), uRoom * 0.26, rib), in_);
		float lamps = lampRow(hit.z - 22.0, 0.25, wide.x) + lampRow(hit.z - 26.0, 0.25, wide.x)
			+ lampRow(abs(hit.z - ${f(glass.aside)}) - ${f(glass.half + 0.45)}, 0.17, wide.x);
		seen = mix(seen, uHouse * 0.98, min(lamps, 1.0));
	} else {
		// Pale sheets, darker towards the floor.
		float along = t == side ? hit.x : hit.z;
		seen = uRoom * (0.5 + 0.14 * smoothstep(0.0, 14.0, hit.y)) * (0.94 + 0.06 * step(0.5, fract(along / 9.6)));
	}
	vec2 way = normalize(r.xz + 1e-5);
	float run = max(length(r.xz), 1e-4);
	for (int k = 0; k < ${AREA / VAT.every}; k++) {
		vec2 to = vec2(${f(VAT.from)} + ${f(VAT.every)} * float(k), ${f(VAT.aside)}) - pondAt;
		float near = dot(to, way);
		float miss = abs(to.x * way.y - to.y * way.x);
		if (near < 0.0 || miss > ${f(VAT.radius)}) continue;
		float deep = sqrt(${f(VAT.radius ** 2)} - miss * miss);
		float h = ${f(LAKE.up)} + (near - deep) / run * r.y;
		if (h > ${f(VAT.high)} || (near - deep) / run > t) continue;
		vec3 skin = uRoom * (0.44 + 0.24 * deep / ${f(VAT.radius)});
		skin = mix(skin, uRoom * vec3(0.24, 0.33, 0.39), step(abs(h - 9.0), 0.6));
		seen = mix(skin, ${vec3(accents[here])} * 1.36, step(min(abs(h - 3.55), abs(h - 7.15)), 0.2));
		t = (near - deep) / run;
	}
	for (int k = 0; k < ${AREA / FALL.every}; k++) {
		vec2 to = vec2(${f(FALL.from)} + ${f(FALL.every)} * float(k), ${f(FALL.aside)}) - pondAt;
		float near = dot(to, way);
		if (near < 0.0 || near / run > t || near / run * r.y > ${f(FALL.top)}) continue;
		seen = mix(seen, uRoom * vec3(0.66, 0.73, 0.75), 0.8 * smoothstep(1.7, 0.7, abs(to.x * way.y - to.y * way.x)));
	}
	return linear(seen);
}
/** Its floor: pale tiles, half a metre each, a dark one now and then to count by. */
vec3 bedAt(vec2 p, float depth, float footprint) {
	vec2 q = p / 0.5;
	vec2 to = abs(fract(q) - 0.5);
	float fine = shows(0.5, footprint);
	float seam = smoothstep(0.455, 0.485, max(to.x, to.y)) * fine;
	float own = float(hash2(ivec2(floor(q)) & ${REPEAT * 2 - 1}) & 255u) / 255.0;
	vec3 tile = vec3(0.25, 0.265, 0.265) * (1.0 + 0.16 * (own - 0.5) * fine);
	float lane = smoothstep(0.02, -0.02, abs(mod(p.y, 5.0) - 2.75) - 0.25);
	tile = mix(tile, vec3(0.09, 0.14, 0.16), 0.75 * lane);
	return mix(tile, tile * 0.45, seam);
}
#define uSunDir pondSunward
${waterGlsl(basin)}
#undef uSunDir
void main() {
	if (vNormal.y < 0.5) discard;
	indoors = 1.0;
	float s = vPath.x;
	float ahead = aheadOf(s);
	float open = sign(sectionAt(s).w);
	float bend = ahead / ${f(RADIUS)};
	// (The light and the way to the eye, as they lie to the water there, which the ring has tilted.)
	vec2 on = vec2(cos(bend), sin(bend));
	vec3 toEye = cameraPosition - ringBent(vWorld);
	float dist = length(toEye);
	vec3 view = vec3(dot(toEye.xy, on), dot(toEye.xy, vec2(-on.y, on.x)), toEye.z * open) / dist;
	pondAt = vec2(mod(s, ${AREA}.0), vPath.y * open);
	vec3 up = vec3(0.0, 1.0, 0.0);
	vec3 light = lightAt(s, vPath.y, ${f(LAKE.up)}, up);
	vec3 sunny = sunThrough(s, vPath.y, ${f(LAKE.up)}, up);
	vec3 sunward = sunAt(uAround.x + uAround.y + bend);
	pondSunward = vec3(sunward.xy, sunward.z * open);
	// The tanks stand in their own shade.
	vec2 vat = vec2(mod(pondAt.x - ${f(VAT.from - VAT.every / 2)}, ${f(VAT.every)}) - ${f(VAT.every / 2)}, pondAt.y - ${f(VAT.aside)});
	float shade = 0.45 + 0.55 * smoothstep(${f(VAT.radius)}, ${f(VAT.radius + 2.6)}, length(vat));
	float rim = min(pondAt.y - ${f(LAKE.rim)}, ${f(LAKE.back)} - pondAt.y);
	shade *= 0.6 + 0.4 * smoothstep(0.0, 0.9, rim);
	pondSky = linear(light - sunny) * shade;
	pondSun = max(linear(light - sunny + uSunIn) - linear(light - sunny), vec3(0.0));
	float sun = uSunIn.r > 0.0 ? sunny.r / (uSunIn.r * max(sunward.y, 0.1)) : 0.0;

	Wet w;
	w.at = vec2(ahead + uCam.x, pondAt.y);
	w.laid = w.at;
	w.dx = dFdx(w.at);
	w.dy = dFdy(w.at);
	float footprint = max(abs(w.dx.x) + abs(w.dy.x), abs(w.dx.y) + abs(w.dy.y));
	w.state = gustAt(w.at);
	w.amount = mix(0.3, 0.75, w.state);
	w.depth = ${f(LAKE.deep)};
	// Rings go out from where a fall strikes it, and it is white there.
	vec2 off = vec2(mod(pondAt.x - ${f(FALL.from - aside(FALL.top, LAKE.up))} + ${f(FALL.every / 2)}, ${f(FALL.every)}) - ${f(FALL.every / 2)}, pondAt.y - ${f(FALL.aside)});
	float r = length(off - vec2(0.0, clamp(off.y, -1.3, 1.3)));
	float ring = sin(r * 5.2 - uTime * 6.0) + 0.5 * sin(r * 8.7 - uTime * 7.8 + 1.0);
	w.under = off / max(length(off), 0.1) * ring * 0.075 * exp(-r * 0.24) * smoothstep(0.3, 1.2, r) * shows(1.2, footprint);
	float foam = smoothstep(2.1, 0.2, r + 1.3 * (noise2(w.at * 4.0 + vec2(uTime * 1.3, -uTime)) - 0.5) + 0.7 * (noise2(w.at * 11.0 - uTime * 1.7) - 0.5));
	vec3 colour = waterLit(w, view, dist, footprint, sun);
	// Lamps under its rim shine into it.
	colour += linear(${vec3(accents[here])}) * 0.3 * exp(-1.1 * rim) * (1.0 - pow(1.0 - clamp(view.y, 0.0, 1.0), 5.0)) * step(0.0, rim);
	colour = mix(pow(max(colour, vec3(0.0)), vec3(1.0 / 2.2)), vec3(0.8, 0.86, 0.87) * (0.3 + 0.6 * light), foam * 0.85);
	gl_FragColor = vec4(hazed(colour, dist), 1.0);
}
`);
