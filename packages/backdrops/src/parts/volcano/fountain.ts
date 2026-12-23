import { buildLater } from "../backdrop-gl";
import { beatGlsl } from "./beat";
import { lavaGlowGlsl, volcanoHeader } from "./glsl";
import type { Vent } from "./vents";

/** Lumps of lava in the air at once over one crater. */
const LUMPS = 4200;
/** The hardest blast throws them up so fast, metres a second: some three hundred metres high. */
const THROWN = 92;
/** Farther off than this, metres, they are too small to be seen. */
const SEEN = 11000;

/**
 * Lava thrown up out of a crater: each lump's whole way is told from its number and the time alone.
 * It leaves as fast as the eruption's beat is then, so lumps of one pulse go up together; a small
 * one cools on the way and goes red and dark, a large one falls still bright.
 */
const vertex = /* glsl */ `${volcanoHeader}
uniform mat4 uViewProj;
/** The vent, from the eye, metres; and its own number. */
uniform vec4 uVent;
uniform float uTime;
/** How large a metre is one metre before the eye, in picture elements. */
uniform float uMetre;
out vec3 vLight;
${lavaGlowGlsl}
${beatGlsl}
void main() {
	float id = float(gl_VertexID);
	float life = 9.0 + 7.0 * beatHash(id + 0.3);
	float turns = uTime / life + beatHash(id + 7.1);
	float turn = mod(floor(turns), 512.0);
	float t = fract(turns) * life;
	float round = 6.2832 * beatHash(id + turn * 3.1);
	float aside = pow(beatHash(id + 1.7 + turn), 1.4);
	float size = beatHash(id + 9.0);
	size *= size * size;
	// The middle of the jet is the fastest, and what is thrown last in a pulse the slowest.
	float up = ${THROWN.toFixed(1)} * mix(1.0, 0.6, aside * aside) * (0.68 + 0.32 * beatHash(id + 5.0)) * beat(uTime - t, uVent.w);
	vec3 out_ = vec3(cos(round), 0.0, sin(round));
	// (Air holds the small ones up more than the large.)
	float held = mix(0.035, 0.008, size);
	vec3 fast = out_ * aside * 16.0 + vec3(0.0, up, 0.0);
	vec3 gone = fast * (1.0 - exp(-held * t)) / held;
	vec3 p = uVent.xyz + out_ * 13.0 * beatHash(id + 2.0) + gone + vec3(0.30 * t * t * (1.0 - size), -4.6 * t * t, 0.11 * t * t * (1.0 - size));
	float off = length(p);
	float seen = mix(1.7, 7.0, size) * uMetre / off;
	gl_PointSize = max(seen, 1.6);
	gl_Position = uViewProj * vec4(p, 1.0);
	// Smaller than it can be drawn it is only fainter.
	float share = min(1.0, seen * seen / 2.56);
	float kelvin = 1425.0 - mix(34.0, 13.0, size) * t;
	vLight = lavaGlow(kelvin) * 4.2 * share * smoothstep(0.0, 0.25, t) * (1.0 - smoothstep(0.75 * life, life, t)) * exp(-off / 16000.0) * (1.0 - smoothstep(${(0.7 * SEEN).toFixed(1)}, ${SEEN.toFixed(1)}, off));
}
`;
const fragment = /* glsl */ `${volcanoHeader}
in vec3 vLight;
out vec4 colour;
void main() {
	vec2 off = gl_PointCoord * 2.0 - 1.0;
	colour = vec4(vLight * (1.0 - smoothstep(0.3, 1.0, dot(off, off))), 0.0);
}
`;

export function createFountains(gl: WebGL2RenderingContext) {
	const fountain = buildLater(gl, vertex, fragment, [
		"uViewProj",
		"uVent",
		"uTime",
		"uMetre",
	]);
	const empty = gl.createVertexArray();
	return {
		/**
		 * Adds the fountains to the picture bound, behind what its depth holds; the distances in its
		 * alpha stay. `eye`: where the eye is, as the vents are counted; `metre`: how many picture
		 * elements a metre is one metre before it.
		 */
		draw(
			vents: readonly Vent[],
			{
				viewProj,
				eye,
				seconds,
				metre,
			}: {
				viewProj: Float32Array;
				eye: readonly [number, number, number];
				seconds: number;
				metre: number;
			},
		) {
			const { program, at } = fountain.now;
			gl.useProgram(program);
			gl.bindVertexArray(empty);
			gl.enable(gl.BLEND);
			gl.blendFuncSeparate(gl.ONE, gl.ONE, gl.ZERO, gl.ONE);
			gl.depthMask(false);
			gl.uniformMatrix4fv(at.uViewProj!, false, viewProj);
			gl.uniform1f(at.uTime!, seconds);
			gl.uniform1f(at.uMetre!, metre);
			for (const { x, y, z, own, off } of vents) {
				if (off > SEEN) continue;
				gl.uniform4f(at.uVent!, x - eye[0], y - eye[1], z - eye[2], own);
				gl.drawArrays(gl.POINTS, 0, LUMPS);
			}
			gl.disable(gl.BLEND);
			gl.depthMask(true);
		},
		dispose() {
			fountain.dispose();
			gl.deleteVertexArray(empty);
		},
	};
}
