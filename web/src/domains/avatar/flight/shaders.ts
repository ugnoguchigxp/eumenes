import { cloudGlsl } from "../clouds/volume";
import { cloudLayers } from "./cloud-layers";
import type { FlightCountry } from "./environment";
import { groundGlsl, noiseGlsl } from "./heights";
import { iceSurfaceGlsl } from "./ice";
import { ISLES_HIGH } from "./isles";
import { bendGlsl, surfaceGlsl } from "./surfaces";

/**
 * The rings of ground round the eye: metres from the finest one's centre to its edge, each next
 * twice as far, all reaching equally far in the end; and grid steps from a ring's centre to its
 * edge. The mountains' own shape holds nothing finer than 8 m and is lit for each picture element
 * from their pictures, so theirs start wide and coarse: only their outline comes from the grid.
 * The sea's short waves are in its light too, its long ones in its shape.
 */
export const RING_FAR = 24576;
export const rings: Record<FlightCountry, { reach: number; half: number }> = {
	clouds: { reach: 768, half: 24 },
	ocean: { reach: 192, half: 32 },
	desert: { reach: 48, half: 32 },
	glacier: { reach: 384, half: 32 },
};
/** The height map round the eye that the shadows are found in: metres across, and texels along a side. */
export const MAP_SPAN = 16384;
export const MAP_SIZE = 1024;
/** What the sky writes as its distance: farther than any ground or cloud. */
export const SKY_DISTANCE = 60000;

export const header = /* glsl */ `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
precision highp sampler3D;
precision highp sampler2DArray;
`;

/** How high the ground's shadows need look: above this nothing stands. */
const ceiling: Record<FlightCountry, number> = {
	clouds: 3000,
	glacier: 3600,
	ocean: ISLES_HIGH,
	desert: 230,
};

/**
 * The light and air every pass shares, in linear light: the clear sky's colours by the time of
 * day (from the train window's sky, ../train/sky.ts), the sun, and the haze, thicker low down,
 * that takes far ground into the sky.
 */
export const air = /* glsl */ `
uniform vec3 uSunDir;
uniform vec3 uSunColour;
uniform float uSunStrength;
uniform vec3 uSkyTop;
uniform vec3 uHorizon;
uniform vec3 uSkyAmbient;
uniform vec3 uGroundAmbient;
uniform float uNight;
/** How the low air is tinted (dust over the desert), how thick the haze is near the horizon, and the glare round the sun. */
uniform vec3 uHazeTint;
uniform float uHaze;
uniform float uGlare;
/** The haze: its thickness (per metre) at the reference height, 1 / how fast it thins upwards, and that height. */
uniform vec3 uFog;
vec3 sunLight() {
	return uSunColour * uSunStrength * 1.15;
}
/** The sky's colour along d; below the horizon, the haze's. */
vec3 skyColour(vec3 d) {
	float up = max(d.y, 0.0);
	vec3 c = mix(uHorizon, uSkyTop, smoothstep(0.0, 0.85, pow(up, 0.5)));
	c = mix(c, uHorizon * uHazeTint, exp(-up * 9.0) * uHaze);
	c = mix(c, uHorizon * uHazeTint * 0.9, (1.0 - smoothstep(-0.25, 0.0, d.y)));
	float s = max(dot(d, uSunDir), 0.0);
	float day = (1.0 - uNight * 0.8) * min(1.0, uSunStrength * 1.4);
	c += sunLight() * (0.035 * pow(s, 5.0) + 0.12 * pow(s, 32.0) * (0.6 + uGlare) + 0.5 * pow(s, 600.0) * uGlare) * day;
	return c;
}
/** The haze's colour along d: the low sky, brighter towards the sun. */
vec3 hazeColour(vec3 d) {
	vec3 c = skyColour(vec3(d.x, max(d.y, 0.0) * 0.35, d.z));
	return c;
}
/** How much haze a ray from \`from\` along \`dir\` meets over t metres. */
float airDepth(vec3 from, vec3 dir, float t) {
	float b = uFog.y;
	float base = uFog.x * exp(-(from.y - uFog.z) * b);
	float k = dir.y * b;
	if (abs(k) < 1e-5) return base * t;
	return base * (1.0 - exp(-k * t)) / k;
}
vec3 ambientOn(vec3 n) {
	return mix(uGroundAmbient, uSkyAmbient, n.y * 0.5 + 0.5) * 1.5;
}
`;

