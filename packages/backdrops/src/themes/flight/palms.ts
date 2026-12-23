import type { HeightAt } from "../../parts/dunes";
import { PALM, PALMS, SHADE_SPAN, palmsOf, type Oasis } from "./oasis";
import { air, header, shadowGlsl } from "./shaders";

/**
 * The date palms of the oases: one trunk and one crown of arching fronds, drawn once for each palm.
 * Their shade is drawn from above, along the sun's rays onto the level ground of the hollow, into a
 * small picture that the ground's surface reads.
 */

/** Metres from the eye the palms are drawn to, and from where their crowns are the simple ones. */
export const PALMS_SEEN = 9000;
const SIMPLE = 1500;
/** Cells a side of the picture of their shade, and how near the eye it is drawn, metres. */
const SHADE_SIZE = 512;
export const SHADED = 3500;

/**
 * One palm: corners of eight numbers (place, 0 on the trunk and 1 in the crown; the face's
 * direction, and how fresh the leaf is) and its triangles. A trunk's height counts 0 to 1, a
 * crown's places are metres from the trunk's top.
 */
export function palmMesh(fronds: number, joints: number) {
	const corners: number[] = [];
	const triangles: number[] = [];
	const sides = fronds > 16 ? 6 : 4;
	const rings = fronds > 16 ? 5 : 2;
	for (let j = 0; j <= rings; j++)
		for (let i = 0; i < sides; i++) {
			const a = (i / sides) * Math.PI * 2;
			const t = j / rings;
			// Broad at the foot, a little thicker again under the crown.
			const r = 0.2 + 0.16 * (1 - t) ** 3 + 0.05 * t ** 6;
			corners.push(Math.cos(a) * r, t, Math.sin(a) * r, 0);
			corners.push(Math.cos(a), 0, Math.sin(a), 0);
			if (j === rings) continue;
			const k = j * sides + i;
			const next = j * sides + ((i + 1) % sides);
			triangles.push(k, k + sides, next, next, k + sides, next + sides);
		}
	for (let n = 0; n < fronds; n++) {
		// Young fronds stand up in the middle, old ones hang: each a golden angle on from the last.
		const age = (n + 0.5) / fronds;
		const turn = n * 2.39996;
		const up = 1.25 - 1.75 * age;
		const long =
			4.9 *
			(0.75 + 0.25 * Math.sin(age * Math.PI)) *
			(0.92 + 0.16 * ((n * 0.37) % 1));
		const out = [Math.cos(turn), Math.sin(turn)] as const;
		const across = [-out[1], out[0]] as const;
		const broad = (fronds > 16 ? 0.62 : 0.85) * (0.9 + 0.2 * ((n * 0.61) % 1));
		const from = corners.length / 8;
		for (let j = 0; j <= joints; j++) {
			const t = j / joints;
			const s = t * long;
			const x = Math.cos(up) * s;
			const y = Math.sin(up) * s - 0.1 * s * s * (0.6 + 0.5 * Math.cos(up));
			const w = broad * Math.min(1, 0.25 + 4 * t) * Math.sqrt(1 - t * 0.97);
			// The rib, and the leaflets' tips hanging a little to either side of it.
			for (const side of [-1, 0, 1]) {
				const drop = side ? -0.42 * w : 0;
				corners.push(
					out[0] * x + across[0] * w * side,
					y + drop,
					out[1] * x + across[1] * w * side,
					1,
				);
				const tilt = 0.55 * side;
				corners.push(
					across[0] * tilt - out[0] * 0.3 * t,
					1,
					across[1] * tilt - out[1] * 0.3 * t,
					1 - age,
				);
			}
			if (j === joints) continue;
			const k = from + j * 3;
			triangles.push(k, k + 3, k + 1, k + 1, k + 3, k + 4);
			triangles.push(k + 1, k + 4, k + 2, k + 2, k + 4, k + 5);
		}
	}
	return {
		corners: new Float32Array(corners),
		triangles: new Uint16Array(triangles),
	};
}

