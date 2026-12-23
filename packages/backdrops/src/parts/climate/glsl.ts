import { cloudsOverSky } from "../clouds/sky";
import { TOP, skylineGlsl } from "../mountains/skyline";
import { skyGlsl, skyMapGlsl } from "../sky/dome";

/** The light, the haze and the sky's colours (../sky), shared by everything in the scene (train, walk, grass). */
export const common = /* glsl */ `
uniform vec3 uSunDir;
uniform vec3 uSunColour;
uniform float uSunStrength;
uniform vec3 uSkyAmbient;
uniform vec3 uGroundAmbient;
/** The low sky's colour, the mean all round. */
uniform vec3 uFog;
uniform float uFogDistance;
/** How much of the sun's or the moon's light glitters on water: its disc over the horizon. */
uniform float uGlint;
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
${skyMapGlsl}
float hash(vec3 p) {
	p = fract(p * 0.3183099 + vec3(0.71, 0.113, 0.419));
	p *= 17.0;
	return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}
/**
 * A closed sky is dimmer than the horizon's air, which it thins into low down (../clouds/sky.ts):
 * how much of the haze's light is missing before it, along a ray rising by up. Without this
 * a far mountain would shine against the clouds.
 */
float dimmed(float up) {
	float seen = exp(-800.0 / (max(up, 1e-3) * 33600.0 * pow(uFogDistance / 1900.0, 1.3)));
	return 0.5 * smoothstep(0.4, 0.95, uCloud) * seen;
}
/**
 * A colour seen through dist metres of air, view being the way to the eye: it goes into the sky's
 * colour behind it, but on a clear day not wholly, so that far mountains still stand out.
 */
vec3 fogged(vec3 colour, float dist, vec3 view) {
	vec3 air = skyAt(-view) * (1.0 - dimmed(-view.y));
	// Keep near foreground crisp; contrast falls gradually past 120 m.
	float dull = smoothstep(120.0, 1100.0, dist) * 0.30;
	float luma = dot(colour, vec3(0.3, 0.59, 0.11));
	colour = mix(colour, mix(vec3(luma), air, 0.38), dull);
	float most = 1.0 - 0.14 * smoothstep(900.0, 1900.0, uFogDistance);
	return mix(colour, air, min(1.0 - exp(-pow(dist / uFogDistance, 1.15)), most));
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

/** Noise over the ground, 0 to 1. Needs `common`. */
export const groundNoise = /* glsl */ `
float noise2(vec2 p) {
	vec2 i = floor(p);
	vec2 f = fract(p);
	f = f * f * (3.0 - 2.0 * f);
	float a = hash(vec3(i, 4.0));
	float b = hash(vec3(i + vec2(1.0, 0.0), 4.0));
	float c = hash(vec3(i + vec2(0.0, 1.0), 4.0));
	float d = hash(vec3(i + vec2(1.0, 1.0), 4.0));
	return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}