export const shadowGlsl = (land: FlightCountry) => /* glsl */ `
/**
 * The coarse height map round the eye, and where its middle is. It wraps round: a point's texel
 * is fixed to the world (this tile's corner lies uMapShift metres into the map's turn), so as the
 * eye moves only the strip coming into the map's reach is drawn anew.
 */
uniform sampler2D uHeight;
uniform vec2 uMapCentre;
uniform vec2 uMapShift;
float mapHeight(vec2 p) {
	return textureLod(uHeight, (p + uMapShift) / ${MAP_SPAN}.0, 0.0).r;
}
/** How much of the sun reaches p past the ground: marching towards it over the height map. */
float sunShadow(vec2 p) {
	if (uSunDir.y < 0.0) return 1.0;
	float y = mapHeight(p) + 3.0;
	float res = 1.0;
	float t = 12.0;
	for (int i = 0; i < 26; i++) {
		vec3 s = vec3(p.x, y, p.y) + uSunDir * t;
		vec2 off = abs(s.xz - uMapCentre);
		if (s.y > ${ceiling[land].toFixed(1)} || max(off.x, off.y) > ${MAP_SPAN / 2 - 32}.0) break;
		res = min(res, 9.0 * (s.y - mapHeight(s.xz)) / t);
		if (res < 0.0) break;
		t *= 1.3;
	}
	return smoothstep(0.0, 1.0, res);
}
`;

/**
 * One texel of the height map: the coarse shape of the ground there. The map wraps round; the
 * texel stands for the one place of its column and row within the map's reach of the eye.
 * uMapStart: the texel the reach begins at; uMapFrom: that place, in texels from this tile's corner.
 */
export const mapFragment = (land: FlightCountry) => /* glsl */ `${header}
in vec2 vUv;
uniform ivec2 uMapStart;
uniform ivec2 uMapFrom;
out vec4 colour;
${noiseGlsl}
${groundGlsl(land)}
void main() {
	ivec2 i = ivec2(gl_FragCoord.xy);
	ivec2 k = (i - uMapStart + ${MAP_SIZE * 64}) % ${MAP_SIZE};
	vec2 p = (vec2(uMapFrom + k) + 0.5) * ${MAP_SPAN / MAP_SIZE}.0;
	colour = vec4(coarse(p), 0.0, 0.0, 1.0);
}
`;

/** Where one corner of a ring's grid goes, and its normal and marks. */
const corner = (land: FlightCountry) => /* glsl */ `	vec4 m;
${land === "ocean" ? "\tseaNear = seaShown(length(p - uCam.xz));\n" : ""}	vec3 g = ground(p, sEff, m);
	vec2 odd = mod(aGrid, 2.0);
	// A vertex on the coarser ring's grid already has its shape.
	if (a > 0.0 && (odd.x > 0.5 || odd.y > 0.5)) {
		vec4 m1;
		vec4 m2;
		vec3 g1 = ground(p - odd * s, sEff, m1);
		vec3 g2 = ground(p + odd * s, sEff, m2);
		g = mix(g, 0.5 * (g1 + g2), a);
		m = mix(m, 0.5 * (m1 + m2), a);
	}
	vPos = vec3(p.x, g.x, p.y);${land === "ocean" ? "\n\t// The wind's sea shifts the water sideways toward its crests.\n\tvPos.xz += m.zw;" : ""}
	vNormal = vec3(-g.y, 1.0, -g.z);
	// Far from any rock or ice the first mark is far below; kept near, so a triangle reaching from
	// there to the edge does not take the edge's colours across most of its face.
	vMark = vec4(max(m.x, -60.0), m.yzw);
`;
/**
 * The desert's, moved onto a crest close by (./heights.ts). Its surface reads the land again for
 * each picture element, so it needs no normal or marks.
 */
