import { noiseGlsl } from "../noise";
import { fullVertex } from "./backdrop";

/** Over everything: water running down the glass after surfacing. */
export const glassShaders = {
	vertex: fullVertex,
	fragment: /* glsl */ `
${noiseGlsl}
uniform float uTime;
uniform float uDrops;
varying vec2 vNdc;
void main() {
	float shade = 0.0;
	vec3 light = vec3(0.0);
	if (uDrops > 0.0) {
		vec2 uv = vNdc * 0.5 + 0.5;
		float column = floor(uv.x * 46.0);
		float speed = 0.12 + hash2(ivec2(int(column), 3), 21u) * 0.25;
		float head = fract(hash2(ivec2(int(column), 4), 22u) - uTime * speed);
		float y = fract(uv.y);
		float trail = smoothstep(0.0, 0.35, y - head) * (1.0 - smoothstep(0.35, 0.6, y - head));
		float x = fract(uv.x * 46.0) - 0.5;
		float stream = (1.0 - smoothstep(0.0, 0.18, abs(x))) * trail * step(0.45, hash2(ivec2(int(column), 5), 23u));
		light = vec3(0.55, 0.62, 0.66) * stream * 0.22 * uDrops;
		shade += stream * 0.06 * uDrops;
	}
	gl_FragColor = vec4(light, shade);
}
`,
};
