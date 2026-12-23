import {
	IcosahedronGeometry,
	InstancedBufferGeometry,
	InstancedInterleavedBuffer,
	InterleavedBufferAttribute,
	Mesh,
	ShaderMaterial,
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
const STRIDE = 10;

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
	vec4 world = modelMatrix * vec4(local + aAt.xyz, 1.0);
	vNormal = n;
	vWorld = world.xyz;
	vColour = aColour;
	gl_Position = projectionMatrix * viewMatrix * world;
}
`;
/** Angular grain and strata, dark where the sea wets them, white where it breaks. */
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
	float gRock = solidNoise(vWorld.xz * 0.45 + vWorld.y * 0.6) * 0.6 + solidNoise(vWorld.xy * 1.4) * 0.4;
	float strata = 0.5 + 0.5 * sin(vWorld.y * 3.2 + gRock * 2.5);
	vec3 rockCol = vColour * (0.72 + 0.42 * gRock + 0.10 * strata);
	vec3 rockN = normalize(n + vec3(dFdx(gRock), 0.0, dFdy(gRock)) * 0.45);
	float rSun = max(dot(rockN, uSunDir), 0.0) * uSunStrength * (1.0 - occ * uShadowStrength * 0.6);
	vec3 rLight = mix(uGroundAmbient, uSkyAmbient, rockN.y * 0.5 + 0.5) + uSunColour * rSun;
	float wetBand = 1.0 - smoothstep(-0.4, 0.75, vWorld.y);
	rockCol *= 1.0 - 0.34 * wetBand;
	float splash = (1.0 - smoothstep(0.0, 0.22, abs(vWorld.y + 0.35 + sin(uClock * 1.3 + vWorld.x * 0.6) * 0.08)));
	rockCol = weathered(rockCol * rLight, rockN, view, rLight, 0.85);
	rockCol = mix(rockCol, vec3(0.86, 0.89, 0.90) * rLight, splash * 0.55);
	gl_FragColor = vec4(fogged(rockCol, distance, view), 1.0);
}
`;

/** An angular lump, flat-faceted. */
function lump() {
	const shape = new IcosahedronGeometry(1, 2).toNonIndexed();
	const at = shape.getAttribute("position");
	for (let i = 0; i < at.count; i++) {
		const [x, y, z] = [at.getX(i), at.getY(i), at.getZ(i)];
		const n =
			0.86 +
			0.16 * Math.sin(x * 3.1 + y * 2.4 + z * 1.9) +
			0.1 * Math.cos(x * 5.7 - z * 4.3 + y * 2.1);
		at.setXYZ(i, x * n, y * n, z * n);
	}
	shape.computeVertexNormals();
	return shape;
}

export function createBreakwaters(uniforms: Record<string, IUniform>) {
	const shape = lump();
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