const desertCorner = /* glsl */ `	vec4 m;
	// Either shape is read as finely as its own ring is drawn, so it stands still as a grows.
	vec3 g = ground(p, s, m);
	vPos = cornerAt(p, g, crest, s, s, false);
	if (a > 0.0) {
		vec2 odd = mod(aGrid, 2.0) * s;
		vec3 g1 = ground(p - odd, 2.0 * s, m);
		vec3 wide = cornerAt(p - odd, g1, crest, 2.0 * s, 2.0 * s, false);
		if (odd.x + odd.y > 0.0) {
			vec3 g2 = ground(p + odd, 2.0 * s, m);
			wide = 0.5 * (wide + cornerAt(p + odd, g2, crest, 2.0 * s, 2.0 * s, false));
		}
		vPos = mix(vPos, wide, a);
		// Between the two shapes a corner lies on neither's crest: put on it again, by and by.
		float again = smoothstep(0.0, 0.2, a) * (1.0 - smoothstep(0.7, 1.0, a));
		if (again > 0.0) {
			vec3 g3 = ground(vPos.xz, sEff, m);
			vPos = mix(vPos, cornerAt(vPos.xz, vec3(vPos.y, g3.yz), crest, s, sEff, true), again);
		}
	}
	vNormal = vec3(0.0, 1.0, 0.0);
	vMark = vec4(0.0);
`;

export const groundVertex = (land: FlightCountry) => /* glsl */ `${header}
layout(location = 0) in vec2 aGrid;
uniform mat4 uViewProj;
uniform vec3 uCam;
uniform vec3 uSunDir;
/** This ring's centre (x, z) and the metres between its grid lines. */
uniform vec3 uRing;
/** 1 when drawing the ground upside down, as mirrored in water at the height uWater. */
uniform float uMirror;
uniform float uWater;
out vec3 vPos;
out vec3 vNormal;
out vec4 vMark;
out float vShadow;
${noiseGlsl}
${groundGlsl(land)}
${shadowGlsl(land)}
void main() {
	float s = uRing.z;
	vec2 p = uRing.xy + aGrid * s;
	// Towards the edge each ring takes the shape of the next, coarser one, so the two meet. Counted
	// from the eye, not the ring's snapped centre, so the shapes do not jump when the ring moves on;
	// the eye is at most two steps off the centre, so the shape is the coarser ring's at the edge.
	vec2 off = abs(p - uCam.xz);
	float edge = max(off.x, off.y) / (s * ${rings[land].half - 2}.0);
	float a = clamp((edge - 0.78) / 0.17, 0.0, 1.0);
	float sEff = s * (1.0 + a);
${land === "desert" ? desertCorner : corner(land)}	vShadow = sunShadow(p);
	vec3 seen = vPos;
	if (uMirror > 0.5) seen.y = 2.0 * uWater - seen.y;
	gl_Position = uViewProj * vec4(seen - uCam, 1.0);
}
`;

export const groundFragment = (land: FlightCountry) => {
	const clouded = cloudLayers[land] !== undefined;
	return /* glsl */ `${header}
in vec3 vPos;
in vec3 vNormal;
in vec4 vMark;
in float vShadow;
uniform vec3 uCam;
/** The finer ring's square (x, z from; x, z to), drawn by it and not by this one. */
uniform vec4 uInner;
/** Past this the ground is gone into the sky. */
uniform float uFar;
uniform float uTime;
uniform float uMirror;
uniform float uWater;
out vec4 colour;
${noiseGlsl}
${air}
${clouded ? cloudGlsl : ""}
${bendGlsl}
${surfaceGlsl(land).replace("uniform float uTime;", "")}
void main() {
	// The inner ring's square, on the grid where it was laid: the sea's waves shift the water
	// sideways, the same in both rings.
	vec2 laid = vPos.xz${land === "ocean" ? " - vMark.zw" : ""};
	if (laid.x > uInner.x && laid.x < uInner.z && laid.y > uInner.y && laid.y < uInner.w) discard;
	// Mirrored, only what stands above the water: seen from the eye's mirror image below it.
	vec3 eye = uCam;
	if (uMirror > 0.5) {
		if (vPos.y < uWater + 0.3) discard;
		eye.y = 2.0 * uWater - eye.y;
	}
	vec2 dp = fwidth(vPos.xz);
	vec3 toEye = eye - vPos;
	float level = length(toEye.xz);
	if (level > uFar) discard;
	float dist = length(toEye);
	vec3 view = toEye / dist;
	float footprint = max(dp.x, dp.y);
	float sun = vShadow${clouded ? " * cloudShadow(vPos, footprint)" : ""};
	vec3 c = shade(normalize(vNormal), view, dist, footprint, sun);
	${
		land === "desert"
			? `// Far off over hot sand, the low sky shows in the ground as a faint, shimmering pool.
	float pool = smoothstep(2600.0, 7000.0, dist) * (1.0 - smoothstep(0.008, 0.05, view.y));
	if (pool > 0.0) {
		pool *= 0.55 + 0.45 * sin(vPos.x * 0.004 + vPos.z * 0.003 + uTime * 0.7 + noised(vPos.xz, 37).x * 5.0);
		c = mix(c, skyColour(vec3(-view.x, view.y, -view.z)) * 0.95, pool * 0.25);
	}`
			: ""
	}
	float fog = 1.0 - exp(-airDepth(eye, -view, dist));
	fog = max(fog, smoothstep(uFar * 0.6, uFar * 0.97, level));
	c = mix(c, hazeColour(-view), fog);
	colour = vec4(c, dist);
}
`;
};

