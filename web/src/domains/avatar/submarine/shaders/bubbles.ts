import { seaGlsl } from "../optics/glsl";

/** How many springs of bubbles are drawn at a time, and how high their columns stand, metres. */
export const SPRINGS = 6;
export const COLUMN = 26;

/**
 * Bubbles, one draw: those hanging about in the water the craft goes through, and columns of them
 * rising off the floor. Small ones go up nearly straight; the larger, the more they swing about.
 */
export const bubbleShaders = {
	vertex: /* glsl */ `
${seaGlsl}
attribute vec4 aSeed;
/** Below 0: about in the water. Else the spring it comes from. */
attribute float aSpring;
/** Where the box of those about in the water counts from. */
uniform vec3 uAnchor;
uniform float uScale;
/** How many there are about, 0 to 1. */
uniform float uAround;
/** Each spring's place, and how strongly it bubbles (0: none). */
uniform vec4 uSprings[${SPRINGS}];
uniform float uSpreads[${SPRINGS}];
varying vec2 vAt;
varying vec3 vRim;
varying vec3 vGlint;
varying float vAlpha;
varying float vPixels;
float wrap(float v, float size) { return mod(v + size * 0.5, size) - size * 0.5; }
void main() {
	vec3 rel;
	float size;
	float alpha;
	if (aSpring < -0.5) {
		const vec3 box = vec3(26.0, 14.0, 26.0);
		size = 0.018 + 0.075 * pow(aSeed.w, 3.0);
		float rise = uTime * (0.2 + 0.16 * fract(aSeed.w * 5.3));
		vec3 at = aSeed.xyz * box + vec3(0.0, rise, 0.0) - uAnchor;
		rel = vec3(wrap(at.x, box.x), wrap(at.y, box.y), wrap(at.z, box.z));
		vec3 edge = abs(rel) / box;
		alpha = step(fract(aSeed.w * 7.31 + aSeed.x), uAround) * (1.0 - smoothstep(0.4, 0.5, max(edge.x, max(edge.y, edge.z))));
	} else {
		int j = int(aSpring + 0.5);
		vec4 s = uSprings[j];
		// A few large ones, and strings of small ones between them.
		size = 0.028 + 0.12 * pow(aSeed.w, 3.5);
		float pace = 0.26 + 0.2 * smoothstep(0.02, 0.07, size);
		float life = fract(uTime * pace / ${COLUMN.toFixed(1)} + aSeed.y);
		// Several mouths, and the column widening as it goes up.
		float mouth = floor(aSeed.x * 5.0);
		vec2 from = vec2(sin(mouth * 2.4), cos(mouth * 2.4)) * uSpreads[j] * fract(mouth * 0.618 + 0.2);
		float turn = aSeed.z * 6.2832;
		from += vec2(cos(turn), sin(turn)) * (0.05 + life * 1.1) * fract(aSeed.x * 5.0);
		// The current leans it over a little, the more the higher.
		from += vec2(0.8, 0.5) * life * life * 3.0;
		rel = s.xyz + vec3(from.x, life * ${COLUMN.toFixed(1)}, from.y) - uEye;
		alpha = s.w > 0.0 ? step(aSeed.x * 0.31 + aSeed.z * 0.69, s.w) * smoothstep(0.0, 0.015, life) * (1.0 - smoothstep(0.7, 1.0, life)) : 0.0;
	}
	// The larger swing as they rise, a swing about every second and a half.
	float swing = size * 1.6 * smoothstep(0.02, 0.05, size);
	rel.xz += swing * vec2(sin(uTime * (3.4 + aSeed.x) + aSeed.z * 40.0), cos(uTime * (3.1 + aSeed.z) + aSeed.x * 40.0));
	float far = length(rel);
	vec3 way = rel / max(far, 1e-3);
	vec3 world = uEye + rel;
	alpha *= smoothstep(1.2, 2.6, far) * (1.0 - smoothstep(42.0, 60.0, far)) * (1.0 - smoothstep(-0.6, -0.1, world.y));
	vec4 here = projectionMatrix * vec4(mat3(viewMatrix) * rel, 1.0);
	if (alpha <= 0.002 || here.w < 0.2 || (uBreach > 0.5 && aboveLine(rel) > 0.0)) {
		gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
		return;
	}
	float pixels = size * uScale / here.w * 0.5;
	float drawn = max(pixels, 0.9);
	alpha *= min(1.0, pixels / 0.9);
	// The larger ones are flat, and rock.
	float flat1 = 1.0 - 0.38 * smoothstep(0.025, 0.07, size);
	float tilt = 0.5 * sin(uTime * (3.4 + aSeed.x) + aSeed.z * 40.0 + 1.2) * smoothstep(0.02, 0.05, size);
	vec2 q = position.xy * vec2(1.0, flat1) * size * 0.5 * (drawn / pixels);
	q = vec2(q.x * cos(tilt) - q.y * sin(tilt), q.x * sin(tilt) + q.y * cos(tilt));
	gl_Position = projectionMatrix * vec4(mat3(viewMatrix) * rel + vec3(q, 0.0), 1.0);
	vAt = position.xy;
	vPixels = drawn;
	vAlpha = alpha;
	// Its rim throws back the light from above and all round, the lamps' as a spark.
	vec3 day = uSunLight * exp(clamp(uSinks * (world.y - uEye.y), vec3(-60.0), vec3(2.5)));
	vec3 lamps = vec3(0.0);
	if (uLamps > 0.02)
		for (int i = 0; i < 5; i++) {
			vec3 to;
			float r;
			lamps += lampLight(i, world, far, to, r);
		}
	vec3 left = exp(-uSees * far);
	vec3 between = waterLight(way, far, 1.0);
	vRim = seaOut((day * 0.55 * left + lamps * 0.4) + between);
	vGlint = seaOut((day * 2.2 * left + lamps * 2.0) + between);
}
`,
	fragment: /* glsl */ `
varying vec2 vAt;
varying vec3 vRim;
varying vec3 vGlint;
varying float vAlpha;
varying float vPixels;
void main() {
	float r = length(vAt);
	if (r > 1.0) discard;
	float soft = clamp(1.5 / vPixels, 0.04, 1.0);
	float edge = 1.0 - smoothstep(1.0 - soft, 1.0, r);
	// Clear in the middle and bright at the rim, its upper side more than its lower.
	float rim = smoothstep(0.45, 0.92, r);
	float up = 0.55 + 0.45 * vAt.y / max(r, 0.05);
	float spark = 1.0 - smoothstep(0.05, 0.24, length(vAt - vec2(-0.32, 0.42)));
	// Too small to tell its parts, it is one bright point.
	float whole = 1.0 - smoothstep(1.2, 3.0, vPixels);
	float a = mix(0.07 + rim * (0.25 + 0.6 * up), 0.6, whole);
	vec3 colour = mix(vRim, vGlint, max(spark, max(rim * up * 0.35, whole * 0.45)));
	a = max(a, spark * 0.9 * (1.0 - whole));
	gl_FragColor = vec4(colour, a * edge * vAlpha);
}
`,
};
