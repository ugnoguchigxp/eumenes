import { common } from "../train/shaders";

/** Shared height/mask map resolution under each grass ring (both fit inside near terrain ring 0). */
export const MAP_CELLS = 96;
export const NEAR_FIELD = 44;
export const NEAR_SPACING = 0.72;
export const NEAR_SHIFT = 12;
export const NEAR_MAP_CELL = 0.65;

export const FAR_FIELD = 104;
export const FAR_SPACING = 1.95;
export const FAR_SHIFT = 34;
export const FAR_MAP_CELL = 1.6;

/**
 * The grass's colour for the season, shared with the ground's (groundFragment): fresh in spring,
 * deep in summer, turning to straw from the tips down in autumn, dead through winter.
 */
export const grassColour = /* glsl */ `
uniform float uGrassDry;
uniform float uGrassYoung;
vec3 grassColour(float up) {
	vec3 summer = vec3(0.34, 0.45, 0.25);
	vec3 young = vec3(0.47, 0.57, 0.32);
	vec3 straw = vec3(0.64, 0.58, 0.42);
	vec3 dead = vec3(0.52, 0.47, 0.39);
	vec3 green = mix(summer, young, uGrassYoung);
	float dry = clamp(uGrassDry * (0.75 + 0.5 * up), 0.0, 1.0);
	return mix(green, mix(straw, dead, smoothstep(0.7, 1.0, uGrassDry)), dry);
}
`;

/**
 * Card-cluster vertex shader shared by:
 * - near ring (3 crossed 2-segment tilted planes, 0..31 m shifted forward)
 * - mid-far ring (`FAR_RING`: 2 crossed wide planes, 15..78 m shifted forward)
 * - roadside continuous weeds (`PLACED`: 0..82 m along paving cracks, kerb & verges)
 */
