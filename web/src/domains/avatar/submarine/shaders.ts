import { groundGlsl } from "./ground";
import { noiseGlsl } from "./noise";
import { wearGlsl } from "./wear";

/** The window's glass stands this far in front of the eye: the water line runs across it. */
export const GLASS = 0.5;

/**
 * What every lit thing under the water shares: the light that comes down from the surface and
 * fades with depth, the boat's lamps, the sight's own lights, the water line on the glass while
 * the boat breaks the surface, and the fog of the water.
 */
const water = /* glsl */ `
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
uniform float uCaustics;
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

/** A moving net of light, as the surface's waves focus the sun on the floor. */
float caustic(vec2 p, float t) {
	vec2 q = p * 0.55;
	float a = abs(sin(q.x + sin(q.y * 1.3 + t * 0.7) * 1.2 + t * 0.4));
	float b = abs(sin(q.y * 1.1 + sin(q.x * 0.9 - t * 0.6) * 1.3 - t * 0.3));
	float c = abs(sin((q.x + q.y) * 0.8 + t * 0.5));
	float n = (1.0 - a) * (1.0 - b) + (1.0 - c) * 0.35;
	return pow(clamp(n, 0.0, 1.0), 3.0) * 1.8;
}

vec3 lightWater(vec3 albedo, vec3 n, vec3 world, vec3 emit) {
	vec3 offset = world - uEye;
	float d = length(offset);
	// Sunlight falls from above, less of it the deeper the point lies than the eye.
	vec3 sun = uSun * clamp(exp(uAbsorb * (world.y - uEye.y)), vec3(0.0), vec3(2.5));
	float facing = max(n.y, 0.0) * 0.75 + 0.25;
	float glints = uCaustics > 0.0 ? caustic(world.xz, uTime) * uCaustics * smoothstep(0.2, 0.9, n.y) : 0.0;
	vec3 light = uAmbient + sun * facing * (1.0 + glints);
	// The lamps: a cone ahead of the boat, weaker with distance.
	if (uLamps > 0.0) {
		vec3 dir = -offset / max(d, 1e-3);
		float cone = smoothstep(0.5, 0.9, dot(-dir, uForward));
		float fall = 1.0 / (1.0 + 0.0016 * d * d);
		light += uLampColour * uLamps * cone * fall * (max(dot(n, dir), 0.0) * 0.8 + 0.2) * 1.6;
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
	float fog = 1.0 - exp(-d * 2.3 / uVisibility);
	colour = mix(colour, uWater, fog);
	// Lit things are seen from farther than lit-upon ones.
	colour += emit * exp(-d * 0.8 / uVisibility);
	return min(colour, vec3(0.86));
}
`;

const fullVertex = /* glsl */ `
varying vec2 vNdc;
void main() {
	vNdc = position.xy;
	gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

/** The view through the window wherever no thing stands: open water, its surface, the sky and sea. */
export const backgroundShaders = {
	vertex: fullVertex,
	fragment: /* glsl */ `
${noiseGlsl}
${water}
uniform mat4 uInverse;
uniform float uAir;
uniform vec3 uUp;
uniform vec3 uBelow;
uniform float uSurface;
uniform float uShafts;
uniform float uDepth;
uniform vec3 uSkyTop;
uniform vec3 uHorizon;
uniform vec3 uSunDir;
uniform vec3 uSunColour;
uniform float uSunStrength;
uniform float uNight;
uniform float uSeaHeight;
uniform vec4 uIsland;
uniform vec4 uSpout;
uniform vec4 uBirds;
varying vec2 vNdc;

vec3 skyAt(vec3 dir) {
	float up = max(dir.y, 0.0);
	vec3 c = mix(uHorizon, uSkyTop, pow(up, 0.55));
	float s = max(dot(dir, uSunDir), 0.0);
	float day = 1.0 - uNight;
	c += uSunColour * (pow(s, 900.0) * 0.75 * day + pow(s, 12.0) * 0.1 * uSunStrength);
	// The moon at night, small and pale.
	c += vec3(0.62, 0.64, 0.7) * smoothstep(0.99985, 0.99992, s) * uNight * 0.8;
	if (uNight > 0.05 && dir.y > 0.0) {
		vec2 p = dir.xz / (dir.y + 1.0) * 260.0;
		vec2 cell = floor(p);
		float h = hash2(ivec2(cell), 77u);
		vec2 f = p - cell - vec2(hash2(ivec2(cell), 78u), hash2(ivec2(cell), 79u));
		c += vec3(0.7, 0.72, 0.8) * step(0.985, h) * (1.0 - smoothstep(0.0, 0.35, length(f))) * uNight * 0.5;
	}
	return c;
}

/**
 * The sea's height and slope at p: long swells under ever shorter chop, each wave moving at its
 * own deep-water speed. The footprint is how wide one pixel is there: waves much shorter than it
 * are left out, so far water is calm and does not shimmer.
 */
