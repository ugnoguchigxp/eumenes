import { bumpGlsl, poseGlsl } from "../../../parts/creatures/glsl";
import { litGlsl } from "../optics/glsl";

/** The larger animals, as they were modelled, each at its own moment of its motion (../animals/layer.ts). */
export const animalShaders = {
	vertex: /* glsl */ `
${poseGlsl}
attribute vec4 aAt;
attribute vec4 aWay;
attribute vec4 aTint;
attribute vec4 aPose;
varying vec3 vWorld;
varying vec3 vNormal;
varying vec3 vTint;
varying float vPhase;
#ifdef GLASS_CLEAR
attribute vec4 color;
attribute float _along;
attribute float _part;
varying vec4 vColour;
varying float vAlong;
varying float vPart;
varying vec2 vRound;
varying float vSqueeze;
#else
varying vec2 vUv;
#endif
/** The spine laid along an arc that turns by 'angle' in all, every cross-section turned with it: it keeps its thickness. */
void bent(inout vec2 along, inout vec2 n, float angle) {
	float a = angle * along.x;
	float s = sin(a);
	float c = cos(a);
	vec2 spine = abs(angle) < 1e-3 ? vec2(along.x, 0.5 * angle * along.x * along.x) : vec2(s, 1.0 - c) / angle;
	along = spine + along.y * vec2(-s, c);
	n = vec2(c * n.x - s * n.y, s * n.x + c * n.y);
}
void main() {
	mat4 pose;
#ifdef IDLES
	// Swimming, hanging still, or between the two.
	if (aPose.z < 0.001) pose = poseAt(0.0, aTint.w, aWay.w);
	else if (aPose.z > 0.999) pose = poseAt(1.0, aTint.w, aWay.w);
	else pose = poseAt(0.0, aTint.w, aWay.w) * (1.0 - aPose.z) + poseAt(1.0, aTint.w, aWay.w) * aPose.z;
#else
	pose = poseAt(0.0, aTint.w, aWay.w);
#endif
	vec3 p = (pose * vec4(position, 1.0)).xyz;
	vec3 n = mat3(pose) * normal;
#ifdef GLASS_CLEAR
	vRound = p.yz;
#endif
	vec2 along = p.xz;
	vec2 across = n.xz;
	bent(along, across, aPose.x);
	p.xz = along;
	n.xz = across;
	along = p.xy;
	across = n.xy;
	bent(along, across, aPose.y);
	p.xy = along;
	n.xy = across;
	float lc = cos(aPose.w);
	float ls = sin(aPose.w);
	p.yz = vec2(p.y * lc - p.z * ls, p.y * ls + p.z * lc);
	n.yz = vec2(n.y * lc - n.z * ls, n.y * ls + n.z * lc);
	vec3 f = normalize(aWay.xyz);
#ifdef STANDS
	vec3 r = normalize(cross(f, vec3(0.0, 0.0, 1.0)));
#else
	vec3 r = normalize(cross(f, vec3(0.0, 1.0, 0.0)) + vec3(1e-4, 0.0, 0.0));
#endif
	mat3 turn = mat3(f, cross(r, f), r);
	vec3 world = aAt.xyz + turn * (p * aAt.w);
	vNormal = turn * n;
	vWorld = world;
	vTint = aTint.rgb;
	vPhase = aWay.w;
#ifdef GLASS_CLEAR
	vColour = color;
	vAlong = _along;
	vPart = _part;
	float beat = fract(aWay.w);
	vSqueeze = smoothstep(0.0, 0.27, beat) * (1.0 - smoothstep(0.29, 0.9, beat));
#else
	vUv = uv;
#endif
	gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
}
`,
	fragment: /* glsl */ `
${litGlsl}
varying vec3 vWorld;
varying vec3 vNormal;
varying vec3 vTint;
varying float vPhase;
#ifdef GLASS_CLEAR
uniform vec3 uGlass;
varying vec4 vColour;
varying float vAlong;
varying float vPart;
varying vec2 vRound;
varying float vSqueeze;
#else
uniform sampler2D uColours;
varying vec2 vUv;
#ifdef SHINES
uniform sampler2D uShine;
#endif
#ifdef BUMPS
uniform sampler2D uBumps;
${bumpGlsl}
#endif
#endif
void main() {
	if (uBreach > 0.5 && aboveLine(vWorld - uEye) > 0.0) discard;
	vec3 n = normalize(vNormal);
	if (!gl_FrontFacing) n = -n;
	vec3 view = uEye - vWorld;
	float far = length(view);
	view /= max(far, 1e-3);
#ifdef GLASS_CLEAR
	// Clear in the middle, catching light where it turns away from the eye.
	float edge = pow(1.0 - abs(dot(n, view)), 2.0);
	vec3 own = fromScreen(uGlass) * 2.5;
	vec3 albedo = vColour.rgb * vTint;
	vec3 emit = own * 0.12;
	float alpha = vColour.a;
	if (vPart < 0.5 || (vPart > 1.5 && vPart < 2.5) || (vPart > 4.5 && vPart < 5.5)) {
		// The outside of a bell, its skirt, and a siphonophore's bells; the ring round the rim.
		float ring = vPart > 1.5 && vPart < 2.5 ? 1.0 - vAlong : smoothstep(0.86, 0.97, vAlong);
		float canal = 0.0;
#ifdef JELLY
		// Eight canals from the top to the rim. The angle is taken here from the place round the bell, so no seam runs down it.
		if (vPart < 0.5) canal = smoothstep(0.93, 0.995, abs(cos(4.0 * atan(vRound.y, vRound.x)))) * smoothstep(0.15, 0.4, vAlong);
#endif
		alpha *= 0.45 + 1.5 * edge + 0.5 * canal + 0.6 * ring;
		emit += own * (0.45 * ring + 0.25 * canal + 0.2 * edge) * (0.7 + 0.6 * vSqueeze);
	} else if (vPart < 1.5) {
		// The inner wall, faintly banded with its muscle.
		albedo *= 0.75;
		alpha *= 0.4 + 1.2 * edge + 0.2 * smoothstep(0.6, 1.0, sin(vAlong * 60.0));
	} else if (vPart > 7.5) emit += own * 0.2;
	else if (vPart > 6.5) {
		// Small lights along the stem, slowly coming and going.
		alpha *= 0.45 + 1.1 * edge;
		emit += own * 0.8 * (1.0 - vAlong) * (0.6 + 0.4 * sin(uTime * 0.8 + vPhase * 6.2831853 + vWorld.x * 0.9));
	} else {
		alpha *= 0.8 + 0.6 * edge;
		if (vPart > 3.5 && vPart < 4.5) emit += own * 0.12;
	}
	gl_FragColor = vec4(seaOut(litThrough(albedo, n, vWorld, emit)), min(alpha, 1.0));
#else
	vec3 albedo = texture2D(uColours, vUv).rgb * vTint;
	// The lamps are for the floor and what stands far off: right before them a skin would be bleached.
	albedo *= 1.0 - 0.65 * sqrt(min(uLamps, 1.0)) * (1.0 - smoothstep(6.0, 26.0, far));
#ifdef BUMPS
	n = bumped(uBumps, vUv, n, vWorld);
#endif
	vec3 emit = vec3(0.0);
#ifdef SHINES
	emit = texture2D(uShine, vUv).rgb * 2.5 * (0.6 + 0.4 * sin(uTime * 0.8 + vPhase * 0.6));
#endif
	vec3 light = litThrough(albedo, n, vWorld, emit);
	// Wet skin: a soft gleam where it turns away from the eye, and the sun's.
	float rim = pow(1.0 - abs(dot(n, view)), 2.8) * smoothstep(0.0, 0.7, n.y);
	float wet = pow(max(dot(n, normalize(uSunWater + view)), 0.0), 32.0);
	light += uSunLight * exp(-uSees * far) * (rim * 0.12 + wet * 0.1);
	gl_FragColor = vec4(seaOut(light), 1.0);
#endif
}
`,
};
