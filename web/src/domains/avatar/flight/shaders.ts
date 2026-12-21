import type { FlightCountry } from "./environment";
import { groundGlsl, noiseGlsl } from "./heights";
import { bendGlsl, surfaceGlsl } from "./surfaces";
import { cloudGlsl, cloudLayers } from "./volume";

/** Metres from a ring's centre to its edge, for the finest ring; each next ring is twice as far. */
export const RING_REACH = 192;
/**
 * Grid steps from a ring's centre to its edge. The sea's grid is half as fine: its short waves
 * are in its light, worked out for each picture element, and its long ones still in its shape.
 */
export const ringHalf: Record<FlightCountry, number> = {
	clouds: 96,
	ocean: 32,
	desert: 96,
	glacier: 96,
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
`;

/** How high the ground's shadows need look: above this nothing stands. */
const ceiling: Record<FlightCountry, number> = {
	clouds: 2200,
	glacier: 2200,
	ocean: 320,
	desert: 420,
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

const shadowGlsl = (land: FlightCountry) => /* glsl */ `
/** The coarse height map round the eye, and where its middle is. */
uniform sampler2D uHeight;
uniform vec2 uMapCentre;
float mapHeight(vec2 p) {
	return textureLod(uHeight, (p - uMapCentre) / ${MAP_SPAN}.0 + 0.5, 0.0).r;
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

/** One texel of the height map: the coarse shape of the ground there. */
export const mapFragment = (land: FlightCountry) => /* glsl */ `${header}
in vec2 vUv;
uniform vec2 uMapCentre;
out vec4 colour;
${noiseGlsl}
${groundGlsl(land)}
void main() {
	colour = vec4(coarse(uMapCentre + (vUv - 0.5) * ${MAP_SPAN}.0), 0.0, 0.0, 1.0);
}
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
	float edge = max(off.x, off.y) / (s * ${ringHalf[land] - 2}.0);
	float a = clamp((edge - 0.78) / 0.17, 0.0, 1.0);
	float sEff = s * (1.0 + a);
	vec4 m;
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
	vShadow = sunShadow(p);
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
	float sun = vShadow${clouded ? " * cloudShadow(vPos)" : ""};
	vec3 c = shade(normalize(vNormal), view, dist, footprint, sun);
	${
		land === "desert"
			? `// Far off over hot sand, the low sky shows in the ground as a shimmering pool.
	float pool = smoothstep(1800.0, 5200.0, dist) * (1.0 - smoothstep(0.008, 0.05, view.y));
	pool *= 0.55 + 0.45 * sin(vPos.x * 0.004 + vPos.z * 0.003 + uTime * 0.7 + noised(vPos.xz, 37).x * 5.0);
	c = mix(c, skyColour(vec3(-view.x, view.y, -view.z)) * 0.95, pool * 0.6);`
			: ""
	}
	float fog = 1.0 - exp(-airDepth(eye, -view, dist));
	fog = max(fog, smoothstep(uFar * 0.6, uFar * 0.97, level));
	c = mix(c, hazeColour(-view), fog);
	colour = vec4(c, dist);
}
`;
};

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
void main() {
	vec3 d = normalize(vRay);
	vec3 c = skyColour(d);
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
 * The clouds over the picture, softened over three of their texels: they were marched at half the
 * size, with jitter. A texel takes part only as far as the scene behind it is about as far off, so
 * a peak's edge does not smear the cloud beyond it.
 */
const cloudsOver = /* glsl */ `
vec4 clouds(vec2 uv) {
	if (!uClouded) return vec4(0.0, 0.0, 0.0, 1.0);
	vec2 o = 1.0 / vec2(textureSize(uClouds, 0));
	float here = log(texture(uScene, uv).a);
	vec4 sum = vec4(0.0);
	float weights = 0.0;
	for (int j = -1; j <= 1; j++) {
		for (int i = -1; i <= 1; i++) {
			vec2 at = uv + vec2(float(i), float(j)) * o;
			float w = (i == 0 ? 2.0 : 1.0) * (j == 0 ? 2.0 : 1.0);
			w *= exp(-abs(log(texture(uScene, at).a) - here) * 6.0);
			sum += texture(uClouds, at) * w;
			weights += w;
		}
	}
	return sum / weights;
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
	vec4 cl = clouds(vUv);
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
			seen += sky * clouds(at).a * 0.2;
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
