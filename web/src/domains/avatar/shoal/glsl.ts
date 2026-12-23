import { poseGlsl } from "../creatures/glsl";

/**
 * How the fish of a shoal are drawn (./three.ts), one draw for each shape; `light` is the theme's, for
 * it alone knows the water they swim in.
 */
export type ShoalLight = {
	/** Holds `void fishLight(vec3 world, vec3 fromEye)`: what is worked out for each corner of a body, handed on in varyings of its own. */
	vertex: string;
	/** Holds `vec4 fishLit(Fish fish, vec3 fromEye)`: the colour on the screen. */
	fragment: string;
};

/** How hard a fish beats (./rules.ts) that swims as the one in its file does. */
const USUAL = 0.75;

/** Each beats its tail as the one in its file, harder or less; in a turn the body curves and leans. */
export const shoalVertex = (light: string) => /* glsl */ `
${poseGlsl}
${light}
/** What a corner's place is unpacked by when the body lies straight. */
uniform mat4 uStraight;
uniform float uPale;
attribute vec4 aAt;
attribute vec4 aWay;
attribute vec4 aSwim;
varying vec3 vNormal;
varying vec2 vUv;
varying float vOwn;
varying float vPale;
varying float vHigh;
varying vec3 vFromEye;
void main() {
	mat4 pose = uStraight + (poseAt(0.0, 0.0, aWay.w / 6.2831853) - uStraight) * (aSwim.z / ${USUAL});
	vec3 p = (pose * vec4(position, 1.0)).xyz;
	vec3 n = normalize(mat3(pose) * normal);
	// Its spine laid along an arc from behind the head, every cross-section turned with it.
	float turn = -aSwim.x;
	float a = turn * (p.x - 0.2);
	float c = cos(a);
	float s = sin(a);
	vec2 spine = abs(turn) < 1e-3 ? vec2(p.x - 0.2, 0.0) : vec2(s, 1.0 - c) / turn;
	p.xz = vec2(0.2 + spine.x - s * p.z, spine.y + c * p.z);
	n.xz = vec2(c * n.x - s * n.z, s * n.x + c * n.z);
	float lc = cos(aSwim.y);
	float ls = sin(aSwim.y);
	p.yz = vec2(p.y * lc - p.z * ls, p.y * ls + p.z * lc);
	vHigh = n.y;
	n.yz = vec2(n.y * lc - n.z * ls, n.y * ls + n.z * lc);
	vec3 f = normalize(aWay.xyz);
	vec3 r = normalize(cross(f, vec3(0.0, 1.0, 0.0)) + vec3(1e-4, 0.0, 0.0));
	vec3 u = cross(r, f);
	mat3 way = mat3(f, u, r);
	vFromEye = aAt.xyz - cameraPosition + way * p * aAt.w;
	vNormal = way * n;
	vUv = uv;
	vOwn = aSwim.w;
	vPale = step(aAt.w, uPale);
	fishLight(cameraPosition + vFromEye, vFromEye);
	// (From the eye, not from the middle of the sea: far out the last figures would be lost.)
	gl_Position = projectionMatrix * vec4(mat3(viewMatrix) * vFromEye, 1.0);
}
`;

export const shoalFragment = (light: string) => /* glsl */ `
struct Fish {
	/** The true colour of its skin, linear, and how its surface lies. */
	vec3 colour;
	vec3 normal;
	/** How much of it is a mirror, 0 to 1. */
	float silver;
	/** Light of its own, linear. */
	vec3 glow;
};
${light}
uniform float uFishClock;
uniform sampler2D uSkin;
uniform float uSilver;
uniform float uTone;
#ifdef SHINES
uniform sampler2D uShine;
#endif
varying vec3 vNormal;
varying vec3 vFromEye;
varying vec2 vUv;
varying float vOwn;
varying float vPale;
varying float vHigh;
void main() {
	vec3 n = normalize(vNormal);
	if (!gl_FrontFacing) n = -n;
	vec3 skin = texture2D(uSkin, vUv).rgb;
	// Pale skin of no colour is the mirror, but for the belly's, which is white.
	float least = min(skin.r, min(skin.g, skin.b));
	float most = max(skin.r, max(skin.g, skin.b));
	float silver = uSilver * smoothstep(0.1, 0.35, least) * smoothstep(0.5, 0.75, least / max(most, 1e-3)) * smoothstep(-0.95, -0.55, vHigh);
	skin = mix(skin, vec3(0.44, 0.35, 0.33) * min(4.0 * most, 1.2), 0.75 * vPale);
	// No two quite alike.
	skin *= uTone * (0.9 + 0.2 * fract(vOwn * 37.0));
	skin *= 1.0 + vec3(0.04, 0.0, -0.04) * (2.0 * fract(vOwn * 61.0) - 1.0);
	vec3 glow = vec3(0.0);
#ifdef SHINES
	// (Its picture shows where it shines, much dimmer and paler than the blue it is.)
	glow = vec3(4.0, 9.0, 13.0) * texture2D(uShine, vUv).rgb * (0.6 + 0.4 * sin(uFishClock * 0.9 + vOwn * 40.0));
#endif
	gl_FragColor = fishLit(Fish(skin, n, silver, glow), vFromEye);
}
`;
