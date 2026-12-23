/** Water one looks into: the net of light it throws, the fishes' tanks (./fishes.ts swim in them), and the walls that are of water. */
import { TANK } from "./kinds";

/** The net of light under moving water, 0 to 1 and more; `seen`: how far its threads are still wide enough to be drawn. */
export const netGlsl = /* glsl */ `
float netOf(vec2 p, float seen) {
	if (seen <= 0.0) return 0.24;
	float t = uClock * 0.35;
	vec2 q = p * 1.15 + 0.4 * vec2(noise2(p * 0.9 + vec2(t * 0.5, 0.0)), noise2(p * 0.9 + vec2(4.0, t * 0.4)));
	float wide = abs(noise2(q + vec2(t * 0.6, 0.0)) - noise2(q * 1.3 + vec2(3.0, t * 0.7)));
	float thin = abs(noise2(q * 2.1 + vec2(-t * 0.7, 5.0)) - noise2(q * 1.9 + vec2(8.0, -t * 0.5)));
	float net = pow(1.0 - min(wide * 2.6, 1.0), 4.0) + 0.5 * pow(1.0 - min(thin * 2.6, 1.0), 4.0);
	return mix(0.24, net, seen);
}
`;

/** `through`: a colour as it looks through the water of a tank, for what lies `deep` metres behind its glass and `up` metres over the floor. */
export const tankGlsl = /* glsl */ `
/** What the lamps over a tank leave at that height. */
vec3 tankLight(float up) {
	return vec3(1.0, 1.08, 1.06) * mix(0.55, 1.25, smoothstep(${TANK.low.toFixed(1)}, ${TANK.high.toFixed(1)}, up));
}
vec3 through(vec3 colour, vec3 view, float deep, float up) {
	// (The glass bends the view inwards: however one looks along it, one looks far in.)
	float straight = view.z * view.z / dot(view, view);
	float path = max(deep, 0.0) / sqrt(max(1.0 - (1.0 - straight) / 1.77, 0.1));
	vec3 own = mix(vec3(0.05, 0.115, 0.135), vec3(0.2, 0.37, 0.39), smoothstep(0.2, ${TANK.high.toFixed(1)}, up));
	return colour * exp(-path * vec3(0.2, 0.075, 0.07)) + own * (1.0 - exp(-path * 0.13));
}
`;

export const aquaGlsl = /* glsl */ `
/** The back of a tank and its sides, of pale slabs grown over here and there, with shafts of light before them; and its sand. */
vec3 tankSide(vec3 at, vec3 n, float up, float fine) {
	vec3 light = tankLight(up);
	if (n.y > 0.5) {
		float ripple = 0.5 + 0.5 * sin((at.z + 0.3 * noise2(at.xz * 1.3)) * 21.0 + 2.0 * noise2(at.xz * 0.8));
		vec3 sand = vec3(0.5, 0.46, 0.38) * (0.82 + 0.16 * ripple * fine + 0.2 * noise2(at.xz * 3.0));
		return sand * light * (0.9 + 1.1 * netOf(at.xz, fine));
	}
	vec2 p = vec2(abs(n.z) > 0.5 ? at.x : at.z, up);
	vec2 to = abs(fract(p / vec2(2.4, 1.6)) - 0.5) * vec2(2.4, 1.6);
	float seam = max(smoothstep(1.17, 1.19, to.x), smoothstep(0.77, 0.79, to.y));
	float grown = smoothstep(0.42, 0.75, noise2(p * 1.1 + 3.0) * 0.65 + noise2(p * 4.7) * 0.35 + 0.25 * (1.0 - up / 5.0));
	vec3 colour = mix(vec3(0.36, 0.43, 0.43), vec3(0.27, 0.34, 0.27), 0.55 * grown) * (1.0 - 0.3 * seam * fine);
	float shafts = noise2(vec2(p.x * 1.6 + up * 0.35, uClock * 0.12)) * noise2(vec2(p.x * 0.6 - up * 0.2, 4.0 - uClock * 0.08));
	return colour * light * (0.85 + 0.22 * netOf(p * 0.8, fine) * smoothstep(1.0, 6.0, up)) + vec3(0.3, 0.42, 0.42) * shafts * smoothstep(0.8, 6.5, up) * 0.5;
}
/** A sheet of water some half a metre thick, m on its glass: nets of light one behind the other, and air going up in it. */
vec3 waterCell(vec2 m, vec2 size, vec2 way, float seed, float fine) {
	vec2 side = way / 1.33;
	vec2 slope = side / sqrt(max(1.0 - dot(side, side), 0.2));
	float high = smoothstep(0.0, 1.0, m.y / size.y);
	vec3 seen = mix(vec3(0.06, 0.12, 0.135), vec3(0.24, 0.37, 0.38), high);
	for (int k = 0; k < 3; k++) {
		vec2 p = m + slope * (0.1 + 0.24 * float(k));
		seen += vec3(0.2, 0.33, 0.32) * netOf(p * (0.8 + 0.25 * float(k)) + seed * 1.7 + float(k) * 5.0, fine) * (0.62 - 0.14 * float(k)) * (0.35 + 0.8 * high);
		if (k == 1) continue;
		vec2 q = vec2(p.x * 3.6 + seed, p.y * 1.5 - uClock * (0.34 + 0.08 * float(k)));
		vec2 id = floor(q);
		vec2 off = fract(q) - 0.5 - 0.5 * (vec2(hash(vec3(id, seed)), hash(vec3(id, seed + 1.0))) - 0.5);
		off.x += 0.05 * sin(uClock * 2.0 + id.y * 2.0);
		float r = length(off * vec2(0.28, 0.67));
		float own = 0.012 + 0.03 * hash(vec3(id, seed + 2.0));
		seen += vec3(0.4, 0.62, 0.62) * step(0.62, hash(vec3(id, seed + 3.0))) * fine * (smoothstep(own, own * 0.75, r) * 0.35 + smoothstep(own * 0.35, 0.0, abs(r - own * 0.85)) * 0.6);
	}
	// It bulges between its frames: dark right at them, with a line of light beside.
	vec2 to = min(m, size - m);
	float rim = min(to.x, to.y);
	seen *= 0.45 + 0.55 * smoothstep(0.0, 0.3, rim);
	return seen + vec3(0.3, 0.42, 0.42) * smoothstep(0.035, 0.0, abs(rim - 0.13)) * 0.45 * fine;
}
/** Air going up through water: beads in the column's skin, and nothing between them. */
vec4 beads(vec2 p, float seed, float fine) {
	vec4 seen = vec4(0.0);
	for (int k = 0; k < 2; k++) {
		vec2 q = vec2(p.x * (7.0 + 5.0 * float(k)) + seed, p.y * (5.0 + 3.0 * float(k)) - uClock * (3.2 + 0.9 * float(k)));
		vec2 id = floor(q);
		vec2 off = fract(q) - 0.5 - 0.4 * (vec2(hash(vec3(id, seed)), hash(vec3(id, seed + 1.0))) - 0.5);
		float r = length(off) / (0.16 + 0.2 * hash(vec3(id, seed + 2.0)));
		float on = step(0.45, hash(vec3(id, seed + 3.0))) * step(r, 1.0);
		seen = mix(seen, vec4(mix(vec3(0.45, 0.68, 0.7), vec3(0.95, 1.0, 1.0), smoothstep(0.5, 0.95, r) + smoothstep(0.35, 0.1, length(off - vec2(-0.08, 0.1)))), 1.0), on);
	}
	return seen;
}
`;
