/**
 * The metal that factories are made of: ribbed sheet, slats, plates with rust running down from
 * their joints, and open frames. Needs `hash`, `uNight`, `skyAt`, `solidNoise` (./glsl.ts) and `vGrid`.
 */
export const metalGlsl = /* glsl */ `
/** Rust's own colour, uneven; and how much of it there is: in patches, drawn out downwards. */
vec3 rusted(vec2 at, float seed) {
	return mix(vec3(0.33, 0.23, 0.18), vec3(0.47, 0.33, 0.25), solidNoise(at * 1.7 + seed));
}
float rustOn(vec2 at, float seed) {
	float patchy = solidNoise(vec2(at.x * 0.55 + seed, at.y * 0.12)) * 0.65 + solidNoise(vec2(at.x * 2.3 + seed, at.y * 0.3)) * 0.35;
	return smoothstep(0.62, 0.86, patchy);
}
/** Walls of ribbed sheet, a rib to a third of a metre, in lengths lapped one over the other. */
vec3 sheeted(vec3 base, float across, float up, float pixel, float high, float seed) {
	float rib = 0.5 + 0.5 * cos(across * 19.0);
	vec3 wall = base * mix(1.0, 0.84 + 0.22 * rib, 1.0 - smoothstep(0.1, 0.22, pixel));
	float sheet = floor(across / 3.6);
	wall *= 0.96 + 0.08 * hash(vec3(sheet, floor((high - up) / 3.0), seed));
	wall *= 1.0 - 0.12 * step(fract((high - up) / 3.0), 0.03);
	// From the eaves and the laps the rust runs down.
	float old = hash(vec3(seed, 7.0, 13.0));
	return mix(wall, rusted(vec2(across, up), seed), rustOn(vec2(across, up), seed) * (0.15 + 0.6 * old));
}
/** A shutter, or whatever else is in slats across, up and pixel counted in slats. */
vec3 slatted(vec3 base, float up, float pixel) {
	return base * mix(1.0, 0.8 + 0.3 * smoothstep(0.0, 0.6, fract(up)), 1.0 - smoothstep(0.3, 0.75, pixel));
}
/** The colour of a lamp out in the works: most are orange, some white. */
vec3 worksLamp(float roll) {
	return roll < 0.62 ? vec3(0.96, 0.66, 0.36) : vec3(0.88, 0.89, 0.84);
}
/** What the lamps in a row under the eaves throw down a wall by night; under: metres below the eaves. */
vec3 floodlit(float across, float under, float seed) {
	if (uNight <= 0.0) return vec3(0.0);
	float n = floor(across / 9.0 + 0.5);
	float on = step(hash(vec3(n, seed, 3.0)), vGrid.z) * uNight;
	vec2 from = vec2(across - n * 9.0, under - 1.0);
	// A cone of light, wider the further down.
	float wide = 0.7 + 0.55 * max(from.y, 0.0);
	float pool = exp(-from.x * from.x / (wide * wide)) * smoothstep(-0.3, 0.3, from.y) * exp(-from.y * 0.2);
	return worksLamp(hash(vec3(n, seed, 6.0))) * pool * on;
}
/** Tanks and columns: rings of plates, rust below their joints, and by night the lamps of the platforms. */
vec3 platedSteel(vec3 base, vec3 light, vec2 at, vec2 fm, vec3 n, vec3 view, float seed) {
	float ring = floor(at.y / 2.4);
	float close = 1.0 - smoothstep(0.12, 0.4, max(fm.x, fm.y));
	float joint = 1.0 - smoothstep(0.0, 0.05 + fm.y, fract(at.y / 2.4) * 2.4);
	float upright = 1.0 - smoothstep(0.0, 0.05 + fm.x, abs(fract(at.x / 6.0 + 0.37 * ring) - 0.5) * 6.0);
	vec3 steel = base * (0.97 + 0.06 * hash(vec3(ring, floor(at.x / 6.0 + 0.37 * ring), seed)));
	steel *= 1.0 - (0.14 * joint + 0.1 * upright) * close;
	float run = rustOn(vec2(at.x, at.y * 1.4), seed) * (0.4 + 0.6 * (1.0 - fract(at.y / 9.6)));
	steel = mix(steel, rusted(at, seed), run * (0.15 + 0.6 * hash(vec3(seed, 19.0, 2.0))));
	vec3 colour = steel * light;
	float rim = pow(1.0 - max(dot(view, n), 0.0), 3.0);
	colour = mix(colour, skyAt(reflect(-view, n)), 0.06 + 0.22 * rim);
	if (vGrid.z > 0.0 && uNight > 0.0) {
		float storey = max(vGrid.x, 1.0);
		float over = fract(at.y / storey) * storey;
		float spot = 0.55 + 0.45 * cos(at.x * 1.1 + seed + floor(at.y / storey) * 2.0);
		float pool = exp(-abs(over - 1.8) * 0.5) * spot;
		colour += steel * worksLamp(hash(vec3(seed, floor(at.y / storey), 4.0))) * pool * vGrid.z * uNight * 1.35;
	}
	return colour;
}
/**
 * An open frame: posts, beams, a brace in some of its bays, a stair going up one of them, and yellow
 * rails on its floors. at: metres from its lower left. A line is never thinner than a pixel, and what is
 * thin goes first the further off it stands.
 */
vec4 steelFrame(vec3 base, vec3 light, vec2 at, vec2 fm, vec2 size, float seed) {
	vec2 count = max(vec2(1.0), floor(size / vGrid.yx + 0.5));
	vec2 bay = size / count;
	vec2 cell = clamp(floor(at / bay), vec2(0.0), count - 1.0);
	vec2 f = at - cell * bay;
	vec2 near = min(f, bay - f);
	float px = max(fm.x, fm.y);
	vec2 least = fm * 0.55;
	float post = step(near.x, max(0.24, least.x));
	float beam = step(near.y, max(0.2, least.y));
	float roll = hash(vec3(cell, seed));
	bool stair = cell.x == floor(hash(vec3(seed, 5.0, 1.0)) * count.x);
	vec2 u = f / bay;
	if (mod(cell.y, 2.0) > 0.5) u.x = 1.0 - u.x;
	float slant = abs(u.y - u.x) * bay.x * bay.y / length(bay);
	float thin = 1.0 - smoothstep(0.16, 0.34, px);
	float brace = stair ? step(slant, max(0.3, least.y)) : step(slant, max(0.1, px * 0.55)) * step(roll, 0.4) * step(0.02, thin);
	float rail = max(step(abs(f.y - 1.1), max(0.05, least.y)), step(abs(f.y - 0.6), 0.03) * step(px, 0.06)) * step(px, 0.24) * step(cell.y + 0.5, count.y);
	float there = max(max(post, beam), max(brace, rail * step(0.5, cell.y + f.y)));
	vec3 steel = mix(base, rusted(at, seed), 0.5 * rustOn(at * vec2(2.0, 1.0), seed));
	steel = mix(steel, vec3(0.68, 0.56, 0.3), rail * (1.0 - max(post, beam)) * 0.8);
	vec3 colour = steel * light;
	// A lamp under each floor, in the middle of the bay.
	float lit = step(hash(vec3(cell, seed + 9.0)), vGrid.z) * uNight;
	vec2 lamp = f - vec2(0.5, 1.0) * bay + vec2(0.0, 0.75);
	float r = length(lamp);
	vec3 glow = worksLamp(hash(vec3(cell, seed + 3.0)));
	colour += (steel + 0.06) * glow * exp(-r * 0.42) * 1.5 * lit;
	float bulb = step(r, max(0.2, px * 0.8)) * lit;
	return vec4(mix(colour, glow, bulb), max(there, bulb));
}
`;
