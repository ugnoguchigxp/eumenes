/**
 * How the fish of a shoal are drawn (./three.ts), one draw for each kind; `light` is the theme's, for
 * it alone knows the water they swim in.
 */
export type ShoalLight = {
	/** Holds `void fishLight(vec3 world, vec3 fromEye)`: what is worked out for each corner of a body, handed on in varyings of its own. */
	vertex: string;
	/** Holds `vec4 fishLit(Fish fish, vec3 fromEye)`: the colour on the screen. */
	fragment: string;
};

/**
 * A wave runs down the body, half its height at each place 0.05 - 0.13 s + 0.28 s² of its length (Di
 * Santo and others 2021), every cross-section turned with it; in a turn the body curves and leans.
 */
export const shoalVertex = (light: string) => /* glsl */ `
${light}
attribute vec3 aBody;
attribute vec4 aAt;
attribute vec4 aWay;
attribute vec4 aSwim;
varying vec3 vNormal;
varying vec3 vBody;
varying float vOwn;
varying vec3 vFromEye;
varying float vLong;
void main() {
	float s = aBody.x;
	float beat = aSwim.z;
	float turn = aSwim.x;
	float wave = 6.2831853 * s / 0.96 - aWay.w;
#ifdef TUNA
	// A tuna holds its body still and beats its tail alone.
	float tall = 0.11 * s * s * s * s * beat;
	float grows = 0.44 * s * s * s * beat;
#else
	float tall = 0.5 * (0.05 - 0.13 * s + 0.28 * s * s) * beat;
	float grows = 0.5 * (-0.13 + 0.56 * s) * beat;
#endif
	float back = s - 0.3;
	float side = tall * sin(wave) - 0.5 * turn * back * back;
	float slope = tall * 6.545 * cos(wave) + grows * sin(wave) - turn * back;
	// Each cross-section moved aside and turned with the wave: the body keeps its length.
	float c = 1.0 / sqrt(1.0 + slope * slope);
	float k = slope * c;
	vec3 p = vec3(position.x + position.z * k, position.y, side + position.z * c);
	vec3 n = vec3(normal.x * c + normal.z * k, normal.y, normal.z * c - normal.x * k);
	// It leans into its turn, and rolls a little with each beat.
	float lean = aSwim.y + 0.05 * sin(wave - 1.0);
	float lc = cos(lean);
	float ls = sin(lean);
	p.yz = vec2(p.y * lc - p.z * ls, p.y * ls + p.z * lc);
	n.yz = vec2(n.y * lc - n.z * ls, n.y * ls + n.z * lc);
	vec3 f = normalize(aWay.xyz);
	vec3 r = normalize(cross(f, vec3(0.0, 1.0, 0.0)) + vec3(1e-4, 0.0, 0.0));
	vec3 u = cross(r, f);
	mat3 way = mat3(f, u, r);
	vFromEye = aAt.xyz - cameraPosition + way * p * aAt.w;
	vNormal = way * n;
	vBody = aBody;
	vOwn = aSwim.w;
	vLong = aAt.w;
	fishLight(cameraPosition + vFromEye, vFromEye);
	// (From the eye, not from the middle of the sea: far out the last figures would be lost.)
	gl_Position = projectionMatrix * vec4(mat3(viewMatrix) * vFromEye, 1.0);
}
`;

