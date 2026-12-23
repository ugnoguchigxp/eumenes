/** What grows in the ring's farm, its woods and its tanks, drawn plant by plant on cards (`Plant`, ./kinds.ts). */
import { Plant } from "./kinds";

const is = (plant: keyof typeof Plant) => `sort == ${Plant[plant]}`;

/**
 * `plantAt`: the colour of the plants at `p` on their card, metres along it and up from its foot, and
 * whether any is there (a). `px`: the metres of a picture element. Where leaves come to be thinner
 * than one only the plants' mass is left, or they would come and go with every step.
 */
export const plantsGlsl = /* glsl */ `
/** A leaf from its foot, leaning aside and bowed: x across it, y along it (0 to 1), z: how far within its edge, in metres. */
vec3 leafAt(vec2 q, float lean, float long_, float wide, float bow) {
	vec2 way = vec2(sin(lean), cos(lean));
	float y = dot(q, way);
	float x = q.x * way.y - q.y * way.x + bow * lean * y * y;
	float v = y / long_;
	float half_ = v > 0.0 && v < 1.0 ? wide * sqrt(sin(3.14159 * pow(v, 0.8))) : -1.0;
	return vec3(x, v, half_ - abs(x));
}
/**
 * Lays a colour behind what is there already, so many metres inside its edge: the edge is as soft as a
 * picture element is wide. From the front to the back, as what is hidden need not be drawn at all.
 * What is there holds its colours times how much they cover.
 */
void laid(inout vec4 there, vec3 colour, float within, float px) {
	float cover = clamp(within / px + 0.5, 0.0, 1.0) * (1.0 - there.a);
	there += vec4(colour * cover, cover);
}
vec4 plantAt(vec2 p, float high, int sort, float seed, vec3 leaf, float px) {
	float every = ${is("lettuce")} ? 0.27 : ${is("grain")} ? 0.15 : ${is("beet")} ? 0.25 : ${is("tomato")} ? 0.46 : ${is("bean")} ? 0.36 : ${is("fern")} ? 0.62 : 0.4;
	float thin = ${is("grain")} ? 0.02 : ${is("weed")} ? 0.06 : 0.035;
	float seen = 1.0 - smoothstep(0.16, 0.44, px / thin);
	// (Each plant still has its own top, and each its own shade, as long as it is wide enough to be told from the
	// next; of grain each ear. The row as a whole is never level.)
	float apart = 1.0 - smoothstep(0.25, 0.8, px / every);
	float of_ = floor(p.x / every);
	float own_ = hash(vec3(of_, seed, 1.0));
	float swell = 0.05 * sin(p.x * 2.3 + seed) + 0.035 * sin(p.x * 5.9 + seed * 2.7);
	float shade = 1.0 + 0.2 * (hash(vec3(of_, seed, 3.0)) - 0.5) * apart;
	float mass;
	vec3 mean = leaf;
	if (${is("grain")}) {
		float ears = 1.0 - smoothstep(0.12, 0.45, px / 0.045);
		float ear = floor(p.x / 0.045);
		mass = high * (0.83 + swell + 0.14 * (own_ - 0.5) * apart + 0.26 * (hash(vec3(ear, seed, 5.0)) - 0.5) * ears);
		shade += 0.42 * (hash(vec3(ear, seed, 6.0)) - 0.5) * ears;
		mean = mix(leaf, vec3(0.55, 0.47, 0.27), 0.8 * smoothstep(0.26, 0.1, (mass - p.y) / high));
	} else {
		float top = 1.0 - pow(abs(fract(p.x / every) - 0.5) * 2.0, 2.5);
		mass = high * (mix(0.66, (0.62 + 0.24 * own_) * (0.62 + 0.38 * top), apart) + swell);
		shade *= mix(1.0, 0.72 + 0.4 * top, 0.7 * apart);
	}
	// (Its leaves are light and dark dabs then, some out over its edge; and what is ripe among them.)
	float dabs = noise2(p * 24.0 + seed) - 0.5;
	if (!(${is("grain")})) {
		mass += high * 0.34 * dabs * step(0.06, p.y);
		shade *= 1.0 + 0.7 * dabs;
	}
	if (${is("tomato")}) mean = mix(mean, vec3(0.55, 0.22, 0.15), 0.75 * smoothstep(0.72, 0.8, noise2(p * 15.0 + seed * 3.0)));
	vec4 far = vec4(mean * (0.42 + 0.58 * p.y / high) * shade, step(p.y, mass));
	if (seen <= 0.0) return far;
	vec4 near = vec4(0.0);
	// Its own plant and those beside it; of all but grain, whose stalks lean over two, the further one does not reach here.
	float beside = fract(p.x / every) < 0.5 ? -1.0 : 1.0;
	for (int k = 2; k >= 0 && near.a < 0.98; k--) {
		if (k == 0 && !(${is("grain")})) continue;
		float id = floor(p.x / every) + (k == 0 ? -beside : k == 1 ? beside : 0.0);
		float own = hash(vec3(id, seed, 1.0));
		vec2 q = p - vec2((id + 0.5 + 0.3 * (hash(vec3(id, seed, 2.0)) - 0.5)) * every, 0.0);
		float grown = 0.84 + 0.26 * own;
		float h = high * grown * 0.92;
		if (q.y > h * 1.12) continue;
		vec3 tint = leaf * (0.86 + 0.3 * hash(vec3(id, seed, 3.0)));
		if (${is("tomato")} || ${is("bean")})
			for (int i = 3; i >= 0; i--) {
				float roll = hash(vec3(id, seed, float(i) + 31.0));
				vec2 off = q - vec2((mod(float(i), 2.0) < 0.5 ? -1.0 : 1.0) * (0.05 + 0.05 * roll), h * (0.2 + 0.19 * float(i)));
				float r = ${is("tomato")} ? length(off) / 0.034 : length(off * vec2(1.0, 0.24)) / 0.016;
				if (r > 1.2 || roll < 0.25) continue;
				vec3 ripe = ${is("tomato")} ? mix(vec3(0.42, 0.48, 0.2), vec3(0.62, 0.22, 0.15), smoothstep(0.35, 0.6, roll)) : mix(vec3(0.4, 0.5, 0.24), vec3(0.68, 0.52, 0.22), smoothstep(0.5, 0.7, roll));
				laid(near, ripe * (1.05 - 0.45 * r * r) + 0.35 * smoothstep(0.4, 0.0, length(off / 0.034 - vec2(-0.3, 0.35))), (1.0 - r) * 0.03, px);
			}
		for (int i = 8; i >= 0 && near.a < 0.98; i--) {
			float t = float(i) / 8.0;
			float roll = hash(vec3(id, seed, float(i) + 4.0));
			float aside = mod(float(i), 2.0) < 0.5 ? -1.0 : 1.0;
			vec3 at;
			vec3 colour;
			if (${is("lettuce")} || ${is("beet")}) {
				// The outer leaves first, and before them the young ones.
				bool red = ${is("beet")};
				at = leafAt(q, aside * (1.2 * (1.0 - t) + 0.1) * (0.8 + 0.4 * roll), h * (0.72 + 0.28 * t), red ? 0.045 : 0.085, 1.4);
				at.z += (red ? 0.004 : 0.011) * sin(at.y * 24.0 + roll * 9.0);
				float vein = smoothstep(red ? 0.007 : 0.01, 0.0, abs(at.x));
				float ribs = smoothstep(0.75, 1.0, abs(sin((at.y * 11.0 - abs(at.x) * 34.0))));
				colour = tint * (0.5 + 0.55 * at.y + 0.28 * t) * (1.0 + 0.16 * ribs);
				colour = mix(colour, red ? vec3(0.52, 0.2, 0.24) : tint * 1.7, vein * 0.7);
			} else if (${is("grain")}) {
				at = leafAt(q - vec2((roll - 0.5) * 0.1, 0.0), (roll - 0.5) * 0.5, h * (0.7 + 0.3 * hash(vec3(id, seed, float(i) + 14.0))), 0.008, 1.2);
				colour = tint * (0.55 + 0.6 * at.y);
				if (i > 4) {
					// An ear, grain over grain, with its beard.
					float w = (at.y - 0.74) / 0.24;
					float ear = w > 0.0 && w < 1.0 ? 0.014 * sqrt(sin(3.14159 * w)) * (0.75 + 0.25 * abs(sin(w * 22.0 + (at.x > 0.0 ? 1.57 : 0.0)))) : -1.0;
					if (abs(at.x) < ear) {
						at.z = ear - abs(at.x);
						colour = vec3(0.6, 0.5, 0.28) * (0.75 + 0.35 * abs(sin(w * 22.0)));
					}
				}
			} else if (${is("tomato")} || ${is("bean")}) {
				vec2 foot = vec2(0.0, h * (0.1 + 0.1 * float(i)));
				at = leafAt(q - foot, aside * (1.0 + 0.5 * roll), 0.23 * (1.0 - 0.35 * t), ${is("tomato")} ? 0.05 : 0.062, 0.6);
				at.z += ${is("tomato")} ? 0.014 * sin(at.y * 30.0 + roll * 5.0) : 0.0;
				colour = tint * (0.55 + 0.35 * at.y + 0.3 * t) * (1.0 + 0.25 * smoothstep(0.006, 0.0, abs(at.x)));
			} else if (${is("fern")}) {
				at = leafAt(q, aside * (1.15 * (1.0 - t) + 0.08) * (0.75 + 0.5 * roll), h * (0.8 + 0.3 * roll), 0.085, 0.75);
				// (Leaflets to both sides of its rib, closer together towards its tip.)
				float comb = abs(fract(at.y * 15.0 - abs(at.x) * 7.0) - 0.5) * 2.0;
				if (abs(at.x) > 0.005) at.z -= 0.05 * smoothstep(0.35, 0.75, comb);
				colour = tint * (0.45 + 0.5 * at.y + 0.3 * t) * (1.15 - 0.3 * comb);
			} else {
				float x = (roll - 0.5) * 0.3;
				float bend = 0.16 * q.y * sin(q.y * 1.5 - uClock * 0.7 + own * 6.0 + roll * 2.0) / (0.6 + q.y);
				at = leafAt(q - vec2(x + bend, 0.0), 0.0, h * (0.5 + 0.5 * roll), 0.034, 0.0);
				at.z += 0.008 * sin(q.y * 17.0 + roll * 9.0);
				colour = tint * (0.5 + 0.7 * at.y) * (1.0 + 0.3 * smoothstep(0.008, 0.0, abs(at.x)));
			}
			// (Each leaf is darker towards its edge.)
			laid(near, colour * (0.72 + 0.28 * smoothstep(0.0, 0.012, at.z)), at.z, px);
		}
		if (${is("tomato")} || ${is("bean")}) {
			// Its stem, and its string beside it.
			if (q.y < h) laid(near, tint * 1.15, 0.009 - abs(q.x - 0.012 * sin(q.y * 19.0 + own * 6.0)), px);
			laid(near, vec3(0.62, 0.62, 0.58), 0.004 - abs(q.x), px);
		}
	}
	near.rgb /= max(near.a, 0.001);
	vec4 grown = mix(far, near, seen);
	// (Where one of the two has nothing there it lends no colour.)
	if (near.a < 0.5) grown.rgb = far.rgb;
	else if (far.a < 0.5) grown.rgb = near.rgb;
	return grown;
}
`;