export const grassVertex = /* glsl */ `
${common}
${grassColour}
uniform vec2 uBase;
uniform vec2 uEye;
uniform vec2 uForward;
uniform float uGrassHeight;
uniform float uGrassDensity;
uniform float uRain;
uniform float uSeason;
#ifdef PLACED
attribute vec4 aPlace;
attribute float aWhere;
#else
uniform float uField;
uniform float uSpacing;
uniform float uRingShift;
uniform float uMapCell;
uniform vec2 uCenterFold;
uniform vec2 uMapOrigin;
uniform sampler2D uMap;
attribute vec2 aOffset;
attribute float aSeed;
#endif
/** (u 0..1, v 0..1, cardAngle rad, outwardTilt) */
attribute vec4 aCard;
varying vec3 vWorld;
varying vec2 vUv;
varying vec3 vGroundN;
varying vec3 vCardN;
varying float vTile;
varying float vWooded;
varying float vSeed;
varying float vFade;
varying float vUp;

float window(float s, float a, float b, float c, float d) {
	return smoothstep(a, b, s) * (1.0 - smoothstep(c, d, s));
}
float patches(vec2 p) {
	vec2 i = floor(p);
	vec2 f = fract(p);
	f = f * f * (3.0 - 2.0 * f);
	return mix(
		mix(hash(vec3(i, 11.0)), hash(vec3(i + vec2(1.0, 0.0), 11.0)), f.x),
		mix(hash(vec3(i + vec2(0.0, 1.0), 11.0)), hash(vec3(i + vec2(1.0, 1.0), 11.0)), f.x),
		f.y
	);
}
float reedHeight(float s) {
	return 0.35 + 0.9 * smoothstep(0.3, 1.9, s) - 0.18 * smoothstep(3.0, 3.5, s) - 0.65 * smoothstep(3.6, 3.98, s);
}
#ifndef PLACED
vec4 mapCell(vec2 c) {
	return texture2D(uMap, (clamp(c, 0.0, ${MAP_CELLS - 1}.0) + 0.5) / ${MAP_CELLS}.0);
}
vec4 mapAt(vec2 p) {
	vec2 c = (p - uMapOrigin) / uMapCell - 0.5;
	vec2 i = floor(c);
	vec2 f = c - i;
	vec4 a = mapCell(i);
	vec4 b = mapCell(i + vec2(1.0, 0.0));
	vec4 d = mapCell(i + vec2(0.0, 1.0));
	vec4 e = mapCell(i + vec2(1.0, 1.0));
	return mix(mix(a, b, f.x), mix(d, e, f.x), f.y);
}
#endif
void cull() {
	gl_Position = vec4(0.0, 0.0, 2.0, 1.0);
	vWorld = vec3(0.0);
	vUv = vec2(0.0);
	vGroundN = vec3(0.0, 1.0, 0.0);
	vCardN = vec3(0.0, 1.0, 0.0);
	vTile = 0.0;
	vWooded = 0.0;
	vSeed = 0.0;
	vFade = 0.0;
	vUp = 0.0;
}
void main() {
	float seed;
	vec2 at;
	float ground;
	float wooded = 0.0;
	vec3 groundN = vec3(0.0, 1.0, 0.0);
	float open = 1.0;
	float fade = 1.0;
	vec2 fwd = normalize(uForward + vec2(1e-5, 0.0));
	vec2 rightVec = vec2(-fwd.y, fwd.x);
#ifdef PLACED
	vec3 stand = (modelMatrix * vec4(aPlace.xyz, 1.0)).xyz;
	at = stand.xz;
	ground = stand.y;
	seed = aPlace.w;
	open = aWhere;
	vec2 rel = at - uEye;
	float ahead = dot(rel, fwd);
	float sideD = abs(dot(rel, rightVec));
	float far = length(rel);
	if (ahead < -4.0 || (ahead > 5.0 && sideD > ahead * 1.25 + 8.0) || far > 84.0) {
		cull();
		return;
	}
	fade = 1.0 - smoothstep(58.0, 82.0, far);
#else
	vec2 center = uEye + fwd * uRingShift;
	at = center + mod(aOffset - uCenterFold + uField * 0.5, uField) - uField * 0.5;
	vec2 jitter = vec2(fract(aSeed * 13.7), fract(aSeed * 7.31)) - 0.5;
	at += jitter * (uSpacing * 0.88);
	seed = aSeed;
	vec2 rel = at - uEye;
	float ahead = dot(rel, fwd);
	float sideD = abs(dot(rel, rightVec));
	float far = length(rel);
	if (ahead < -4.5 || (ahead > 5.0 && sideD > ahead * 1.22 + 7.5)) {
		cull();
		return;
	}
#ifdef FAR_RING
	fade = smoothstep(15.0, 24.0, far) * (1.0 - smoothstep(62.0, 78.0, far));
#else
	fade = 1.0 - smoothstep(21.0, 31.0, far);
#endif
	if (fade < 0.02) {
		cull();
		return;
	}
	vec4 m = mapAt(at);
	if (m.w < 0.35) {
		cull();
		return;
	}
	ground = m.x;
	wooded = m.z;
	fade *= smoothstep(0.35, 0.8, m.w);
	float hx = mapAt(at + vec2(uMapCell, 0.0)).x;
	float hz = mapAt(at + vec2(0.0, uMapCell)).x;
	groundN = normalize(vec3(ground - hx, uMapCell, ground - hz));
#endif
	// Snow smoothly sinks grass into the white cover instead of popping out.
	fade *= 1.0 - smoothstep(0.15, 0.85, uCover);
	if (fade < 0.02) {
		cull();
		return;
	}

	vec2 place = at + uBase;
	float s = uSeason;
	float r = fract(seed * 53.1);
	float tile = mod(floor(seed * 23.0), 3.0);
	float vary = 0.72 + 0.56 * fract(seed * 31.1);
	float width = 0.0;
	float tall = 0.0;

#ifdef PLACED
	if (open < 0.5) {
		// Paving cracks and kerb joints: compact low broadleaf/verge weeds.
		if (r < 0.24 * window(s, 0.05, 0.3, 1.05, 1.35)) tile = 4.0;
		else if (r < 0.68) tile = 6.0;
		else tile = 2.0;
		width = (0.30 + 0.16 * fract(seed * 19.3));
		tall = (0.14 + 0.20 * (0.45 + 0.55 * uGrassHeight / 0.55)) * vary;
	} else {
		// Lush roadside verges & gravel lip: dense grass, broadleaf, seasonal accents.
		if (r < 0.20 * window(s, 0.05, 0.3, 1.05, 1.35)) tile = 4.0;
		else if (r < 0.38 * window(s, 1.15, 1.45, 3.05, 3.35)) tile = 5.0;
		else if (r < 0.62) tile = 6.0;
		else if (r < 0.84) tile = 2.0;
		else tile = 0.0;
		if (uGrassDry > 0.82 && uGrassHeight < 0.14) tile = 7.0;
		width = (0.54 + 0.28 * fract(seed * 19.3));
		tall = (0.24 + 0.34 * max(0.32, uGrassHeight / 0.55)) * vary;
	}
#else
	bool susuki = patches(place / 19.0) > 0.57 && r < 0.72 && wooded < 0.4;
	if (susuki) {
		tile = 3.0;
		width = 0.92 * vary;
		tall = reedHeight(s) * 0.92 * vary;
	} else if (uGrassDry > 0.82 && uGrassHeight < 0.14) {
		tile = 7.0;
		width = 0.72 * vary;
		tall = (0.16 + 0.12 * fract(seed * 11.3)) * vary;
	} else {
		if (r < 0.18 * window(s, 0.05, 0.3, 1.05, 1.35)) tile = 4.0;
		else if (r < 0.28 * window(s, 1.15, 1.45, 3.05, 3.35)) tile = 5.0;
		width = (0.76 + 0.32 * fract(seed * 19.3)) * vary;
		tall = max(0.18, uGrassHeight * 1.18 + 0.12) * vary * (1.0 - 0.32 * wooded);
	}
#ifdef FAR_RING
	width *= 2.25;
	tall *= 1.15;
#endif
#endif
	// Smoothly sink cards into the terrain at LOD edges instead of popping.
	tall *= mix(0.16, 1.0, fade);
	width *= mix(0.75, 1.0, fade);

	float u = aCard.x;
	float v = aCard.y;
	float yaw = aCard.z + seed * 6.2831853;
	float tilt = aCard.w;
	vec2 dirX = vec2(cos(yaw), sin(yaw));
	vec2 dirZ = vec2(-dirX.y, dirX.x);

	// Travelling wind gust waves bending upper segments smoothly.
	float gust = sin(uClock * 1.3 - dot(place, vec2(0.19, 0.12))) * 0.5 + 0.5;
	float wind = (sin(uClock * 1.7 + place.x * 0.32 + place.y * 0.2) * 0.45 + gust * 0.55) * (0.6 + 0.4 * gust);
	vec2 sway = vec2(0.72, 0.32) * wind * (0.28 + 0.4 * uRain) * tall * v * v;

	vec2 offsetXZ = dirX * ((u - 0.5) * width) + dirZ * (tilt * tall * v) + sway;
	// Sink root slightly below terrain height so cards stay grounded on slopes.
	float rise = v * tall - 0.04;
	vec3 world = vec3(at.x + offsetXZ.x, ground + rise, at.y + offsetXZ.y);

	vWorld = world;
	vUv = vec2(u, v);
	vGroundN = groundN;
	vCardN = normalize(vec3(dirZ.x, 0.45, dirZ.y));
	vTile = tile;
	vWooded = wooded;
	vSeed = seed;
	vFade = fade;
	vUp = v;
	gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
}
`;