/** Its skin, worked out for each picture element. */
export const shoalFragment = (light: string) => /* glsl */ `
struct Fish {
	/** Its skin as a screen shows it, and how its surface lies. */
	vec3 colour;
	vec3 normal;
	/** How much of it is a mirror, 0 to 1. */
	float silver;
	/** Light of its own. */
	vec3 glow;
};
${light}
uniform float uFishClock;
varying vec3 vNormal;
varying vec3 vFromEye;
varying vec3 vBody;
varying float vOwn;
varying float vLong;
vec3 pick(float i) {
	if (i < 1.0) return vec3(0.9, 0.62, 0.26);
	if (i < 2.0) return vec3(0.3, 0.5, 0.8);
	if (i < 3.0) return vec3(0.86, 0.45, 0.46);
	if (i < 4.0) return vec3(0.84, 0.78, 0.34);
	return vec3(0.42, 0.68, 0.66);
}
void main() {
	float far = length(vFromEye);
	vec3 way = vFromEye / max(far, 1e-3);
	vec3 n = normalize(vNormal);
	if (dot(n, way) > 0.0) n = -n;
	float s = vBody.x;
	float high = vBody.y;
	float fin = vBody.z;
	// How much of the skin's small marks can still be told.
	float near = 1.0 - smoothstep(4.0, 11.0, far);
	vec3 emit = vec3(0.0);
	float silver;
	vec3 skin;
	// The colour of its fins' skin; its eye's place along it and round it, how tall the head is
	// there, and its size against a herring's.
	vec3 webbed = vec3(0.6, 0.62, 0.6);
	vec4 orb = vec4(0.075, 0.16, 0.045, 1.0);
	vec3 ring = vec3(0.72, 0.7, 0.6);
#if defined(SARDINE)
	// Blue-green on the back, a mirror on the side with a row of dark spots, white below.
	float line = smoothstep(0.2, 0.5, high);
	skin = mix(vec3(0.74, 0.77, 0.78), vec3(0.09, 0.19, 0.25), line);
	skin = mix(skin, vec3(0.86, 0.87, 0.86), smoothstep(-0.35, -0.8, high));
	silver = (1.0 - line) * smoothstep(-0.95, -0.55, high) * 0.8;
	vec2 spot = vec2(fract(s * 13.0 + vOwn) - 0.5, (high - 0.3) * 1.6);
	skin *= 1.0 - 0.55 * near * smoothstep(0.24, 0.1, length(spot)) * step(0.24, s) * step(s, 0.72);
#elif defined(LANTERN)
	// Bronze black, silvery on the gill and the belly, with rows of small blue lights along it.
	skin = mix(vec3(0.3, 0.26, 0.25), vec3(0.12, 0.11, 0.12), smoothstep(-0.1, 0.6, high));
	silver = 0.4 * smoothstep(0.5, 0.0, high);
	float row = smoothstep(0.16, 0.02, abs(high + 0.72)) + smoothstep(0.13, 0.02, abs(high + 0.3)) * step(0.3, s) * step(s, 0.75);
	float dots = smoothstep(0.3, 0.08, abs(fract(s * 17.0) - 0.5));
	emit = vec3(0.24, 0.5, 0.72) * row * mix(0.35, dots, near) * step(0.1, s) * step(s, 0.86) * (0.6 + 0.4 * sin(uFishClock * 0.9 + vOwn * 40.0));
#elif defined(TUNA)
	// Blue-black above, silver below, and a row of yellow finlets before the tail.
	float line = smoothstep(-0.12, 0.5, high);
	skin = mix(vec3(0.62, 0.66, 0.69), vec3(0.07, 0.12, 0.2), line);
	skin = mix(skin, vec3(0.74, 0.76, 0.76), smoothstep(-0.3, -0.85, high));
	silver = (1.0 - line) * 0.55;
	if (fin > 0.5) skin = mix(vec3(0.14, 0.17, 0.22), vec3(0.86, 0.72, 0.24), step(0.655, s) * step(s, 0.885));
#elif defined(BREAM)
	// Dull silver, olive grey on the back, five thin upright bars and a dark saddle before the tail.
	float line = smoothstep(0.35, 0.95, high);
	skin = mix(vec3(0.55, 0.57, 0.54), vec3(0.23, 0.26, 0.22), line);
	skin = mix(skin, vec3(0.72, 0.72, 0.69), smoothstep(-0.45, -0.9, high));
	float along = (s - 0.245) / 0.115;
	float bar = smoothstep(0.24, 0.11, abs(fract(along) - 0.5)) * step(0.0, along) * step(along, 5.0);
	skin *= 1.0 - 0.34 * mix(0.3, bar, 1.0 - smoothstep(9.0, 18.0, far)) * smoothstep(-0.85, -0.2, high) * (1.0 - fin);
	skin *= 1.0 - 0.7 * smoothstep(0.035, 0.015, abs(s - 0.83)) * smoothstep(-0.2, 0.4, high) * (1.0 - fin);
	// The rim of the tail is dusky.
	skin *= 1.0 - 0.5 * fin * smoothstep(0.92, 0.99, s);
	silver = 0.42 * (1.0 - line) * (1.0 - 0.4 * bar);
	webbed = vec3(0.44, 0.4, 0.24);
	orb = vec4(0.09, 0.2, 0.11, 1.15);
#elif defined(RATTAIL)
	// Grey brown, darker under the belly and toward the whip of the tail; the small pale ones about
	// the vents are eelpouts.
	float pale = step(vLong, 0.38);
	skin = mix(vec3(0.5, 0.44, 0.38), vec3(0.33, 0.29, 0.26), smoothstep(0.2, 0.9, high));
	skin = mix(skin, vec3(0.27, 0.26, 0.3), smoothstep(-0.3, -0.85, high) * step(s, 0.4));
	skin *= 1.0 - 0.25 * smoothstep(0.5, 1.0, s);
	skin = mix(skin, mix(vec3(0.72, 0.66, 0.63), vec3(0.56, 0.45, 0.45), smoothstep(-0.2, 0.8, high)), pale);
	// Speckled, and the mouth slung under the snout.
	skin *= 1.0 + near * 0.16 * sin(s * 137.0 + high * 11.0) * sin(s * 61.0 - high * 23.0);
	skin *= 1.0 - 0.6 * smoothstep(0.012, 0.003, abs(high + 0.5 + 1.2 * (s - 0.07))) * step(0.04, s) * step(s, 0.15) * (1.0 - fin);
	silver = 0.1;
	webbed = mix(vec3(0.26, 0.22, 0.2), vec3(0.66, 0.56, 0.55), pale);
	orb = vec4(0.105, 0.26, 0.085, mix(1.7, 1.1, pale));
	ring = mix(vec3(0.42, 0.44, 0.4), vec3(0.72, 0.7, 0.6), pale);
#else
	// Five colours of reef fish, some with a pale tail, some with dark bars.
	float kind = floor(vOwn * 4.999);
	float own = fract(vOwn * 4.999);
	skin = pick(kind) * mix(1.12, 0.72, smoothstep(-0.2, 0.9, high));
	skin = mix(skin, vec3(0.88, 0.86, 0.8), smoothstep(-0.45, -0.95, high) * 0.7);
	skin = mix(skin, vec3(0.92, 0.84, 0.4), step(0.5, own) * smoothstep(0.72, 0.84, s));
	skin *= 1.0 - 0.75 * step(own, 0.5) * smoothstep(0.045, 0.03, abs(abs(s - 0.42) - 0.17));
	silver = 0.12;
#endif
	// Scales in rows, each a little arch; the gill's edge; the eye.
	vec2 rows = vec2(s * 46.0, high * 7.0);
	rows.x += 0.5 * mod(floor(rows.y), 2.0);
	vec2 cell = fract(rows) - vec2(0.5, 0.5);
	float scale = smoothstep(0.62, 0.3, length(cell * vec2(1.0, 0.8) - vec2(0.18, 0.0)));
	float scaled = near * smoothstep(0.2, 0.26, s) * (1.0 - fin);
#ifdef TUNA
	scaled = 0.0;
#endif
	skin *= 1.0 - 0.2 * scaled * (1.0 - scale);
	n = normalize(n + scaled * 0.16 * (scale - 0.5) * vec3(sin(rows.x), cos(rows.y), sin(rows.y)));
	float gill = abs(s - 0.2 + 0.035 * high * high);
	skin *= 1.0 - 0.4 * near * smoothstep(0.012, 0.003, gill) * step(abs(high), 0.85) * (1.0 - fin);
	float eye = length(vec2(s - orb.x, (high - orb.y) * orb.z)) / orb.w;
	float iris = smoothstep(0.03, 0.026, eye) * (1.0 - fin);
	skin = mix(skin, ring, iris);
	skin = mix(skin, vec3(0.02), smoothstep(0.019, 0.015, eye) * (1.0 - fin));
	silver *= 1.0 - iris;
	if (fin > 0.5) {
		// Thin skin between rays.
		skin = mix(skin, webbed, 0.35) * (0.86 + 0.14 * near * sin(s * 420.0));
		silver = 0.0;
	}
	gl_FragColor = fishLit(Fish(skin, n, silver, emit), vFromEye);
}
`;