float fbm2(vec2 p) {
	return 0.55 * noise2(p) + 0.3 * noise2(p * 2.1 + 3.1) + 0.15 * noise2(p * 4.3 + 7.7);
}
`;

/**
 * The land's light on a dull face the sun's shadows fall on (../sun-shadows.ts), and the small unevenness
 * of one. Needs `common` and `uShadowStrength`.
 */
export const landLight = /* glsl */ `
float sunFacing(vec3 n) {
	float ndl = max(dot(n, uSunDir), 0.0);
	return ndl + 0.16 * smoothstep(0.0, 0.25, ndl) * (1.0 - ndl);
}
/** Perturbs surface normal from a procedural scalar height field using screen-space derivatives. */
vec3 reliefNormal(vec3 n, vec3 dpdx, vec3 dpdy, float dhx, float dhy, float strength) {
	vec3 r1 = cross(dpdy, n);
	vec3 r2 = cross(n, dpdx);
	float det = dot(dpdx, r1);
	if (abs(det) < 1e-6) return n;
	vec3 grad = sign(det) * (r1 * dhx + r2 * dhy);
	return normalize(abs(det) * n - grad * strength);
}
/** Diffuse light on a face with directional sun shadowing and cool sky occlusion in shade. */
vec3 litWith(vec3 n, float occ) {
	float sOcc = occ * uShadowStrength;
	float sunVis = 1.0 - sOcc * 0.92;
	vec3 ambient = mix(uGroundAmbient, uSkyAmbient, n.y * 0.5 + 0.5);
	ambient *= mix(vec3(1.0), vec3(0.70, 0.75, 0.84), sOcc);
	return ambient + uSunColour * (sunFacing(n) * uSunStrength * sunVis);
}
`;

/** The sky behind everything: its colours, the sun and the moon, clouds and the far mountains. */
export const skyVertex = /* glsl */ `
varying vec2 vScreen;
void main() {
	vScreen = position.xy;
	gl_Position = vec4(position.xy, 0.9999, 1.0);
}
`;
/**
 * The sky seen along a ray (y up), shared with the walk (../../themes/walk): the clear sky and its discs
 * (../sky), clouds, and the mountains many kilometres off (../mountains/skyline.ts), which stay off
 * the sea's side where uRidgeSea says there is one (uRidgeSide: the side, along z). The clouds are
 * the shared volume (../clouds), already drawn for the whole picture, which vScreen runs over from
 * -1 to 1; with PAINTED_CLOUDS (the AI lab's small windows) they are painted here instead. The
 * alpha: how much of a star's light gets through.
 */
export const skyAlong = /* glsl */ `
#ifndef PAINTED_CLOUDS
${cloudsOverSky}
#endif
${skylineGlsl}
${skyGlsl}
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
uniform float uRidgeSea;
uniform float uRidgeSide;
vec4 skyAlong(vec3 ray) {
	float up = ray.y;
	float around = atan(ray.x, -ray.z);
	float open = 1.0;
	vec3 colour = skyWithDiscs(skyShown(ray), ray);
	#ifndef PAINTED_CLOUDS
	vec4 clouded = cloudsOverSky(colour, vScreen * 0.5 + 0.5);
	colour = clouded.rgb;
	open = clouded.a;
	#else
	// High wispy cirrus layer on clearer days.
	float height = max(up, 0.0) + 0.04;
	vec2 cirrusUv = vec2(ray.x, -ray.z) / (height + 0.08) * 0.62 + vec2(uClock * 0.002, 0.0);
	float cirrus = smoothstep(0.58, 0.84, fbm(cirrusUv * vec2(1.0, 2.8))) * smoothstep(0.04, 0.24, up) * (1.0 - uThick * 0.75);
	vec3 cirrusCol = mix(uSkyAmbient * 1.18, uSunColour * 1.02, 0.4 * (1.0 - uNight));
	colour = mix(colour, cirrusCol, cirrus * 0.34);
	// Main clouds with 3-tap sunward self-shadowing for brighter rims and deeper bellies.
	vec2 deck = vec2(ray.x, -ray.z) / height * 0.35 + vec2(uClock * 0.006, 0.0);
	float shape = fbm(deck * 1.3);
	vec2 sunStep = normalize(uSunDir.xz + vec2(1e-4)) * 0.09;
	float shadowA = fbm(deck * 1.3 + sunStep);
	float shadowB = fbm(deck * 1.3 + sunStep * 2.2);
	float shadowC = fbm(deck * 1.3 + sunStep * 3.8);
	float density = (shadowA * 0.5 + shadowB * 0.32 + shadowC * 0.18) - shape;
	float cover = smoothstep(1.0 - uCloud * 0.95 - 0.08, 1.12 - uCloud * 0.95, shape + 0.15);
	float lit = clamp(0.62 - density * 1.65 + max(dot(ray, uSunDir), 0.0) * 0.18, 0.0, 1.0);
	vec3 bright = mix(uSkyAmbient * 1.32, uSunColour * 1.06, 0.50 * (1.0 - uNight) * (1.0 - uThick * 0.7));
	vec3 belly = mix(uSkyAmbient * 0.76, vec3(dot(uSkyAmbient, vec3(0.33))) * 0.66, uThick);
	vec3 cloudColour = mix(belly, bright, lit);
	// Low evening light colours the clouds from below.
	cloudColour = mix(cloudColour, uFog * 1.05, smoothstep(0.2, 0.9, uFog.r - uFog.b) * 0.5);
	cover = mix(cover, smoothstep(0.2, 0.9, uCloud), 1.0 - smoothstep(0.0, 0.12, up));
	float fade = smoothstep(-0.03, 0.02, up);
	colour = mix(colour, cloudColour, cover * fade * mix(0.75, 0.95, uThick));
	// Towering summer cloud standing on the horizon (positive offset avoids negative-zero fract seams).
	float column = fbm(vec2(around * 3.0 + 50.0, 12.0));
	float towerTop = 0.05 + 0.3 * smoothstep(0.45, 0.8, column) * uTower;
	float billow = fbm(vec2(around * 14.0, up * 14.0) + uClock * 0.002);
	float towerShape = (1.0 - smoothstep(towerTop - 0.05, towerTop, up - billow * 0.06)) * smoothstep(0.0, 0.03, up) * step(0.01, uTower);
	vec3 towerColour = mix(uSkyAmbient * 1.1, uSunColour * 1.1, clamp(billow + ray.x * uSunDir.x, 0.2, 1.0));
	colour = mix(colour, towerColour, towerShape * 0.9);
	#endif
	// The mountains many kilometres off, sunk out of sight on the sea's side.
	float landward = 1.0 - uRidgeSea * smoothstep(-0.25, 0.35, uRidgeSide * normalize(ray.xz + vec2(1e-5)).y);
	float over = up + 0.09 * (1.0 - landward);
	vec2 du = vec2(dFdx(around), dFdy(around));
	du -= 6.2831853 * floor(du / 6.2831853 + 0.5);
	vec2 dv = vec2(dFdx(over), dFdy(over));
	if (over < ${TOP} && uSkylineShown > 0.0) {
		float seen = smoothstep(500.0, 1900.0, uFogDistance);
		vec3 air = skyAt(ray) * (1.0 - dimmed(over));
		// (Never brighter than the sky behind them: what air lies before them lies before it too.)
		vec3 range = mix(air, air * vec3(0.62, 0.72, 0.86), seen);
		for (int band = 0; band < 3; band++) {
			float height;
			float cover;
			vec3 n = skylineAt(band, float[](20500.0, 14500.0, 10200.0)[band], ray, around, over, du, dv, height, cover);
			float light = 0.74 + 0.4 * max(dot(n, uSunDir), 0.0) * uSunStrength;
			vec3 land = mix(air, range * light, float[](0.3, 0.45, 0.6)[band] * (1.0 - uHaze));
			// Snow by the season's line (they are drawn lower than they are), or after a snowfall.
			float snow = max(smoothstep(-150.0, 250.0, 2.2 * height - uSnowLine), uCover) * smoothstep(0.7, 0.95, n.y) * seen;
			land = mix(land, mix(air, vec3(0.9) * light, 0.45 * (1.0 - uNight * 0.7)), snow);
			colour = mix(colour, land, cover * uSkylineShown);
			open *= 1.0 - cover * uSkylineShown;
		}
	}
	if (up < -0.014) return vec4(skyAt(ray), 0.0);
	return vec4(colour, open);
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
	gl_FragColor = skyAlong(ray);
}
`;