vec3 waves(vec2 p, float footprint) {
	float h = 0.0;
	vec2 slope = vec2(0.0);
	// Each wave turns 2.4 rad from the last; the turn, frequency and height step by constant
	// factors, so no trigonometry or powers are needed to set up the next one.
	vec2 dir = vec2(cos(1.3), sin(1.3));
	mat2 turn = mat2(cos(2.4), sin(2.4), -sin(2.4), cos(2.4));
	float freq = 0.3;
	// The short waves are steep for their size: the surface is rough, not glassy.
	float amp = 0.24;
	for (int i = 0; i < 11; i++) {
		if (i > 0) {
			dir = turn * dir;
			freq *= 1.55;
			amp /= 1.47;
		}
		float wavelength = 6.2832 / freq;
		float seen = clamp(wavelength / (footprint * 6.0) - 1.0, 0.0, 1.0);
		if (seen <= 0.0) break;
		float speed = sqrt(9.8 / freq) * freq;
		// Sharper crests than troughs, as wind-driven waves have.
		float phase = dot(dir, p) * freq + uTime * speed * 0.35;
		float s = sin(phase);
		h += amp * (s - 0.25 * s * s) * seen;
		slope += dir * amp * freq * cos(phase) * (1.0 - 0.5 * s) * seen;
	}
	return vec3(h, slope);
}

