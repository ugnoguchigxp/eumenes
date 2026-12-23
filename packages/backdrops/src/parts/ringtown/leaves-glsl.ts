/** Hedges, beds and what climbs up a wall, drawn leaf by leaf on the faces of plain boxes. */
import { Leaf } from "./kinds";

/**
 * `leavesAt`: the colour of the leaves at `m` on a face `size` metres large, and whether any is there
 * (a). `flag`: which `Leaf`; `colour`: of the leaves, or of the blossoms among them; `px`: the metres
 * of a picture element. The heap ends where its leaves do: only whole ones hang over its edge. Where
 * they come to be no wider than a picture element only light and dark clumps are left.
 */
export const leavesGlsl = /* glsl */ `
vec4 leavesAt(vec2 m, vec2 size, bool above, int flag, vec3 colour, float seed, float px) {
	bool ivy = flag == ${Leaf.ivy};
	bool blossoms = flag == ${Leaf.blossom};
	float wide = ivy ? 0.15 : 0.085;
	vec3 green = blossoms ? vec3(0.27, 0.37, 0.19) : colour;
	float clump = noise2(m * (ivy ? 1.1 : 2.6) + seed * 1.7);
	float seen = 1.0 - smoothstep(0.1, 0.26, px / wide);
	// How far within the heap a place is: its upper edge rolls, and its sides are never quite straight.
	#define ROLL(q) noise2(vec2((q).x * (ivy ? 1.3 : 4.0) + seed, seed))
	#define SIDE(q) min((q).x, size.x - (q).x) - 0.05 * noise2(vec2((q).y * 6.0, seed + 3.0))
	#define WITHIN(q) (above ? min(SIDE(q), min((q).y, size.y - (q).y)) + 0.03 : min(size.y - (ivy ? size.y * (0.08 + 0.4 * ROLL(q)) : 0.07 * ROLL(q)) - (q).y, SIDE(q)))
	float mass = WITHIN(m);
	vec3 deep = green * (0.2 + 0.16 * clump);
	vec4 far = vec4(green * (0.52 + 0.5 * clump) * (0.72 + 0.56 * noise2(m * 9.0 + seed)), step(0.0, mass - (above ? 0.0 : ivy ? 0.2 : 0.05) * noise2(m * (ivy ? 9.0 : 14.0) + seed)));
	if (blossoms) far.rgb = mix(far.rgb, colour * 1.1, 0.28 * smoothstep(0.35, 0.7, noise2(m * 5.0 + seed)));
	if (seen <= 0.0) return far;
	// From the front to the back, as what is hidden need not be drawn: its colours times how much they cover.
	vec4 near = vec4(0.0);
	if (blossoms) {
		vec2 q = m / 0.13 + seed * 2.0;
		vec2 id = floor(q);
		vec3 key = vec3(id, seed + 71.0);
		vec2 at = (fract(q) - 0.5 - 0.4 * (vec2(hash(key), hash(key + 2.0)) - 0.5)) * 0.13;
		float r = length(at);
		float petals = 0.034 * (0.78 + 0.22 * abs(sin(atan(at.y, at.x) * 2.5 + hash(key + 4.0) * 6.0)));
		float cover = clamp((petals - r) / px + 0.5, 0.0, 1.0) * step(0.42, hash(key + 6.0)) * step(0.06, WITHIN(m - at));
		vec3 own = mix(colour * (1.0 + 0.35 * hash(key + 8.0)), vec3(0.72, 0.62, 0.34), smoothstep(0.011, 0.007, r)) * (0.75 + 0.35 * smoothstep(0.0, 0.03, r));
		near = vec4(own * cover, cover);
	}
	bool edge = mass < wide * 1.7;
	for (int layer = 2; layer >= 0 && near.a < 0.98; layer--) {
		float cell = wide * (layer == 0 ? 1.05 : 0.92);
		vec2 q = m / cell + float(layer) * vec2(0.37, 0.61) + seed;
		vec2 from = floor(q - 0.5);
		for (int i = 3; i >= 0; i--) {
			vec2 id = from + vec2(i % 2, i / 2);
			vec3 key = vec3(id, seed + float(layer) * 17.0);
			float roll = hash(key);
			vec2 middle = id + 0.5 + 0.55 * (vec2(hash(key + 3.1), hash(key + 5.7)) - 0.5);
			// Leaves hang down and to all sides; seen from above they lie every way.
			float turn = above ? roll * 6.28 : (roll - 0.5) * 3.4 + 3.14;
			vec2 at = (q - middle) * cell;
			at = vec2(at.x * cos(turn) + at.y * sin(turn), at.y * cos(turn) - at.x * sin(turn));
			float v = at.y / wide + 0.5;
			if (v <= 0.0 || v >= 1.0) continue;
			// (Ivy's leaf is broad at its foot, with two lobes; the others are pointed at both ends.)
			float half_ = ivy ? wide * (0.5 * sqrt(v) * (1.0 - v) * 2.1 + 0.07 * smoothstep(0.16, 0.0, abs(v - 0.34))) : wide * 0.3 * sin(3.14159 * pow(v, 0.8));
			float within = half_ - abs(at.x);
			float cover = clamp(within / px + 0.5, 0.0, 1.0);
			if (cover <= 0.0) continue;
			// (Well within the heap every leaf is whole.)
			if (edge && WITHIN(m + (middle - q) * cell) < wide * 0.35) continue;
			float up = 0.5 + 0.22 * float(layer);
			vec3 own = green * (0.7 + 0.5 * hash(key + 9.3)) * up * (0.75 + 0.55 * clump);
			own = mix(own, own * vec3(1.35, 1.2, 0.8), step(0.86, hash(key + 12.9)));
			own *= 0.82 + 0.3 * v + 0.12 * sign(at.x);
			own = mix(own, own * 1.45, smoothstep(0.006, 0.0, abs(at.x)) * step(px, 0.012));
			own *= 0.75 + 0.25 * smoothstep(0.0, 0.014, within);
			cover *= 1.0 - near.a;
			near += vec4(own * cover, cover);
		}
	}
	// Behind the leaves is the dark of the heap; at its edge there is nothing behind them.
	float dark = step(wide * 0.9, mass) * (1.0 - near.a);
	near += vec4(deep * dark, dark);
	near.rgb /= max(near.a, 0.001);
	vec4 grown = mix(far, near, seen);
	if (near.a < 0.5) grown.rgb = far.rgb;
	else if (far.a < 0.5) grown.rgb = near.rgb;
	return grown;
}
`;
