/**
 * GLSL noise laid in square tiles `tile` metres across: `vec3 noisedIn(vec2 q, int m, ivec2 t)`,
 * gradient noise with m cells to a tile at q (metres into the tile t): its value, then its slope
 * per metre. Counted from the tile, so it stays fine however far out the place lies, and no seam
 * shows where two tiles meet.
 */
export const tiledNoiseGlsl = (tile: number) => /* glsl */ `
const float TILE = ${tile.toFixed(1)};
uint hash2(ivec2 p) {
	uint h = (uint(p.x) * 0x8da6b343u) ^ (uint(p.y) * 0xd8163841u);
	h = (h ^ (h >> 15u)) * 0x2c1b3c6du;
	h = (h ^ (h >> 12u)) * 0x297a2d39u;
	return h ^ (h >> 15u);
}
vec2 grad2(ivec2 p) {
	uint h = hash2(p);
	return vec2(float(h & 0xffffu), float(h >> 16u)) / 32767.5 - 1.0;
}
vec3 noisedIn(vec2 q, int m, ivec2 tile) {
	float cell = TILE / float(m);
	vec2 x = q / cell;
	vec2 fl = floor(x);
	vec2 f = x - fl;
	ivec2 i = ivec2(fl) + tile * m;
	vec2 ga = grad2(i);
	vec2 gb = grad2(i + ivec2(1, 0));
	vec2 gc = grad2(i + ivec2(0, 1));
	vec2 gd = grad2(i + ivec2(1, 1));
	float va = dot(ga, f);
	float vb = dot(gb, f - vec2(1.0, 0.0));
	float vc = dot(gc, f - vec2(0.0, 1.0));
	float vd = dot(gd, f - vec2(1.0, 1.0));
	vec2 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
	vec2 du = 30.0 * f * f * (f * (f - 2.0) + 1.0);
	float k = va - vb - vc + vd;
	float v = va + u.x * (vb - va) + u.y * (vc - va) + u.x * u.y * k;
	vec2 d = ga + u.x * (gb - ga) + u.y * (gc - ga) + u.x * u.y * (ga - gb - gc + gd)
		+ du * (u.yx * k + vec2(vb, vc) - va);
	return vec3(v, d / cell);
}
`;
