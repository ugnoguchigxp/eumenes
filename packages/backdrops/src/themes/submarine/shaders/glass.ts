import { noiseGlsl } from "../noise";
import { fullVertex } from "./backdrop";

/**
 * Over everything, after surfacing: drops on the glass, drying off one by one, and a few that
 * run down it by fits and starts and leave small ones behind. A drop shows what lies before it
 * upside down: the sky in its foot, the sea in its crown.
 */
export const glassShaders = {
	vertex: fullVertex,
	fragment: /* glsl */ `
${noiseGlsl}
uniform float uTime;
uniform float uDrops;
uniform float uAspect;
uniform vec3 uAbove;
uniform vec3 uBelow;
varying vec2 vNdc;
/** The light through a drop at a place within it (its rim at 1), and how much of it there is. */
vec4 drop(vec2 at) {
	float r = length(at);
	float there = smoothstep(1.0, 0.82, r);
	vec3 through = mix(uAbove, uBelow, smoothstep(-0.55, 0.45, at.y));
	through *= 1.0 - 0.45 * smoothstep(0.55, 1.0, r);
	through += uAbove * 0.5 * smoothstep(0.24, 0.08, length(at - vec2(-0.3, 0.42)));
	return vec4(through, 1.0) * there * 0.62;
}
void over(inout vec4 seen, vec4 more) {
	seen = more + seen * (1.0 - more.a);
}
void main() {
	vec4 seen = vec4(0.0);
	if (uDrops > 0.0) {
		vec2 p = vec2((vNdc.x * 0.5 + 0.5) * uAspect, vNdc.y * 0.5 + 0.5);
		// Those that stay where they are, small and smaller.
		for (int k = 0; k < 2; k++) {
			float size = k == 0 ? 0.075 : 0.034;
			ivec2 cell = ivec2(floor(p / size));
			float rides = hash2(cell, 21u + uint(k));
			if (rides > uDrops * 0.55) continue;
			float wide = size * mix(0.1, 0.26, hash2(cell, 31u));
			vec2 middle = (vec2(cell) + vec2(0.3) + 0.4 * vec2(hash2(cell, 41u), hash2(cell, 42u))) * size;
			vec2 at = (p - middle) / wide;
			at.y *= at.y > 0.0 ? 0.82 : 1.0;
			over(seen, drop(at) * smoothstep(0.0, 0.08, uDrops * 0.55 - rides));
		}
		// Those that run.
		float lane = 0.16;
		int column = int(floor(p.x / lane));
		float own = hash2(ivec2(column, 4), 22u);
		if (own < uDrops * 0.8) {
			float t = uTime * mix(0.1, 0.17, hash2(ivec2(column, 5), 23u)) + own * 7.0;
			float turn = floor(t);
			float gone = fract(t);
			gone = (gone + 0.035 * sin(gone * 25.1)) * 1.3 - 0.1;
			float middle = (float(column) + 0.3 + 0.4 * hash2(ivec2(column, int(turn)), 24u)) * lane;
			float head = 1.0 - gone;
			float path = middle + 0.006 * sin(p.y * 21.0 + own * 40.0) + 0.003 * sin(p.y * 57.0);
			vec2 at = vec2(p.x - path, p.y - head) / 0.0125;
			at.y *= at.y > 0.0 ? 0.6 : 1.05;
			over(seen, drop(at));
			// What it leaves behind: beads, drawing together and drying the longer it has gone.
			float since = p.y - head;
			if (since > 0.015) {
				float bead = floor(p.y / 0.021);
				float left = hash2(ivec2(column * 7 + int(turn), int(bead)), 25u);
				float wide = 0.0052 * left * smoothstep(0.55, 0.05, since);
				vec2 by = vec2(p.x - path - 0.002 * (left - 0.5), p.y - (bead + 0.5) * 0.021);
				if (wide > 0.0008) over(seen, drop(by / wide));
			}
		}
		seen *= smoothstep(0.0, 0.2, uDrops);
	}
	gl_FragColor = seen;
}
`,
};
