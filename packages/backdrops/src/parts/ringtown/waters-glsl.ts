/** The ring's open water, and water on its way down. */
import { aside } from "./falling";
import { RADIUS, SPIN } from "./kinds";

/** Metres the water works' falls come down, and where along every 48 m of the lake each lands. */
const TOP = 15;
const LANDS = 4 - aside(TOP, 0.4);

export const watersGlsl = /* glsl */ `
/** Still water between the lamps, lit from below at its edge. */
vec3 waterFace(vec2 p, vec3 view, vec3 light, float edge, bool struck) {
	float t = uClock * 0.5;
	// (A wave no wider than a picture element would only glitter.)
	float e = max(fwidth(p.x), fwidth(p.y));
	float near = 1.0 - smoothstep(0.006, 0.03, e);
	vec2 slope = vec2(noise2(p * 1.7 + vec2(t, -t * 0.7)) - 0.5, noise2(p * 1.9 + vec2(7.0 - t * 0.8, t)) - 0.5) * 0.05 * (1.0 - smoothstep(0.08, 0.35, e));
	slope += vec2(noise2(p * 5.3 + vec2(-t * 1.6, t)) - 0.5, noise2(p * 5.9 + vec2(t, 3.0 + t * 1.3)) - 0.5) * 0.016 * near;
	// Rings go out from where a fall strikes it, and it is white there.
	float foam = 0.0;
	if (struck) {
		vec2 off = vec2(mod(p.x - ${LANDS.toFixed(2)} + 24.0, 48.0) - 24.0, abs(p.y) - 11.0);
		float r = length(off - vec2(0.0, clamp(off.y, -1.3, 1.3)));
		float ring = sin(r * 5.2 - uClock * 6.0) * exp(-r * 0.32) * smoothstep(0.3, 1.2, r) * (1.0 - smoothstep(0.05, 0.3, e));
		slope += off / max(length(off), 0.1) * ring * 0.09;
		foam = smoothstep(1.9, 0.2, r + 1.1 * (noise2(p * 4.0 + vec2(uClock * 1.3, -uClock)) - 0.5));
	}
	vec3 n = normalize(vec3(slope.x, 1.0, slope.y));
	vec3 ray = reflect(view, n);
	ray.y = max(ray.y, 0.02);
	float fresnel = 0.05 + 0.95 * pow(1.0 - clamp(-view.y, 0.0, 1.0), 5.0);
	// The net of light on its ground.
	float net = netOf(p + slope * 1.5, near);
	vec3 deep = vec3(0.075, 0.2, 0.225) * (0.45 + 0.55 * light) + vec3(0.07, 0.13, 0.13) * net + vec3(0.1, 0.27, 0.29) * exp(-edge * 0.55);
	// The rows of lamps under the ceiling, and the pale walls.
	float high = 18.0 / ray.y;
	float met = (p.y + ray.z * high) / 7.0;
	float row = abs(fract(met) - 0.5) * 7.0;
	// (Where the waves throw many rows into one picture element, only their mean is seen.)
	float lamp = mix(smoothstep(1.4, 0.0, row), 0.19, smoothstep(0.012, 0.09, fwidth(met)));
	vec3 above = uRoom * (0.3 + 3.4 * lamp) * smoothstep(0.02, 0.2, ray.y) + uRoom * 0.35;
	return mix(mix(deep, above, clamp(fresnel, 0.0, 0.7)), vec3(0.8, 0.86, 0.87) * (0.3 + 0.6 * light), foam * 0.85);
}
/** Water on its way down: strands, longer and thinner the longer it has fallen; the sheets of one fall lie behind each other. */
vec4 falling(float across, float up, float wide, float seed) {
	if (wide < 0.5) {
		// A jet no thicker than an arm: clear at its rim, and beaded white.
		float beads = noise2(vec2(across * 34.0, up * 9.0 + uClock * 14.0)) * 0.6 + noise2(vec2(across * 11.0, up * 3.0 + uClock * 9.0)) * 0.4;
		return vec4(mix(vec3(0.5, 0.7, 0.74), vec3(0.95, 0.99, 1.0), smoothstep(0.3, 0.62, beads)), step(0.3, beads + 0.35 * smoothstep(0.5 * wide, 0.0, abs(across))));
	}
	// (Seconds since it left the spout: what falls keeps its own pattern, only drawn out.)
	float gone = sqrt(max(2.0 * (${TOP.toFixed(1)} - up), 0.0) / ${(SPIN * SPIN * RADIUS).toFixed(2)});
	float run = (gone - uClock) * 5.0 + seed;
	float x = across + 0.12 * (noise2(vec2(across * 1.6 + seed, run * 0.35)) - 0.5) * gone;
	float strands = noise2(vec2(x * 5.0 + seed, run * 0.6)) * 0.5 + noise2(vec2(x * 15.0, run * 1.4)) * 0.32 + noise2(vec2(x * 41.0, run * 2.6)) * 0.18;
	float side = smoothstep(0.0, 0.5, 0.5 * wide - abs(across) + 0.5 * (strands - 0.5));
	// (At the spout it is one clear sheet; it tears on its way.)
	float torn = mix(0.2, 0.52, smoothstep(0.0, 1.5, gone));
	float foam = smoothstep(torn, torn + 0.3, strands);
	return vec4(mix(vec3(0.42, 0.55, 0.58), vec3(0.93, 0.96, 0.97), foam), side * smoothstep(torn - 0.12, torn + 0.06, strands));
}
/** Drops thrown up where it lands, each on its own way up and down again. */
float sprayAt(vec2 m, vec2 size, float seed, float px) {
	float sum = 0.0;
	for (int k = 0; k < 4; k++) {
		vec2 q = vec2((m.x + float(k) * 0.07) / 0.28, float(k));
		float id = floor(q.x);
		vec3 key = vec3(id, float(k), seed);
		float t = uClock * (0.8 + 0.4 * hash(key)) + hash(key + 3.1);
		vec3 now = vec3(id, floor(t), seed + float(k));
		t = fract(t);
		float middle = 1.0 - abs(m.x / size.x * 2.0 - 1.0);
		float high = size.y * (0.25 + 0.75 * hash(now)) * smoothstep(0.0, 0.5, middle);
		vec2 off = vec2((fract(q.x) - 0.5 + (hash(now + 5.0) - 0.5) * 0.9 * t) * 0.28, m.y - 4.0 * high * t * (1.0 - t));
		float r = max(0.018 + 0.03 * hash(now + 9.0), px * 0.7);
		sum += step(length(off), r);
	}
	return sum;
}
`;
