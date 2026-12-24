/**
 * The ground under trees as one sees it from a path: fallen leaves one by one near by, moss in cushions, and
 * the rounded stones of a brook's bed. For a theme's own shaders; needs `common` and `groundNoise`
 * (../climate/glsl.ts). `px`: metres a picture element covers there.
 */
export const mossGlsl = /* glsl */ `
const vec3 mossDark = vec3(0.19, 0.23, 0.09);
const vec3 mossPale = vec3(0.37, 0.4, 0.17);
vec3 mossColour(vec2 p, float px) {
	float fluff = noise2(p * 38.0) * 0.6 + noise2(p * 91.0) * 0.4;
	float cushions = noise2(p * 6.3) * 0.6 + noise2(p * 14.0) * 0.4;
	return mix(mossDark, mossPale, clamp(-0.05 + 0.6 * fbm2(p * 1.1) + 0.55 * cushions + 0.55 * (fluff - 0.5) * (1.0 - smoothstep(0.004, 0.03, px)), 0.0, 1.0));
}
`;

export const litterGlsl = /* glsl */ `
struct Litter {
	vec3 colour;
	/** Its slope, along x and z. */
	vec2 tilt;
};
/** Leaves lying four deep, each with its own turn and brown, thicker in drifts; the soil shows between. */
Litter forestFloor(vec2 p, float px) {
	vec3 soil = mix(vec3(0.2, 0.165, 0.125), vec3(0.3, 0.25, 0.185), fbm2(p * 2.3));
	float drift = fbm2(p / 2.6);
	vec3 colour = soil * (0.75 + 0.5 * noise2(p * 31.0) * (1.0 - smoothstep(0.004, 0.03, px)));
	vec2 tilt = vec2(0.0);
	float seen = 1.0 - smoothstep(0.02, 0.085, px);
	// Too far off to tell the leaves apart: their mean, in patches.
	vec3 mean = mix(vec3(0.27, 0.21, 0.14), vec3(0.37, 0.285, 0.18), noise2(p / 1.7)) * (0.62 + 0.42 * noise2(p * 4.1) + 0.4 * noise2(p * 9.7) * (1.0 - smoothstep(0.05, 0.2, px)));
	colour = mix(colour, mean, (1.0 - seen) * 0.85);
	if (seen > 0.0)
		for (int layer = 0; layer < 4; layer++) {
			float size = layer < 2 ? 0.075 : 0.1;
			vec2 q = p / size + float(layer) * vec2(0.37, 0.61);
			vec2 from = floor(q - 0.5);
			for (int i = 0; i < 4; i++) {
				vec2 id = from + vec2(i % 2, i / 2);
				vec3 key = vec3(id, 7.0 + float(layer) * 19.0);
				if (hash(key) > 0.45 + 0.75 * drift) continue;
				vec2 middle = id + 0.5 + 0.6 * (vec2(hash(key + 3.1), hash(key + 5.7)) - 0.5);
				float turn = 6.2832 * hash(key + 1.3);
				vec2 at = (q - middle) * size;
				at = vec2(at.x * cos(turn) + at.y * sin(turn), at.y * cos(turn) - at.x * sin(turn));
				float v = at.y / size + 0.5;
				if (v <= 0.0 || v >= 1.0) continue;
				float wide = size * (0.2 + 0.14 * hash(key + 8.0)) * sin(3.14159 * pow(v, 0.8));
				float within = wide - abs(at.x);
				float cover = clamp(within / max(px, 0.0008) + 0.5, 0.0, 1.0) * seen;
				if (cover <= 0.0) continue;
				float tone = hash(key + 9.3);
				vec3 own = tone < 0.4 ? vec3(0.43, 0.3, 0.165) : tone < 0.7 ? vec3(0.33, 0.215, 0.12) : tone < 0.9 ? vec3(0.52, 0.41, 0.245) : mix(vec3(0.4, 0.4, 0.17), vec3(0.6, 0.27, 0.13), uAutumn);
				own *= (0.62 + 0.13 * float(layer)) * (0.85 + 0.3 * hash(key + 12.0));
				own *= 1.0 + 0.22 * sign(at.x) * (hash(key + 14.0) - 0.3) + 0.25 * smoothstep(0.0022, 0.0, abs(at.x));
				own *= 0.7 + 0.3 * smoothstep(0.0, 0.01, within);
				colour = mix(colour, own, cover);
				tilt = mix(tilt, 0.35 * (vec2(hash(key + 21.0), hash(key + 23.0)) - 0.5), cover);
			}
		}
	return Litter(colour, tilt);
}
`;

export const cobblesGlsl = /* glsl */ `
/**
 * Stones about size metres across, no two alike and not touching: how light, a chance of its own, and the
 * slope; there: whether one lies there, 0 to 1.
 */
vec4 cobbles(vec2 p, float size, float px, float seed, out float there) {
	vec2 q = p / size;
	q += 0.24 * (vec2(noise2(q * 2.3 + seed), noise2(q * 2.3 + seed + 40.0)) - 0.5);
	vec2 i = floor(q);
	float best = -9.0;
	vec3 key = vec3(0.0);
	vec2 off = vec2(0.0);
	for (int a = -1; a <= 1; a++)
		for (int b = -1; b <= 1; b++) {
			vec2 c = i + vec2(float(a), float(b));
			vec2 d = q - (c + 0.5 + 0.75 * (vec2(hash(vec3(c, seed)), hash(vec3(c, seed + 1.0))) - 0.5));
			float turn = 6.28 * hash(vec3(c, seed + 3.0));
			d = vec2(cos(turn) * d.x + sin(turn) * d.y, (cos(turn) * d.y - sin(turn) * d.x) * 1.35);
			float own = hash(vec3(c, seed + 5.0));
			float inside = 1.0 - length(d) / mix(0.24, 0.62, own * own);
			if (inside > best) {
				best = inside;
				key = vec3(c, seed + 2.0);
				off = d;
			}
		}
	float seen = 1.0 - smoothstep(0.1, 0.4, px / size);
	there = mix(0.6, smoothstep(0.0, 0.07 + 2.0 * px / size, best), seen);
	return vec4(mix(0.8, (0.76 + 0.36 * hash(key)) * mix(0.55, 1.0, smoothstep(0.0, 0.34, best)), seen), hash(key + 4.0), -off * seen * 1.1);
}
/** Great ones over small ones; there: how far one of the great, and one of the small, lies there. */
vec4 strewnStones(vec2 p, float size, float px, float seed, out vec2 there) {
	vec4 big = cobbles(p, size, px, seed, there.x);
	vec4 small = cobbles(p + 0.3, size * 0.34, px, seed + 6.0, there.y);
	// In the shade of the great ones' edges.
	return mix(small, big, there.x);
}
`;
