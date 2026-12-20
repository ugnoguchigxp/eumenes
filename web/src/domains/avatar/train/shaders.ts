/** Fog and the sky's colours, shared by everything in the scene (train, walk, grass). */
export const common = /* glsl */ `
uniform vec3 uSunDir;
uniform vec3 uSunColour;
uniform float uSunStrength;
uniform vec3 uSkyAmbient;
uniform vec3 uGroundAmbient;
uniform vec3 uFog;
uniform vec3 uSkyTop;
uniform float uFogDistance;
uniform float uNight;
uniform float uLit;
uniform float uWet;
uniform float uCover;
uniform float uCloud;
uniform float uClock;
uniform vec3 uLeaf;
uniform vec3 uEvergreen;
uniform float uBare;
uniform float uBlossom;
uniform float uAutumn;
float hash(vec3 p) {
	p = fract(p * 0.3183099 + vec3(0.71, 0.113, 0.419));
	p *= 17.0;
	return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}
vec3 fogged(vec3 colour, float distance) {
	// Keep near foreground crisp; contrast falls gradually past 120 m, tinted slightly cool by day.
	float dull = smoothstep(120.0, 1100.0, distance) * 0.30;
	float luma = dot(colour, vec3(0.3, 0.59, 0.11));
	colour = mix(colour, mix(vec3(luma), uFog, 0.38), dull);
	vec3 haze = mix(uFog, uFog * vec3(0.92, 0.98, 1.08), 1.0 - uNight);
	float amount = 1.0 - exp(-pow(distance / uFogDistance, 1.15));
	return mix(colour, haze, clamp(amount, 0.0, 1.0));
}
/** Aerial perspective with subtle Mie-like forward scatter toward the sun. */
vec3 sunFogged(vec3 colour, float dist, vec3 view) {
	vec3 base = fogged(colour, dist);
	float haze = 1.0 - exp(-pow(dist / uFogDistance, 1.15));
	float glow = pow(max(dot(-view, uSunDir), 0.0), 6.0) * uSunStrength * (1.0 - uCloud * 0.75) * 0.14;
	return base + uSunColour * glow * clamp(haze, 0.0, 1.0);
}
/** The sky seen along r, for water, wet ground and glass: the horizon's colour low, the top's high. */
vec3 skyAt(vec3 r) {
	vec3 sky = mix(uFog, uSkyTop, smoothstep(0.0, 0.55, r.y));
	return mix(sky, mix(sky, vec3(dot(sky, vec3(0.33))), 0.6) * 0.9, uCloud * 0.6);
}
/** A broadleaf tree's leaves this season: in autumn each tree turns its own red, gold or brown. */
vec3 broadleaf(float seed) {
	float pick = hash(vec3(seed, 5.0, 9.0));
	vec3 turned = pick < 0.35 ? vec3(0.66, 0.42, 0.33) : pick < 0.7 ? vec3(0.66, 0.58, 0.36) : uLeaf;
	vec3 leaves = mix(uLeaf, turned, uAutumn);
	return mix(leaves, vec3(0.44, 0.4, 0.37), uBare);
}
/** Snow lying on what faces up, and rain darkening and shining on everything, in light 'light'. */
vec3 weathered(vec3 colour, vec3 n, vec3 view, vec3 light, float lying) {
	colour *= 1.0 - 0.16 * uWet;
	float up = smoothstep(0.45, 0.85, n.y);
	float sheen = uWet * up * pow(1.0 - max(dot(view, n), 0.0), 2.0);
	colour = mix(colour, skyAt(reflect(-view, n)) * 0.75, sheen * 0.45);
	return mix(colour, vec3(0.88, 0.89, 0.92) * light, uCover * up * lying);
}
`;

/** The sky behind everything: its colours, the sun or the moon, stars, clouds and three ridges of far mountains. */
export const skyVertex = /* glsl */ `
varying vec2 vScreen;
void main() {
	vScreen = position.xy;
	gl_Position = vec4(position.xy, 0.9999, 1.0);
}
`;
/**
 * The sky seen along a ray (y up), shared with the walk (../walk): its colours, the sun or the moon,
 * stars, clouds, and far ridges. The ridges stay off the sea's side where uRidgeSea says there is
 * one (uRidgeSide: the side, along z).
 */
