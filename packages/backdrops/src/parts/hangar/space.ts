/** The dark and the stars behind all that is built: seen through the windows alone. */
import { Mesh, PlaneGeometry, ShaderMaterial } from "three";
import { common, groundNoise } from "../climate/glsl";
import type { Company } from "../megacity/town";
import { spaceGlsl } from "./space-glsl";

export function createSpace(): Company<string> {
	const material = new ShaderMaterial({
		vertexShader: /* glsl */ `
varying vec3 vRay;
void main() {
	vec4 far = inverse(projectionMatrix) * vec4(position.xy, 1.0, 1.0);
	vRay = transpose(mat3(viewMatrix)) * (far.xyz / far.w);
	gl_Position = vec4(position.xy, 0.9999, 1.0);
}
`,
		fragmentShader: /* glsl */ `
${common}
${groundNoise}
varying vec3 vRay;
${spaceGlsl}
void main() {
	gl_FragColor = vec4(spaceAt(normalize(vRay)), 1.0);
}
`,
	});
	const mesh = new Mesh(new PlaneGeometry(2, 2), material);
	mesh.frustumCulled = false;
	// Last of all: hardly any of it is to be seen.
	mesh.renderOrder = 1;
	return {
		objects: [mesh],
		dispose() {
			mesh.geometry.dispose();
			material.dispose();
		},
	};
}
