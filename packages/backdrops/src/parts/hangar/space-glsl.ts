/** What one sees out of the ship: black, and stars that stand still. */
export const spaceGlsl = /* glsl */ `
/** Stars in the cells of a grid laid on the six sides of a box round the eye, one in 'few' of them. */
float starsIn(vec2 at, float side, float cells, float few) {
	vec2 grid = at * cells;
	vec2 id = floor(grid);
	vec3 key = vec3(id, side * 7.0 + cells);
	float there = hash(key);
	if (there > few) return 0.0;
	vec2 off = fract(grid) - 0.5 - 0.5 * (vec2(hash(key + 11.0), hash(key + 23.0)) - 0.5);
	// (Never smaller than one element of the picture, only fainter: else they would flicker.)
	float px = max(length(fwidth(grid)) * 0.75, 1e-4);
	float bright = 0.12 + 1.5 * pow(hash(key + 31.0), 7.0);
	float own = 0.011 + 0.017 * bright;
	float wide = max(px, own);
	return bright * exp(-dot(off, off) / (wide * wide)) * min(1.0, 1.6 * own / wide);
}
vec3 spaceAt(vec3 ray) {
	vec3 a = abs(ray);
	vec3 q = a.x > a.y && a.x > a.z ? vec3(ray.yz / a.x, sign(ray.x)) : a.y > a.z ? vec3(ray.xz / a.y, 2.0 * sign(ray.y)) : vec3(ray.xy / a.z, 3.0 * sign(ray.z));
	// (Where one side of the box meets the next the grid jumps, and no star is drawn.)
	if (max(fwidth(q.x), fwidth(q.y)) > 0.1) return vec3(0.004, 0.005, 0.008);
	float bright = starsIn(q.xy, q.z, 26.0, 0.42) + 0.6 * starsIn(q.xy + 0.37, q.z, 61.0, 0.3);
	float band = exp(-pow(dot(ray, vec3(0.36, 0.83, -0.42)) * 3.4, 2.0));
	bright += 0.4 * band * starsIn(q.xy + 0.11, q.z, 118.0, 0.5);
	return vec3(0.004, 0.005, 0.008) + vec3(0.0075, 0.008, 0.0105) * band * (0.5 + noise2(q.xy * 5.0)) + mix(vec3(0.86, 0.91, 1.0), vec3(1.0, 0.93, 0.82), noise2(q.xy * 60.0)) * bright;
}
`;
