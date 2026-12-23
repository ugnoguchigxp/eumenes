import { skyGlsl, skyMapGlsl } from "../../../parts/sky/dome";
import { noiseGlsl } from "../noise";
import { litGlsl } from "../optics/glsl";

/** The whole picture, as far off as anything can be. */
export const fullVertex = /* glsl */ `
varying vec2 vNdc;
void main() {
	vNdc = position.xy;
	gl_Position = vec4(position.xy, 1.0, 1.0);
}
`;

/** The view through the window wherever no thing stands: open water, or the sky (the surface between them is ./surface.ts). */
export const backgroundShaders = {
	vertex: fullVertex,
	fragment: /* glsl */ `
${noiseGlsl}
${litGlsl}
uniform mat4 uInverse;
uniform float uAir;
uniform float uDepth;
uniform vec3 uHorizon;
uniform float uNight;
uniform vec4 uIsland;
uniform vec4 uSpout;
uniform vec4 uBirds;
varying vec2 vNdc;

${skyMapGlsl}
${skyGlsl}
vec3 airView(vec3 dir) {
	float azimuth = atan(dir.z, dir.x);
	// Out on the open ocean land is rare: on a few surfacings one island or stretch of coast far
	// off, over part of the horizon only (uIsland.w its half width; 0, none), maybe with a
	// lighthouse in the middle of it, and sea birds only near it.
	float along = atan(sin(azimuth - uIsland.x), cos(azimuth - uIsland.x));
	float stretch = uIsland.w > 0.0 ? 1.0 - smoothstep(uIsland.w * 0.45, uIsland.w, abs(along)) : 0.0;
	float profile = stretch * (0.004 + max(0.0, noise2(vec2(along * 3.0 + uIsland.y, 0.5), 91u) - 0.3) * 0.07);
	profile += max(0.0, noise2(vec2(along * 11.0 + uIsland.y, 4.5), 92u) - 0.6) * 0.02 * stretch;
	float elevation = asin(clamp(dir.y, -1.0, 1.0));
	if (dir.y >= 0.0) {
		vec3 c = skyWithDiscs(skyShown(dir), dir);
		if (elevation < profile) {
			vec3 land = mix(vec3(0.2, 0.25, 0.22), uHorizon, 0.55) * (0.4 + 0.6 * (1.0 - uNight));
			c = land;
		}
		float off = abs(along);
		if (uIsland.z > 0.5 && uIsland.w > 0.0) {
			float baseAt = 0.004 + max(0.0, noise2(vec2(uIsland.y, 0.5), 91u) - 0.3) * 0.07
				+ max(0.0, noise2(vec2(uIsland.y, 4.5), 92u) - 0.6) * 0.02;
			if (off < 0.0016 && elevation < baseAt + 0.011)
				c = mix(vec3(0.8, 0.78, 0.74), uHorizon, 0.35) * (0.35 + 0.65 * (1.0 - uNight));
			float lampD = length(vec2(off, elevation - baseAt - 0.012));
			c += vec3(1.0, 0.86, 0.6) * exp(-lampD * lampD / 0.000004) * 0.6 * uNight;
			c += vec3(1.0, 0.86, 0.6) * exp(-lampD / 0.01) * 0.06 * uNight;
		}
		// Sea birds by day, only where land is in sight: small dark V shapes, slowly crossing.
		if (uNight < 0.5 && uIsland.w > 0.0) {
			for (int i = 0; i < 4; i++) {
				float k = float(i);
				// They wheel about over the land, never far out from it.
				float az = uBirds.x + (k - 1.5) * 0.06 + sin(uTime * (0.02 + k * 0.004) + k * 1.7) * 0.1;
				float el = 0.09 + 0.03 * sin(uTime * 0.11 + k * 2.0) + k * 0.012;
				vec2 q = vec2(atan(sin(azimuth - az), cos(azimuth - az)), elevation - el) / 0.012;
				float flap = sin(uTime * (5.0 + k) + k) * 0.35;
				float wing = abs(q.x) * (0.45 + flap) ;
				float dist = abs(q.y - wing);
				c = mix(c, vec3(0.24, 0.25, 0.27), step(abs(q.x), 1.0) * (1.0 - smoothstep(0.08, 0.22, dist)) * (1.0 - uNight) * 0.85);
			}
		}
		// A whale's breath far off: a puff of mist that rises and fades.
		if (uSpout.w > 0.0) {
			float age = (uTime - uSpout.z) / 3.5;
			if (age > 0.0 && age < 1.0) {
				vec2 q = vec2(atan(sin(azimuth - uSpout.x), cos(azimuth - uSpout.x)), elevation - age * 0.012);
				float width = 0.002 + age * 0.006;
				float puff = exp(-dot(q / vec2(width, 0.008 + age * 0.01), q / vec2(width, 0.008 + age * 0.01)));
				c = mix(c, vec3(0.78, 0.8, 0.82), puff * (1.0 - age) * 0.7 * uSpout.w);
			}
		}
		return max(c, vec3(0.0));
	}
	// (The sea itself is ./surface.ts.)
	return skyAt(dir) * 0.96;
}

vec3 waterView(vec3 dir) {
	float far = dir.y > 0.0 ? min(uDepth / dir.y, 300.0) : 300.0;
	vec3 c = waterLight(dir, far, shaftAt(far));
	return seaOut(c + beamAt(dir, min(far, 80.0)) + hazeOfLights(dir, far));
}

void main() {
	vec4 far = uInverse * vec4(vNdc, 1.0, 1.0);
	vec3 dir = normalize(far.xyz / far.w - uEye);
	bool air = uAir > 0.5;
	float line = 1.0;
	if (uBreach > 0.5) {
		line = aboveLine(dir);
		air = line > 0.0;
	}
	vec3 c = air ? airView(dir) : waterView(dir);
	if (uBreach > 0.5) c += vec3(0.5, 0.6, 0.62) * exp(-abs(line) * 90.0) * 0.25;
	gl_FragColor = vec4(c, 1.0);
}
`,
};