export const skyAlong = /* glsl */ `
uniform float uTravel;
uniform float uThick;
uniform float uTower;
uniform float uHaze;
uniform float uSnowLine;
float noise(vec2 p) {
	vec2 i = floor(p);
	vec2 f = p - i;
	f = f * f * (3.0 - 2.0 * f);
	float a = hash(vec3(i, 0.0));
	float b = hash(vec3(i + vec2(1.0, 0.0), 0.0));
	float c = hash(vec3(i + vec2(0.0, 1.0), 0.0));
	float d = hash(vec3(i + vec2(1.0, 1.0), 0.0));
	return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}
float fbm(vec2 p) {
	float sum = 0.0;
	float amp = 0.5;
	for (int i = 0; i < 5; i++) {
		sum += amp * noise(p);
		p = p * 2.07 + vec2(1.7, 9.2);
		amp *= 0.5;
	}
	return sum;
}
/** A far ridge line: crests folded from noise, bent by more noise so they wander. */
float ridge(float x, float seed) {
	float warp = noise(vec2(x * 0.7, seed + 4.0)) * 0.8;
	float h = 0.0;
	float amp = 0.5;
	float weight = 1.0;
	x += warp;
	for (int i = 0; i < 3; i++) {
		float n = 1.0 - abs(2.0 * noise(vec2(x, seed)) - 1.0);
		n = n * n * weight;
		weight = clamp(n * 1.5, 0.0, 1.0);
		h += amp * n;
		x *= 1.9;
		amp *= 0.45;
	}
	return h;
}
uniform float uRidgeSea;
uniform float uRidgeSide;
vec3 skyAlong(vec3 ray) {
	float up = ray.y;
	float around = atan(ray.x, -ray.z);
	vec3 colour = mix(uFog, uSkyTop, pow(smoothstep(-0.02, 0.55, up), 0.72));
	// Stars at night, hidden by cloud.
	#ifndef STAR_CATALOGUE
	vec2 starCell = floor(vec2(around * 260.0, up * 260.0));
	float star = step(0.994, hash(vec3(starCell, 7.0))) * smoothstep(0.03, 0.2, up) * (1.0 - uCloud);
	colour += vec3(0.55, 0.57, 0.62) * star * uNight * (0.5 + 0.5 * hash(vec3(starCell, 8.0)));
	#endif
	// The sun, or the moon at night: disc + forward scatter glow, dimmed behind cloud.
	float toward = max(dot(ray, uSunDir), 0.0);
	vec3 disc = mix(uSunColour, vec3(0.78, 0.8, 0.84), uNight);
	float veil = 1.0 - uCloud * uThick * 0.9;
	float mie = pow(toward, 10.0) * 0.14 * (1.0 - uCloud * 0.65) * (1.0 - uNight * 0.75);
	colour += disc * (smoothstep(0.9993, 0.9997, toward) * 0.8 * veil + pow(toward, 56.0) * 0.28 * (1.0 - uNight * 0.6) + mie);
	// High wispy cirrus layer on clearer days.
	float height = max(up, 0.0) + 0.04;
	vec2 cirrusUv = vec2(ray.x, -ray.z) / (height + 0.08) * 0.62 + vec2(uClock * 0.002 + uTravel * 0.000018, 0.0);
	float cirrus = smoothstep(0.58, 0.84, fbm(cirrusUv * vec2(1.0, 2.8))) * smoothstep(0.04, 0.24, up) * (1.0 - uThick * 0.75);
	vec3 cirrusCol = mix(uSkyAmbient * 1.18, uSunColour * 1.02, 0.4 * (1.0 - uNight));
	colour = mix(colour, cirrusCol, cirrus * 0.34);
	// Main clouds with 3-tap sunward self-shadowing for brighter rims and deeper bellies.
	vec2 deck = vec2(ray.x, -ray.z) / height * 0.35 + vec2(uClock * 0.006 + uTravel * 0.00004, 0.0);
	float shape = fbm(deck * 1.3);
	vec2 sunStep = normalize(uSunDir.xz + vec2(1e-4)) * 0.09;
	float shadowA = fbm(deck * 1.3 + sunStep);
	float shadowB = fbm(deck * 1.3 + sunStep * 2.2);
	float shadowC = fbm(deck * 1.3 + sunStep * 3.8);
	float density = (shadowA * 0.5 + shadowB * 0.32 + shadowC * 0.18) - shape;
	float cover = smoothstep(1.0 - uCloud * 0.95 - 0.08, 1.12 - uCloud * 0.95, shape + 0.15);
	float lit = clamp(0.62 - density * 1.65 + toward * 0.18, 0.0, 1.0);
	vec3 bright = mix(uSkyAmbient * 1.32, uSunColour * 1.06, 0.50 * (1.0 - uNight) * (1.0 - uThick * 0.7));
	vec3 belly = mix(uSkyAmbient * 0.76, vec3(dot(uSkyAmbient, vec3(0.33))) * 0.66, uThick);
	vec3 cloudColour = mix(belly, bright, lit);
	// Low evening light colours the clouds from below.
	cloudColour = mix(cloudColour, uFog * 1.05, smoothstep(0.2, 0.9, uFog.r - uFog.b) * 0.5);
	cover = mix(cover, smoothstep(0.2, 0.9, uCloud), 1.0 - smoothstep(0.0, 0.12, up));
	float fade = smoothstep(-0.03, 0.02, up);
	colour = mix(colour, cloudColour, cover * fade * mix(0.75, 0.95, uThick));
	// Towering summer cloud standing on the horizon (positive offset avoids negative-zero fract seams).
	float column = fbm(vec2(around * 3.0 + uTravel * 0.00005 + 50.0, 12.0));
	float towerTop = 0.05 + 0.3 * smoothstep(0.45, 0.8, column) * uTower;
	float billow = fbm(vec2(around * 14.0, up * 14.0) + uClock * 0.002);
	float towerShape = (1.0 - smoothstep(towerTop - 0.05, towerTop, up - billow * 0.06)) * smoothstep(0.0, 0.03, up) * step(0.01, uTower);
	vec3 towerColour = mix(uSkyAmbient * 1.1, uSunColour * 1.1, clamp(billow + ray.x * uSunDir.x, 0.2, 1.0));
	colour = mix(colour, towerColour, towerShape * 0.9);
	// Three ridges of mountains many kilometres off, softly anti-aliased along their crests.
	float r1 = ridge(around * 2.4 + uTravel * 0.00009, 3.0) * 0.05 - 0.006;
	float r2 = ridge(around * 3.4 + uTravel * 0.00016 + 9.0, 5.0) * 0.042 - 0.01;
	float r3 = ridge(around * 4.6 + uTravel * 0.00026 + 21.0, 8.0) * 0.034 - 0.014;
	float landward = 1.0 - uRidgeSea * smoothstep(-0.25, 0.35, uRidgeSide * normalize(ray.xz + vec2(1e-5)).y);
	r1 = mix(-0.03, r1, landward);
	r2 = mix(-0.03, r2, landward);
	r3 = mix(-0.03, r3, landward);
	float seen = smoothstep(500.0, 1900.0, uFogDistance);
	vec3 range = mix(uFog, uFog * vec3(0.8, 0.86, 0.95), seen);
	vec3 far = mix(uFog, range, 0.3 * (1.0 - uHaze));
	vec3 mid = mix(uFog, range * 0.94, 0.45 * (1.0 - uHaze));
	vec3 near = mix(uFog, range * 0.88, 0.6 * (1.0 - uHaze));
	vec3 snowy = mix(uFog, vec3(0.9), 0.35 * (1.0 - uNight * 0.7));
	float snowAmount = max(1.0 - smoothstep(500.0, 3000.0, uSnowLine), uCover) * seen;
	float cap = 0.02 * snowAmount;
	float aa = max(fwidth(up), 0.0012);
	float m1 = 1.0 - smoothstep(r1 - aa, r1 + aa, up);
	float m2 = 1.0 - smoothstep(r2 - aa, r2 + aa, up);
	float m3 = 1.0 - smoothstep(r3 - aa, r3 + aa, up);
	colour = mix(colour, mix(far, snowy, step(r1 - cap, up) * step(0.01, snowAmount)), m1);
	colour = mix(colour, mix(mid, snowy, step(r2 - cap * 0.8, up) * step(0.01, snowAmount) * 0.8), m2);
	colour = mix(colour, near, m3);
	if (up < -0.014) colour = uFog;
	return colour;
}
`;

export const skyFragment = /* glsl */ `
${common}
uniform float uAspect;
uniform float uTanHalf;
uniform float uPitch;
uniform float uCrop;
varying vec2 vScreen;
${skyAlong}
void main() {
	// The picture is the top of a taller one: its bottom part is cut away (see scene.ts).
	vec2 screen = vec2(vScreen.x * uCrop, vScreen.y * uCrop + 1.0 - uCrop);
	vec3 ray = normalize(vec3(screen.x * uTanHalf * uAspect, screen.y * uTanHalf, -1.0));
	float c = cos(uPitch);
	float s = sin(uPitch);
	ray = vec3(ray.x, ray.y * c - ray.z * s, ray.y * s + ray.z * c);
	gl_FragColor = vec4(skyAlong(ray), 1.0);
}
`;
