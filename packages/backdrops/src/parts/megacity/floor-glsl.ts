import { LAMP_ARM, LAMPS, TRACKS, sections } from "./kinds";
import { GLOW_HIGH, streetLight } from "./light-glsl";

export const floorVertex = /* glsl */ `
attribute vec2 aPath;
varying vec3 vWorld;
varying vec2 vPath;
void main() {
	vPath = aPath;
	vWorld = (modelMatrix * vec4(position, 1.0)).xyz;
	gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
}
`;

/** What every ground is, and the water; `calm`: far off its waves are only a blur, not each drawn. */
const groundOf = (calm: boolean) => /* glsl */ `
struct Ground {
	vec3 colour;
	vec3 n;
	float wet;
	float rough;
};
/**
 * The canal: small waves, always shining. Seen from low down they draw a light out towards the eye
 * and hardly to the sides, so they lean by 'ahead', the way one looks along s and u.
 */
Ground waterAt(vec2 p, vec2 fw, vec2 ahead) {
	float t = uClock * 0.6;
	float ripple = noise2(p * vec2(2.6, 3.4) + vec2(t, -t * 0.7)) + noise2(p * vec2(5.9, 7.3) + vec2(-t * 1.3, t)) - 1.0;
	float swell = noise2(p * 0.55 + t * 0.4) + noise2(p * 1.2 + vec2(9.0 - t * 0.5, 4.0)) - 1.0;
	float near = 1.0 - smoothstep(0.1, 0.6, max(fw.x, fw.y));
${
	calm
		? /* glsl */ `	// (A wave no wider than a picture element or two would tear what the water mirrors into threads.)
	float e = max(fw.x, fw.y);
	near = 1.0 - smoothstep(0.03, 0.22, e);
	swell *= 1.0 - smoothstep(0.15, 0.7, e);
	vec2 slope = ahead * (0.17 * ripple * near + 0.05 * swell) + vec2(-ahead.y, ahead.x) * 0.018 * swell;
	return Ground(vec3(0.03, 0.045, 0.055), normalize(vec3(slope.x, 1.0, slope.y)), 1.0, mix(0.2, 0.06, near));`
		: /* glsl */ `	vec2 slope = ahead * (0.17 * ripple * mix(0.45, 1.0, near) + 0.05 * swell) + vec2(-ahead.y, ahead.x) * 0.018 * swell;
	return Ground(vec3(0.03, 0.045, 0.055), normalize(vec3(slope.x, 1.0, slope.y)), 1.0, 0.06);`
}
}
/** Metres to the nearest track of wheels, two to a lane. */
float rutAt(float inward) {
	float d = min(min(abs(inward - 6.25), abs(inward - 9.75)), min(abs(inward - 13.3), min(abs(inward - 20.8), abs(inward - 24.6))));
	return abs(d - 0.85);
}
`;
/** The city's: slabs, tactile paving, gutters, grates, lanes and stains. */
const cityPaving = /* glsl */ `
/** The lines and arrows on a carriageway: three lanes on this side of the high road's pillars, two beyond them. */
float roadPaint(vec2 p, vec2 fw, float inward) {
	vec4 lines = abs(vec4(inward) - vec4(4.5, 15.1, 18.9, 26.4));
	vec3 dashes = abs(vec3(inward) - vec3(8.0, 11.5, 22.7));
	float edge = 0.06 + fw.y;
	float paint = 1.0 - smoothstep(0.06, edge, min(min(lines.x, lines.y), min(lines.z, lines.w)));
	paint = max(paint, (1.0 - smoothstep(0.06, edge, min(dashes.x, min(dashes.y, dashes.z)))) * step(fract(p.x / 9.0), 0.5));
	// Traffic keeps to the left: beside the walk it goes the walk's way where the road is on the right.
	bool over = inward > 17.0;
	float lane = over ? (inward < 22.7 ? 20.8 : 24.6) : (inward < 8.0 ? 6.25 : inward < 11.5 ? 9.75 : 13.3);
	vec2 q = vec2((mod(p.x, 48.0) - 24.0) * sign(p.y) * (over ? -1.0 : 1.0), abs(inward - lane));
	float arrow = step(q.y, 0.09) * step(-2.2, q.x) * step(q.x, 0.7) + step(q.y, 0.42 * (2.1 - q.x) / 1.4) * step(0.7, q.x) * step(q.x, 2.1);
	return max(paint, min(arrow, 1.0));
}
/** Stones of one size laid in rows, each row half a stone on from the last: how much of a seam is here (x) and each one's own tone (y). */
vec2 stones(vec2 p, vec2 size, vec2 fw, float gap, float fine) {
	vec2 q = p / size;
	q.x += 0.5 * mod(floor(q.y), 2.0);
	vec2 at = fract(q) * size;
	vec2 to = min(at, size - at);
	vec2 seam = 1.0 - smoothstep(vec2(gap * 0.5), vec2(gap) + fw, to);
	return vec2(max(seam.x, seam.y) * fine, hash(vec3(floor(q), 3.0)));
}
/** A painted line of half the width 'half_' where 'off' is nought, worn away in places. */
float painted(float off, float half_, float fw, float worn) {
	return (1.0 - smoothstep(half_, half_ + 0.01 + fw, abs(off))) * smoothstep(0.24, 0.42, worn);
}
const vec3 roadYellow = vec3(0.5, 0.38, 0.14);
const vec3 roadWhite = vec3(0.46, 0.455, 0.44);
/**
 * What the walk is laid with, by the street's sort (./light-glsl.ts, sectionAt): slabs with a line
 * to feel one's way by along an avenue, setts in a neon street, small flags in a market with
 * hatching before its stalls, planks on a bridge, polished stone in an arcade, tiles in a station, sheets of concrete with rails let in on a quay, and in a back street
 * asphalt that has been patched. Returns its colour; seam, tone and id are its stones'; iron: metal let into it.
 */
vec3 laid(vec2 p, vec2 fw, float fine, float inward, float wall, float sort, vec4 dirt, out float seam, out float tone, out vec2 id, out float iron) {
	iron = 0.0;
	if (sort > 8.5) {
		// A platform: pale tiles, two lines that lead to the gates, and by its edge one to feel and one not to pass.
		vec2 size = vec2(1.2, 0.6);
		vec2 cut = stones(p, size, fw, 0.006, fine);
		seam = cut.x * 0.8;
		tone = cut.y;
		id = floor(p / size);
		vec3 stone = vec3(0.35, 0.34, 0.335) * (0.86 + 0.22 * tone);
		stone = mix(stone, vec3(0.2, 0.36, 0.37), painted(inward + 2.35, 0.07, fw.y, 1.0));
		stone = mix(stone, vec3(0.5, 0.34, 0.14), painted(inward + 2.6, 0.07, fw.y, 1.0));
		float dots = smoothstep(0.34, 0.2, length(fract(p * 6.6) - 0.5)) * fine;
		stone = mix(stone, vec3(0.52, 0.42, 0.18) * (0.75 + 0.35 * dots), 1.0 - smoothstep(0.2, 0.21 + fw.y, abs(inward - 2.05)));
		return mix(stone, vec3(0.55), painted(inward - 2.62, 0.06, fw.y, 1.0));
	}
	if (sort > 7.5) {
		// An arcade's polished stone: chevrons down its middle between two lines of brass, plain slabs before the shops.
		float off = abs(inward);
		if (off > 2.6) {
			vec2 size = vec2(1.2, 1.2);
			vec2 cut = stones(p, size, fw, 0.006, fine);
			seam = cut.x * 0.7;
			tone = cut.y;
			id = floor(p / size);
			return mix(vec3(0.25, 0.235, 0.24) * (0.86 + 0.24 * tone), vec3(0.5, 0.38, 0.2), 1.0 - smoothstep(0.05, 0.06 + fw.y, off - 2.6));
		}
		float run = (p.x + off * 0.8) / 0.9;
		id = vec2(floor(run), sign(inward));
		tone = hash(vec3(id, 3.0));
		float to = min(min(fract(run), 1.0 - fract(run)) * 0.94, off);
		seam = (1.0 - smoothstep(0.004, 0.012 + max(fw.x, fw.y), to)) * fine * 0.7;
		float turn = mod(id.x, 4.0);
		vec3 stone = turn < 0.5 ? vec3(0.37, 0.34, 0.32) : turn < 1.5 ? vec3(0.23, 0.21, 0.22) : turn < 2.5 ? vec3(0.31, 0.24, 0.2) : vec3(0.23, 0.21, 0.22);
		return stone * (0.9 + 0.2 * tone);
	}
	if (sort > 6.5) {
		// A bridge's deck: planks across it between two strips of concrete, and joints that give.
		float strip = smoothstep(2.18, 2.2 + fw.y, abs(inward));
		float plank = p.x / 0.22;
		float to = min(fract(plank), 1.0 - fract(plank)) * 0.22;
		id = strip > 0.5 ? vec2(floor(p.x / 2.4), sign(inward)) : vec2(floor(plank), 0.0);
		tone = hash(vec3(id, 3.0));
		float far = 1.0 - smoothstep(0.05, 0.16, fw.x);
		float gap = (1.0 - smoothstep(0.006, 0.014 + fw.x, to)) * far;
		float cast_ = (1.0 - smoothstep(0.008, 0.016 + fw.x, abs(fract(p.x / 2.4) - 0.5) * 2.4)) * fine;
		seam = mix(gap, cast_, strip);
		vec3 board = vec3(0.17, 0.155, 0.15) * (0.8 + 0.4 * mix(0.5, tone, far));
		vec3 stone = vec3(0.3, 0.285, 0.28) * (0.84 + 0.24 * tone);
		stone = mix(stone, roadYellow * (0.75 + 0.5 * dirt.r), painted(abs(inward) - 2.36, 0.06, fw.y, dirt.a) * 0.9);
		iron = 1.0 - smoothstep(0.09, 0.1 + fw.x, abs(mod(p.x, 12.0) - 6.0));
		return mix(board, stone, strip);
	}
	if (sort > 3.5 && sort < 4.5) {
		// Setts, and every few metres a course of pale ones across.
		bool course = mod(p.x, 7.2) < 0.36;
		vec2 size = course ? vec2(0.36, 0.6) : vec2(0.24, 0.12);
		vec2 q = course ? vec2(mod(p.x, 7.2), p.y) : p;
		vec2 cut = stones(q, size, fw, 0.012, fine * (1.0 - smoothstep(0.02, 0.1, max(fw.x, fw.y))));
		seam = cut.x;
		tone = cut.y;
		id = floor(q / size);
		vec3 stone = course ? vec3(0.25, 0.237, 0.245) : mix(vec3(0.13, 0.122, 0.136), vec3(0.165, 0.143, 0.14), step(0.6, tone));
		// A drain down the middle, under a grating.
		float off = abs(inward + 0.2);
		iron = 1.0 - smoothstep(0.1, 0.11 + fw.y, off);
		return stone * (0.78 + 0.4 * mix(0.5, tone, fine));
	}
	if (sort > 4.5) {
		vec2 size = vec2(0.6, 0.6);
		vec2 cut = stones(p, size, fw, 0.008, fine);
		seam = cut.x;
		tone = cut.y;
		id = floor(p / size);
		vec3 stone = vec3(0.235, 0.215, 0.225) * (0.78 + 0.36 * tone);
		// Before the stalls the ground is hatched: nothing is to stand on it.
		float band = abs(wall - 3.05);
		float hatch = smoothstep(0.46, 0.5, abs(fract((p.x + inward) / 0.62) - 0.5) * 2.0);
		float paint = max(step(band, 0.2) * mix(0.5, hatch, fine), painted(band - 0.25, 0.035, fw.y, 1.0)) * smoothstep(0.26, 0.5, dirt.a);
		iron = (1.0 - smoothstep(0.12, 0.13 + fw.y, abs(wall - 2.5))) * step(0.12, fract(p.x / 3.0));
		return mix(stone, roadYellow * (0.7 + 0.5 * dirt.r), paint * 0.85);
	}
	if (sort > 2.5) {
		// Asphalt, dug up and laid again in one place and another.
		vec2 plot = vec2(5.2, 2.7);
		vec2 q = p / plot;
		q.x += 0.37 * floor(q.y);
		id = floor(q);
		tone = hash(vec3(id, 3.0));
		vec2 lo = vec2(hash(vec3(id, 4.0)), hash(vec3(id, 5.0))) * 0.35;
		vec2 hi = lo + 0.3 + 0.35 * vec2(hash(vec3(id, 6.0)), hash(vec3(id, 7.0)));
		vec2 at = fract(q);
		vec2 deep = min(at - lo, hi - at) * plot;
		float in_ = min(deep.x, deep.y);
		float patched = step(0.42, tone) * smoothstep(-0.01, 0.01 + fw.y, in_);
		seam = step(0.42, tone) * (1.0 - smoothstep(0.02, 0.035 + fw.y, abs(in_))) * fine;
		vec3 stone = vec3(0.19, 0.18, 0.185) * mix(1.0, mix(0.62, 1.28, fract(tone * 7.0)), patched);
		// Lids of the drains.
		vec2 lid = vec2(mod(p.x + 4.0, 15.0) - 7.5, inward + 0.9 * sign(hash(vec3(floor((p.x + 4.0) / 15.0), 1.0, 2.0)) - 0.5));
		float r = length(lid);
		iron = 1.0 - smoothstep(0.33, 0.34 + fw.y, r);
		seam = max(seam, (1.0 - smoothstep(0.02, 0.03 + fw.y, abs(r - 0.36))) * fine);
		return mix(stone, roadWhite * (0.7 + 0.5 * dirt.r), painted(wall - 1.15, 0.06, fw.y, dirt.a) * 0.8);
	}
	if (sort > 1.5) {
		// Sheets of concrete cast on the spot; two rails for the cranes there once were.
		vec2 size = vec2(5.0, 3.55);
		vec2 q = vec2(p.x, inward - 0.65);
		vec2 at = abs(fract(q / size) - 0.5) * size;
		vec2 to = size * 0.5 - at;
		seam = max(1.0 - smoothstep(0.008, 0.018 + fw.x, to.x), 1.0 - smoothstep(0.008, 0.018 + fw.y, to.y)) * fine;
		id = floor(q / size);
		tone = hash(vec3(id, 3.0));
		vec3 stone = vec3(0.3, 0.285, 0.28) * (0.82 + 0.26 * tone);
		stone *= 1.0 - 0.25 * smoothstep(0.55, 0.8, texture2D(uGrime, p.yx / vec2(2.6, 14.0)).b);
		float rail = min(abs(inward + 1.9), abs(inward - 0.35));
		iron = 1.0 - smoothstep(0.045, 0.055 + fw.y, rail);
		seam = max(seam, (1.0 - smoothstep(0.08, 0.09 + fw.y, rail)) * (1.0 - iron));
		stone = mix(stone, roadYellow * (0.75 + 0.5 * dirt.r), painted(inward - 1.95, 0.07, fw.y, dirt.a) * 0.9);
		// Now and then a bay marked out in white.
		float bay = mod(p.x, 40.0);
		float hatch = step(0.5, fract((p.x - inward) / 0.9));
		float box_ = step(bay, 5.0) * step(-0.0, inward - 0.75) * step(inward, 1.75);
		return mix(stone, roadWhite * (0.7 + 0.5 * dirt.r), box_ * mix(0.5, hatch, fine) * smoothstep(0.3, 0.5, dirt.a) * 0.7);
	}
	vec2 slab = vec2(1.2, 0.8);
	vec2 cut = stones(p, slab, fw, 0.008, fine);
	seam = cut.x;
	tone = cut.y;
	vec2 q = p / slab;
	id = floor(vec2(q.x + 0.5 * mod(floor(q.y), 2.0), q.y));
	// Here and there a slab was laid anew.
	return vec3(0.3, 0.27, 0.285) * (0.8 + 0.3 * tone) * (tone > 0.93 ? 1.25 : 1.0);
}
/** p: s and u; inward: metres from the middle towards the open side; wall: metres to the nearer houses' line; sort: the street's; wet: how wet it is there. */
Ground pavingAt(vec2 p, vec2 fw, float fine, float inward, float shut, float wall, float sort, bool road, float wet) {
	vec4 dirt = texture2D(uGrime, p / 3.3);
	vec4 broad = texture2D(uGrime, p / 17.0 + 0.31);
	vec3 colour = vec3(0.14, 0.13, 0.142);
	float tone = 0.5;
	float seam = 0.0;
	vec2 id = vec2(0.0);
	float iron = 0.0;
	if (!road) colour = laid(p, fw, fine, inward, wall, sort, dirt, seam, tone, id, iron);
	// (In a hall it is swept, and polished every night.)
	float soiled = sort > 7.5 ? 0.35 : 1.0;
	vec3 clean = colour;
	colour *= 0.62 + 0.5 * dirt.r + 0.3 * (dirt.g - 0.5) * fine + 0.35 * (dirt.a - 0.5) * fine;
	colour *= 0.7 + 0.6 * broad.r;
	// Chewed gum and oil.
	colour *= 1.0 - 0.3 * smoothstep(0.62, 0.7, texture2D(uGrime, p / 6.1 + 0.7).r);
	colour = mix(clean, colour, soiled);
	float pool = smoothstep(0.38, 0.72, fbm2(p * vec2(0.32, 0.55) + 4.0) * 0.8 + 0.2 * broad.b);
	// Wheels keep the carriageway swept: it is wet all over, and stands in few pools.
	pool *= smoothstep(0.15, 0.75, wet) * (road ? 0.3 : 1.0);
	float film = min(mix(0.5 + 0.3 * tone, 1.0, pool) * smoothstep(0.0, 0.55, wet), 1.0);
	float rough = mix(mix(0.24, 0.05 + 0.06 * tone + 0.05 * dirt.g, smoothstep(0.0, 0.6, wet)), 0.03, pool);
	// Each slab lies a little askew, and its face is rough: the lights in it break up.
	vec2 lean = (vec2(tone, hash(vec3(id, 8.0))) - 0.5) * vec2(0.028, 0.034) * (road ? 0.0 : 1.0);
	vec2 coarse = (dirt.gr - 0.5) * vec2(0.075, 0.045) + (texture2D(uGrime, p.yx / 1.9 + 0.43).gr - 0.5) * vec2(0.05, 0.06);
	vec3 n = normalize(vec3(lean.x + coarse.x * (1.0 - pool) * fine, 1.0, lean.y + coarse.y * (1.0 - pool) * fine));
	if (sort > 7.5) {
		film = 0.62 - 0.12 * dirt.r;
		rough = 0.035 + 0.05 * dirt.g;
		n = normalize(vec3(n.x * 0.3, 1.0, n.z * 0.3));
	}
	film *= 1.0 - 0.5 * seam;
	colour *= 1.0 - 0.45 * seam;
	if (road) {
		// Dry asphalt is grey, wet asphalt near black.
		colour *= mix(1.35, 0.72, smoothstep(0.0, 0.5, wet)) * (1.0 - 0.16 * smoothstep(0.35, 0.1, rutAt(inward)));
		colour = mix(colour, vec3(0.52, 0.51, 0.49) * (0.6 + 0.5 * dirt.r), roadPaint(p, fw, inward) * (0.55 + 0.4 * smoothstep(0.3, 0.5, dirt.a)));
	} else {
		float tactile = step(sort, 1.5) * step(abs(inward - 1.55), 0.3) * (1.0 - step(abs(fract((inward - 1.25) / 0.3 + 0.5) - 0.5) * 0.3, 0.012) * fine);
		vec2 dome = fract(p * vec2(6.6, 6.6)) - 0.5;
		vec3 yellow = vec3(0.4, 0.325, 0.18) * (0.55 + 0.6 * dirt.r + 0.3 * (dirt.a - 0.5)) * (1.0 + 0.45 * smoothstep(0.34, 0.2, length(dome)) * fine);
		colour = mix(colour, yellow, tactile);
		film *= 1.0 - 0.35 * tactile;
		// The gutter's grates along the closed side, and a wide one in the middle now and then.
		float gutter = step(abs(inward + shut - 0.75), 0.17) * step(0.25, fract(p.x / 9.0)) * step(sort, 4.5);
		vec2 wide = vec2(mod(p.x, 37.0) - 18.0, inward + 0.9);
		float grate = max(gutter, step(abs(wide.x), 0.9) * step(abs(wide.y), 0.55) * step(sort, 1.5));
		bool long_ = sort > 1.5 && sort < 2.5;
		float bars = step(0.45, fract(p.x * 13.0));
		colour = mix(colour, vec3(0.035) + 0.15 * mix(0.55, bars, fine), max(grate, long_ ? 0.0 : iron));
		if (long_) colour = mix(colour, vec3(0.3, 0.27, 0.26), iron);
		film *= 1.0 - 0.7 * grate;
		rough = mix(rough, 0.1, long_ ? iron : 0.0);
	}
	colour *= 1.0 - 0.35 * (1.0 - smoothstep(0.0, 0.8, wall));
	return Ground(colour, n, film, rough);
}
`;
/** Two tracks, each on its two rows of blocks in a bed of concrete. */
const trackBed = /* glsl */ `
Ground trackAt(vec2 p, vec2 fw, float fine, float inward) {
	vec4 dirt = texture2D(uGrime, p / 2.9);
	float off = min(abs(inward - ${TRACKS[0].toFixed(2)}), abs(inward - ${TRACKS[1].toFixed(2)}));
	float rail = abs(off - 0.72);
	vec3 colour = vec3(0.2, 0.185, 0.18) * (0.6 + 0.7 * dirt.r);
	float block = (1.0 - smoothstep(0.24, 0.25 + fw.y, rail)) * mix(0.55, smoothstep(0.19, 0.2 + fw.x, abs(fract(p.x / 0.7) - 0.5) * 0.7), fine);
	colour = mix(colour, vec3(0.34, 0.33, 0.32) * (0.7 + 0.5 * dirt.r), block);
	// What the wheels leave: rust beside the rails, and their heads worn bright.
	colour = mix(colour, vec3(0.2, 0.13, 0.09), 0.5 * smoothstep(0.3, 0.05, rail));
	float head = 1.0 - smoothstep(0.035, 0.045 + fw.y, rail);
	// A drain between the rails.
	colour *= 1.0 - 0.6 * (1.0 - smoothstep(0.12, 0.13 + fw.y, off));
	colour = mix(colour, vec3(0.62, 0.6, 0.58), head);
	return Ground(colour, vec3(0.0, 1.0, 0.0), 0.15 + 0.8 * head, 0.16 - 0.1 * head);
}
`;

