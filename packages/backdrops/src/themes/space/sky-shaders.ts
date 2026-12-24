import { grainChunk, precision } from "./passes";
import { CLOUD_COUNT } from "./systems";

export const skyVertex = `${precision}
in vec2 corner;
out vec2 uv;
void main() {
	uv = corner;
	gl_Position = vec4(corner, 0.0, 1.0);
}`;

/**
 * One face of the whole sky, worked out once for a system: the band of the galaxy with its lanes of
 * dust, clouds of gas looked through step by step so that they have depth and catch the star's
 * light on the side towards it, and the dust round the star.
 */
export const skyBakeFragment = `${precision}
in vec2 uv;
out vec4 result;
uniform mat3 face;
uniform float seed;
uniform vec4 pole;
uniform vec2 band;
uniform vec3 sunward;
uniform vec4 sunColour;
uniform vec4 hood;
uniform vec4 towards[${CLOUD_COUNT}];
uniform vec4 emission[${CLOUD_COUNT}];
uniform vec4 reflection[${CLOUD_COUNT}];
${grainChunk}
float fine(vec3 p) {
	return 0.5 * noise(p) + 0.25 * noise(p * 2.03 + 5.1) + 0.13 * noise(p * 4.1 + 9.7)
		+ 0.07 * noise(p * 8.3 + 3.3) + 0.05 * noise(p * 16.9 + 7.9);
}
// Threads: bright where the noise crosses its middle.
float threads(vec3 p) {
	float sum = 0.0;
	float share = 0.55;
	for (int i = 0; i < 4; i++) {
		float crest = 1.0 - abs(2.0 * noise(p) - 1.0);
		sum += share * crest * crest;
		p = p * 2.13 + vec3(3.7, 1.3, 6.1);
		share *= 0.52;
	}
	return sum;
}
void main() {
	vec3 d = normalize(face * vec3(uv, 1.0));
	vec3 own = vec3(seed, seed * 1.7, seed * 0.6);
	// Space is not quite black: a breath of far light, uneven over the whole sky.
	float far = fine(d * 2.3 + own);
	vec3 colour = vec3(0.022, 0.028, 0.046) * (0.3 + 2.9 * smoothstep(0.3, 0.72, far));

	// The band of the galaxy: a glow of stars too many to tell apart, cut by lanes of dust.
	vec3 pull = grains(d * 2.6 + own).gba - 0.5;
	float across = dot(normalize(d + pull * 0.13), pole.xyz) / pole.w;
	float core = exp(-across * across);
	float wide = exp(-across * across * 0.13);
	float patches = fine(d * 7.0 + own + 11.0);
	float swell = 0.45 + 1.1 * smoothstep(0.25, 0.75, noise(d * 1.9 + own + 23.0));
	float lanes = smoothstep(0.38, 0.72, threads(d * 5.2 + pull * 1.6 + own + 31.0))
		* exp(-square(across * 1.25 + 0.2));
	float veins = smoothstep(0.5, 0.85, threads(d * 13.0 + pull * 2.0 + own + 47.0)) * core;
	float glow = (0.3 * wide + 0.75 * core * (0.35 + 1.1 * patches)) * swell;
	vec3 stars = mix(vec3(0.13, 0.16, 0.235), vec3(0.275, 0.245, 0.205), core * (0.3 + 0.7 * patches));
	vec3 dusty = exp(-vec3(1.7, 2.2, 2.9) * band.y * (0.95 * lanes + 0.45 * veins));
	colour += stars * glow * band.x * dusty;

	float mu = dot(d, sunward);
	// A cloud of dust that gives no light of its own: black before the band, torn at its edge, and
	// faintly lit there on the side towards the star.
	if (hood.w > 0.0) {
		float off = acos(clamp(dot(d, hood.xyz), -1.0, 1.0)) / hood.w;
		if (off < 2.0) {
			vec3 p = d * (1.5 / hood.w) + own + 77.0;
			vec3 w = grains(p * 0.8).gba - 0.5;
			float reach = 1.0 - off - (w.x + w.y) * 1.1;
			float body = fine(p * 1.6 + w * 1.7);
			// Thick in its folds and thin between them, so that a little of the band shows through.
			float folds = 0.78 + 0.3 * smoothstep(0.3, 0.7, noise(p * 2.4 + w * 2.0 + 5.0));
			float dense = smoothstep(-0.25, 0.62, reach + 1.25 * (body - 0.5)) * folds;
			float lee = smoothstep(-0.25, 0.62, reach + 1.25 * (fine(p * 1.6 + w * 1.7 + sunward * 0.3) - 0.5)) * folds;
			colour *= exp(-vec3(1.9, 2.15, 2.5) * dense * (0.4 + 0.6 * dense));
			colour += (0.4 + 0.6 * sunColour.rgb) * vec3(0.105, 0.088, 0.078)
				* dense * max(0.0, 1.15 - dense) * (0.5 + 1.9 * max(0.0, dense - lee + 0.12));
		}
	}

	// The clouds: thin gas in front of the band, denser and darker in its folds.
	float through = 1.0;
	vec3 gas = vec3(0.0);
	// Dust throws the light on, mostly the way it was going: bright towards the star.
	float phase = 0.55 + 0.32 * (1.0 - 0.3) / pow(1.3 - 1.1 * mu, 1.5);
	for (int c = 0; c < ${CLOUD_COUNT}; c++) {
		if (emission[c].a <= 0.0) continue;
		float off = acos(clamp(dot(d, towards[c].xyz), -1.0, 1.0)) / towards[c].w;
		if (off > 2.6) continue;
		vec3 home = own + float(c) * 13.0;
		for (int i = 0; i < 7; i++) {
			float t = 1.0 + float(i) * 0.09;
			vec3 p = d * t * (1.9 / towards[c].w) + home;
			vec3 w = grains(p * 0.6).gba - 0.5;
			vec3 q = p + w * 1.5;
			float shape = fine(q);
			float wisps = threads(q * 1.35 + 5.0);
			float body = mix(shape, wisps * 0.95, reflection[c].a * 0.55);
			// It thins out unevenly: no edge, and never a round patch.
			float reach = smoothstep(2.3, 0.0, off + (w.x + w.y) * 1.7);
			float dense = max(0.0, body - (0.8 - 0.42 * reach)) * 3.7 * reach;
			if (dense <= 0.0) continue;
			float lee = fine(q + sunward * 0.22);
			float shade = exp(-2.6 * max(0.0, lee - 0.4));
			vec3 light = emission[c].rgb * (0.25 + 1.35 * dense)
				+ reflection[c].rgb * sunColour.rgb * shade * phase;
			gas += through * light * dense * emission[c].a * 0.092;
			through *= exp(-dense * 0.2);
		}
	}
	colour = colour * through + gas;

	// The dust round the star shines where its light is strong.
	float away = acos(clamp(mu, -1.0, 1.0));
	float veil = 0.5 + 0.9 * fine(d * 9.0 + own + 60.0);
	colour += sunColour.rgb * sunColour.a * veil
		* (0.13 * exp(-away * 5.5) + 0.05 * exp(-away * 1.7));
	result = vec4(max(colour, 0.0), 1.0);
}`;

/** The sky as it was worked out, turned to the view, with a finer grain than its picture holds. */
export const skyFragment = `
uniform samplerCube before;
uniform samplerCube after;
uniform float turned;
uniform vec2 view;
uniform float focal;
${grainChunk}
void main() {
	vec3 v = vec3(at, focal);
	vec3 d = normalize(vec3(v.x, v.y * view.x + v.z * view.y, v.z * view.x - v.y * view.y));
	vec3 colour = turned >= 1.0 ? texture(after, d).rgb
		: turned <= 0.0 ? texture(before, d).rgb
		: mix(texture(before, d).rgb, texture(after, d).rgb, turned);
	colour *= 0.86 + 0.28 * (0.6 * noise(d * 150.0) + 0.4 * noise(d * 390.0));
	result = vec4(colour, 1.0);
}`;
