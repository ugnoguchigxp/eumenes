import { seaGlsl } from "../optics/glsl";

/**
 * Specks in the water, one draw: drifting snow, the glow of deep creatures and of plankton at
 * night, and black smoke rising from the sight's vents. Each is a small card drawn out along the
 * way it goes by while a picture is taken.
 */
export const speckShaders = {
	vertex: /* glsl */ `
${seaGlsl}
attribute vec4 aSeed;
attribute float aKind;
uniform vec3 uAnchor;
uniform float uScale;
uniform float uSnow;
uniform float uGlow;
uniform float uPlankton;
uniform vec4 uSources[4];
/** How far the eye goes in a forty-eighth of a second. */
uniform vec3 uGoes;
/** Half the picture, in pixels. */
uniform vec2 uHalf;
varying vec4 vColour;
varying vec2 vAt;
varying float vLong;
float wrap(float v, float size) { return mod(v + size * 0.5, size) - size * 0.5; }
/** The daylight and the lamps' light on a speck, as the eye sees it. */
vec3 speckLight(vec3 world, vec3 way, float far) {
	vec3 light = uSunLight * exp(clamp(uSinks * (world.y - uEye.y), vec3(-60.0), vec3(2.5)))
		* (0.15 + 2.5 * turned(dot(way, uSunWater))) * causticAt(world) * exp(-uSees * far);
	if (uLamps > 0.02)
		for (int i = 0; i < 5; i++) {
			vec3 to;
			float r;
			light += lampLight(i, world, far, to, r) * 0.5;
		}
	return light;
}
void main() {
	vec3 world = vec3(0.0);
	vec3 light = vec3(0.0);
	float alpha = 0.0;
	float size = 0.0;
	int kind = int(aKind + 0.5);
	if (kind <= 2) {
		vec3 box = kind == 0 ? vec3(40.0, 24.0, 40.0) : kind == 1 ? vec3(44.0) : vec3(24.0);
		vec3 base = aSeed.xyz * box;
		vec3 drift = vec3(sin(uTime * 0.05 + aSeed.w * 6.28) * 0.6, uTime * (kind == 0 ? -0.02 : 0.02), cos(uTime * 0.04 + aSeed.w * 4.0) * 0.6);
		vec3 at = base + drift - uAnchor;
		vec3 rel = vec3(wrap(at.x, box.x), wrap(at.y, box.y), wrap(at.z, box.z));
		world = uEye + rel;
		float far = length(rel);
		float shown = step(fract(aSeed.w * 7.31), kind == 0 ? uSnow : kind == 1 ? uGlow : uPlankton);
		// None flies into the eye, and none comes up out of nothing at the box's side.
		shown *= smoothstep(1.5, 3.0, far) * (1.0 - smoothstep(0.4, 0.5, max(abs(rel.x) / box.x, max(abs(rel.y) / box.y, abs(rel.z) / box.z))));
		if (kind == 0) {
			// Three sizes: most are dust, a few are flakes.
			size = aSeed.w < 0.7 ? 0.012 : aSeed.w < 0.95 ? 0.02 : 0.036;
			light = speckLight(world, rel / max(far, 1e-3), far);
			alpha = 0.75 * shown;
		} else {
			// A slow swell and fade, nine seconds or so: nothing blinks.
			float beat = pow(0.5 + 0.5 * sin(uTime * (0.6 + aSeed.x * 0.4) + aSeed.y * 6.28), 5.0);
			size = kind == 1 ? 0.07 : 0.05;
			light = (kind == 1 ? vec3(0.3, 0.62, 0.8) : vec3(0.3, 0.52, 0.85)) * glowLeft(far);
			alpha = beat * shown * 0.85;
		}
	} else {
		int j = int(aSeed.w * 3.999);
		vec4 s = uSources[j];
		if (s.w > 0.0) {
			float life = fract(uTime * 0.07 * (0.7 + aSeed.x * 0.6) + aSeed.y);
			float grow = 0.6 + life * 3.2;
			world = s.xyz + vec3((aSeed.z - 0.5) * grow + sin(life * 6.0 + aSeed.x * 5.0) * 0.8, life * 14.0, (aSeed.x - 0.5) * grow);
			size = 0.7 + life * 2.6;
			alpha = 0.4 * (1.0 - life) * smoothstep(0.0, 0.1, life);
			vec3 off = world - uEye;
			float far = length(off);
			vec3 way = off / max(far, 1e-3);
			light = speckLight(world, way, far) * 0.06 + waterLight(way, far, 1.0);
			alpha *= 1.0 - smoothstep(30.0, 60.0, far);
		}
	}
	vec4 here = projectionMatrix * viewMatrix * vec4(world, 1.0);
	vec4 there = projectionMatrix * viewMatrix * vec4(world + (kind <= 1 ? uGoes : vec3(0.0)), 1.0);
	if (alpha <= 0.002 || here.w < 0.2 || there.w < 0.2 || (uBreach > 0.5 && aboveLine(world - uEye) > 0.0)) {
		gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
		return;
	}
	vec2 a = here.xy / here.w * uHalf;
	vec2 b = there.xy / there.w * uHalf;
	float span = min(length(b - a), 60.0);
	vec2 along2 = span > 0.5 ? normalize(b - a) : vec2(1.0, 0.0);
	float wide = size * uScale / here.w * 0.5;
	float r = max(wide, 0.8);
	// Thinner than a pixel, or drawn out over many, it is that much fainter.
	alpha *= min(1.0, wide / 0.8) * r * 2.0 / (r * 2.0 + span * 0.6);
	vLong = span / r;
	vAt = vec2(position.x < 0.0 ? -1.0 : 1.0 + vLong, position.y);
	vec2 at = a + (along2 * vAt.x + vec2(-along2.y, along2.x) * vAt.y) * r;
	gl_Position = vec4(at / uHalf * here.w, here.z, here.w);
	vColour = vec4(seaOut(light), alpha);
}
`,
	fragment: /* glsl */ `
varying vec4 vColour;
varying vec2 vAt;
varying float vLong;
void main() {
	vec2 q = vec2(vAt.x - clamp(vAt.x, 0.0, vLong), vAt.y);
	float r = dot(q, q);
	if (r > 1.0) discard;
	gl_FragColor = vec4(vColour.rgb, vColour.a * (1.0 - r));
}
`,
};