/**
 * What a ray thrown up from the wet ground meets: it runs in the road's own coordinates to one of
 * the walls, and takes that wall's light there, spread upwards as wet ground spreads it. Where the
 * houses stand back or come nearer on its way, it is followed to those.
 */
const mirroredFrom = (lampHigh: number, calm: boolean) => /* glsl */ `
/** A wall's light about h, drawn out upwards. */
vec3 spread(float side, float s, float h, float lod) {
	return wallLight(side, s, h, lod) * 0.36 + wallLight(side, s, h * 0.7, lod) * 0.26 + wallLight(side, s, h * 1.38, lod) * 0.18
		+ wallLight(side, s, h * 0.45, lod) * 0.12 + wallLight(side, s, h * 0.27, lod + 0.7) * 0.08;
}
/** The same in a hall, which is straight from end to end: a wall, or over it the roof with its two rows of lamps. */
vec3 hallIn(vec3 ray, vec2 way, float s, float u, vec4 section, float rough) {
	bool station = abs(section.w) > 8.5;
	float across = dot(ray.xz, vec2(-way.y, way.x));
	float side = step(0.0, across);
	float t = min((side > 0.5 ? section.y - u : u + section.x) / max(abs(across), 1e-3), 120.0);
	float h = ray.y * t;
	vec3 light = spread(side, s + dot(ray.xz, way) * t, h, clamp(log2(max(t * rough, 0.12) * 4.0), 1.0, 6.0));
	light = max(mix(vec3(dot(light, vec3(0.33))), light, 1.2), 0.0) * exp(-t / 90.0) * 1.15;
	vec3 air = airThere() * 0.8;
	light = mix(light + vec3(0.1, 0.09, 0.09), air, smoothstep(station ? 6.0 : 11.5, station ? 9.0 : 14.0, h));
	light = mix(light, air, 1.0 - exp(-t / 70.0));
	t = (station ? 9.8 : 11.2) / max(ray.y, 0.02);
	float at = (u + across * t) * sign(section.w);
	float off = station ? min(abs(at + 3.7), abs(at - 2.6)) : abs(abs(at) - 2.6);
	float wide = 0.13 + t * rough * 0.7;
	return light + vec3(1.5, 1.28, 0.98) * exp(-off * off / (wide * wide)) * min(1.0, 0.3 / wide) * exp(-t / 60.0);
}
/** 1 on the carriageway and the water: what lies across them is seen lamp by lamp, not as one band. */
float parted = 0.0;
vec3 mirrored(vec3 ray, vec2 way, float s, float u, float y, float rough) {
	float along = dot(ray.xz, way);
	float across = dot(ray.xz, vec2(-way.y, way.x));
	vec3 far = uHaze * 0.62;
	vec4 here = sectionAt(s);
	float heading = atan(way.y, way.x);
	// The ray runs straight while the road bends away under it: stretch by stretch, until it is beyond a wall.
	float t = 0.0;
	float drift = 0.0;
	float left = u + here.x;
	float right = here.y - u;
	float side = -1.0;
	float shut = 0.0;
	float clear_ = 1.0;
	vec4 last = here;
	for (int i = 0; i < 8; i++) {
		float next = t * 1.55 + 3.0;
		float s1 = s + along * next;
		drift += along * (next - t) * sin(roadRow(s + along * 0.5 * (t + next), 2).x - heading);
		vec4 there = sectionAt(s1);
		float at = u + across * next - drift;
		float l = at + there.x;
		float r = there.y - at;
		if (min(l, r) < 0.0) {
			side = step(r, l);
			float before = max(side > 0.5 ? right : left, 0.0);
			float past = side > 0.5 ? r : l;
			t = mix(t, next, before / max(before - past, 1e-4));
			// The houses beyond a narrowing begin with a front that faces back: the ray ends there.
			shut = smoothstep(1.0, 5.0, side > 0.5 ? last.y - there.y : last.x - there.x);
			break;
		}
		l = at + last.x;
		r = last.y - at;
		if (min(l, r) < 0.0) {
			// It may have met the wall on its way here, before that broke off.
			float met = step(r, l);
			float before = max(met > 0.5 ? right : left, 0.0);
			float to = mix(t, next, before / max(before - min(l, r), 1e-4));
			vec4 where = sectionAt(s + along * to);
			if (abs(met > 0.5 ? where.y - last.y : where.x - last.x) < 2.0) {
				side = met;
				t = to;
				break;
			}
		}
		t = next;
		left = at + there.x;
		right = there.y - at;
		// Close by the corner of such a front the light beyond it is half hidden.
		if (last.x - there.x > 1.0) clear_ = min(clear_, smoothstep(0.0, 1.6, left));
		if (last.y - there.y > 1.0) clear_ = min(clear_, smoothstep(0.0, 1.6, right));
		last = there;
	}
	if (side < 0.0) return far;
	float s1 = s + along * t;
	// (The walls stand on the banks, whose level a bridge does not follow.)
	float h = y + max(ray.y, 0.002) * t - (sectionAt(s1).z - liftAt(s1) - here.z + liftAt(s));
	if (h < 0.0) return vec3(0.1);
	// In stone, however wet, a shop's light ends softly: over a metre or two.
	float lod = clamp(log2(max(t * rough, 0.12) * 4.0), 2.2 * (1.0 - parted), 6.0);
	// Boards show more in it than the rooms below them.
	float up = 1.0 + 0.4 * smoothstep(2.2, 4.0, h);
	vec3 light = spread(side, s1, h, lod);
	vec3 body = mix(mix(uFill * 0.26, vec3(0.14, 0.125, 0.14), lampsOn()), far, 1.0 - exp(-t / 90.0));
	// (Lights in it keep their colour better than what they light.)
	light = max(mix(vec3(dot(light, vec3(0.33))), light, 1.3), 0.0);
	light = light * exp(-t / 120.0) * 1.3 * up * (1.0 - 0.8 * shut) * mix(0.2, 1.0, clear_) * mix(1.0 - 0.7 * parted, 1.0, lampsOn()) + body;
	light *= mix(1.0, 0.2 + 1.5 * smoothstep(0.3, 0.75, noise2(vec2(s1 * 0.8, side * 9.0 + 3.0))), parted * smoothstep(6.0, 14.0, t)${calm ? " * lampsOn()" : ""});
	if (parted < 0.5) {
		// Where the wall breaks off, at a district's end, its light fades over the last metres: in rough ground nothing ends in a line.
		float on = sign(along);
		vec4 own = sectionAt(s1);
		for (int k = 1; k < 4; k++) {
			vec4 there = sectionAt(s1 + on * float(k));
			if (abs(side > 0.5 ? there.y - own.y : there.x - own.x) < 2.0) continue;
			light = mix(far, light, smoothstep(0.0, 3.0, float(k) - (on > 0.0 ? fract(s1) : 1.0 - fract(s1))));
			break;
		}
	}
	vec3 sky = skyAt(ray) + uHaze * 0.3 * lampsOn();
	light = mix(light, sky, smoothstep(${GLOW_HIGH + 2}.0, ${GLOW_HIGH + 20}.0, h));
	return mix(light, far, smoothstep(uMade - 24.0, uMade, aheadOf(s1)));
}
/** The barge under way in the water: rgb, and how much of it is seen there. Its place: metres beyond the eye, u, and half its length and width. */
uniform vec4 uBoat;
vec4 boatIn(vec3 ray, vec2 way, float s, float u) {
	float across = dot(ray.xz, vec2(-way.y, way.x));
	if (uBoat.z < 1.0 || abs(across) < 1e-3) return vec4(0.0);
	float t = (uBoat.y - sign(across) * uBoat.w - u) / across;
	if (t < 0.0) return vec4(0.0);
	float x = aheadOf(s) + dot(ray.xz, way) * t - uBoat.x;
	float h = max(ray.y, 0.002) * t;
	float load = step(0.3, x) * step(x, 6.3);
	float cabin = step(-6.2, x) * step(x, -2.6);
	float high = 1.1 + 2.0 * load + 2.2 * cabin;
	vec3 colour = uFill * 0.05 + lampColour * lampsOn() * (2.2 * exp(-pow((h - 0.8) * 7.0, 2.0)) + 1.6 * cabin * smoothstep(1.75, 1.9, h) * smoothstep(3.0, 2.85, h));
	return vec4(colour, step(abs(x), uBoat.z) * smoothstep(high + 0.15, high - 0.15, h));
}
/** The street lamps in the wet ground: a soft spot, drawn out along the ray. */
vec3 lampsIn(vec3 ray, vec2 way, float s, float u, vec4 section) {
	if (ray.y < 0.01 || abs(section.w) > 7.5) return vec3(0.0);
	float t = ${lampHigh.toFixed(2)} / ray.y;
	float s1 = s + dot(ray.xz, way) * t;
	float ds = s1 - ${LAMPS}.0 * floor(s1 / ${LAMPS}.0 + 0.5);
	float du = u + dot(ray.xz, vec2(-way.y, way.x)) * t - sign(section.w) * (lampRow(section) - ${LAMP_ARM.toFixed(2)});
	vec2 on = normalize(ray.xz);
	vec2 off = vec2(ds, du);
	float along = dot(off, vec2(dot(on, way), dot(on, vec2(-way.y, way.x))));
	float beside = dot(off, off) - along * along;
	return lampColour * 1.5 * lampsOn() * exp(-beside / mix(0.5, 0.12, parted) - along * along / (4.0 + t * 0.8)) * step(t, 60.0);
}
`;

