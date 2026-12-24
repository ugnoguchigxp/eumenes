export const plantVertex = /* glsl */ `
uniform vec2 uBase;
uniform float uClock;
/** How withered, how many in flower, and the height of the summer's. */
uniform vec3 uGrown;
/** Metres off that the last of them is drawn. */
uniform float uReach;
/** Within the second a plant opens into all its blades, by the first it has. */
uniform vec2 uNear;
/** Where a corner is while the plant shows but a few blades, and which way it looks. */
attribute vec3 aFrom;
attribute vec3 aFromNormal;
attribute vec4 aPlace;
attribute vec4 aLook;
varying vec2 vUv;
varying vec3 vWorld;
varying vec3 vNormal;
varying vec3 vLook;
varying float vUp;
void main() {
	float c = cos(aLook.x);
	float s = sin(aLook.x);
	vec3 foot = (modelMatrix * vec4(aPlace.xyz, 1.0)).xyz;
	// Each ends at its own distance, and grows out of the ground there: none is seen to come.
	float ends = uReach * (0.72 + 0.28 * fract(aLook.y * 7.31));
	float off = distance(foot.xz, cameraPosition.xz);
	float stands = 1.0 - smoothstep(ends * 0.8, ends, off);
	if (uGrown.z <= 0.0 || stands <= 0.0) {
		gl_Position = vec4(0.0, 0.0, -2.0, 1.0);
		return;
	}
	float folded = smoothstep(uNear.x, uNear.y, off);
	vec3 shape = mix(position, aFrom, folded);
	vec3 looks = mix(normal, aFromNormal, folded);
	vec3 own = shape * aPlace.w;
	// What has just come up has not spread yet.
	own.xz *= mix(0.4, 1.0, uGrown.z) * mix(0.6, 1.0, stands);
	own.y *= aLook.w * uGrown.z * stands;
	vec3 at = vec3(own.x * c - own.z * s, own.y, own.x * s + own.z * c);
	vec2 on = foot.xz + uBase;
	float sway = sin(uClock * 1.7 + on.x * 0.9 + on.y * 0.7 + shape.x * 3.0) * 0.022 * (length(own.xz) + own.y * own.y * SWAYS);
	vWorld = foot + at + vec3(sway, sway * 0.4, -sway);
	vUv = uv;
	vUp = shape.y;
	vNormal = normalize(vec3(looks.x * c - looks.z * s, looks.y, looks.x * s + looks.z * c));
	vLook = aLook.xyz;
	gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
}
`;

/** `light`: `common`, `groundNoise`, `shadowGlsl` and `landLight`. */
export const plantFragment = (light: string) => /* glsl */ `
${light}
uniform sampler2D uPlants;
uniform vec3 uGrown;
varying vec2 vUv;
varying vec3 vWorld;
varying vec3 vNormal;
varying vec3 vLook;
varying float vUp;
void main() {
	vec4 leaf = texture2D(uPlants, vUv);
	vec4 flower = vec4(0.0);
	// Each plant flowers in its own turn.
	if (uGrown.y > vLook.y * 0.9 + 0.02) flower = texture2D(uPlants, vUv + vec2(0.0, 0.5));
	float coverage = max(leaf.a, flower.a);
	float a = clamp((coverage - 0.42) / max(fwidth(coverage), 0.08) + 0.5, 0.0, 1.0);
	// (Plumes are soft, and glitter if their edges are drawn sharp.)
	a = mix(a, smoothstep(0.08, 0.8, coverage), SWAYS * smoothstep(0.1, 0.5, flower.a));
	if (a < 0.05) discard;
	vec3 toEye = cameraPosition - vWorld;
	float dist = length(toEye);
	vec3 view = toEye / dist;
	vec3 n = normalize(vNormal);
	if (dot(n, view) < 0.0) n = -n;
	// (The picture is empty round each leaf: its colour is that of what there is of it.)
	vec3 colour = leaf.rgb / max(leaf.a, 0.06) * vLook.z;
	// (The tall grasses stand in the open: neither pale young leaves nor much light through them.)
	colour = mix(colour, colour * vec3(1.5, 1.12, 0.6), pow(vLook.y, 3.0) * (0.45 - 0.35 * SWAYS));
	// Evergreen leaves are dull and leathery while the trees are bare.
	colour = mix(colour, vec3(dot(colour, vec3(0.3, 0.6, 0.1))) * vec3(0.92, 1.0, 0.72), 0.5 * uBare);
	// (What stood low lies brown and sodden; the tall grasses bleach.)
	vec3 straw = mix(vec3(0.4, 0.31, 0.215), vec3(0.62, 0.53, 0.38), SWAYS) * (0.55 + 0.9 * dot(colour, vec3(0.3, 0.6, 0.1)));
	colour = mix(colour, straw, uGrown.x * 0.92);
	colour = mix(colour, flower.rgb / max(flower.a, 0.06) * (0.85 + 0.15 * vLook.z), smoothstep(0.2, 0.6, flower.a));
	float shade = shadowAt(vWorld, vec3(0.0, 1.0, 0.0));
	float sun = uSunStrength * (1.0 - 0.94 * shade * uShadowStrength);
	float deep = 0.6 + 0.4 * smoothstep(0.0, 0.3, vUp);
	// (Plumes are pale enough to stay warm in the shade, where leaves go blue.)
	float plume = smoothstep(0.2, 0.6, flower.a);
	vec3 ambient = mix(uGroundAmbient, uSkyAmbient, n.y * 0.5 + 0.5) * deep * mix(vec3(1.0), mix(vec3(0.7, 0.75, 0.84), vec3(0.98, 0.92, 0.84), plume * SWAYS), shade * uShadowStrength);
	float through = pow(max(dot(-view, uSunDir), 0.0), 2.0) * 0.6 + 0.3 * max(-dot(n, uSunDir), 0.0);
	// (Plumes are white and dry, and stay so with the sun behind them.)
	vec3 lets = mix(mix(vec3(1.12, 1.2, 0.6), vec3(0.8, 0.9, 0.5), SWAYS), vec3(0.62, 0.55, 0.43), plume);
	vec3 light = ambient + uSunColour * sun * (max(dot(n, uSunDir), 0.0) * 0.8 + 0.22);
	colour = colour * light + colour * lets * uSunColour * sun * through * (1.0 - 0.6 * max(uGrown.x, uBare));
	colour += uSunColour * sun * pow(max(dot(n, normalize(uSunDir + view)), 0.0), 24.0) * 0.1;
	gl_FragColor = vec4(fogged(weathered(colour, vec3(0.0, 0.72, 0.0) + n * 0.28, view, light, 0.45 + 0.45 * vLook.y), dist, view), a);
}
`;
