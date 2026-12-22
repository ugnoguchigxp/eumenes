import { noiseGlsl } from "../noise";
import { litGlsl } from "../optics/glsl";
import { wearGlsl } from "../wear";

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
${litGlsl}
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
	// Nothing that has lain in the sea is of one even colour.
	if (glow <= 0.0) albedo *= 0.84 + 0.32 * noise2(vLocal.xz * 2.3 + vLocal.y * vec2(1.7, -1.3), 31u);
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

/** For the maps of depths the shadows are read from: only where a thing is matters. */
export const depthOnly = "void main() { gl_FragColor = vec4(1.0); }";
