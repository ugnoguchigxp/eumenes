import { streetLight } from "../megacity/light-glsl";

/** The thick air of a town that burns coal, before the open sky: with ../megacity/prop-glsl.ts, `urbanVertex`. */
export const veilFragment = /* glsl */ `
uniform vec3 uAir;
uniform float uVeil;
varying vec3 vRay;
void main() {
	float up = normalize(vRay).y;
	gl_FragColor = vec4(uAir * (1.0 - 0.35 * smoothstep(0.0, 0.7, up)), uVeil * (1.0 - 0.3 * smoothstep(0.1, 0.9, up)));
}
`;

/** The mist a lamp lights round itself: a ball of it, thinning out to nothing at its edge. */
export const orbVertex = /* glsl */ `
/** Its middle, and how far it reaches. */
attribute vec4 aLamp;
varying vec2 vOff;
varying float vDist;
void main() {
	vOff = position.xy;
	vec4 at = viewMatrix * modelMatrix * vec4(aLamp.xyz, 1.0);
	vDist = length(at.xyz);
	at.xy += position.xy * aLamp.w;
	gl_Position = projectionMatrix * at;
}
`;
export const orbFragment = /* glsl */ `
uniform float uOrb;
varying vec2 vOff;
varying float vDist;
void main() {
	float r2 = dot(vOff, vOff);
	if (r2 > 1.0) discard;
	// As much mist as the eye looks through.
	float h = 1.0 - r2;
	gl_FragColor = vec4(vec3(1.0, 0.66, 0.32) * uOrb * (0.35 * h * sqrt(h) + 0.9 * pow(h, 9.0)) * exp(-vDist / 130.0), 1.0);
}
`;

/** An airship: its hull of cloth over ribs, a car with lit windows under it, and fins. It lies along x. */
export const shipVertex = /* glsl */ `
varying vec3 vWorld;
varying vec3 vFace;
varying vec3 vAt;
void main() {
	vAt = position;
	vFace = normalize(mat3(modelMatrix) * normal);
	vWorld = (modelMatrix * vec4(position, 1.0)).xyz;
	gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
}
`;
export const shipFragment = /* glsl */ `
${streetLight}
varying vec3 vFace;
varying vec3 vAt;
uniform vec3 uTone;
/** 1 on the car, 2 on the rings under it. */
uniform float uCar;
void main() {
	vec3 n = normalize(vFace);
	vec3 light = uFill * (0.5 + 0.4 * n.y) + uHaze * 0.3 + uSunlight * max(dot(n, uSunDir), 0.0) * 0.7;
	float around = atan(vAt.z, vAt.y) / 6.2832 * 16.0;
	float rib = max(step(0.47, abs(fract(around) - 0.5)), step(0.47, abs(fract(vAt.x / 6.0) - 0.5)));
	vec3 col = uTone * (1.0 - 0.35 * rib) * (0.8 + 0.4 * texture2D(uGrime, vec2(around / 9.0, vAt.x / 40.0)).r) * light;
	if (uCar > 1.5) {
		// They light up one after another, faintly.
		col = uTone * mix(0.5, 1.0, uLamps) * (0.5 + 0.35 * sin(uClock * 1.3 - vAt.x * 0.35));
	} else if (uCar > 0.5 && abs(fract(vAt.x / 2.2) - 0.5) < 0.28 && abs(vAt.y) < 0.7) col = mix(col, vec3(1.0, 0.72, 0.38), uLamps);
	// The town's lamps on its belly.
	col += vec3(1.0, 0.6, 0.28) * 0.1 * uLamps * max(-n.y, 0.0);
	gl_FragColor = vec4(hazed(col, length(cameraPosition - vWorld) * 0.62), 1.0);
}
`;
