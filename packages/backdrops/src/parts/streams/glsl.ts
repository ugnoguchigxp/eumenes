export const streamVertex = /* glsl */ `
uniform vec2 uBase;
attribute vec4 aFlow;
attribute float aFoam;
varying vec3 vWorld;
varying vec2 vPlace;
varying vec4 vFlow;
varying float vFoam;
void main() {
	vec4 world = modelMatrix * vec4(position, 1.0);
	vWorld = world.xyz;
	vPlace = world.xz + uBase;
	vFlow = aFlow;
	vFoam = aFoam;
	gl_Position = projectionMatrix * viewMatrix * world;
}
`;

/**
 * A brook: clear water over its stones, that shows the sky or the leaves over it; white where it is quick,
 * and in threads where it falls. `light`: `common`, `groundNoise`, `shadowGlsl` and `landLight`. `uShaded`:
 * how far leaves close over the place, 0 to 1.
 */
export const streamFragment = (light: string) => /* glsl */ `
${light}
uniform float uShaded;
varying vec3 vWorld;
varying vec2 vPlace;
varying vec4 vFlow;
varying float vFoam;
float ripple(vec2 q) {
	return 0.5 * noise2(q) + 0.3 * noise2(q * 2.3 + 5.0) + 0.2 * noise2(q * 5.1 + 9.0);
}
void main() {
	vec3 toEye = cameraPosition - vWorld;
	float dist = length(toEye);
	vec3 view = toEye / dist;
	float along = vFlow.x;
	float aside = vFlow.y;
	float fall = clamp(vFlow.z, 0.0, 6.0);
	float across = aside * vFlow.w;
	float px = max(fwidth(along), 0.002);
	float fine = 1.0 - smoothstep(0.03, 0.2, px);
	float quick = 0.55 + 1.5 * min(fall, 2.0);
	vec2 q = vec2(along * 1.5 - uClock * quick * 1.6, across * 2.2);
	float h = ripple(q);
	vec2 g = (vec2(ripple(q + vec2(0.08, 0.0)), ripple(q + vec2(0.0, 0.08))) - h) / 0.08 * (0.05 + 0.13 * min(fall * 3.0, 1.0)) * fine;
	vec3 n = normalize(vec3(-g.y, 1.0, -g.x));
	float shade = shadowAt(vWorld, vec3(0.0, 1.0, 0.0));
	vec3 light = litWith(vec3(0.0, 1.0, 0.0), shade);
	float depth = 0.62 * sqrt(max(0.0, 1.0 - aside * aside)) + 0.12 * (noise2(vPlace * 1.6) - 0.5);
	vec3 r = reflect(-view, n);
	r.y = abs(r.y);
	// Under trees it shows the dark roof of leaves, and the sky only through the gaps.
	float open = mix(1.0, smoothstep(0.35, 0.75, r.y + 0.3 * (fbm2(r.xz * 5.0 + vPlace * 0.05) - 0.5)), uShaded);
	vec3 mirror = mix(vec3(0.13, 0.17, 0.09) * light * 1.5, skyAt(r), open);
	float fresnel = 0.03 + 0.97 * pow(1.0 - max(dot(view, n), 0.0), 5.0);
	vec3 body = mix(vec3(0.17, 0.2, 0.13), vec3(0.1, 0.17, 0.14), smoothstep(0.1, 0.6, depth)) * light;
	float alpha = max(mix(0.12, 0.68, smoothstep(0.0, 0.62, depth)), fresnel);
	vec3 colour = mix(body, mirror, fresnel);
	float shine = pow(max(dot(n, normalize(uSunDir + view)), 0.0), 180.0);
	colour += uSunColour * uSunStrength * shine * 1.6 * (1.0 - shade * uShadowStrength);
	// Where it falls it parts into strands and threads, each at its own pace.
	float drop = smoothstep(0.7, 2.2, fall);
	float sway = 0.25 * (noise2(vec2(along * 0.7 - uClock * 1.2, across * 1.1)) - 0.5);
	float broad = noise2(vec2((across + sway) * 2.1 + 3.0, along * 0.22 - uClock * 0.9));
	float strand = noise2(vec2((across + sway) * 8.0, along * 0.55 - uClock * 3.4));
	float thread = noise2(vec2((across + sway * 0.6) * 25.0, along * 1.5 - uClock * 6.5));
	float sheet = clamp(0.95 * broad + 0.55 * (strand - 0.5) + 0.35 * (thread - 0.5) * fine, 0.0, 1.0);
	float falling = smoothstep(0.24, 0.62, sheet) * smoothstep(1.0, 0.72, abs(aside) + 0.45 * (noise2(vec2(along * 0.8, aside > 0.0 ? 3.0 : 9.0)) - 0.4));
	// Where it runs over stones, and round the foot of a fall, torn foam.
	vec2 t = vec2(along * 3.4 - uClock * 2.6, across * 7.5);
	float torn = noise2(t) * 0.5 + noise2(t * 2.3 + 4.0) * 0.32 + noise2(t * 5.1 + 9.0) * 0.18;
	float rapid = 0.9 * smoothstep(0.05, 0.3, fall) + 0.5 * smoothstep(0.62, 0.8, noise2(vPlace * 0.75 + 3.0)) * smoothstep(0.02, 0.05, fall);
	float churned = smoothstep(0.72 - 0.62 * vFoam, 1.0 - 0.45 * vFoam, torn) * smoothstep(0.0, 0.3, vFoam);
	float running = max(smoothstep(0.7 - 0.24 * rapid, 0.86 - 0.16 * rapid, torn) * min(rapid * 1.4, 1.0), churned) * mix(0.35, 0.9, fine);
	float white = mix(running, falling, drop);
	vec3 foam = mix(vec3(0.62, 0.68, 0.68), vec3(0.86, 0.89, 0.89), mix(0.6, sheet * 0.7 + 0.5 * thread, drop)) * light * mix(0.8, 0.92, drop);
	colour = mix(colour, foam, white * 0.92);
	alpha = mix(max(alpha, white * 0.9), max(0.12, white * 0.95), drop) * smoothstep(1.0, 0.86, abs(aside));
	gl_FragColor = vec4(fogged(colour, dist, view), alpha);
}
`;
