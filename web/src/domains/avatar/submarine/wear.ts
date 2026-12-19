/**
 * How the sights' wrecks have worn, for the parts' fragment shader: rusted steel and rotted
 * wood, read from each part's wear (see `Part.wear`). Uses the shader's `vWorld`, `vLocal` and
 * `vThin`, and `noise2` and `fbm2` from the noise.
 */
export const wearGlsl = /* glsl */ `
/** Where on a face a pattern is read: along and up a side, or across a top. */
vec2 faceAt(vec3 n) {
	if (abs(n.y) > 0.7) return vWorld.xz;
	return vec2(abs(n.z) > abs(n.x) ? vWorld.x : vWorld.z, vWorld.y);
}
/**
 * Lines every 'spacing' along a coordinate of the part's own, 'width' of the spacing wide;
 * none on a face along which that coordinate does not change.
 */
float lines(float coordinate, float spacing, float width) {
	float u = coordinate / spacing;
	float across = fwidth(u);
	return smoothstep(0.5 - width, 0.5 - width * 0.4, abs(fract(u) - 0.5)) * smoothstep(0.0, 0.02, across) * (1.0 - smoothstep(0.3, 0.6, across));
}
/** Two octaves of noise, for the fine grain: the far detail of four is not seen. */
float fine2(vec2 p, uint seed) {
	return (noise2(p, seed) * 2.0 + noise2(p * 2.03 + vec2(17.3, -9.1), seed)) / 3.0;
}
/** Silt settled on whatever faces up. */
vec3 silted(vec3 c, vec3 n) {
	return mix(c, vec3(0.33, 0.31, 0.27), smoothstep(0.55, 0.95, n.y) * 0.45);
}
/**
 * Steel long under the sea: rust over almost all of it, darker and lighter runs of it streaking
 * down its sides, a few scraps of paint left, pits of dark scale, the seams of its plates, and
 * silt on top.
 */
vec3 rusted(vec3 paint, vec3 n, float amount) {
	vec2 f = faceAt(n);
	float side = 1.0 - abs(n.y);
	float broad = fbm2(f * 0.22, 43u);
	float fine = fine2(f * 1.7, 47u);
	float run = fbm2(vec2(f.x * 1.4, f.y * 0.06), 41u);
	float pits = fine2(f * 4.0, 49u);
	vec3 c = mix(vec3(0.29, 0.2, 0.14), vec3(0.42, 0.28, 0.19), smoothstep(0.3, 0.8, fine));
	c = mix(c, vec3(0.19, 0.13, 0.09), side * smoothstep(0.5, 0.75, run) * 0.75);
	c = mix(c, vec3(0.48, 0.33, 0.22), side * smoothstep(0.65, 0.85, 1.0 - run) * 0.35);
	c = mix(c, vec3(0.14, 0.11, 0.09), smoothstep(0.64, 0.8, pits) * 0.6 * amount);
	c = mix(c, paint, smoothstep(0.64, 0.72, broad + (1.0 - amount) * 0.6));
	// The plates' seams: strakes along the hull and butts across them, darker where rust gathers.
	float seam = max(lines(vLocal.x, 6.5, 0.04), lines(vLocal.y, 2.3, 0.06)) * (1.0 - vThin);
	c *= 1.0 - 0.4 * seam * min(1.0, amount * 1.5);
	return silted(c, n);
}
/**
 * Wood centuries under the sea: its planks gone grey, dark where it has rotted soft, eaten
 * into by worms, and silt on top.
 */
vec3 rotted(vec3 wood, vec3 n, float amount) {
	vec2 f = faceAt(n);
	float grain = fine2(vec2(f.x * 0.15, f.y * 3.0), 51u);
	float soft = fbm2(f * 0.35, 53u);
	float worm = fine2(f * 3.1, 57u);
	vec3 grey = vec3(0.34, 0.32, 0.28);
	vec3 rot = vec3(0.13, 0.11, 0.09);
	vec3 c = mix(wood, grey, 0.35 + 0.35 * amount) * (0.8 + 0.35 * grain);
	c = mix(c, rot, smoothstep(0.45, 0.7, soft + amount * 0.25 - 0.1) * amount);
	c = mix(c, rot * 0.7, smoothstep(0.62, 0.8, worm) * amount * 0.7);
	// The planks: long strakes along it, their butts staggered.
	float r = floor(vLocal.y / 0.42);
	float seam = max(lines(vLocal.y, 0.42, 0.1), lines(vLocal.x + r * 1.55, 4.2, 0.015)) * (1.0 - vThin);
	c *= 1.0 - 0.45 * seam;
	return silted(c, n);
}
`;
