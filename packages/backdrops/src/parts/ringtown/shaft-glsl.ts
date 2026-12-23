import { RADIUS, SHAFT, ceilings } from "./kinds";
import { OFF, liftGlsl } from "./lifts";

/** Straight up the lift's shaft, from its mouth in a ceiling to the axis: rings of lamps, four rails, and the cabin on its way. */
export const shaftGlsl = /* glsl */ `
${liftGlsl}
vec3 shaftUp(vec2 from, vec3 view) {
	vec2 way = view.xz;
	float a = max(dot(way, way), 1e-7);
	float b = dot(from, way);
	float t = (-b + sqrt(max(b * b - a * (dot(from, from) - ${(SHAFT * SHAFT).toFixed(2)}), 0.0))) / a;
	float h = view.y * t;
	const float TOP = ${(RADIUS - 60).toFixed(1)};
	// Four cabins, each up and down along its own rail: floors with a lamp under them.
	for (int i = 0; i < 4; i++) {
		// (What one looks from is as high as the hall's ceiling.)
		float cabin = cabinAt(i) - ${ceilings.lift.toFixed(1)};
		if (cabin < 0.0) continue;
		vec2 there = from + way * (cabin / max(view.y, 1e-3)) - vec2(i < 2 ? -${OFF.toFixed(1)} : ${OFF.toFixed(1)}, i == 0 || i == 2 ? -${OFF.toFixed(1)} : ${OFF.toFixed(1)});
		float r = length(there);
		if (h > cabin && r < 1.17) return mix(vec3(1.5, 1.24, 0.86), vec3(0.12, 0.125, 0.135), smoothstep(0.72, 0.78, r));
	}
	if (h > TOP) return vec3(0.95, 0.93, 0.85);
	vec2 at = from + way * t;
	float px = max((h + 12.0) * 0.0011 / max(length(way), 0.02), 0.01);
	float every = 6.0;
	float off = abs(fract(h / every + 0.25) - 0.5) * every;
	float fine = 1.0 - smoothstep(1.0, 4.0, px);
	float ring = mix(0.2, smoothstep(2.35, 2.5, off), fine);
	float glow = mix(0.5, exp(-(3.0 - off) * 0.6), fine);
	float round_ = atan(at.y, at.x);
	float rail = smoothstep(0.12, 0.1, abs(fract(round_ / 1.5708) - 0.5));
	float panel = 0.86 + 0.14 * step(0.04, abs(fract(round_ * 3.8197) - 0.5));
	vec3 colour = vec3(0.5, 0.51, 0.52) * panel * (0.24 + 1.0 * glow) * mix(1.0, 0.5, rail);
	colour += vec3(0.98, 0.9, 0.72) * ring * 1.25 + vec3(0.35, 0.62, 0.68) * rail * 0.12;
	return mix(colour, vec3(0.62, 0.6, 0.54), 1.0 - exp(-h / 480.0));
}
`;
