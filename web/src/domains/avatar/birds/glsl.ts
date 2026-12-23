import { common, landLight } from "../climate/glsl";

/**
 * Puts a corner where its bird's bones have it (./poses.ts), in metres from the eye. The birds of one
 * draw lie in the rows from uFrom on. For GLSL ES 3.
 */
export const birdPose = /* glsl */ `
uniform highp sampler2D uPoses;
uniform int uFrom;
void birdCorner(vec3 corner, vec3 facing, vec4 bone, vec4 share, out vec3 fromEye, out vec3 normal) {
	vec4 x = vec4(0.0);
	vec4 y = vec4(0.0);
	vec4 z = vec4(0.0);
	int row = uFrom + gl_InstanceID;
	for (int i = 0; i < 4; i++) {
		int at = int(bone[i] + 0.5) * 3;
		x += share[i] * texelFetch(uPoses, ivec2(at, row), 0);
		y += share[i] * texelFetch(uPoses, ivec2(at + 1, row), 0);
		z += share[i] * texelFetch(uPoses, ivec2(at + 2, row), 0);
	}
	vec4 p = vec4(corner, 1.0);
	fromEye = vec3(dot(x, p), dot(y, p), dot(z, p));
	normal = vec3(dot(x.xyz, facing), dot(y.xyz, facing), dot(z.xyz, facing));
}
`;

/** For three.js (./three.ts), in the land's light (../climate). */
export const birdVertex = /* glsl */ `
${birdPose}
attribute vec4 aBone;
attribute vec4 aShare;
varying vec3 vFromEye;
varying vec3 vNormal;
varying vec2 vUv;
void main() {
	birdCorner(position, normal, aBone, aShare, vFromEye, vNormal);
	vUv = uv;
	gl_Position = projectionMatrix * vec4(mat3(viewMatrix) * vFromEye, 1.0);
}
`;
export const birdFragment = /* glsl */ `
uniform float uShadowStrength;
${common}
${landLight}
uniform sampler2D uPicture;
varying vec3 vFromEye;
varying vec3 vNormal;
varying vec2 vUv;
void main() {
	float far = length(vFromEye);
	vec3 colour = texture2D(uPicture, vUv).rgb * litWith(normalize(vNormal), 0.0);
	gl_FragColor = vec4(fogged(colour, far, -vFromEye / far), 1.0);
}
`;