/** The glaciers' own mesh (ice-mesh.ts): each corner's place in its patch, height and depth in the ice. */
export const iceVertex = /* glsl */ `${header}
layout(location = 0) in vec4 aIce;
uniform mat4 uViewProj;
uniform vec3 uCam;
uniform vec3 uSunDir;
/** The patch's corner (x, z). */
uniform vec2 uPatch;
uniform float uMirror;
uniform float uWater;
out vec3 vPos;
out float vInto;
out float vShadow;
${shadowGlsl("glacier")}
void main() {
	vPos = vec3(uPatch.x + aIce.x, uWater + aIce.z, uPatch.y + aIce.y);
	vInto = aIce.w;
	vShadow = sunShadow(vPos.xz);
	vec3 seen = vPos;
	if (uMirror > 0.5) seen.y = 2.0 * uWater - seen.y;
	gl_Position = uViewProj * vec4(seen - uCam, 1.0);
}
`;

export const iceFragment = /* glsl */ `${header}
in vec3 vPos;
in float vInto;
in float vShadow;
uniform vec3 uCam;
uniform float uFar;
uniform float uMirror;
uniform float uWater;
out vec4 colour;
${noiseGlsl}
${air}
${cloudGlsl}
${bendGlsl}
${iceSurfaceGlsl}
void main() {
	vec3 eye = uCam;
	if (uMirror > 0.5) {
		if (vPos.y < uWater) discard;
		eye.y = 2.0 * uWater - eye.y;
	}
	vec3 dx = dFdx(vPos);
	vec3 dy = dFdy(vPos);
	vec3 toEye = eye - vPos;
	float level = length(toEye.xz);
	if (level > uFar) discard;
	float dist = length(toEye);
	vec3 view = toEye / dist;
	vec3 facet = normalize(cross(dx, dy));
	facet *= dot(facet, view) < 0.0 ? -1.0 : 1.0;
	float footprint = max(length(dx), length(dy));
	vec3 c = glacierIce(vPos.xz, vInto, facet, view, footprint, vShadow * cloudShadow(vPos, footprint));
	float fog = 1.0 - exp(-airDepth(eye, -view, dist));
	fog = max(fog, smoothstep(uFar * 0.6, uFar * 0.97, level));
	colour = vec4(mix(c, hazeColour(-view), fog), dist);
}
`;

export const skyVertex = /* glsl */ `${header}
uniform mat4 uSkyRay;
out vec3 vRay;
void main() {
	// One triangle over the whole picture, at the far end of the depth.
	vec2 corner = vec2(float((gl_VertexID & 1) * 4 - 1), float((gl_VertexID & 2) * 2 - 1));
	vRay = (uSkyRay * vec4(corner, 1.0, 1.0)).xyz;
	gl_Position = vec4(corner, 1.0, 1.0);
}
`;

export const skyFragment = /* glsl */ `${header}
in vec3 vRay;
out vec4 colour;
${air}
uint hash3(uvec3 p) {
	uint h = p.x * 0x8da6b343u ^ p.y * 0xd8163841u ^ p.z * 0xcb1ab31fu;
	h = (h ^ (h >> 15u)) * 0x2c1b3c6du;
	return h ^ (h >> 13u);
}
${cloudGlsl}
uniform vec3 uCam;
void main() {
	vec3 d = normalize(vRay);
	vec3 c = skyColour(d);
	vec4 wisps = cirrusAt(uCam, d, 0.0);
	c = mix(c, wisps.rgb, wisps.a);
	float s = dot(d, uSunDir);
	// The sun's disc (the moon's by night, paler).
	float disc = smoothstep(0.99988, 0.99994, s);
	c = mix(c, uSunColour * mix(28.0, 1.2, uNight), disc * min(1.0, uSunStrength * 2.0 + 0.3));
	if (uNight > 0.0 && d.y > 0.0) {
		vec3 g = d * 260.0;
		uvec3 cell = uvec3(ivec3(floor(g)) + 1024);
		uint h = hash3(cell);
		float star = step(float(h & 0xffffu), 90.0) * float(h >> 24u) / 255.0;
		vec3 f = fract(g) - 0.5;
		star *= (1.0 - smoothstep(0.0, 0.18, length(f)));
		c += vec3(0.6, 0.63, 0.7) * star * uNight * smoothstep(0.0, 0.15, d.y);
	}
	colour = vec4(c, ${SKY_DISTANCE}.0);
}
`;

