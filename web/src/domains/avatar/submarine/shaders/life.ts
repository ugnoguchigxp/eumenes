import { litGlsl } from "../optics/glsl";

/** The animals: a body along +x that bends as it swims, turned to where it is going. */
export const lifeShaders = {
	vertex: /* glsl */ `
attribute float aAlong;
attribute float aMark;
attribute vec4 aAt;
attribute vec4 aDir;
attribute vec4 aTint;
uniform float uTime;
varying vec3 vWorld;
varying vec3 vNormal;
varying vec3 vColour;
varying float vMark;
varying float vBelly;
varying float vPhase;
#ifdef JELLY
varying float vAlong;
varying vec2 vRound;
varying float vSqueeze;
/** How far the bell is squeezed, over one beat: quickly in, slowly open again. */
float jellySqueeze(float c) {
	return smoothstep(0.0, 0.2, c) * (1.0 - smoothstep(0.2, 0.85, c));
}
#endif
void main() {
	vec3 p = position;
	float phase = aDir.w;
#ifdef JELLY
	// A jellyfish swims with its bell: a quick squeeze that drives it on, then a slow opening.
	// What hangs from it feels the squeeze a moment late, so it ripples and trails.
	float cycle = fract(phase / 6.2831853);
	float squeeze = jellySqueeze(cycle);
	// Each one its own build: from a flat saucer with long tentacles to a tall bell.
	float tall = mix(0.72, 1.4, aTint.w);
	float reach = mix(1.3, 0.8, aTint.w);
	// The angle round the bell, for the rim's wobble: whole turns of it only, so it has no seam.
	float spin = dot(p.xz, p.xz) > 1e-8 ? atan(p.z, p.x) : 0.0;
	if (aMark < 0.5 || aMark > 4.5) {
		// The rim draws in most and the top hardly; a slow wobble runs round the rim.
		float s = aAlong;
		p.xz *= 1.0 - 0.3 * squeeze * pow(s, 1.5) + 0.018 * s * sin(spin * 3.0 + phase * 0.31);
		p.y = (p.y > 0.0 ? p.y * tall : p.y) * (1.0 + 0.12 * squeeze * s) - 0.03 * squeeze * s * s * s;
	} else {
		float k = aAlong;
		float tentacle = step(aMark, 1.5);
		float late = jellySqueeze(fract(cycle - k * 0.3));
		p.xz *= 1.0 - mix(0.12, 0.3, tentacle) * late;
		if (p.y > 0.0) p.y *= tall;
		else if (p.y < -0.06) p.y = -0.06 + (p.y + 0.06) * reach * (1.0 - 0.1 * late * k);
		p.y -= 0.03 * late * tentacle;
		// Each strand sways on its own, by where it hangs: smooth across a frilled arm.
		float sway = k * k * mix(0.1, 0.16, tentacle);
		float here = position.x * 2.3 + position.z * 1.9;
		p.x += sin(uTime * 0.7 + phase * 0.13 - k * 4.0 + here) * sway;
		p.z += cos(uTime * 0.55 + phase * 0.11 - k * 3.4 + here * 1.3) * sway;
	}
	vAlong = aAlong;
	vRound = position.xz;
	vSqueeze = squeeze;
	// It leans the way it swims, and slowly rocks.
	vec3 u = normalize(aDir.xyz + 0.1 * vec3(sin(phase * 0.05 + aAt.w * 7.0), 0.0, cos(phase * 0.043 + aAt.w * 5.0)));
	vec3 r = normalize(cross(vec3(1.0, 0.0, 0.0), u));
	vec3 f = cross(u, r);
	// Each beat drives it on a little, then it coasts: the even drift is the animal's own.
	vec3 surge = u * aAt.w * 0.3 * (smoothstep(0.05, 0.55, cycle) - cycle);
#else
#ifdef FLAP
	// Rays and turtles row with their wings and flippers: the farther out, the farther they go.
	p.y += sin(phase) * max(0.0, abs(p.z) - FLAP_ROOT) * 0.55 * aTint.w;
#else
	float tail = pow(1.0 - aAlong, 1.6);
	float wave = sin(aAlong * 6.0 - phase) * (0.05 + 0.07 * tail) * aTint.w;
#ifdef SWIM_UP
	p.y += wave * 0.9;
#else
	p.z += wave;
#endif
#endif
	vec3 f = normalize(aDir.xyz);
	vec3 r = normalize(cross(f, vec3(0.0, 1.0, 0.0)) + vec3(1e-4, 0.0, 0.0));
	vec3 u = cross(r, f);
#endif
	mat3 turn = mat3(f, u, r);
	vec3 world = aAt.xyz + turn * (p * aAt.w);
#ifdef JELLY
	world += surge;
#endif
	vNormal = normalize(turn * normal);
	vBelly = normal.y;
	vWorld = world;
	vColour = aTint.rgb;
	vMark = aMark;
	vPhase = phase;
	gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
}
`,
	fragment: /* glsl */ `
${litGlsl}
uniform vec3 uGlowColour;
varying vec3 vWorld;
varying vec3 vNormal;
varying vec3 vColour;
varying float vMark;
varying float vBelly;
varying float vPhase;
#ifdef JELLY
varying float vAlong;
varying vec2 vRound;
varying float vSqueeze;
#endif
void main() {
	if (uBreach > 0.5 && aboveLine(vWorld - uEye) > 0.0) discard;
	vec3 n = normalize(vNormal);
	if (!gl_FrontFacing) n = -n;
#ifdef JELLY
	// Clear glass in the middle, catching light where it turns away from the eye.
	vec3 view = normalize(uEye - vWorld);
	float edge = pow(1.0 - abs(dot(n, view)), 2.0);
	vec3 pale = vec3(0.82, 0.82, 0.8);
	vec3 albedo = vColour;
	vec3 emit = uGlowColour * 0.2;
	float alpha;
	if (vMark < 0.5) {
		// Eight canals from the top to the rim, and the ring canal round the rim.
		// The angle is taken here from the place round the bell, so no seam runs down it.
		float spin = dot(vRound, vRound) > 1e-8 ? atan(vRound.y, vRound.x) : 0.0;
		float canal = smoothstep(0.9, 0.99, abs(cos(spin * 4.0))) * smoothstep(0.15, 0.4, vAlong);
		float ring = smoothstep(0.9, 0.97, vAlong);
		albedo = mix(albedo, pale, 0.35 * max(canal, ring));
		alpha = 0.1 + 0.5 * edge + 0.18 * canal + 0.25 * ring;
		emit += uGlowColour * (0.35 * ring + 0.15 * canal) * (0.7 + 0.6 * vSqueeze);
	} else if (vMark > 5.5) {
		// The gonads, pale through the bell.
		albedo = mix(albedo, vec3(0.86, 0.8, 0.78), 0.6);
		alpha = 0.55;
		emit += uGlowColour * 0.2;
	} else if (vMark > 4.5) {
		// The inner wall, faintly banded with its muscle.
		float bands = smoothstep(0.6, 1.0, sin(vAlong * 60.0));
		albedo *= 0.75;
		alpha = 0.06 + 0.3 * edge + 0.04 * bands;
	} else if (vMark > 3.5) {
		albedo = mix(albedo, pale, 0.45);
		alpha = (0.36 + 0.35 * edge) * (1.0 - 0.45 * vAlong);
	} else {
		alpha = 0.34 * (1.0 - 0.75 * vAlong);
		emit += uGlowColour * 0.15;
	}
	gl_FragColor = vec4(lightWater(albedo, n, vWorld, emit), alpha);
#else
	// Dark above and pale below, as fish and whales are.
	vec3 albedo = vColour * mix(0.6, 1.25, smoothstep(-0.7, 0.5, -vBelly));
	vec3 emit = vec3(0.0);
	if (vMark > 3.5) albedo = mix(albedo, vec3(0.82, 0.82, 0.8), 0.6);
	else if (vMark > 2.5) albedo *= 0.25;
	else if (vMark > 1.5) emit = uGlowColour * (0.6 + 0.4 * sin(uTime * 0.8 + vPhase * 0.1));
	else if (vMark > 0.5) albedo *= 0.8;
	vec3 light = litThrough(fromScreen(albedo), n, vWorld, fromScreen(emit) * 2.5);
	// Wet skin: a soft gleam where it turns away from the eye, and the sun's.
	vec3 off = uEye - vWorld;
	float far = length(off);
	vec3 view = off / max(far, 1e-3);
	float rim = pow(1.0 - abs(dot(n, view)), 2.8) * smoothstep(0.0, 0.7, n.y);
	float wet = pow(max(dot(n, normalize(uSunWater + view)), 0.0), 32.0);
	light += uSunLight * exp(-uSees * far) * (rim * 0.12 + wet * 0.1);
	gl_FragColor = vec4(seaOut(light), 1.0);
#endif
}
`,
};
