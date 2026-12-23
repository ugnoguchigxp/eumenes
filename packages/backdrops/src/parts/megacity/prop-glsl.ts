import { streetLight } from "./light-glsl";

/** The modelled things (./load.ts), each put up where its block has it (./kinds.ts, `PropPlace`). */
export const propVertex = /* glsl */ `
attribute vec4 aPaint;
attribute vec2 aLook;
/** The place and the turn; the scale and s; the paint and u. */
attribute vec4 aPlace;
attribute vec4 aScale;
attribute vec4 aTint;
varying vec3 vWorld;
varying vec3 vOwn;
varying vec3 vFace;
varying vec4 vPaint;
varying vec3 vTint;
varying vec2 vLook;
varying vec2 vMiddle;
varying vec2 vAside;
void main() {
	vec3 p = position * aScale.xyz;
	vec3 n = normalize(normal / aScale.xyz);
	float c = cos(aPlace.w);
	float t = sin(aPlace.w);
	vec3 off = vec3(p.x * c + p.z * t, p.y, p.z * c - p.x * t);
	vFace = vec3(n.x * c + n.z * t, n.y, n.z * c - n.x * t);
	vOwn = p;
	vPaint = aPaint;
	vTint = aTint.rgb;
	vLook = aLook;
	vMiddle = vec2(aScale.w, aTint.w);
	vAside = off.xz;
	vWorld = (modelMatrix * vec4(off + aPlace.xyz, 1.0)).xyz;
	gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
}
`;

export const propFragment = /* glsl */ `
${streetLight}
varying vec3 vOwn;
varying vec3 vFace;
varying vec4 vPaint;
varying vec3 vTint;
varying vec2 vLook;
varying vec2 vMiddle;
varying vec2 vAside;
void main() {
	vec3 face = normalize(vFace);
	float dist = length(cameraPosition - vWorld);
	vec2 way = wayAt(vMiddle.x);
	float s = vMiddle.x + dot(vAside, way);
	float u = vMiddle.y + dot(vAside, vec2(-way.y, way.x));
	vec3 light = lightAt(s, u, vWorld.y - groundAt(s), face);
	vec3 own = vPaint.rgb * mix(vec3(1.0), vTint, vPaint.a);
	vec2 at = abs(face.y) > 0.6 ? vOwn.xz : vec2(vOwn.x + vOwn.z, vOwn.y);
	vec4 dirt = texture2D(uGrime, at / 1.7 + vMiddle.x * 0.13);
	float fine = 1.0 - smoothstep(10.0, 34.0, dist);
	float worn = 0.82 + 0.34 * dirt.r + 0.16 * (dirt.b - 0.5) + (0.12 * (dirt.g - 0.5) + 0.3 * (dirt.a - 0.5)) * fine;
	float open = mix(0.3, 1.0, vLook.y);
	vec3 colour = own * worn * (1.0 - 0.14 * uWet) * light * open;
	// A wet edge catches the street's light.
	vec3 view = normalize(cameraPosition - vWorld);
	float rim = pow(1.0 - max(dot(view, face), 0.0), 3.0) * (0.12 + 0.3 * uWet) * open;
	colour += light * rim * 0.35;
	colour = snowed(colour, light, face, s);
	// By day a lamp is only a pale pane.
	vec3 shine = own * mix(0.55, 1.4, uLamps);
	colour = mix(colour, shine, vLook.x * mix(0.45, 1.0, uLamps));
	gl_FragColor = vec4(hazed(colour, dist), 1.0);
}
`;

/** Steam: a card turned to the eye about the upright, its soft puffs going up. */
export const steamVertex = /* glsl */ `
/** The place, and how high it gets; a number of its own. */
attribute vec4 aVent;
attribute float aSeed;
varying vec3 vWorld;
varying vec2 vAcross;
varying float vSeed;
void main() {
	vec3 foot = (modelMatrix * vec4(aVent.xyz, 1.0)).xyz;
	vec2 away = normalize(foot.xz - cameraPosition.xz + 1e-4);
	float wide = aVent.w * 0.75;
	vWorld = foot + vec3(-away.y * position.x * wide, position.y * aVent.w, away.x * position.x * wide);
	vAcross = vec2(position.x + 0.5, position.y);
	vSeed = aSeed;
	gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
}
`;
export const steamFragment = /* glsl */ `
${streetLight}
uniform vec3 uSteam;
varying vec2 vAcross;
varying float vSeed;
void main() {
	float dist = length(cameraPosition - vWorld);
	float up = vAcross.y;
	// It widens and leans as it goes up.
	float lean = (noise2(vec2(uClock * 0.13 + vSeed, up * 1.7)) - 0.5) * 0.45 * up;
	float from = abs(vAcross.x - 0.5 - lean) / (0.1 + 0.34 * up);
	vec2 puff = vec2(vAcross.x * 2.6 + vSeed, up * 2.3 - uClock * 0.42);
	float thick = fbm2(puff + 0.6 * noise2(puff * 1.7));
	float there = smoothstep(1.0, 0.15, from) * smoothstep(0.34, 0.72, thick + 0.22 * (1.0 - up));
	// No hard line where it meets the ground, the top of the card or the eye.
	there *= smoothstep(0.0, 0.12, up) * smoothstep(1.0, 0.45, up) * smoothstep(1.5, 5.0, dist) * smoothstep(60.0, 40.0, dist);
	gl_FragColor = vec4(hazed(uSteam, dist), there * 0.6);
}
`;

/** The city's own light in the air before the open sky, most of it low down. */
export const urbanVertex = /* glsl */ `
varying vec3 vRay;
void main() {
	vec4 far = inverse(projectionMatrix) * vec4(position.xy, 1.0, 1.0);
	vRay = transpose(mat3(viewMatrix)) * (far.xyz / far.w);
	gl_Position = vec4(position.xy, 0.9999, 1.0);
}
`;
export const urbanFragment = /* glsl */ `
uniform vec3 uUrban;
varying vec3 vRay;
void main() {
	gl_FragColor = vec4(uUrban * (1.0 - 0.65 * smoothstep(0.0, 0.6, normalize(vRay).y)), 1.0);
}
`;