/**
 * The clouds over the picture. They were marched at a third of the size, each texel for the middle
 * element of its three by three (cloudMarchFragment), with jitter: here the four by four texels
 * round a picture element are softened together, each one only as far as the scene at its own
 * middle element is about as far off as here. So across a peak's edge the cloud in front of it and
 * the cloud beyond do not mix, and the edge keeps the picture's own sharpness, not the texels'
 * steps. (Each texel is read alone: blending neighbours in the read would mix them again.)
 *
 * Right on the edge the element is part peak and part what is behind, and its distance, averaged
 * over its samples, is neither's: how far it lies between the two says how much of each it is,
 * and the two clouds are mixed by that, or the edge would take one of them whole and look cut out.
 */
const cloudsOver = /* glsl */ `
vec4 clouds(vec2 uv) {
	if (!uClouded) return vec4(0.0, 0.0, 0.0, 1.0);
	ivec2 full = textureSize(uScene, 0);
	ivec2 size = textureSize(uClouds, 0);
	vec2 p = uv * vec2(full) / 3.0 - 0.5;
	ivec2 base = ivec2(floor(p));
	vec2 f = p - floor(p);
	float here = max(texelFetch(uScene, clamp(ivec2(uv * vec2(full)), ivec2(0), full - 1), 0).a, 1.0);
	// The far clouds, which change from texel to texel, are softened a little wider.
	float narrow = mix(1.1, 0.7, smoothstep(3000.0, 9000.0, here));
	vec4 same = vec4(0.0);
	float sames = 1e-5;
	vec4 front = vec4(0.0);
	vec2 fronts = vec2(1e-5, 0.0);
	vec4 back = vec4(0.0);
	vec2 backs = vec2(1e-5, 0.0);
	float all = 0.0;
	for (int j = -1; j <= 2; j++) {
		for (int i = -1; i <= 2; i++) {
			ivec2 k = clamp(base + ivec2(i, j), ivec2(0), size - 1);
			vec2 off = vec2(float(i), float(j)) - f;
			float there = max(texelFetch(uScene, min(k * 3 + 1, full - 1), 0).a, 1.0);
			vec4 c = texelFetch(uClouds, k, 0);
			float w = exp(-dot(off, off) * narrow);
			float near = w * exp(-abs(log(there / here)) * 8.0);
			same += c * near;
			sames += near;
			all += w;
			if (there < here) {
				front += c * w;
				fronts += vec2(w, there * w);
			} else {
				back += c * w;
				backs += vec2(w, there * w);
			}
		}
	}
	vec4 alike = same / sames;
	float share = sames / all;
	if (share > 0.12) return alike;
	vec4 edge = alike;
	if (fronts.x > 1e-3 && backs.x > 1e-3) {
		float a = fronts.y / fronts.x;
		float b = backs.y / backs.x;
		edge = mix(front / fronts.x, back / backs.x, clamp((here - a) / max(b - a, 1.0), 0.0, 1.0));
	} else if (sames < 1e-4) edge = (front + back) / all;
	return mix(edge, alike, smoothstep(0.03, 0.12, share));
}
/** The clouds at a point, plainly read: enough for the glow, and to tell whether the sun shows through. */
vec4 cloudsPlain(vec2 uv) {
	return uClouded ? texture(uClouds, uv) : vec4(0.0, 0.0, 0.0, 1.0);
}
`;

/** What is bright enough to glow: the sun, its glitter and the brightest edges, at half the size. */
export const brightFragment = /* glsl */ `${header}
in vec2 vUv;
uniform sampler2D uScene;
uniform sampler2D uClouds;
uniform bool uClouded;
out vec4 colour;
${cloudsOver}
void main() {
	vec4 cl = cloudsPlain(vUv);
	vec3 c = texture(uScene, vUv).rgb * cl.a + cl.rgb;
	float peak = max(c.r, max(c.g, c.b));
	colour = vec4(c * max(0.0, peak - 1.4) / max(peak, 1e-4), 1.0);
}
`;