/**
 * The ground with `paving` on it, GLSL that has `pavingAt` as the city's does, under street lamps
 * whose light is `lampHigh` metres up. `calm`: see `groundOf`.
 */
export const floorFragmentOf = (
	paving: string,
	lampHigh: number,
	calm = false,
) => /* glsl */ `
${streetLight}
varying vec2 vPath;
${groundOf(calm)}
${trackBed}
${paving}
${mirroredFrom(lampHigh, calm)}
void main() {
	float s = vPath.x;
	float u = vPath.y;
	vec3 view = vWorld - cameraPosition;
	float dist = length(view);
	view /= dist;
	vec2 fw = max(fwidth(vPath), vec2(1e-4));
	float fine = 1.0 - smoothstep(0.03, 0.25, max(fw.x, fw.y));
	vec4 section = sectionAt(s);
	float beyond = abs(section.w);
	float inward = u * sign(section.w);
	bool road = beyond < 1.5 && inward > 3.7;
	bool spans = beyond > 6.5 && beyond < 7.5;
	bool track = beyond > 8.5 && inward > ${(sections.station.right + 0.105).toFixed(3)};
	indoors = indoorsAt(s, 0.0);
	bool water = beyond > 1.5 && beyond < 2.5 && inward > 3.0 || spans && vWorld.y < groundAt(s) - 1.0;
	vec2 over = coverAt(s);
	vec2 way = wayAt(s);
	float shut = min(section.x, section.y);
	float wall = min(u + section.x, section.y - u);
	float roofed = max(smoothstep(0.0, 1.0, over.x + 0.5 * (noise2(vPath * 1.3) - 0.5) * step(0.01, over.x)), 1.0 - smoothstep(0.7, 1.3, wall));
	float wet = uWet * (1.0 - 0.85 * roofed);
	Ground ground;
	parted = road || water ? 1.0 : 0.0;
	if (water) ground = waterAt(vPath, fw, normalize(vec2(dot(view.xz, way), dot(view.xz, vec2(-way.y, way.x)))));
	else if (track) ground = trackAt(vPath, fw, fine, inward);
	else ground = pavingAt(vPath, fw, fine, inward, shut, wall, beyond, road, wet);

	float dry = 1.0 - 0.75 * smoothstep(0.0, 0.8, wet);
	vec3 light = uFill * 0.95 * openness(s, u, water ? -2.0 : 0.0) * (1.0 - 0.45 * over.x * (1.0 - indoors)) + roomLight(s, 1.0) * 1.9;
	light += wallsOn(s, u, 0.0, vec3(0.0, 0.0, 1.0)) * mix(0.3, 0.4, lampsOn());
	light += lampColour * lampPool(s, u) * 2.2 * lampsOn();
	float hidden = shadowAt(vWorld, vec3(0.0, 1.0, 0.0));
	if (uSunlight.r > 0.0) light += uSunlight * max(uSunDir.y, 0.0) * overRoofs(s, u, 0.0, way) * (1.0 - hidden) * (1.0 - indoors);
	if (!water) {
		// (It lies on the dry ground: wet, it mirrors it.)
		light += spill(s, u) * dry;
	}
	// Snow: trodden away where people go, left along the edges.
	float broad = beyond > 2.5 && !spans ? shut * 0.55 : 1.6;
	float ragged = 2.2 * (fbm2(vPath * 0.8) - 0.5) + 0.7 * (noise2(vPath * 3.7) - 0.5);
	float trodden = 1.0 - smoothstep(broad * 0.5, broad * 1.2, abs(u + 0.2) + ragged);
	if (road) trodden = 1.0 - smoothstep(0.2, 0.42, rutAt(inward) + 0.05 * ragged);
	// (None comes into a hall.)
	float cover = uCover * (1.0 - indoors);
	float lies = water ? 0.0 : (1.0 - roofed) * cover;
	light = min(light, vec3(mix(9.0, 1.12, cover)));
	float snow = lies * (1.0 - 0.85 * trodden) * smoothstep(0.05, 0.3, cover - 0.25 * noise2(vPath * 1.7));
	vec3 base = mix(ground.colour, vec3(0.3, 0.3, 0.32), lies * 2.4 * trodden * (1.0 - trodden));
	base = mix(base, vec3(0.74, 0.755, 0.79) * (0.88 + 0.16 * noise2(vPath * 6.0)), snow);
	float film = mix(max(ground.wet, water ? 1.0 : cover * trodden * 0.7), 0.0, snow);

	vec3 colour = base * light * mix(1.0, 0.36, film);
	// The ground's own slope, then the roughness of its face.
	vec3 right = vec3(-way.y, 0.0, way.x);
	vec3 up = normalize(cross(right, normalize(vec3(way.x, water ? 0.0 : over.y, way.y))));
	vec3 n = normalize(up + right * ground.n.z + vec3(way.x, 0.0, way.y) * ground.n.x);
	vec3 ray = reflect(view, n);
	ray.y = max(ray.y, 0.002);
	float fresnel = 0.035 + 0.965 * pow(1.0 - max(-view.y, 0.0), 5.0);
	float shine = min(max(fresnel, 0.42 * film) * mix(0.55, 1.0, film), 0.82) * mix(0.35, 1.0, smoothstep(0.0, 0.5, film)) * (1.0 - 0.9 * snow);
	// By lamplight dry ground, worn smooth, gives a dull gleam of the boards over it.
	shine = max(shine, (0.1 + 0.25 * fresnel) * lampsOn() * (1.0 - film) * (1.0 - snow));
	if (road) shine *= 0.62;
	if (water) shine = min(0.1 + 0.8 * fresnel, 0.75);
	// Rough stone gives the lights back in crumbs.
	float crumb = texture2D(uGrime, vPath.yx * vec2(0.9, 0.62)).g;
	float broken = water ? 1.0 : mix(1.0, 0.62 + 1.0 * smoothstep(0.3, 0.8, crumb), fine * smoothstep(0.015, 0.06, ground.rough));
	vec3 seen = indoors > 0.5 ? hallIn(ray, way, s, u, section, ground.rough) : broken * mirrored(ray, way, s, u, water ? -1.7 : liftAt(s), ground.rough) + lampsIn(ray, way, s, u, section);
	// Under a bridge the water is dark.
	if (spans && water) seen *= mix(0.2, 1.0, smoothstep(2.6, 4.4, abs(u)));
	if (water) {
		vec4 boat = boatIn(ray, way, s, u);
		seen = mix(seen, boat.rgb, boat.a);
	}
	colour += seen * shine * mix(0.45, 1.0, max(lampsOn(), water ? 1.0 : 0.0));
	gl_FragColor = vec4(hazed(colour, dist), 1.0);
}
`;
export const floorFragment = floorFragmentOf(cityPaving, 5.2);
