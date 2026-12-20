/** The window's glass stands this far in front of the eye: the water line runs across it. */
export const GLASS = 0.5;

/**
 * Shared underwater shading helpers: depth-absorbed sunlight, Voronoi chromatic caustics,
 * 4-sample volumetric searchlight in-scattering, point lamps, and water fog.
 * Self-contained (does not rely on `noiseGlsl`) so `lifeShaders` and `speckShaders` can include it directly.
 */
export const water = /* glsl */ `
uniform vec3 uEye;
uniform vec3 uForward;
uniform vec3 uRight;
uniform float uTime;
uniform vec3 uWater;
uniform vec3 uSun;
uniform vec3 uAmbient;
uniform vec3 uAbsorb;
uniform float uVisibility;
uniform float uLamps;
uniform vec3 uLampColour;
/** The two searchlights' directions from the boat, each sweeping slowly on its own. */
uniform vec3 uSpots[2];

/** How much of a searchlight falls along a direction from the boat: a narrow spot, soft-edged. */
float spotOn(vec3 dir) {
	return smoothstep(0.955, 0.989, dot(dir, uSpots[0])) + smoothstep(0.955, 0.989, dot(dir, uSpots[1]));
}
uniform float uCaustics;
uniform vec3 uSunDir;
uniform sampler2D uSpotShadowMap;
uniform mat4 uSpotShadowL;
uniform mat4 uSpotShadowR;
uniform float uSpotShadowStrength;
uniform vec4 uLights[4];
uniform vec3 uLightColours[4];
uniform float uBreach;
uniform float uLevel;

/** Above zero where a point is seen through the part of the glass above the water line. */
float aboveLine(vec3 offset) {
	float f = dot(offset, uForward);
	if (f <= 1e-4) return -1.0;
	vec3 g = offset * (${GLASS.toFixed(2)} / f);
	float s = dot(g, uRight);
	float level = uLevel + 0.05 * sin(s * 7.0 + uTime * 1.6) + 0.025 * sin(s * 15.0 - uTime * 2.4);
	return uEye.y + g.y - level;
}

vec2 causticHash2(vec2 p) {
	p = vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)));
	return fract(sin(p) * 43758.5453123);
}

/** Distance to closest cellular ridge (bright web where two Voronoi cells meet). */
float worleyCell(vec2 p, float t) {
	vec2 i = floor(p);
	vec2 f = fract(p);
	float d1 = 8.0;
	float d2 = 8.0;
	for (int y = -1; y <= 1; y++) {
		for (int x = -1; x <= 1; x++) {
			vec2 g = vec2(float(x), float(y));
			vec2 rnd = causticHash2(i + g);
			vec2 pt = g + 0.5 + 0.4 * sin(t + 6.2831 * rnd) - f;
			float d = dot(pt, pt);
			if (d < d1) {
				d2 = d1;
				d1 = d;
			} else if (d < d2) {
				d2 = d;
			}
		}
	}
	float edge = sqrt(d2) - sqrt(d1);
	return pow(clamp(1.0 - edge * 2.4, 0.0, 1.0), 3.0);
}

/** Two-layer rotated Voronoi caustics with subtle RGB chromatic dispersion. */
vec3 causticRgb(vec2 p, float t) {
	vec2 q1 = p * 0.28 + vec2(t * 0.04, -t * 0.03);
	mat2 rot = mat2(0.8, -0.6, 0.6, 0.8);
	vec2 q2 = rot * (p * 0.34) + vec2(-t * 0.035, t * 0.045);
	float t1 = t * 0.75;
	float t2 = t * 0.92;
	float r = worleyCell(q1 + vec2(0.035, 0.0), t1) * 0.65 + worleyCell(q2 - vec2(0.025, 0.015), t2) * 0.55;
	float g = worleyCell(q1, t1) * 0.65 + worleyCell(q2, t2) * 0.55;
	float b = worleyCell(q1 - vec2(0.035, 0.0), t1) * 0.65 + worleyCell(q2 + vec2(0.025, 0.015), t2) * 0.55;
	return vec3(r, g, b) * 1.45;
}

float caustic(vec2 p, float t) {
	vec3 c = causticRgb(p, t);
	return dot(c, vec3(0.3, 0.59, 0.11));
}

/** Smooth 8-sample volumetric scattering for the boat's twin searchlights (no stipple). */
vec3 spotBeam(vec3 dir, float dist) {
	if (uLamps <= 0.001) return vec3(0.0);
	float reach = min(dist, 64.0);
	if (reach <= 0.8) return vec3(0.0);
	vec3 lampL = uEye - uRight * 0.9 - vec3(0.0, 0.35, 0.0);
	vec3 lampR = uEye + uRight * 0.9 - vec3(0.0, 0.35, 0.0);
	float acc = 0.0;
	float prev = 0.8;
	for (int i = 1; i <= 8; i++) {
		float u = float(i) / 8.0;
		float s = 0.8 + (reach - 0.8) * (u * u * 0.55 + u * 0.45);
		float ds = s - prev;
		float mid = 0.5 * (prev + s);
		prev = s;
		vec3 pos = uEye + dir * mid;
		vec3 vL = pos - lampL;
		float dL = length(vL);
		vec3 vR = pos - lampR;
		float dR = length(vR);
		float coneL = smoothstep(0.945, 0.99, dot(vL / max(dL, 1e-3), uSpots[0])) / (1.0 + 0.0022 * dL * dL);
		float coneR = smoothstep(0.945, 0.99, dot(vR / max(dR, 1e-3), uSpots[1])) / (1.0 + 0.0022 * dR * dR);
		float dust = 0.82 + 0.18 * sin(pos.x * 0.29 + pos.z * 0.25 + uTime * 0.35) * cos(pos.y * 0.33 - uTime * 0.2);
		float att = exp(-mid * 1.25 / max(uVisibility, 1.0));
		acc += (coneL + coneR) * dust * att * ds;
	}
	return uLampColour * uLamps * acc * 0.0085;
}

float spotShadowAt(vec3 worldPos, vec3 n, mat4 mat, float halfOffset) {
	if (uSpotShadowStrength <= 0.01) return 1.0;
	vec4 sp = mat * vec4(worldPos + n * 0.14, 1.0);
	vec3 sc = sp.xyz / max(sp.w, 1e-4) * 0.5 + 0.5;
	if (sc.x <= 0.02 || sc.x >= 0.98 || sc.y <= 0.02 || sc.y >= 0.98 || sc.z <= 0.0 || sc.z >= 1.0) return 1.0;
	vec2 uv = vec2(halfOffset + sc.x * 0.5, sc.y);
	float bias = 0.0025;
	float o1 = step(texture2D(uSpotShadowMap, uv + vec2(-0.6, -0.6) / vec2(512.0, 256.0)).r + bias, sc.z);
	float o2 = step(texture2D(uSpotShadowMap, uv + vec2( 0.6,  0.6) / vec2(512.0, 256.0)).r + bias, sc.z);
	return 1.0 - (o1 + o2) * 0.5 * uSpotShadowStrength * 0.85;
}

vec3 lightWater(vec3 albedo, vec3 n, vec3 world, vec3 emit) {
	vec3 offset = world - uEye;
	float d = length(offset);
	vec3 rayDir = offset / max(d, 1e-3);
	// Refracted underwater sun direction matches the background light shafts.
	vec3 subSun = normalize(vec3(uSunDir.x * 0.72, max(uSunDir.y, 0.25), uSunDir.z * 0.72));
	// Sunlight falls from subSun, less of it the deeper the point lies than the eye.
	vec3 sun = uSun * clamp(exp(uAbsorb * (world.y - uEye.y)), vec3(0.0), vec3(2.5));
	float facing = max(dot(n, subSun), 0.0) * 0.75 + 0.25;
	vec2 cUv = world.xz - (world.y - uEye.y) * (subSun.xz / max(subSun.y, 0.3));
	vec3 glints = uCaustics > 0.0 ? causticRgb(cUv, uTime) * uCaustics * smoothstep(0.15, 0.85, dot(n, subSun)) : vec3(0.0);
	vec3 light = uAmbient + sun * facing * (vec3(1.0) + glints);
	// Twin searchlights share exact origins (lampL/lampR) with spotBeam() so cones align with lit surfaces.
	if (uLamps > 0.0) {
		vec3 lampL = uEye - uRight * 0.9 - vec3(0.0, 0.35, 0.0);
		vec3 lampR = uEye + uRight * 0.9 - vec3(0.0, 0.35, 0.0);
		vec3 vL = world - lampL;
		float dL = length(vL);
		vec3 dirL = vL / max(dL, 1e-3);
		float coneL = smoothstep(0.955, 0.989, dot(dirL, uSpots[0])) / (1.0 + 0.0005 * dL * dL);
		float shL = coneL > 0.001 ? spotShadowAt(world, n, uSpotShadowL, 0.0) : 1.0;
		float faceL = max(dot(n, -dirL), 0.0) * 0.8 + 0.2;
		vec3 vR = world - lampR;
		float dR = length(vR);
		vec3 dirR = vR / max(dR, 1e-3);
		float coneR = smoothstep(0.955, 0.989, dot(dirR, uSpots[1])) / (1.0 + 0.0005 * dR * dR);
		float shR = coneR > 0.001 ? spotShadowAt(world, n, uSpotShadowR, 0.5) : 1.0;
		float faceR = max(dot(n, -dirR), 0.0) * 0.8 + 0.2;
		float hullFace = max(dot(n, -rayDir), 0.0) * 0.75 + 0.25;
		float hull = 1.0 / (1.0 + 0.03 * d * d);
		light += uLampColour * uLamps * ((coneL * faceL * shL + coneR * faceR * shR) * 3.0 + hull * hullFace * 0.7);
	}
	for (int i = 0; i < 4; i++) {
		vec4 l = uLights[i];
		if (l.w <= 0.0) continue;
		vec3 to = l.xyz - world;
		float r = length(to);
		float fall = max(0.0, 1.0 - r / l.w);
		light += uLightColours[i] * pow(fall, 1.5) * (max(dot(n, to / max(r, 1e-3)), 0.0) * 0.7 + 0.3) * 1.4;
	}
	vec3 colour = albedo * light;
	// In the dark the lamps' light carries through the clear water: what they light reads farther.
	float fog = 1.0 - exp(-d * 2.3 / (uVisibility * (1.0 + 0.6 * uLamps)));
	colour = mix(colour, uWater, fog);
	// Volumetric searchlight cones slice through the water in front of seafloor and structures.
	colour += spotBeam(rayDir, d);
	// Lit things are seen from farther than lit-upon ones (left HDR for selective bloom).
	colour += emit * exp(-d * 0.8 / uVisibility) * 1.25;
	return max(colour, vec3(0.0));
}
`;
