import {
	BufferGeometry,
	Float32BufferAttribute,
	InstancedBufferGeometry,
	InstancedInterleavedBuffer,
	InterleavedBufferAttribute,
	LatheGeometry,
	Mesh,
	Quaternion,
	ShaderMaterial,
	Vector2,
	Vector3,
	type IUniform,
} from "three";
import { solidNoiseGlsl } from "../../parts/buildings/glsl";
import { common } from "../../parts/climate/glsl";
import { shadowGlsl } from "../../parts/sun-shadows";
import { trainShadowMap } from "./shadows";

/**
 * The blocks heaped before a breakwater. Each is 10 numbers: x, y, z and a turn about z; width,
 * height and depth; r, g and b.
 */
export const STRIDE = 10;

const vertexShader = /* glsl */ `
attribute vec4 aAt;
attribute vec3 aSize;
attribute vec3 aColour;
varying vec3 vNormal;
varying vec3 vWorld;
varying vec3 vColour;
void main() {
	vec3 local = position * aSize;
	vec3 n = normalize(normal / aSize);
	float c = cos(aAt.w);
	float s = sin(aAt.w);
	local.xy = vec2(local.x * c - local.y * s, local.x * s + local.y * c);
	n.xy = vec2(n.x * c - n.y * s, n.x * s + n.y * c);
	// (And about y, so that no two lie alike.)
	float a = aAt.w * 3.7;
	mat2 about = mat2(cos(a), sin(a), -sin(a), cos(a));
	local.xz = about * local.xz;
	n.xz = about * n.xz;
	vec4 world = modelMatrix * vec4(local + aAt.xyz, 1.0);
	vNormal = n;
	vWorld = world.xyz;
	vColour = aColour;
	gl_Position = projectionMatrix * viewMatrix * world;
}
`;
/** Cast concrete, dark and green where the sea wets it, white where it breaks. */
const fragmentShader = /* glsl */ `
${common}
varying vec3 vNormal;
varying vec3 vWorld;
varying vec3 vColour;
${shadowGlsl(trainShadowMap)}
${solidNoiseGlsl}
void main() {
	vec3 n = normalize(vNormal);
	vec3 toEye = cameraPosition - vWorld;
	float distance = length(toEye);
	vec3 view = toEye / distance;
	float occ = shadowAt(vWorld, n);
	float worn = solidNoise(vWorld.xz * 0.9 + vWorld.y * 0.8) * 0.6 + solidNoise(vWorld.xy * 2.6) * 0.4;
	vec3 rockCol = vColour * (0.86 + 0.2 * worn);
	vec3 rockN = n;
	float rSun = max(dot(rockN, uSunDir), 0.0) * uSunStrength * (1.0 - occ * uShadowStrength * 0.6);
	vec3 rLight = mix(uGroundAmbient, uSkyAmbient, rockN.y * 0.5 + 0.5) + uSunColour * rSun;
	float wetBand = 1.0 - smoothstep(-0.4, 0.75, vWorld.y);
	rockCol *= 1.0 - 0.36 * wetBand;
	rockCol = mix(rockCol, vec3(0.24, 0.27, 0.18), 0.6 * (1.0 - smoothstep(-0.5, 0.25, vWorld.y + 0.5 * (worn - 0.5))));
	float splash = (1.0 - smoothstep(0.0, 0.22, abs(vWorld.y + 0.35 + sin(uClock * 1.3 + vWorld.x * 0.6) * 0.08)));
	rockCol = weathered(rockCol * rLight, rockN, view, rLight, 0.85);
	rockCol = mix(rockCol, vec3(0.86, 0.89, 0.90) * rLight, splash * 0.55);
	gl_FragColor = vec4(fogged(rockCol, distance, view), 1.0);
}
`;

/** A tetrapod: four stout legs, each narrowing to its end, as far apart from one another as they can be. */
function tetrapod() {
	const ends = [
		[1, 1, 1],
		[1, -1, -1],
		[-1, 1, -1],
		[-1, -1, 1],
	].map(([x, y, z]) => new Vector3(x, y, z).normalize());
	const up = new Vector3(0, 1, 0);
	const legs = ends.map((way) =>
		new LatheGeometry(
			[
				[0.46, 0],
				[0.31, 0.92],
				[0.24, 1],
				[0, 1],
			].map(([r, h]) => new Vector2(r, h)),
			10,
		)
			.applyQuaternion(new Quaternion().setFromUnitVectors(up, way))
			.toNonIndexed(),
	);
	const shape = new BufferGeometry();
	for (const name of ["position", "normal"])
		shape.setAttribute(
			name,
			new Float32BufferAttribute(
				legs.flatMap((leg) => [...leg.getAttribute(name).array]),
				3,
			),
		);
	for (const leg of legs) leg.dispose();
	return shape;
}

export function createBreakwaters(uniforms: Record<string, IUniform>) {
	const shape = tetrapod();
	const material = new ShaderMaterial({
		uniforms,
		vertexShader,
		fragmentShader,
	});
	return {
		/** A mesh of these blocks, its geometry the caller's to give back; null for none. */
		place(blocks: Float32Array) {
			if (!blocks.length) return null;
			const geometry = new InstancedBufferGeometry();
			for (const name of ["position", "normal"])
				geometry.setAttribute(name, shape.getAttribute(name).clone());
			const buffer = new InstancedInterleavedBuffer(blocks, STRIDE);
			const set = (name: string, size: number, from: number) =>
				geometry.setAttribute(
					name,
					new InterleavedBufferAttribute(buffer, size, from),
				);
			set("aAt", 4, 0);
			set("aSize", 3, 4);
			set("aColour", 3, 7);
			geometry.instanceCount = blocks.length / STRIDE;
			const mesh = new Mesh(geometry, material);
			mesh.frustumCulled = false;
			return mesh;
		},
		dispose() {
			shape.dispose();
			material.dispose();
		},
	};
}