/**
 * One step down the glow's pyramid: four taps round the point, each a little farther than a texel
 * (as in claude-3d-worlds, MIT; see THIRD-PARTY-LICENSES.txt).
 */
export const kawaseFragment = /* glsl */ `${header}
in vec2 vUv;
uniform sampler2D uSource;
out vec4 colour;
void main() {
	vec2 a = 1.17 / vec2(textureSize(uSource, 0));
	vec2 b = a * vec2(1.0, -1.0);
	colour = 0.25 * (texture(uSource, vUv + a) + texture(uSource, vUv - a) + texture(uSource, vUv + b) + texture(uSource, vUv - b));
}
`;

/**
 * The picture put together: the clouds over the ground and sky, the heat's shimmer over far sand,
 * glare when the sun is in view, the glow, then the light brought down to the screen's range
 * (ACES) and into its gamma.
 */
export const postFragment = /* glsl */ `${header}
in vec2 vUv;
uniform sampler2D uScene;
uniform sampler2D uClouds;
uniform sampler2D uGlow1;
uniform sampler2D uGlow2;
uniform sampler2D uGlow3;
uniform bool uClouded;
uniform mat4 uSkyRay;
uniform vec3 uSunDir;
uniform vec3 uSunColour;
uniform float uSunStrength;
uniform float uNight;
/** Where the sun is in the picture, and whether it is in front at all. */
uniform vec3 uSunAt;
uniform float uHeat;
uniform float uTime;
uniform float uExposure;
uniform vec3 uGrade;
out vec4 colour;
vec3 aces(vec3 x) {
	return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0);
}
${cloudsOver}
void main() {
	vec2 uv = vUv;
	if (uHeat > 0.0) {
		// Hot air over the far ground bends the light in small, quick waves.
		float far = texture(uScene, uv).a;
		float amount = uHeat * smoothstep(500.0, 3000.0, far) * (1.0 - smoothstep(9000.0, 20000.0, far));
		vec2 w = vec2(
			sin(uv.y * 520.0 + uTime * 9.0 + sin(uv.x * 37.0 + uTime * 1.7) * 2.5),
			sin(uv.y * 310.0 - uTime * 6.3 + uv.x * 23.0)
		);
		uv += w * amount * vec2(0.0005, 0.0011);
	}
	vec4 scene = texture(uScene, uv);
	vec4 cl = clouds(uv);
	vec3 c = scene.rgb * cl.a + cl.rgb;
	// Glare round the sun, where the sun itself can be seen past the ground and the clouds.
	if (uSunAt.z > 0.0) {
		float seen = 0.0;
		for (int i = 0; i < 5; i++) {
			vec2 o = vec2(float(i % 3) - 1.0, float(i / 3) - 0.5) * 0.004;
			vec2 at = uSunAt.xy + o;
			if (at.x < 0.0 || at.x > 1.0 || at.y < 0.0 || at.y > 1.0) continue;
			float sky = step(${SKY_DISTANCE - 100}.0, texture(uScene, at).a);
			seen += sky * cloudsPlain(at).a * 0.2;
		}
		vec3 ray = normalize((uSkyRay * vec4(vUv * 2.0 - 1.0, 1.0, 1.0)).xyz);
		float s = max(dot(ray, uSunDir), 0.0);
		vec3 sun = uSunColour * uSunStrength * (1.0 - uNight * 0.9);
		c += sun * seen * (0.05 * pow(s, 12.0) + 0.25 * pow(s, 90.0) + 1.5 * pow(s, 1400.0));
	}
	c += texture(uGlow1, vUv).rgb * 0.05 + texture(uGlow2, vUv).rgb * 0.07 + texture(uGlow3, vUv).rgb * 0.08;
	// The corners a little darker, as through a lens.
	vec2 v = vUv - 0.5;
	c *= 1.0 - 0.22 * dot(v, v);
	c *= uExposure * uGrade;
	c = aces(c);
	c = pow(c, vec3(1.0 / 2.2));
	// A little noise against banding in the sky.
	c += (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) / 255.0;
	colour = vec4(c, 1.0);
}
`;
