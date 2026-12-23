/** Seconds from one jet to the next. */
const BURST = 11;

export const mistVertex = /* glsl */ `
uniform float uClock;
attribute vec4 aPuff;
/** How thick, which way it goes (./kinds.ts), its own chance. */
attribute vec3 aWay;
varying vec2 vAcross;
varying vec3 vWorld;
varying float vThick;
varying vec2 vOwn;
void main() {
	vec3 at = aPuff.xyz;
	float wide = aPuff.w;
	float tall = wide;
	float thick = aWay.x;
	float turn = aWay.z;
	if (aWay.y < 0.5) {
		float t = fract(uClock * 0.17 + turn);
		at += vec3(0.35 * sin(turn * 40.0), 0.75, 0.35 * cos(turn * 40.0)) * t * wide * 0.55;
		wide *= 0.65 + 0.7 * t;
		tall = wide;
		thick *= 4.0 * t * (1.0 - t);
	} else if (aWay.y < 1.5) {
		// Up at once, and down again slowly, falling apart.
		float t = fract(uClock / ${BURST.toFixed(1)}) * ${BURST.toFixed(1)} - turn * 0.35;
		float up = smoothstep(0.0, 0.35, t) * (1.0 - 0.75 * smoothstep(0.7, 2.6, t));
		at.y = mix(1.0, at.y, up);
		at.x += 0.5 * smoothstep(0.6, 3.0, t) * (0.5 + turn);
		wide *= 0.8 + 0.9 * smoothstep(0.3, 2.6, t);
		tall = wide;
		thick *= smoothstep(0.0, 0.15, t) * (1.0 - smoothstep(0.8, 2.9, t));
	} else {
		at.xz += vec2(sin(uClock * 0.021 + turn * 6.3), cos(uClock * 0.017 + turn * 9.1)) * 1.6;
		tall = wide * 0.3;
	}
	vec3 foot = (modelMatrix * vec4(at, 1.0)).xyz;
	vec3 toEye = cameraPosition - foot;
	vec3 right = normalize(vec3(toEye.z, 0.0, -toEye.x) + vec3(1e-4, 0.0, 0.0));
	vWorld = foot + right * position.x * wide + vec3(0.0, position.y * tall, 0.0);
	vAcross = position.xy * 2.0;
	vOwn = vec2(turn * 37.0, uClock * 0.05);
	// (Going through one it thins out, and never lies flat on the eye.)
	vThick = thick * smoothstep(0.8, 4.0, length(toEye));
	gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
}
`;

/** `light`: `common`, `groundNoise`, `shadowGlsl` and `landLight`. */
export const mistFragment = (light: string) => /* glsl */ `
${light}
varying vec2 vAcross;
varying vec3 vWorld;
varying float vThick;
varying vec2 vOwn;
void main() {
	float out_ = length(vAcross);
	if (out_ >= 1.0 || vThick <= 0.003) discard;
	float torn = fbm2(vAcross * 1.7 + vOwn.x + vec2(vOwn.y, -vOwn.y * 0.7));
	float a = vThick * pow(1.0 - out_ * out_, 1.6) * smoothstep(0.12, 0.62, torn + 0.18);
	vec3 toEye = cameraPosition - vWorld;
	float dist = length(toEye);
	vec3 view = toEye / dist;
	float through = 0.32 + 0.5 * pow(max(dot(-view, uSunDir), 0.0), 3.0);
	vec3 colour = vec3(0.84, 0.87, 0.88) * (uSkyAmbient + uSunColour * uSunStrength * through * (1.0 - 0.75 * shadowAt(vWorld, uSunDir) * uShadowStrength));
	gl_FragColor = vec4(fogged(colour, dist, view), a);
}
`;
