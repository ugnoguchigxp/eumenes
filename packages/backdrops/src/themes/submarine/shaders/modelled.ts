import { bumpGlsl, poseGlsl } from "../../../parts/creatures/glsl";
import { litGlsl } from "../optics/glsl";

/**
 * Corals, sponges, animals of the floor and bones, as they were modelled (../growth/modelled.ts):
 * one instanced draw a shape. Those that have bones move on the spot, each at its own moment.
 * MOVES: it has bones. PICTURED: its colours are a picture, not its corners'. BUMPS: so are the
 * bumps of its skin. PATTERNED: they are laid over it the more often the larger it is.
 */
export const modelledShaders = {
	vertex: /* glsl */ `
uniform float uTime;
uniform vec3 uEye;
varying vec3 vOffset;
varying vec3 vNormal;
varying vec3 vColour;
#ifdef PICTURED
varying vec2 vUv;
#else
attribute vec3 color;
varying vec3 vOwn;
#endif
#ifdef PATTERNED
/** How often to a metre, and the least and most times. */
uniform vec3 uPattern;
#endif
#ifdef MOVES
/** Seconds its motion takes. */
uniform float uTurn;
${poseGlsl}
#endif
void main() {
	mat4 m = modelMatrix * instanceMatrix;
	mat4 pose = mat4(1.0);
#ifdef MOVES
	// When it began, and how fast it goes, come from where it stands.
	vec2 own = fract(m[3].xz * vec2(0.731, 0.377) + m[3].zx * vec2(0.219, 0.893));
	pose = poseAt(0.0, 0.0, uTime * (0.9 + 0.2 * own.y) / uTurn + own.x);
#endif
	vec4 world = m * (pose * vec4(position, 1.0));
	vOffset = world.xyz - uEye;
	vNormal = mat3(m) * (mat3(pose) * normal);
	vColour = instanceColor;
#ifdef PICTURED
	vUv = uv;
#ifdef PATTERNED
	vUv *= clamp(uPattern.x * length(m[0].xyz), uPattern.y, uPattern.z);
#endif
#else
	vOwn = color;
#endif
	gl_Position = projectionMatrix * viewMatrix * world;
}
`,
	fragment: /* glsl */ `
${litGlsl}
/** What its own colours are multiplied by before the part's (../growth/sizes.ts). */
uniform vec3 uTone;
varying vec3 vOffset;
varying vec3 vNormal;
varying vec3 vColour;
#ifdef PICTURED
uniform sampler2D uColours;
varying vec2 vUv;
#else
varying vec3 vOwn;
#endif
#ifdef BUMPS
uniform sampler2D uBumps;
${bumpGlsl}
#endif
void main() {
	if (uBreach > 0.5 && aboveLine(vOffset) > 0.0) discard;
	vec3 n = normalize(vNormal);
	if (!gl_FrontFacing) n = -n;
#ifdef BUMPS
	n = bumped(uBumps, vUv, n, vOffset);
#endif
#ifdef PICTURED
	vec3 own = texture2D(uColours, vUv).rgb;
#else
	vec3 own = vOwn;
#endif
	vec3 albedo = own * uTone * fromScreen(vColour);
	gl_FragColor = vec4(seaOut(litThrough(albedo, n, vOffset + uEye, vec3(0.0))), 1.0);
}
`,
};
