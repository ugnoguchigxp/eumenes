import { AREA, AREAS, LIFTS, RADIUS, RING, ROUND } from "./kinds";

const f = (n: number) => n.toFixed(4);

/**
 * What lies beyond the ring's glass, in the ring's own turning frame: the stars and the planet go
 * round once in a turn, and the ring's far side overhead, its spokes and the axis with the port at
 * either end stand still. Of a view, `d` is x the way on, y up to the axis, z to the right.
 */
export const spaceGlsl = /* glsl */ `
/** How far the ring has turned, and how far round it the eye is, in radians. */
uniform vec2 uAround;
/** The colours of the areas, once round. */
uniform vec3 uAreas[${AREAS}];
const float RADIUS = ${f(RADIUS)};
float starField(vec3 d) {
	vec3 a = abs(d);
	vec2 p = a.x > a.y && a.x > a.z ? d.yz / a.x : a.y > a.z ? d.xz / a.y : d.xy / a.z;
	float face = a.x > a.y && a.x > a.z ? 1.0 + step(0.0, d.x) : a.y > a.z ? 3.0 + step(0.0, d.y) : 5.0 + step(0.0, d.z);
	float sum = 0.0;
	for (int k = 0; k < 2; k++) {
		vec2 q = p * (k == 0 ? 46.0 : 110.0);
		vec2 id = floor(q);
		vec3 key = vec3(id, face + float(k) * 9.0);
		vec2 at = vec2(hash(key), hash(key + 31.7)) * 0.7 + 0.15;
		// (Where two of the cube's faces meet a step says nothing.)
		float size = min(length(fwidth(q)) * 0.7, 0.3) + 0.012;
		float bright = pow(hash(key + 7.3), k == 0 ? 7.0 : 5.0);
		sum += bright * min(1.0, 0.03 / size) * smoothstep(size, 0.0, length(fract(q) - at)) * (k == 0 ? 3.4 : 1.6);
	}
	return sum;
}
/** What a picture element takes up of the view, in radians. */
float finest = 0.0011;
/** Metres on along d to a cylinder of radius r round the axis, from without; less than nought: it goes by. */
float toAxis(vec3 from, vec3 d, float r) {
	float a = dot(d.xy, d.xy);
	float b = dot(from.xy, d.xy);
	float disc = b * b - a * (dot(from.xy, from.xy) - r * r);
	return disc < 0.0 || a < 1e-6 ? -1.0 : (-b - sqrt(disc)) / a;
}
/** Where one stands behind the ring's glass. */
const vec3 WITHIN = vec3(0.0, -(RADIUS - 1.6), 0.0);
/**
 * What is seen from a place, metres from the ring's middle, towards d. around_: how far round the
 * ring what lies straight down is; turn: how far this view has turned against the stars.
 */
vec3 spaceFrom(vec3 from, vec3 d, float around_, float turn) {
	vec2 cs = vec2(cos(turn), sin(turn));
	vec3 still = vec3(d.x * cs.x - d.y * cs.y, d.x * cs.y + d.y * cs.x, d.z);
	vec3 sun = normalize(vec3(0.35, 0.75, -0.3));
	sun = vec3(sun.x * cs.x + sun.y * cs.y, -sun.x * cs.y + sun.y * cs.x, sun.z);
	vec3 seen = vec3(0.011, 0.013, 0.02) + vec3(0.9, 0.93, 1.0) * starField(still);
	// The band of the galaxy, faint.
	float band = dot(still, normalize(vec3(0.45, 0.3, 0.84)));
	seen += vec3(0.03, 0.032, 0.042) * exp(-band * band * 14.0) * (0.5 + noise2(still.xy * 5.0 + still.z * 3.0));
	// The planet, on the ring's right: it goes round in a wide circle.
	vec3 to = vec3(0.6, 0.0, 0.8);
	to = vec3(to.x * cs.x, -to.x * cs.y, to.z);
	float c = dot(d, to);
	float off = acos(clamp(c, -1.0, 1.0)) / 0.42;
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

	// From here on what is nearest counts.
	float nearest = 1e6;
	vec2 dir = d.xy / max(length(d.xy), 1e-4);
	// The ring's far side: a band overhead, each of its areas in its own light.
	float a = max(dot(d.xy, d.xy), 1e-6);
	float b = dot(from.xy, d.xy);
	float inner = RADIUS - 30.0;
	float disc = b * b - a * (dot(from.xy, from.xy) - inner * inner);
	if (disc > 0.0 && sqrt(disc) > b) {
		float t = (-b + sqrt(disc)) / a;
		vec3 at = from + d * t;
		float px = t * finest;
		float on = (1.0 - smoothstep(65.0 - px, 65.0 + px, abs(at.z))) * smoothstep(60.0, 160.0, t);
		if (on > 0.0) {
			float along = mod((atan(at.x, -at.y) + around_) * RADIUS, ${f(RING)});
			int area = int(min(along / ${f(AREA)}, ${f(AREAS - 1)}));
			vec3 own = uAreas[area];
			vec3 n = vec3(-at.xy / inner, 0.0);
			vec3 hull = vec3(0.34, 0.35, 0.37) * (0.1 + 0.8 * max(dot(n, sun), 0.0)) * (0.8 + 0.2 * step(0.05, fract(along / ${f(AREA)})));
			// A line of glass down its middle, and rows of windows to either side.
			vec2 cell = vec2(along / 9.0, at.z / 6.5);
			float fine = 1.0 - smoothstep(0.25, 1.1, px / 6.5);
			float lit = step(0.42, hash(vec3(floor(cell), 3.0))) * step(abs(fract(cell.x) - 0.5), 0.34) * step(abs(fract(cell.y) - 0.5), 0.27);
			hull += own * mix(0.2, 0.85 * lit, fine) * step(abs(at.z), 58.0);
			float glass = 1.0 - smoothstep(8.0, 9.0 + px, abs(at.z));
			hull = mix(hull, own * (0.8 + 0.3 * step(0.5, fract(along / 12.0)) * fine), glass);
			float gap = 1.0 - smoothstep(1.4, 1.6 + px, abs(fract(along / ${f(AREA)} + 0.5) - 0.5) * ${f(AREA)});
			hull *= 1.0 - 0.6 * gap;
			seen = mix(seen, hull, on);
			if (on > 0.5) nearest = t;
		}
	}
	// The spokes, a lift in each.
	for (int i = 0; i < ${LIFTS}; i++) {
		float w = (${f(AREA / 2)} + ${f(AREA * ROUND)} * float(i)) / RADIUS - around_;
		vec2 spoke = vec2(sin(w), -cos(w));
		float den = dir.x * spoke.y - dir.y * spoke.x;
		if (abs(den) < 1e-4) continue;
		float along = (from.y * dir.x - from.x * dir.y) / den;
		float t = dot(spoke * along - from.xy, dir) / sqrt(a);
		if (along < 40.0 || along > RADIUS - 40.0 || t < 1.0 || t > nearest) continue;
		float z = from.z + d.z * t;
		float px = t * finest;
		float on = 1.0 - smoothstep(9.0 - px, 9.0 + px, abs(z));
		float round_ = sqrt(max(1.0 - z * z / 81.0, 0.0));
		vec3 hull = vec3(0.36, 0.37, 0.39) * (0.14 + 0.5 * max(sun.z * sign(-d.z) * abs(z) / 9.0 + 0.4 * round_, 0.0)) * (0.82 + 0.18 * step(0.08, fract(along / 40.0)));
		hull += vec3(0.8, 0.66, 0.44) * step(0.72, fract(along / 20.0)) * step(abs(z), 2.2) * 0.9;
		seen = mix(seen, hull, on);
		if (on > 0.5) nearest = t;
	}
	// The axis: a tube with a train in it, the round station in its middle, and the port at either end.
	for (int i = 0; i < 3; i++) {
		float r = i == 0 ? 16.0 : i == 1 ? 62.0 : 48.0;
		float reach = i == 0 ? 470.0 : i == 1 ? 26.0 : 514.0;
		// Its flat end, for who looks from beyond it: the mouth of the port, in rings of lamps.
		float ends = (sign(from.z) * reach - from.z) / (abs(d.z) < 1e-4 ? 1e-4 : d.z);
		vec2 on_ = from.xy + d.xy * ends;
		if (i > 0 && abs(from.z) > reach && ends > 0.0 && ends < nearest && dot(on_, on_) < r * r) {
			nearest = ends;
			float out_ = length(on_);
			float spin = atan(on_.y, on_.x);
			seen = vec3(0.4, 0.41, 0.43) * (0.16 + 0.8 * max(sign(from.z) * sun.z, 0.0)) * (0.8 + 0.2 * step(0.06, fract(spin * 1.91)));
			seen = mix(seen, vec3(0.04, 0.045, 0.06), step(out_, 15.0));
			seen += vec3(0.95, 0.78, 0.5) * (1.0 - smoothstep(0.8, 1.6, abs(out_ - 16.0))) * 1.4 + vec3(0.4, 0.8, 0.9) * (1.0 - smoothstep(0.7, 1.4, abs(out_ - 40.0))) * step(0.4, fract(spin * 3.82 + uClock * 0.3)) * 1.2;
			continue;
		}
		float t = toAxis(from, d, r);
		if (t < 0.0 || t > nearest) continue;
		float z = from.z + d.z * t;
		vec2 at = from.xy + d.xy * t;
		bool there = i == 2 ? abs(abs(z) - 480.0) < 34.0 : abs(z) < reach;
		if (!there) continue;
		nearest = t;
		vec3 n = vec3(at / r, 0.0);
		float round_ = atan(at.y, at.x);
		seen = vec3(0.42, 0.43, 0.45) * (0.1 + 0.85 * max(dot(n, sun), 0.0)) * (0.8 + 0.2 * step(0.1, fract(z / 12.0)));
		if (i == 0) {
			seen += vec3(0.85, 0.72, 0.5) * step(0.35, fract(z / 9.0)) * step(0.55, fract(round_ * 1.6)) * step(fract(round_ * 1.6), 0.75) * 0.8;
			// The train, from the port to the middle and back.
			float run = abs(fract(uClock / 64.0) * 2.0 - 1.0) * 430.0 - 215.0;
			seen += vec3(0.75, 0.85, 0.95) * step(abs(z - run * 2.0), 16.0) * step(abs(fract(round_ * 1.6) - 0.65), 0.18) * 1.6;
		} else if (i == 1) seen += vec3(0.9, 0.74, 0.5) * step(0.4, fract(round_ * 8.0)) * step(abs(fract(z / 13.0) - 0.5), 0.2) * 0.9;
		else {
			// Its bays, each with its lamp, and the ships that lie in some.
			float bay = floor(round_ / 0.5236);
			vec2 in_ = vec2(abs(fract(round_ / 0.5236) - 0.5), abs(abs(z) - 480.0) / 34.0);
			float taken = step(0.45, hash(vec3(bay, sign(z), 5.0)));
			seen = mix(seen, mix(vec3(0.05, 0.055, 0.07), vec3(0.5, 0.52, 0.52), taken * step(in_.x, 0.2) * step(in_.y, 0.45)), step(in_.x, 0.34) * step(in_.y, 0.62));
			seen += mix(vec3(0.9, 0.6, 0.3), vec3(0.4, 0.8, 0.9), taken) * step(abs(in_.x - 0.4), 0.03) * step(in_.y, 0.6) * 1.4;
		}
	}
	// Ships on their way in along the axis, and one lying off.
	for (int i = 0; i < 4; i++) {
		float run = fract(uClock / 90.0 + float(i) * 0.31);
		vec3 at = i == 3 ? vec3(-90.0, 60.0, 600.0) : vec3(sin(float(i) * 2.4) * 70.0 * (1.0 - run), cos(float(i) * 2.4) * 70.0 * (1.0 - run), 520.0 + 900.0 * (1.0 - run));
		float t = dot(at - from, d);
		if (t < 0.0 || t > nearest) continue;
		vec3 off_ = from + d * t - at;
		float body = length(off_ / vec3(6.0, 5.0, 17.0));
		float edge = t * finest / 6.0;
		seen = mix(seen, vec3(0.5, 0.51, 0.52) * (0.15 + 0.75 * max(dot(normalize(off_ + vec3(1e-3)), sun), 0.0)) + vec3(0.9, 0.75, 0.5) * step(abs(off_.y), 0.8) * step(0.5, fract(off_.z / 5.0)) * 0.8, 1.0 - smoothstep(1.0 - edge, 1.0 + edge, body));
		vec3 tail = from + d * dot(at + vec3(0.0, 0.0, 19.0) - from, d) - at - vec3(0.0, 0.0, 19.0);
		seen += vec3(0.5, 0.75, 1.0) * exp(-dot(tail, tail) / 14.0) * (i == 3 ? 0.0 : 1.4);
	}
	return seen;
}
`;
