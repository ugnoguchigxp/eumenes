import {
	BufferAttribute,
	BufferGeometry,
	CustomBlending,
	Data3DTexture,
	GLSL3,
	LinearFilter,
	Mesh,
	NoBlending,
	OneFactor,
	OneMinusSrcAlphaFactor,
	RGBAFormat,
	RawShaderMaterial,
	RepeatWrapping,
	UnsignedByteType,
	Vector4,
	type IUniform,
} from "three";
import { createRandom } from "../../parts/backdrop-gl";

export const precision = `precision highp float;
precision highp int;
precision highp sampler3D;
`;

const GRAIN = 64;
/** Four values of chance at every step of a cube that repeats: read, it costs less than working out. */
export function createGrain() {
	const data = new Uint8Array(GRAIN ** 3 * 4);
	const random = createRandom(12345);
	for (let i = 0; i < data.length; i++) data[i] = Math.floor(random() * 256);
	const texture = new Data3DTexture(data, GRAIN, GRAIN, GRAIN);
	texture.format = RGBAFormat;
	texture.type = UnsignedByteType;
	texture.minFilter = LinearFilter;
	texture.magFilter = LinearFilter;
	texture.wrapS = texture.wrapT = texture.wrapR = RepeatWrapping;
	texture.needsUpdate = true;
	return texture;
}

/** Smooth noise from the cube, and sums of ever finer layers of it: all from 0 to 1. */
export const grainChunk = `
// pow() of a number below nothing is undefined.
float square(float x) { return x * x; }
uniform sampler3D grain;
vec4 grains(vec3 p) {
	vec3 i = floor(p);
	vec3 f = fract(p);
	f = f * f * (3.0 - 2.0 * f);
	return textureLod(grain, (i + f + 0.5) / ${GRAIN}.0, 0.0);
}
float noise(vec3 p) { return grains(p).r; }
// Every finer layer is turned, so that the cells of the cube never show as squares.
const mat3 askew = mat3(0.0, 0.8, 0.6, -0.8, 0.36, -0.48, -0.6, -0.48, 0.64);
float fbm(vec3 p) {
	float sum = 0.0;
	float share = 0.5;
	for (int i = 0; i < 4; i++) {
		sum += share * noise(p);
		p = askew * p * 2.03 + vec3(1.7);
		share *= 0.5;
	}
	return sum;
}
`;

/** A rectangle of the screen: \`rect\` is its middle and half its sides, each from -1 to 1. */
const planeVertex = `${precision}
in vec2 corner;
uniform vec4 rect;
uniform float aspect;
out vec2 at;
out vec2 uv;
void main() {
	vec2 spot = rect.xy + corner * rect.zw;
	at = spot * vec2(aspect, 1.0);
	uv = corner;
	gl_Position = vec4(spot, 0.0, 1.0);
}`;

/** Two triangles over the whole of a target or a rectangle of it. */
export function planeGeometry() {
	const geometry = new BufferGeometry();
	geometry.setAttribute(
		"corner",
		new BufferAttribute(new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), 2),
	);
	geometry.setIndex([0, 1, 2, 2, 1, 3]);
	return geometry;
}

/** cover: what is drawn hides what is behind by its alpha. add: its light is added. replace: neither. */
export type Laying = "cover" | "add" | "replace";
export function laying(kind: Laying) {
	// Not "transparent" for three.js: everything keeps the one order the scene gives it.
	return {
		transparent: false,
		depthTest: false,
		depthWrite: false,
		blending: kind === "replace" ? NoBlending : CustomBlending,
		blendSrc: OneFactor,
		blendDst: kind === "add" ? OneFactor : OneMinusSrcAlphaFactor,
	} as const;
}

/** A part of the picture worked out pixel by pixel, in a rectangle of the screen. */
export function createPlane(
	geometry: BufferGeometry,
	order: number,
	fragment: string,
	uniforms: Record<string, IUniform>,
	kind: Laying = "cover",
	defines: Record<string, string> = {},
) {
	const material = new RawShaderMaterial({
		glslVersion: GLSL3,
		vertexShader: planeVertex,
		fragmentShader: `${precision}
in vec2 at;
in vec2 uv;
out vec4 result;
${fragment}`,
		uniforms: {
			rect: { value: new Vector4(0, 0, 1, 1) },
			aspect: { value: 1 },
			...uniforms,
		},
		defines,
		...laying(kind),
	});
	const mesh = new Mesh(geometry, material);
	mesh.frustumCulled = false;
	mesh.renderOrder = order;
	return {
		mesh,
		uniforms: material.uniforms as Record<string, IUniform> & {
			rect: IUniform<Vector4>;
			aspect: IUniform<number>;
		},
		/** Puts it round a place in half heights; hides it where none of it is in the area. */
		put(x: number, y: number, across: number, up: number, aspect: number) {
			const left = Math.max(-1, (x - across) / aspect);
			const right = Math.min(1, (x + across) / aspect);
			const low = Math.max(-1, y - up);
			const high = Math.min(1, y + up);
			mesh.visible = right > left && high > low;
			material.uniforms.aspect!.value = aspect;
			material.uniforms.rect!.value.set(
				(left + right) / 2,
				(low + high) / 2,
				(right - left) / 2,
				(high - low) / 2,
			);
		},
		dispose() {
			material.dispose();
		},
	};
}
export type Plane = ReturnType<typeof createPlane>;
