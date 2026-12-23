import { SPIN } from "./kinds";
import { sunGlsl } from "./sunlight-glsl";

/**
 * What lies beyond all that is built, in the ring's own turning frame: the stars and the planet go
 * round once in a turn. Of a view, `d` is x the way on, y up to the axis, z to the right.
 */
export const skyGlsl = /* glsl */ `
${sunGlsl}
float starField(vec3 d) {
	vec3 a = abs(d);
	vec2 p = a.x > a.y && a.x > a.z ? d.yz / a.x : a.y > a.z ? d.xz / a.y : d.xy / a.z;
	float face = a.x > a.y && a.x > a.z ? 1.0 + step(0.0, d.x) : a.y > a.z ? 3.0 + step(0.0, d.y) : 5.0 + step(0.0, d.z);
	// (As the ring turns a star goes some four picture elements on from one picture to the next: it is drawn most of that way long, as a film's shutter leaves it, or it would hop.)
	vec3 b = d + vec3(-d.y, d.x, 0.0) * ${(SPIN / 38).toFixed(5)};
	vec2 on = a.x > a.y && a.x > a.z ? b.yz / abs(b.x) : a.y > a.z ? b.xz / abs(b.y) : b.xy / abs(b.z);
	float sum = 0.0;
	for (int k = 0; k < 2; k++) {
		float many = k == 0 ? 46.0 : 84.0;
		vec2 q = p * many;
		vec2 run = (on - p) * many;
		vec2 id = floor(q);
		vec3 key = vec3(id, face + float(k) * 9.0);
		vec2 at = vec2(hash(key), hash(key + 31.7)) * 0.5 + 0.25;
		// (Where two of the cube's faces meet a step says nothing.)
		float size = min(length(fwidth(q)) * 0.7, 0.3) + 0.012;
		float bright = pow(hash(key + 7.3), k == 0 ? 7.0 : 5.5);
		vec2 off = fract(q) - at;
		off -= run * clamp(dot(off, run) / max(dot(run, run), 1e-8), -0.5, 0.5);
		sum += bright * min(1.0, 0.03 / size) * smoothstep(size, 0.0, length(off)) * (k == 0 ? 3.6 : 1.7);
	}
	return sum;
}
/** The moon's near side, q from its middle to its rim at 1 along the ways a and b: seas, and craters of three sizes with their rays. */
vec3 moonFace(vec2 q, vec3 a, vec3 b, vec3 n, vec3 sun) {
	float seas = smoothstep(0.46, 0.6, noise2(q * 1.9 + 7.3) * 0.7 + noise2(q * 5.0 + 1.0) * 0.3 + 0.1 * q.y);
	vec3 colour = mix(vec3(0.72, 0.715, 0.69), vec3(0.4, 0.405, 0.41), seas) * (0.88 + 0.24 * noise2(q * 14.0));
	vec2 lean = vec2(0.0);
	for (int k = 0; k < 3; k++) {
		vec2 p = q * (k == 0 ? 3.1 : k == 1 ? 7.0 : 15.0) + float(k) * 4.7;
		vec2 id = floor(p);
		vec2 off = fract(p) - 0.5 - 0.3 * (vec2(hash(vec3(id, 1.0)), hash(vec3(id, 2.0))) - 0.5);
		// (No crater reaches out of its own square, nor do its rays.)
		float wide = 0.1 + 0.15 * hash(vec3(id, 3.0));
		float r = length(off) / wide;
		float there = step(0.45, hash(vec3(id, 4.0)));
		lean += there * off / wide * (smoothstep(1.25, 1.0, r) - 1.6 * smoothstep(0.95, 0.6, r)) * smoothstep(0.1, 0.4, r) * 0.5;
		colour *= 1.0 + there * (0.08 * smoothstep(0.3, 0.0, abs(r - 1.0)) + (k == 0 ? 0.2 * exp(-r * 0.7) * smoothstep(1.4, 0.7, r) : 0.0));
	}
	vec3 own = normalize(n + (a * lean.x + b * lean.y) * 0.55);
	return colour * (0.025 + 1.1 * smoothstep(-0.02, 0.75, dot(own, sun)));
}
/** How far from its middle the planet reaches in the view, in radians, and the moon: larger than it would be. */
const float PLANET = 0.42;
const float MOON = 0.043;
vec3 skyFrom(vec3 d, float turn) {
	vec2 cs = vec2(cos(turn), sin(turn));
	vec3 still = vec3(d.x * cs.x - d.y * cs.y, d.x * cs.y + d.y * cs.x, d.z);
	vec3 sun = sunAt(turn);
	vec3 seen = vec3(0.011, 0.013, 0.02) + vec3(0.9, 0.93, 1.0) * starField(still);
	// The band of the galaxy, faint.
	float band = dot(still, normalize(vec3(0.45, 0.3, 0.84)));
	seen += vec3(0.03, 0.032, 0.042) * exp(-band * band * 14.0) * (0.5 + noise2(still.xy * 5.0 + still.z * 3.0));
	// The planet, on the ring's right: it goes round in a wide circle.
	vec3 to = vec3(0.6, 0.0, 0.8);
	to = vec3(to.x * cs.x, -to.x * cs.y, to.z);
	float c = dot(d, to);
	float off = acos(clamp(c, -1.0, 1.0)) / PLANET;
	if (off < 1.0) {
		vec3 n = normalize(normalize(d - to * c + vec3(1e-5, 0.0, 0.0)) * off - to * sqrt(1.0 - off * off));
		vec3 own = vec3(n.x * cs.x - n.y * cs.y, n.x * cs.y + n.y * cs.x, n.z);
		// (Always the same half is seen: laid out from its middle, and closer together towards its rim.)
		vec2 q = vec2(own.x * 0.8 - own.z * 0.6, own.y) * (1.75 + 0.8 * off * off * off);
		q = mat2(0.9, 0.44, -0.44, 0.9) * q;
		float swirl = noise2(q * 7.0) + 0.6 * noise2(q * 2.3 + 5.0);
		float cloud = smoothstep(0.42, 0.8, noise2(q * 3.0 + swirl) * 0.6 + noise2(q * 13.0 + swirl) * 0.3 + noise2(q * 31.0) * 0.14);
		vec3 land = mix(vec3(0.09, 0.19, 0.31), vec3(0.3, 0.3, 0.22), smoothstep(0.5, 0.6, noise2(q * 1.7 + 4.0) * 0.8 + noise2(q * 9.0) * 0.2));
		float day = smoothstep(-0.1, 0.9, dot(n, sun));
		seen = mix(land, vec3(0.66, 0.69, 0.72), cloud) * (0.02 + 1.05 * day);
		seen += vec3(0.2, 0.34, 0.46) * pow(off, 6.0) * smoothstep(-0.2, 0.6, dot(n, sun)) * 0.7;
	} else seen += vec3(0.2, 0.34, 0.46) * exp(-(off - 1.0) * 30.0) * 0.4 * smoothstep(-0.4, 0.6, dot(-to, sun) + 0.5);
	// The sun itself; and the moon across from it, all but full. (So near the ring's plane it goes by over the roofs' glass as well as by the windows.)
	seen += off < 1.0 ? vec3(0.0) : vec3(1.0, 0.96, 0.88) * (3.0 * smoothstep(0.0118, 0.0102, length(d - sun)) + 0.32 * exp(-length(d - sun) * 34.0));
	vec3 moon = normalize(vec3(-0.78, -0.58, 0.24));
	moon = vec3(moon.x * cs.x + moon.y * cs.y, -moon.x * cs.y + moon.y * cs.x, moon.z);
	vec3 aside = d - moon * dot(d, moon);
	float rim = length(aside) / MOON;
	if (rim < 1.03 && dot(d, moon) > 0.0) {
		vec3 n = normalize(aside / MOON - moon * sqrt(max(1.0 - rim * rim, 0.0)));
		// (Laid out on the plane across the way to it; both ways go round with it.)
		vec3 a = normalize(cross(vec3(0.0, 0.0, 1.0), moon));
		vec3 b = cross(moon, a);
		vec2 q = vec2(dot(aside, a), dot(aside, b)) / MOON;
		seen = mix(seen, moonFace(q * (1.0 + 0.3 * rim * rim), a, b, n, sun), smoothstep(1.02, 0.98, rim));
	}
	return seen;
}
`;