vec3 airView(vec3 dir) {
	float azimuth = atan(dir.z, dir.x);
	// Islands on the horizon, and maybe a lighthouse on one of them.
	float profile = max(0.0, noise2(vec2(azimuth * 3.0 + uIsland.y, 0.5), 91u) - 0.5) * 0.08;
	profile += max(0.0, noise2(vec2(azimuth * 11.0 + uIsland.y, 4.5), 92u) - 0.6) * 0.02 * step(0.001, profile);
	float elevation = asin(clamp(dir.y, -1.0, 1.0));
	if (dir.y >= 0.0) {
		vec3 c = skyAt(dir);
		if (elevation < profile) {
			vec3 land = mix(vec3(0.2, 0.25, 0.22), uHorizon, 0.55) * (0.4 + 0.6 * (1.0 - uNight));
			c = land;
		}
		float off = abs(atan(sin(azimuth - uIsland.x), cos(azimuth - uIsland.x)));
		if (uIsland.z > 0.5) {
			float baseAt = max(0.0, noise2(vec2(uIsland.x * 3.0 + uIsland.y, 0.5), 91u) - 0.5) * 0.08;
			if (off < 0.0016 && elevation < baseAt + 0.011)
				c = mix(vec3(0.8, 0.78, 0.74), uHorizon, 0.35) * (0.35 + 0.65 * (1.0 - uNight));
			float lampD = length(vec2(off, elevation - baseAt - 0.012));
			c += vec3(1.0, 0.86, 0.6) * exp(-lampD * lampD / 0.000004) * 0.6 * uNight;
			c += vec3(1.0, 0.86, 0.6) * exp(-lampD / 0.01) * 0.06 * uNight;
		}
		// Sea birds by day: small dark V shapes, slowly crossing.
		if (uNight < 0.5) {
			for (int i = 0; i < 4; i++) {
				float k = float(i);
				float az = uBirds.x + k * 0.21 + uTime * (0.006 + k * 0.002);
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
		return min(c, vec3(0.9));
	}
	// The sea: waves that take the sky's colour, glitter where the sun is, and haze far off.
	float t = uSeaHeight / max(-dir.y, 1e-4);
	vec2 p = uEye.xz + dir.xz * t;
	// One pixel is about 1/600 of the view across; seen slantwise it stretches along the view.
	float footprint = t * 0.0017 / max(-dir.y, 0.04);
	vec3 w = waves(p, footprint);
	vec3 n = normalize(vec3(-w.y, 1.0, -w.z));
	vec3 r = reflect(dir, n);
	r.y = abs(r.y);
	float fres = 0.02 + 0.98 * pow(1.0 - max(dot(-dir, n), 0.0), 5.0);
	float day = 0.2 + 0.8 * uSunStrength;
	// The water's own deep blue, and blue-green where the light comes through a crest.
	vec3 body = vec3(0.07, 0.17, 0.27) * day;
	float crest = smoothstep(0.0, 0.3, w.x) * (1.0 - fres);
	body += vec3(0.06, 0.18, 0.16) * crest * day * smoothstep(0.0, 0.2, -dir.y + 0.1);
	vec3 c = mix(body, skyAt(r) * 0.92, fres * 0.85);
	// The sun's path: a bright core, and glitter off the small waves round it.
	float sun = max(dot(r, uSunDir), 0.0);
	float glitter = step(0.72, noise2(p * 2.3 + vec2(uTime * 0.9, -uTime * 0.6), 77u));
	c += uSunColour * (pow(sun, 400.0) * 0.55 + pow(sun, 40.0) * glitter * 0.22) * (1.0 - uNight);
	// White caps here and there on the highest crests, near enough to see.
	float caps = smoothstep(0.86, 0.95, noise2(p * 1.6 + vec2(uTime * 0.3, 0.0), 78u)) * smoothstep(0.05, 0.25, w.x);
	c = mix(c, vec3(0.74, 0.77, 0.78) * day, caps * 0.45 * exp(-t * 0.02));
	// Haze toward the horizon.
	c = mix(c, uHorizon * 0.9, (1.0 - smoothstep(0.0, 0.06, -dir.y)) * 0.75);
	return min(c, vec3(0.86));
}

vec3 waterView(vec3 dir) {
	vec3 c = mix(uBelow, uWater, smoothstep(-0.7, 0.0, dir.y));
	c = mix(c, uUp, smoothstep(0.0, 0.95, dir.y));
	float azimuth = atan(dir.z, dir.x);
	if (dir.y > 0.0 && uSurface > 0.001) {
		float t = uDepth / dir.y;
		vec2 p = uEye.xz + dir.xz * t;
		float seen = exp(-t * 2.3 / uVisibility);
		float ripple = caustic(p * 0.5, uTime * 0.8);
		vec3 sky = mix(uHorizon, uSkyTop, 0.6) * 1.4 * uSunStrength;
		// Snell's window: the sky through the surface overhead, mirror-dark outside it.
		float inside = smoothstep(0.64, 0.7, dir.y);
		vec3 surface = mix(uWater * (0.9 + ripple * 0.25), sky * (0.65 + ripple * 0.35), inside);
		surface += uUp * smoothstep(0.66, 0.68, dir.y) * (1.0 - smoothstep(0.68, 0.71, dir.y)) * 0.5;
		c = mix(c, surface, seen * uSurface * 1.2);
	}
	// Shafts of sunlight slanting down from the surface: they spread out from the sun overhead.
	if (uShafts > 0.0) {
		vec3 s = normalize(vec3(uSunDir.x * 0.7, 1.0, uSunDir.z * 0.7));
		vec3 a = normalize(cross(s, vec3(0.0, 0.0, 1.0)));
		vec3 b = cross(s, a);
		float around = atan(dot(dir, a), dot(dir, b));
		float band = noise2(vec2(around * 7.0 + uTime * 0.03, uTime * 0.02), 31u);
		float thin = noise2(vec2(around * 23.0 - uTime * 0.05, 3.0), 32u);
		float toward = dot(dir, s);
		float shaft = pow(smoothstep(0.5, 0.95, band * 0.7 + thin * 0.3), 2.0) * smoothstep(-0.6, 0.5, toward) * (1.0 - smoothstep(0.9, 1.0, toward));
		c += uUp * shaft * uShafts * 0.4;
	}
	// The lamps' beam in the water, and the glow of the sight's lights seen from far.
	if (uLamps > 0.0) {
		float a = max(dot(dir, uForward), 0.0);
		c += uLampColour * uLamps * (pow(a, 14.0) * 0.05 + pow(a, 3.0) * 0.012);
	}
	for (int i = 0; i < 4; i++) {
		vec4 l = uLights[i];
		if (l.w <= 0.0) continue;
		vec3 to = l.xyz - uEye;
		float d = length(to);
		float a = max(dot(dir, to / max(d, 1e-3)), 0.0);
		float reach = exp(-d * 0.9 / uVisibility) * (l.w / 60.0);
		c += uLightColours[i] * (pow(a, 160.0) * 0.5 + pow(a, 14.0) * 0.16) * reach;
	}
	return min(c, vec3(0.8));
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
	uniforms: [
		"uInverse",
		"uAir",
		"uUp",
		"uBelow",
		"uSurface",
		"uShafts",
		"uDepth",
		"uSkyTop",
		"uHorizon",
		"uSunDir",
		"uSunColour",
		"uSunStrength",
		"uNight",
		"uSeaHeight",
		"uIsland",
		"uSpout",
		"uBirds",
	],
};

/** The floor: a grid that follows the boat, raised by the same formula the voyage uses. */
export const groundShaders = {
	vertex: /* glsl */ `
${noiseGlsl}
${groundGlsl}
uniform vec2 uGridAt;
varying vec3 vWorld;
varying vec3 vNormal;
varying float vRise;
void main() {
	vec2 p = position.xz + uGridAt;
	float h = groundHeight(p);
	float hx = groundHeight(p + vec2(0.75, 0.0));
	float hz = groundHeight(p + vec2(0.0, 0.75));
	vNormal = normalize(vec3(h - hx, 0.75, h - hz));
	vRise = h;
	vWorld = vec3(p.x, uGround0.z + h, p.y);
	gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
}
`,
	fragment: /* glsl */ `
${noiseGlsl}
${water}
uniform vec4 uGround0;
uniform vec4 uGround1;
uniform vec4 uGround2;
uniform uint uSeed;
varying vec3 vWorld;
varying vec3 vNormal;
varying float vRise;
void main() {
	if (uBreach > 0.5 && aboveLine(vWorld - uEye) > 0.0) discard;
	vec3 n = normalize(vNormal);
	float deep = uGround1.y;
	vec2 p = vWorld.xz;
	float grain = fbm2(p * 0.8, uSeed);
	float ripple = 0.5 + 0.5 * sin(p.x * 1.7 + sin(p.y * 0.6) * 2.0 + grain * 2.0);
	vec3 sand = mix(vec3(0.76, 0.72, 0.62), vec3(0.4, 0.38, 0.35), deep) * (0.9 + 0.12 * grain + 0.05 * ripple * (1.0 - deep));
	// Rock: noise taken across the face it stands in, with layers of strata and ledges.
	vec2 face = abs(n.x) > abs(n.z) ? vWorld.zy : vWorld.xy;
	float strata = 0.5 + 0.5 * sin(vWorld.y * 0.9 + fbm2(face * 0.15, uSeed + 6u) * 6.0);
	float rough = fbm2(face * 0.35, uSeed + 5u);
	vec3 rock = vec3(0.36, 0.34, 0.31) * (0.6 + 0.45 * rough + 0.2 * strata);
	vec3 albedo = mix(rock, sand, smoothstep(0.62, 0.86, n.y));
	vec3 emit = vec3(0.0);
	int mode = int(uGround0.w + 0.5);
	float r = length(p - uGround0.xy);
	if (mode == 1) {
		// Dark basalt on the cone; molten rock in the crater and in cracks near the top.
		albedo = mix(albedo, vec3(0.22, 0.2, 0.19) * (0.8 + 0.4 * rough), (1.0 - smoothstep(50.0, 80.0, r)));
		float flow = fbm2(p * 0.18 + vec2(uTime * 0.02, -uTime * 0.015), uSeed + 9u);
		float crater = (1.0 - smoothstep(9.0, 13.0, r));
		float crack = smoothstep(0.84, 0.95, ridge2(p * 0.12, uSeed + 3u)) * (1.0 - smoothstep(16.0, 40.0, r));
		// Rivers of lava down the flanks from the rim, dimming as they cool.
		vec2 d = p - uGround0.xy;
		float angle = atan(d.y, d.x) / 6.2832 + fbm2(p * 0.05, uSeed + 4u) * 0.35;
		float channel = abs(fract(angle * 7.0) - 0.5);
		float river = (1.0 - smoothstep(0.0, 0.06, channel)) * (1.0 - smoothstep(14.0, 52.0, r)) * step(0.45, noise2(vec2(floor(angle * 7.0), 1.0), uSeed + 7u));
		float glow = crater * (0.45 + 0.5 * flow) + crack * 0.5 + river * (0.5 + 0.4 * flow);
		emit = vec3(0.78, 0.5, 0.37) * glow * (0.9 + 0.1 * sin(uTime * 0.4));
	} else if (mode == 3) {
		vec2 d = p - uGround0.xy;
		float along = dot(d, uGround2.xy);
		float across = -d.x * uGround2.y + d.y * uGround2.x;
		float e = length(vec2(along - clamp(along, -60.0, 0.0), across));
		albedo = mix(albedo, vec3(0.24, 0.23, 0.24), (1.0 - smoothstep(2.0, 8.0, e)));
	}
	gl_FragColor = vec4(lightWater(albedo, n, vWorld, emit), 1.0);
}
`,
};

/** Every part of every sight, one instanced draw a shape: lit, fogged, and some of them glowing. */
export const partShaders = {
	vertex: /* glsl */ `
attribute vec4 aGlow;
attribute vec3 aEmit;
attribute vec2 aSway;
uniform float uTime;
varying vec3 vWorld;
varying vec3 vNormal;
varying vec3 vColour;
varying vec3 vEmit;
varying vec4 vGlow;
varying vec3 vLocal;
varying float vSmall;
varying float vThin;
void main() {
	mat4 m = modelMatrix * instanceMatrix;
	vec4 w = m * vec4(position, 1.0);
	float amp = max(0.0, aSway.x + aSway.y * position.y);
	if (amp > 0.0) {
		vec2 origin = (m * vec4(0.0, 0.0, 0.0, 1.0)).xz;
		w.xz += amp * 0.3 * vec2(sin(uTime * 0.6 + origin.x * 0.21), cos(uTime * 0.47 + origin.y * 0.17));
	}
	vec3 scale = vec3(length(m[0].xyz), length(m[1].xyz), length(m[2].xyz));
	vNormal = normalize(mat3(m) * (normal / (scale * scale)));
	vLocal = position * scale;
	vSmall = step(max(scale.x, max(scale.y, scale.z)), 1.6);
	// A rod, a mast or a single plank: no seams of plates or planks drawn on it.
	vThin = step(min(scale.x, scale.z), 1.2);
	vWorld = w.xyz;
	vColour = instanceColor;
	vEmit = aEmit;
	vGlow = aGlow;
	gl_Position = projectionMatrix * viewMatrix * w;
}
`,
	fragment: /* glsl */ `
${noiseGlsl}
${water}
uniform float uGlass;
varying vec3 vWorld;
varying vec3 vNormal;
varying vec3 vColour;
varying vec3 vEmit;
varying vec4 vGlow;
varying vec3 vLocal;
varying float vSmall;
varying float vThin;
${wearGlsl}
void main() {
	if (uBreach > 0.5 && aboveLine(vWorld - uEye) > 0.0) discard;
	vec3 n = normalize(vNormal);
	if (!gl_FrontFacing) n = -n;
	float glow = vGlow.x;
	float pattern = vGlow.y;
	float phase = vGlow.z;
	// A slow pulse, never a flash: seven seconds a beat.
	float pulse = phase < 0.0 ? 1.0 : 0.55 + 0.45 * sin(uTime * 0.9 + phase);
	float mask = 1.0;
	if (pattern > 0.5 && pattern < 1.5) {
		// Lit windows on the walls: a grid of panes, some dark.
		vec2 g = vec2(vLocal.x + vLocal.z, vLocal.y) / vec2(1.5, 1.3);
		vec2 cell = floor(g);
		vec2 f = g - cell;
		float lit = step(0.42, hash2(ivec2(cell) + ivec2(int(vWorld.x), int(vWorld.z)), 5u));
		mask = lit * step(0.18, f.x) * step(f.x, 0.82) * step(0.22, f.y) * step(f.y, 0.78) * (1.0 - abs(n.y));
		pulse = 1.0;
	} else if (pattern > 1.5 && pattern < 2.5) {
		float c = abs(sin(vLocal.x * 2.3 + sin(vLocal.y * 1.7) * 1.5) * sin(vLocal.y * 2.1 + sin(vLocal.z * 1.9) * 1.4));
		mask = smoothstep(0.82, 0.96, c);
	} else if (pattern > 2.5 && pattern < 3.5) {
		// The seams between its hull's panels: rings round its middle and spokes out from it.
		float rings = smoothstep(0.965, 0.995, abs(sin(length(vLocal.xz) * 0.55)));
		float spokes = smoothstep(0.985, 1.0, abs(sin(atan(vLocal.z, vLocal.x) * 12.0)));
		mask = max(vSmall, max(rings * 0.8, spokes * 0.5));
	} else if (pattern > 3.5 && pattern < 4.5) {
		mask = 0.55 + 0.45 * fbm2(vLocal.xz * 0.4 + vec2(uTime * 0.03, -uTime * 0.02), 11u);
	} else if (pattern > 4.5) {
		// A lit hall: twelve dark ribs from top to bottom, its light strongest low down, the
		// cap dark.
		vec3 q = normalize(vLocal);
		float rib = smoothstep(0.9, 0.985, abs(cos(atan(q.z, q.x) * 6.0)));
		float lower = 0.6 + 0.4 * (1.0 - smoothstep(-0.4, 0.7, q.y));
		float cap = 1.0 - 0.75 * smoothstep(0.7, 0.92, q.y);
		// Brighter than a lamp of its size: a whole hall full of light.
		mask = (1.0 - rib * 0.85) * lower * cap * 1.4;
		pulse = 1.0;
	}
	vec3 emit = vEmit * glow * mask * pulse;
	float wear = vGlow.w;
	vec3 albedo = wear > 1.0 ? rotted(vColour, n, wear - 1.0) : wear > 0.0 ? rusted(vColour, n, wear) : vColour;
	vec3 colour = lightWater(albedo, n, vWorld, emit);
	if (uGlass > 0.5) {
		// The glass of a dome: mostly clear, catching light at its rim.
		vec3 view = normalize(uEye - vWorld);
		float rim = pow(1.0 - abs(dot(n, view)), 2.5);
		gl_FragColor = vec4(colour + vec3(0.04, 0.06, 0.07) * rim, 0.16 + rim * 0.6);
		return;
	}
	gl_FragColor = vec4(colour, 1.0);
}
`,
};

/** The animals: a body along +x that bends as it swims, turned to where it is going. */
export const lifeShaders = {
	vertex: /* glsl */ `
attribute float aAlong;
attribute float aMark;
attribute vec4 aAt;
attribute vec4 aDir;
attribute vec4 aTint;
uniform float uTime;
varying vec3 vWorld;
varying vec3 vNormal;
varying vec3 vColour;
varying float vMark;
varying float vBelly;
varying float vPhase;
#ifdef JELLY
varying float vAlong;
varying vec2 vRound;
varying float vSqueeze;
/** How far the bell is squeezed, over one beat: quickly in, slowly open again. */
float jellySqueeze(float c) {
	return smoothstep(0.0, 0.2, c) * (1.0 - smoothstep(0.2, 0.85, c));
}
#endif
void main() {
	vec3 p = position;
	float phase = aDir.w;
#ifdef JELLY
	// A jellyfish swims with its bell: a quick squeeze that drives it on, then a slow opening.
	// What hangs from it feels the squeeze a moment late, so it ripples and trails.
	float cycle = fract(phase / 6.2831853);
	float squeeze = jellySqueeze(cycle);
	// Each one its own build: from a flat saucer with long tentacles to a tall bell.
	float tall = mix(0.72, 1.4, aTint.w);
	float reach = mix(1.3, 0.8, aTint.w);
	// The angle round the bell, for the rim's wobble: whole turns of it only, so it has no seam.
	float spin = dot(p.xz, p.xz) > 1e-8 ? atan(p.z, p.x) : 0.0;
	if (aMark < 0.5 || aMark > 4.5) {
		// The rim draws in most and the top hardly; a slow wobble runs round the rim.
		float s = aAlong;
		p.xz *= 1.0 - 0.3 * squeeze * pow(s, 1.5) + 0.018 * s * sin(spin * 3.0 + phase * 0.31);
		p.y = (p.y > 0.0 ? p.y * tall : p.y) * (1.0 + 0.12 * squeeze * s) - 0.03 * squeeze * s * s * s;
	} else {
		float k = aAlong;
		float tentacle = step(aMark, 1.5);
		float late = jellySqueeze(fract(cycle - k * 0.3));
		p.xz *= 1.0 - mix(0.12, 0.3, tentacle) * late;
		if (p.y > 0.0) p.y *= tall;
		else if (p.y < -0.06) p.y = -0.06 + (p.y + 0.06) * reach * (1.0 - 0.1 * late * k);
		p.y -= 0.03 * late * tentacle;
		// Each strand sways on its own, by where it hangs: smooth across a frilled arm.
		float sway = k * k * mix(0.1, 0.16, tentacle);
		float here = position.x * 2.3 + position.z * 1.9;
		p.x += sin(uTime * 0.7 + phase * 0.13 - k * 4.0 + here) * sway;
		p.z += cos(uTime * 0.55 + phase * 0.11 - k * 3.4 + here * 1.3) * sway;
	}
	vAlong = aAlong;
	vRound = position.xz;
	vSqueeze = squeeze;
	// It leans the way it swims, and slowly rocks.
	vec3 u = normalize(aDir.xyz + 0.1 * vec3(sin(phase * 0.05 + aAt.w * 7.0), 0.0, cos(phase * 0.043 + aAt.w * 5.0)));
	vec3 r = normalize(cross(vec3(1.0, 0.0, 0.0), u));
	vec3 f = cross(u, r);
	// Each beat drives it on a little, then it coasts: the even drift is the animal's own.
	vec3 surge = u * aAt.w * 0.3 * (smoothstep(0.05, 0.55, cycle) - cycle);
#else
#ifdef FLAP
	// Rays and turtles row with their wings and flippers: the farther out, the farther they go.
	p.y += sin(phase) * max(0.0, abs(p.z) - FLAP_ROOT) * 0.55 * aTint.w;
#else
	float tail = pow(1.0 - aAlong, 1.6);
	float wave = sin(aAlong * 6.0 - phase) * (0.05 + 0.07 * tail) * aTint.w;
#ifdef SWIM_UP
	p.y += wave * 0.9;
#else
	p.z += wave;
#endif
#endif
	vec3 f = normalize(aDir.xyz);
	vec3 r = normalize(cross(f, vec3(0.0, 1.0, 0.0)) + vec3(1e-4, 0.0, 0.0));
	vec3 u = cross(r, f);
#endif
	mat3 turn = mat3(f, u, r);
	vec3 world = aAt.xyz + turn * (p * aAt.w);
#ifdef JELLY
	world += surge;
#endif
	vNormal = normalize(turn * normal);
	vBelly = normal.y;
	vWorld = world;
	vColour = aTint.rgb;
	vMark = aMark;
	vPhase = phase;
	gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
}
`,
	fragment: /* glsl */ `
${water}
uniform vec3 uGlowColour;
varying vec3 vWorld;
varying vec3 vNormal;
varying vec3 vColour;
varying float vMark;
varying float vBelly;
varying float vPhase;
#ifdef JELLY
varying float vAlong;
varying vec2 vRound;
varying float vSqueeze;
#endif
void main() {
	if (uBreach > 0.5 && aboveLine(vWorld - uEye) > 0.0) discard;
	vec3 n = normalize(vNormal);
	if (!gl_FrontFacing) n = -n;
#ifdef JELLY
	// Clear glass in the middle, catching light where it turns away from the eye.
	vec3 view = normalize(uEye - vWorld);
	float edge = pow(1.0 - abs(dot(n, view)), 2.0);
	vec3 pale = vec3(0.82, 0.82, 0.8);
	vec3 albedo = vColour;
	vec3 emit = uGlowColour * 0.2;
	float alpha;
	if (vMark < 0.5) {
		// Eight canals from the top to the rim, and the ring canal round the rim.
		// The angle is taken here from the place round the bell, so no seam runs down it.
		float spin = dot(vRound, vRound) > 1e-8 ? atan(vRound.y, vRound.x) : 0.0;
		float canal = smoothstep(0.9, 0.99, abs(cos(spin * 4.0))) * smoothstep(0.15, 0.4, vAlong);
		float ring = smoothstep(0.9, 0.97, vAlong);
		albedo = mix(albedo, pale, 0.35 * max(canal, ring));
		alpha = 0.1 + 0.5 * edge + 0.18 * canal + 0.25 * ring;
		emit += uGlowColour * (0.35 * ring + 0.15 * canal) * (0.7 + 0.6 * vSqueeze);
	} else if (vMark > 5.5) {
		// The gonads, pale through the bell.
		albedo = mix(albedo, vec3(0.86, 0.8, 0.78), 0.6);
		alpha = 0.55;
		emit += uGlowColour * 0.2;
	} else if (vMark > 4.5) {
		// The inner wall, faintly banded with its muscle.
		float bands = smoothstep(0.6, 1.0, sin(vAlong * 60.0));
		albedo *= 0.75;
		alpha = 0.06 + 0.3 * edge + 0.04 * bands;
	} else if (vMark > 3.5) {
		albedo = mix(albedo, pale, 0.45);
		alpha = (0.36 + 0.35 * edge) * (1.0 - 0.45 * vAlong);
	} else {
		alpha = 0.34 * (1.0 - 0.75 * vAlong);
		emit += uGlowColour * 0.15;
	}
	gl_FragColor = vec4(lightWater(albedo, n, vWorld, emit), alpha);
#else
	// Dark above and pale below, as fish and whales are.
	vec3 albedo = vColour * mix(0.6, 1.25, smoothstep(-0.7, 0.5, -vBelly));
	vec3 emit = vec3(0.0);
	if (vMark > 3.5) albedo = mix(albedo, vec3(0.82, 0.82, 0.8), 0.6);
	else if (vMark > 2.5) albedo *= 0.25;
	else if (vMark > 1.5) emit = uGlowColour * (0.6 + 0.4 * sin(uTime * 0.8 + vPhase * 0.1));
	else if (vMark > 0.5) albedo *= 0.8;
	gl_FragColor = vec4(lightWater(albedo, n, vWorld, emit), 1.0);
#endif
}
`,
};

/**
 * Specks in the water, one draw: drifting snow, the glow of deep creatures and of plankton at
 * night, bubbles and black smoke rising from the sight's vents, and bubbles round the glass.
 */
export const speckShaders = {
	vertex: /* glsl */ `
${water}
attribute vec4 aSeed;
attribute float aKind;
uniform vec3 uAnchor;
uniform float uScale;
uniform float uSnow;
uniform float uGlow;
uniform float uPlankton;
uniform float uNearBubbles;
uniform vec4 uSources[4];
uniform float uSpread[4];
varying vec4 vColour;
float wrap(float v, float size) { return mod(v + size * 0.5, size) - size * 0.5; }
void main() {
	vec3 world = vec3(0.0);
	vec4 colour = vec4(0.0);
	float size = 0.0;
	int kind = int(aKind + 0.5);
	if (kind <= 2) {
		float box = kind == 0 ? 36.0 : kind == 1 ? 44.0 : 24.0;
		vec3 base = aSeed.xyz * box;
		vec3 drift = vec3(sin(uTime * 0.05 + aSeed.w * 6.28) * 0.6, uTime * (kind == 0 ? -0.05 : 0.02), cos(uTime * 0.04 + aSeed.w * 4.0) * 0.6);
		vec3 rel = vec3(wrap(base.x + drift.x - uAnchor.x, box), wrap(base.y + drift.y - uAnchor.y, box), wrap(base.z + drift.z - uAnchor.z, box));
		world = uEye + rel;
		float shown = kind == 0 ? step(aSeed.w, uSnow) : kind == 1 ? step(aSeed.w, uGlow) : step(aSeed.w, uPlankton);
		if (kind == 0) {
			size = 0.035 + aSeed.w * 0.04;
			float lit = 0.25 + uLamps * smoothstep(0.6, 0.95, dot(normalize(rel), uForward)) * 2.0 / (1.0 + dot(rel, rel) * 0.01);
			colour = vec4(mix(uWater * 2.0, vec3(0.8, 0.78, 0.72), min(1.0, lit)), 0.55 * shown);
		} else {
			// A slow swell and fade, nine seconds or so: nothing blinks.
			float beat = pow(0.5 + 0.5 * sin(uTime * (0.6 + aSeed.x * 0.4) + aSeed.y * 6.28), 5.0);
			size = kind == 1 ? 0.12 : 0.08;
			vec3 tint = kind == 1 ? vec3(0.51, 0.69, 0.77) : vec3(0.51, 0.64, 0.79);
			colour = vec4(tint, beat * shown * 0.85);
		}
	} else if (kind <= 4) {
		int j = int(aSeed.w * 3.999);
		vec4 s = uSources[j];
		float wanted = kind == 3 ? 1.0 : 2.0;
		if (s.w > wanted - 0.5 && s.w < wanted + 0.5) {
			float spread = uSpread[j];
			if (kind == 3) {
				float life = fract(uTime * 0.09 * (0.6 + aSeed.x) + aSeed.y);
				world = s.xyz + vec3((aSeed.z - 0.5) * 2.0 * spread + sin(uTime * 2.0 + aSeed.x * 9.0) * 0.15, life * 30.0, (aSeed.x - 0.5) * 2.0 * spread + cos(uTime * 1.7 + aSeed.z * 7.0) * 0.15);
				size = 0.05 + aSeed.z * 0.12;
				colour = vec4(uWater * 2.6 + 0.08, 0.6 * (1.0 - life) * smoothstep(0.0, 0.05, life));
			} else {
				float life = fract(uTime * 0.07 * (0.7 + aSeed.x * 0.6) + aSeed.y);
				float grow = 0.6 + life * 3.2;
				world = s.xyz + vec3((aSeed.z - 0.5) * grow + sin(life * 6.0 + aSeed.x * 5.0) * 0.8, life * 14.0, (aSeed.x - 0.5) * grow);
				size = 0.7 + life * 2.6;
				colour = vec4(0.05, 0.05, 0.05, 0.4 * (1.0 - life) * smoothstep(0.0, 0.1, life));
			}
		}
	} else {
		float life = fract(uTime * 0.45 * (0.6 + aSeed.x) + aSeed.y);
		world = uEye + uForward * (1.2 + aSeed.z * 4.0) + uRight * (aSeed.w - 0.5) * 4.0 + vec3(0.0, life * 4.0 - 2.4, 0.0);
		size = 0.03 + aSeed.x * 0.06;
		colour = vec4(uWater * 2.4 + 0.12, 0.7 * uNearBubbles * (1.0 - life));
	}
	vec4 view = viewMatrix * vec4(world, 1.0);
	float d = length(world - uEye);
	float fog = exp(-d * 2.3 / uVisibility);
	vColour = vec4(colour.rgb, colour.a * fog);
	if (colour.a <= 0.0 || (uBreach > 0.5 && aboveLine(world - uEye) > 0.0)) {
		gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
		gl_PointSize = 0.0;
		return;
	}
	gl_Position = projectionMatrix * view;
	gl_PointSize = clamp(size * uScale / max(-view.z, 0.1), 1.0, 48.0);
}
`,
	fragment: /* glsl */ `
varying vec4 vColour;
void main() {
	vec2 q = gl_PointCoord * 2.0 - 1.0;
	float r = dot(q, q);
	if (r > 1.0) discard;
	gl_FragColor = vec4(min(vColour.rgb, vec3(0.85)), vColour.a * (1.0 - r));
}
`,
};

/** Over everything: the corners darkened by the thick glass, and water running down it after surfacing. */
export const glassShaders = {
	vertex: fullVertex,
	fragment: /* glsl */ `
${noiseGlsl}
uniform float uAspect;
uniform float uTime;
uniform float uDrops;
varying vec2 vNdc;
void main() {
	vec2 q = vNdc * vec2(uAspect, 1.0);
	float shade = smoothstep(0.6, 1.5, length(q)) * 0.38;
	vec3 light = vec3(0.0);
	if (uDrops > 0.0) {
		vec2 uv = vNdc * 0.5 + 0.5;
		float column = floor(uv.x * 46.0);
		float speed = 0.12 + hash2(ivec2(int(column), 3), 21u) * 0.25;
		float head = fract(hash2(ivec2(int(column), 4), 22u) - uTime * speed);
		float y = fract(uv.y);
		float trail = smoothstep(0.0, 0.35, y - head) * (1.0 - smoothstep(0.35, 0.6, y - head));
		float x = fract(uv.x * 46.0) - 0.5;
		float stream = (1.0 - smoothstep(0.0, 0.18, abs(x))) * trail * step(0.45, hash2(ivec2(int(column), 5), 23u));
		light = vec3(0.55, 0.62, 0.66) * stream * 0.22 * uDrops;
		shade += stream * 0.06 * uDrops;
	}
	gl_FragColor = vec4(light, shade);
}
`,
};
