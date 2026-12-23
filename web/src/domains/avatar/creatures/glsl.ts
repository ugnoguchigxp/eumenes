/**
 * How a creature's corners are posed and its skin is read. For the vertex shader: `poseAt` gives the
 * matrix that takes `position` as the file holds it to its place, one unit to the animal's length.
 * INFLUENCES: how many bones a corner hangs on, 4 or 2.
 */
export const poseGlsl = /* glsl */ `
#ifndef INFLUENCES
#define INFLUENCES 4
#endif
attribute vec4 skinIndex;
attribute vec4 skinWeight;
uniform highp sampler2D uPoses;
/** One picture element across and down, how many builds, and the rows of a block. */
uniform vec4 uPoseGrid;
mat4 boneAt(float bone, float v) {
	float u = (bone * 3.0 + 0.5) * uPoseGrid.x;
	vec4 a = texture2D(uPoses, vec2(u, v));
	vec4 b = texture2D(uPoses, vec2(u + uPoseGrid.x, v));
	vec4 c = texture2D(uPoses, vec2(u + 2.0 * uPoseGrid.x, v));
	return mat4(a.x, b.x, c.x, 0.0, a.y, b.y, c.y, 0.0, a.z, b.z, c.z, 0.0, a.w, b.w, c.w, 1.0);
}
/** 'phase': how far into its motion, 0 to 1; whole turns do not count. */
mat4 poseAt(float motion, float build, float phase) {
	float row = (motion * uPoseGrid.z + build) * uPoseGrid.w + fract(phase) * (uPoseGrid.w - 1.0);
	float v = (row + 0.5) * uPoseGrid.y;
	mat4 pose = skinWeight.x * boneAt(skinIndex.x, v) + skinWeight.y * boneAt(skinIndex.y, v);
#if INFLUENCES > 2
	pose += skinWeight.z * boneAt(skinIndex.z, v) + skinWeight.w * boneAt(skinIndex.w, v);
#endif
	return pose;
}
`;

/** For the fragment shader: the normal turned by the bumps' picture, its way over the skin read off the screen. */
export const bumpGlsl = /* glsl */ `
vec3 bumped(sampler2D bumps, vec2 uv, vec3 n, vec3 world) {
	vec3 q0 = dFdx(world);
	vec3 q1 = dFdy(world);
	vec2 s0 = dFdx(uv);
	vec2 s1 = dFdy(uv);
	vec3 p1 = cross(q1, n);
	vec3 p0 = cross(n, q0);
	vec3 t = p1 * s0.x + p0 * s1.x;
	vec3 b = p1 * s0.y + p0 * s1.y;
	float most = max(dot(t, t), dot(b, b));
	if (most <= 0.0) return n;
	vec3 m = texture2D(bumps, uv).xyz * 2.0 - 1.0;
	return normalize((t * m.x + b * m.y) * inversesqrt(most) + n * m.z);
}
`;