/** A palm's corner in the oasis' own places: metres from its middle, and from sea level up. */
const standing = /* glsl */ `
layout(location = 0) in vec4 aPart;
layout(location = 1) in vec4 aFace;
layout(location = 2) in vec4 aPlace;
layout(location = 3) in vec4 aLook;
vec3 turned(vec3 v) {
	return vec3(v.x * aLook.x - v.z * aLook.y, v.y, v.x * aLook.y + v.z * aLook.x);
}
/** Above the ground at its foot. */
vec3 palmPart() {
	float up = aPart.w > 0.5 ? 1.0 : aPart.y;
	vec3 v = aPart.w > 0.5 ? aPart.xyz * aLook.w : vec3(aPart.x, 0.0, aPart.z);
	v.x += aLook.z * up * up;
	v.y += aPlace.w * up;
	return turned(v);
}
`;

export const palmVertex = /* glsl */ `${header}
uniform mat4 uViewProj;
uniform vec3 uCam;
uniform vec3 uSunDir;
/** The oasis' middle (x, z). */
uniform vec2 uGroveAt;
out vec3 vPos;
out vec3 vFace;
out vec2 vLeaf;
out float vShadow;
${standing}
${shadowGlsl("desert")}
void main() {
	vec3 foot = vec3(uGroveAt.x + aPlace.x, aPlace.y, uGroveAt.y + aPlace.z);
	vec3 part = palmPart();
	vPos = foot + part;
	vFace = turned(aFace.xyz);
	// How deep in the crown: the heart of it is dark.
	vLeaf = vec2(aFace.w, aPart.w > 0.5 ? clamp(length(aPart.xyz) / 3.2, 0.0, 1.0) : -1.0);
	vShadow = sunShadow(foot.xz);
	gl_Position = uViewProj * vec4(vPos - uCam, 1.0);
}
`;

export const palmFragment = /* glsl */ `${header}
in vec3 vPos;
in vec3 vFace;
in vec2 vLeaf;
in float vShadow;
uniform vec3 uCam;
uniform float uFar;
out vec4 colour;
${air}
void main() {
	vec3 toEye = uCam - vPos;
	float dist = length(toEye);
	vec3 view = toEye / dist;
	vec3 n = normalize(vFace);
	bool leaf = vLeaf.y >= 0.0;
	// A leaf lit from behind glows through; both its sides are the same.
	float facing = dot(n, uSunDir);
	float lit = leaf ? 0.25 + 0.5 * abs(facing) + 0.25 * max(facing, 0.0) : max(facing, 0.0) * 0.8 + 0.1;
	vec3 albedo = leaf
		? mix(vec3(0.15, 0.125, 0.06), mix(vec3(0.062, 0.088, 0.032), vec3(0.1, 0.125, 0.045), vLeaf.x), smoothstep(0.0, 0.22, vLeaf.x))
		: vec3(0.17, 0.125, 0.085);
	float open = leaf ? mix(0.35, 1.0, vLeaf.y) : 0.6;
	vec3 c = albedo * (sunLight() * lit * vShadow * mix(0.55, 1.0, open) + ambientOn(vec3(0.0, leaf ? 0.6 : 0.0, 0.0)) * open);
	float fog = 1.0 - exp(-airDepth(uCam, -view, dist));
	fog = max(fog, smoothstep(uFar * 0.6, uFar * 0.97, length(toEye.xz)));
	colour = vec4(mix(c, hazeColour(-view), fog), dist);
}
`;

/** The palms seen along the sun's rays, laid on the ground: their shade. */
export const shadeVertex = /* glsl */ `${header}
uniform vec3 uSunDir;
${standing}
void main() {
	vec3 part = palmPart();
	vec2 along = uSunDir.xz / max(uSunDir.y, 0.16);
	gl_Position = vec4((aPlace.xz + part.xz - along * part.y) / ${SHADE_SPAN / 2}.0, 0.0, 1.0);
}
`;
export const shadeFragment = /* glsl */ `${header}
out vec4 colour;
void main() {
	colour = vec4(1.0);
}
`;