export const grassFragment = /* glsl */ `
${common}
${grassColour}
uniform sampler2D uGrassAtlas;
uniform sampler2D uShadowMap;
uniform mat4 uShadowMatrix;
uniform float uShadowStrength;
uniform float uSeason;
varying vec3 vWorld;
varying vec2 vUv;
varying vec3 vGroundN;
varying vec3 vCardN;
varying float vTile;
varying float vWooded;
varying float vSeed;
varying float vFade;
varying float vUp;

float grassWindow(float s, float a, float b, float c, float d) {
	return smoothstep(a, b, s) * (1.0 - smoothstep(c, d, s));
}
float grassIgn(vec2 p) {
	return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715))));
}
float shadowAt(vec3 worldPos, vec3 n) {
	if (uShadowStrength <= 0.01) return 0.0;
	float ndl = max(dot(n, uSunDir), 0.0);
	vec4 sp = uShadowMatrix * vec4(worldPos + n * (0.04 + 0.05 * (1.0 - ndl)), 1.0);
	vec3 sc = sp.xyz / max(sp.w, 1e-4) * 0.5 + 0.5;
	if (sc.z >= 1.0 || sc.z <= 0.0) return 0.0;
	float edge = min(min(sc.x, 1.0 - sc.x), min(sc.y, 1.0 - sc.y));
	float fade = smoothstep(0.0, 0.06, edge);
	if (fade <= 0.0) return 0.0;
	float bias = max(0.0007, 0.002 * (1.0 - ndl));
	float ang = grassIgn(gl_FragCoord.xy) * 6.2831853;
	float ca = cos(ang);
	float sa = sin(ang);
	mat2 rot = mat2(ca, -sa, sa, ca);
	float dist = length(cameraPosition - worldPos);
	float r = mix(1.0, 1.4, smoothstep(10.0, 48.0, dist)) / 512.0;
	float occ = 0.0;
	occ += step(texture2D(uShadowMap, sc.xy + rot * vec2(-0.55, -0.35) * r).r + bias, sc.z);
	occ += step(texture2D(uShadowMap, sc.xy + rot * vec2( 0.55,  0.35) * r).r + bias, sc.z);
	return occ * 0.5 * fade;
}

void main() {
	float tile = floor(vTile + 0.5);
	float tileCol = mod(tile, 4.0);
	float tileRow = floor(tile / 4.0);
	vec2 uvInTile = clamp(vUv, vec2(0.004), vec2(0.996));
	vec2 atlasUv = vec2((tileCol + uvInTile.x) * 0.25, 1.0 - (tileRow + 1.0 - uvInTile.y) * 0.5);
	vec4 tex = texture2D(uGrassAtlas, atlasUv);

	vec3 toEye = cameraPosition - vWorld;
	float distance = length(toEye);
	vec3 view = toEye / max(distance, 1e-3);

	// Distance-aware alpha boost keeps mid-far grass silhouettes lush through mipmaps.
	float alpha = clamp(tex.a * (1.0 + smoothstep(10.0, 60.0, distance) * 0.65) * vFade, 0.0, 1.0);
	if (alpha < 0.08) discard;

	vec3 base = grassColour(vUp);
	vec3 dryTint = mix(vec3(0.64, 0.57, 0.42), vec3(0.5, 0.46, 0.38), smoothstep(0.65, 1.0, uGrassDry));
	vec3 youngTint = vec3(0.46, 0.56, 0.31);
	base = mix(base, youngTint, smoothstep(0.42, 0.16, tex.g) * 0.42 * (1.0 - uGrassDry * 0.7));
	base = mix(base, dryTint, smoothstep(0.56, 0.88, tex.g) * 0.85);
	base *= (0.58 + 0.56 * tex.r) * (0.86 + 0.28 * fract(vSeed * 17.9)) * (1.0 - 0.32 * vWooded);

	// Seasonal plumes and flowers packed into atlas B channel (hidden out of season).
	if (tex.b > 0.35) {
		float s = uSeason;
		if (tile > 2.5 && tile < 3.5) {
			float plume = grassWindow(s, 1.85, 2.1, 3.55, 3.8);
			if (plume < 0.05) discard;
			alpha *= plume;
			vec3 plumeCol = mix(vec3(0.64, 0.55, 0.52), vec3(0.76, 0.73, 0.68), smoothstep(2.15, 2.55, s));
			plumeCol = mix(plumeCol, vec3(0.6, 0.55, 0.48), smoothstep(2.95, 3.35, s));
			base = mix(base, plumeCol * (0.76 + 0.24 * tex.r), 0.92);
		} else if (tile > 3.5 && tile < 4.5) {
			float bloom = grassWindow(s, 0.05, 0.3, 1.05, 1.35);
			if (bloom < 0.05) discard;
			alpha *= bloom;
			float clock = smoothstep(0.7, 0.84, s + (fract(vSeed * 2.3) - 0.5) * 0.25);
			vec3 flowerCol = mix(vec3(0.78, 0.67, 0.3), vec3(0.8, 0.8, 0.76), clock);
			base = mix(base, flowerCol * (0.8 + 0.2 * tex.r), 0.95);
		} else if (tile > 4.5 && tile < 5.5) {
			float spike = grassWindow(s, 1.15, 1.45, 3.05, 3.35);
			if (spike < 0.05) discard;
			alpha *= spike;
			vec3 foxCol = mix(vec3(0.5, 0.56, 0.34), vec3(0.64, 0.56, 0.38), smoothstep(1.9, 2.65, s));
			base = mix(base, foxCol * (0.78 + 0.22 * tex.r), 0.9);
		} else if (tile > 5.5 && tile < 6.5) {
			float daisy = grassWindow(s, 0.45, 0.85, 2.5, 3.0);
			if (daisy < 0.05) discard;
			alpha *= daisy;
			vec3 daisyCol = mix(vec3(0.78, 0.76, 0.72), vec3(0.74, 0.66, 0.38), step(0.65, fract(vSeed * 7.7)));
			base = mix(base, daisyCol * (0.82 + 0.18 * tex.r), 0.85);
		}
	}

	// Blend card normal toward terrain normal, anchoring roots firmly to ground shading.
	vec3 cardN = normalize(vCardN);
	if (dot(cardN, view) < 0.0) cardN = -cardN;
	vec3 groundN = normalize(vGroundN);
	vec3 n = normalize(mix(groundN, cardN, 0.38 * smoothstep(0.0, 0.4, vUp)));

	float contactAo = mix(0.45, 1.0, smoothstep(0.0, 0.65, vUp));
	float occ = shadowAt(vWorld, groundN);
	float sOcc = occ * uShadowStrength;
	float sunVis = 1.0 - sOcc * 0.92;
	vec3 sunDir = normalize(uSunDir);
	float sun = uSunStrength * (0.58 + 0.42 * max(sunDir.y, 0.0)) * sunVis;
	float groundFace = max(dot(groundN, sunDir), 0.0);
	float groundEff = groundFace + 0.16 * smoothstep(0.0, 0.25, groundFace) * (1.0 - groundFace);
	float lit = mix(groundEff, clamp(dot(n, sunDir) * 0.55 + 0.45, 0.0, 1.0), 0.42 * smoothstep(0.0, 0.35, vUp));
	float through = pow(max(dot(-view, sunDir), 0.0), 3.5) * 0.58 * smoothstep(0.15, 0.85, vUp) * (1.0 - 0.65 * uGrassDry);
	vec3 h = normalize(sunDir + view);
	float sheen = pow(max(dot(n, h), 0.0), 26.0) * (0.04 + 0.22 * uWet) * smoothstep(0.2, 0.8, vUp);

	vec3 ambient = mix(uGroundAmbient, uSkyAmbient, 0.5 + 0.5 * n.y) * contactAo * mix(vec3(1.0), vec3(0.70, 0.75, 0.84), sOcc);
	vec3 light = ambient + uSunColour * sun * (lit * contactAo + through * vec3(1.04, 1.1, 0.76));
	vec3 colour = base * light + uSunColour * sun * sheen;
	colour *= 1.0 - 0.24 * uWet;

	// Aerial perspective with subtle sun-direction forward scattering matching walk/shaders.ts.
	vec3 fogCol = fogged(colour, distance);
	float haze = 1.0 - exp(-pow(distance / uFogDistance, 1.15));
	float glow = pow(max(dot(-view, sunDir), 0.0), 6.0) * uSunStrength * (1.0 - uCloud * 0.75) * 0.14;
	gl_FragColor = vec4(fogCol + uSunColour * glow * clamp(haze, 0.0, 1.0), alpha);
}
`;
