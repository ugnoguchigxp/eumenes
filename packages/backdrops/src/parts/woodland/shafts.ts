import {
	AdditiveBlending,
	BufferGeometry,
	Float32BufferAttribute,
	Mesh,
	ShaderMaterial,
	Vector2,
	type IUniform,
	type PerspectiveCamera,
} from "three";
import { common } from "../climate/glsl";

/** Thin sheets of air before the eye, the nearest and the furthest so many metres off. */
const SHEETS = 12;
const [NEAR, FAR] = [2.2, 40] as const;

const vertexShader = /* glsl */ `
attribute float aFar;
uniform vec2 uLens;
varying vec3 vWorld;
void main() {
	vec3 own = vec3(position.xy * uLens * aFar * 1.05, -aFar);
	vWorld = (inverse(viewMatrix) * vec4(own, 1.0)).xyz;
	gl_Position = projectionMatrix * vec4(own, 1.0);
}
`;
const fragmentShader = /* glsl */ `
${common}
uniform highp sampler2DShadow uShadowMap;
uniform mat4 uShadowMatrix;
uniform float uShadowStrength;
uniform float uAir;
varying vec3 vWorld;
void main() {
	vec3 at = (uShadowMatrix * vec4(vWorld, 1.0)).xyz * 0.5 + 0.5;
	if (at.x < 0.0 || at.x > 1.0 || at.y < 0.0 || at.y > 1.0) discard;
	float sun = 0.0;
	for (int i = 0; i < 4; i++)
		sun += texture(uShadowMap, vec3(at.xy + (vec2(float(i % 2), float(i / 2)) - 0.5) * 0.004, at.z)) * 0.25;
	vec3 along = normalize(vWorld - cameraPosition);
	float phase = 0.25 + 1.6 * pow(max(dot(along, uSunDir), 0.0), 6.0);
	float edge = smoothstep(0.0, 0.1, min(min(at.x, 1.0 - at.x), min(at.y, 1.0 - at.y)));
	gl_FragColor = vec4(uSunColour * uSunStrength * sun * phase * edge * uAir * uShadowStrength, 1.0);
}
`;

/**
 * Shafts of sunlight between the trees: what the sun's shadows (../sun-shadows.ts) leave open of the air lights
 * up a little. The scene adds `mesh`, and calls `aim` before each picture with how much of it there is, 0 to 1.
 */
export function createSunShafts(uniforms: Record<string, IUniform>) {
	const position: number[] = [];
	const far: number[] = [];
	const index: number[] = [];
	for (let k = SHEETS - 1; k >= 0; k--) {
		const d = NEAR + (FAR - NEAR) * ((k + 0.5) / SHEETS) ** 1.5;
		const v = position.length / 3;
		position.push(-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0);
		far.push(d, d, d, d);
		index.push(v, v + 1, v + 2, v, v + 2, v + 3);
	}
	const geometry = new BufferGeometry();
	geometry.setAttribute("position", new Float32BufferAttribute(position, 3));
	geometry.setAttribute("aFar", new Float32BufferAttribute(far, 1));
	geometry.setIndex(index);
	const own = { uLens: { value: new Vector2() }, uAir: { value: 0 } };
	const material = new ShaderMaterial({
		uniforms: { ...uniforms, ...own },
		vertexShader,
		fragmentShader,
		transparent: true,
		depthWrite: false,
		blending: AdditiveBlending,
	});
	const mesh = new Mesh(geometry, material);
	mesh.frustumCulled = false;
	mesh.renderOrder = 30;
	return {
		mesh,
		aim(camera: PerspectiveCamera, strength: number) {
			const half = Math.tan((camera.fov * Math.PI) / 360);
			own.uLens.value.set(half * camera.aspect, half);
			own.uAir.value = (0.85 * strength) / SHEETS;
			mesh.visible =
				strength > 0.02 && (uniforms.uShadowStrength!.value as number) > 0.05;
		},
		dispose() {
			geometry.dispose();
			material.dispose();
		},
	};
}