/** The oases' palms on the graphics card: those of the nearest one, planted anew as it changes. */
export function createPalms(gl: WebGL2RenderingContext) {
	const places = gl.createBuffer();
	gl.bindBuffer(gl.ARRAY_BUFFER, places);
	gl.bufferData(gl.ARRAY_BUFFER, PALMS * PALM * 4, gl.DYNAMIC_DRAW);
	const meshes = [palmMesh(26, 5), palmMesh(9, 3)].map((mesh) => {
		const vao = gl.createVertexArray();
		gl.bindVertexArray(vao);
		const corners = gl.createBuffer();
		gl.bindBuffer(gl.ARRAY_BUFFER, corners);
		gl.bufferData(gl.ARRAY_BUFFER, mesh.corners, gl.STATIC_DRAW);
		for (const i of [0, 1]) {
			gl.enableVertexAttribArray(i);
			gl.vertexAttribPointer(i, 4, gl.FLOAT, false, 32, i * 16);
		}
		gl.bindBuffer(gl.ARRAY_BUFFER, places);
		for (const i of [0, 1]) {
			gl.enableVertexAttribArray(2 + i);
			gl.vertexAttribPointer(2 + i, 4, gl.FLOAT, false, PALM * 4, i * 16);
			gl.vertexAttribDivisor(2 + i, 1);
		}
		const triangles = gl.createBuffer();
		gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, triangles);
		gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, mesh.triangles, gl.STATIC_DRAW);
		gl.bindVertexArray(null);
		return { vao, corners, triangles, count: mesh.triangles.length };
	});
	const shade = gl.createTexture();
	gl.bindTexture(gl.TEXTURE_2D, shade);
	gl.texStorage2D(
		gl.TEXTURE_2D,
		Math.log2(SHADE_SIZE) + 1,
		gl.R8,
		SHADE_SIZE,
		SHADE_SIZE,
	);
	for (const [name, value] of [
		[gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE],
		[gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE],
		[gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR],
		[gl.TEXTURE_MAG_FILTER, gl.LINEAR],
	] as const)
		gl.texParameteri(gl.TEXTURE_2D, name, value);
	const frame = gl.createFramebuffer();
	gl.bindFramebuffer(gl.FRAMEBUFFER, frame);
	gl.framebufferTexture2D(
		gl.FRAMEBUFFER,
		gl.COLOR_ATTACHMENT0,
		gl.TEXTURE_2D,
		shade,
		0,
	);
	gl.bindFramebuffer(gl.FRAMEBUFFER, null);
	/** The oasis whose palms are planted, how many, and the sun their shade was last drawn for. */
	let planted: Oasis | undefined;
	let count = 0;
	let shadeOf = "";
	return {
		shade,
		/** Plants the oasis' palms, if they are not those already there. */
		plant(oasis: Oasis, ground: HeightAt) {
			if (planted === oasis) return;
			planted = oasis;
			shadeOf = "";
			const palms = palmsOf(oasis, ground);
			count = palms.length / PALM;
			gl.bindBuffer(gl.ARRAY_BUFFER, places);
			gl.bufferSubData(gl.ARRAY_BUFFER, 0, palms);
		},
		/** Draws their shade for the program in use, if the sun has moved since. Returns whether it drew. */
		shadow(
			program: WebGLProgram,
			at: WebGLUniformLocation,
			sun: readonly number[],
		) {
			const key = sun.map((v) => v.toFixed(3)).join(" ");
			if (key === shadeOf) return;
			shadeOf = key;
			gl.bindFramebuffer(gl.FRAMEBUFFER, frame);
			gl.viewport(0, 0, SHADE_SIZE, SHADE_SIZE);
			gl.disable(gl.DEPTH_TEST);
			gl.disable(gl.CULL_FACE);
			gl.clearColor(0, 0, 0, 1);
			gl.clear(gl.COLOR_BUFFER_BIT);
			gl.useProgram(program);
			gl.uniform3fv(at, sun);
			const { vao, count: corners } = meshes[0]!;
			gl.bindVertexArray(vao);
			gl.drawElementsInstanced(
				gl.TRIANGLES,
				corners,
				gl.UNSIGNED_SHORT,
				0,
				count,
			);
			gl.bindTexture(gl.TEXTURE_2D, shade);
			gl.generateMipmap(gl.TEXTURE_2D);
		},
		/** Draws them for the program in use, as seen from `far` metres off. */
		draw(far: number) {
			const { vao, count: corners } = meshes[far > SIMPLE ? 1 : 0]!;
			gl.bindVertexArray(vao);
			gl.drawElementsInstanced(
				gl.TRIANGLES,
				corners,
				gl.UNSIGNED_SHORT,
				0,
				count,
			);
		},
		dispose() {
			for (const { vao, corners, triangles } of meshes) {
				gl.deleteVertexArray(vao);
				gl.deleteBuffer(corners);
				gl.deleteBuffer(triangles);
			}
			gl.deleteBuffer(places);
			gl.deleteFramebuffer(frame);
			gl.deleteTexture(shade);
		},
	};
}
