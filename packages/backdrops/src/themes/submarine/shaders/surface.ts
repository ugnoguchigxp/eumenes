import { tiledNoiseGlsl } from "../../../parts/noise";
import { skyMapGlsl } from "../../../parts/sky/dome";
import { waterGlsl, waterKinds, waveGlsl } from "../../../parts/waters";
import { REPEAT } from "../../../parts/waters/kinds";
import { litGlsl, seaGlsl } from "../optics/glsl";
import { noiseGlsl } from "../noise";

/** The open sea all the themes share (../../../parts/waters), under less wind than the flight's. */
export const openSea = waterKinds.sea;
/** How high its waves run here, as a share of the spectrum's. */
const HIGH = 0.45;
const f = (x: number) => x.toFixed(5);

const placeGlsl = /* glsl */ `
/** The eye, in metres from the corner of the noise's tile uNoiseTile. */
uniform vec3 uCam;
uniform ivec2 uNoiseTile;
`;

/**
 * A fan of rings before the eye, out to the horizon. The water lies as high under the eye as
 * uLevel says while the craft floats (uRide 1): it rides the waves.
 */
const vertex = /* glsl */ `
${seaGlsl}
${placeGlsl}
uniform vec2 uFacing;
uniform float uRide;
varying vec3 vRel;
varying vec2 vLaid;
${waveGlsl(openSea)}
void main() {
	// (position: the ring's distance, and the way to it in radians from straight ahead)
	float c = cos(position.y);
	float s = sin(position.y);
	vec2 rel = position.x * vec2(uFacing.x * c - uFacing.y * s, uFacing.y * c + uFacing.x * s);
	vLaid = uCam.xz + rel;
	vec3 here = waveShift(uCam.xz, 5.0, ${f(HIGH)}) * uRide;
	vec3 d = waveShift(vLaid, max(position.z, 0.1), ${f(HIGH)} * wavesShown(position.x)) - here;
	d.xz *= ${f(openSea.chop)};
	vRel = vec3(rel.x + d.x, d.y + uLevel * uRide - uEye.y, rel.y + d.z);
	gl_Position = projectionMatrix * vec4(mat3(viewMatrix) * vRel, 1.0);
	// Past the last thing drawn there is still sea.
	gl_Position.z = min(gl_Position.z, gl_Position.w * 0.99999);
}
`;

/** What both sides of it need: the noise, and how much of a pattern still shows. */
const patternGlsl = /* glsl */ `
${placeGlsl}
varying vec3 vRel;
varying vec2 vLaid;
${tiledNoiseGlsl(REPEAT)}
vec3 noised(vec2 p, int m) { return noisedIn(p, m, uNoiseTile); }
float shows(float wavelength, float footprint) { return 1.0 - smoothstep(0.15, 0.35, footprint / wavelength); }
/** The slope of the ripples too short for the patches, running with the wind near the eye. */
vec2 rippled(vec2 p, float footprint) {
	vec2 wind = vec2(0.94, 0.33) * uTime;
	vec2 slope = 0.1 * noised(p - wind * 1.2, 4801).yz * shows(0.85, footprint);
	slope += 0.034 * noised(p.yx + wind.yx * 0.8, 12007).yz * shows(0.34, footprint);
	slope += 0.011 * noised(p - wind * 0.55 + slope * 0.4, 31013).yz * shows(0.13, footprint);
	return slope * (0.35 + 0.65 * smoothstep(-0.4, 0.4, noised(p, 307).x));
}
/** Nothing is seen nearer than the window's glass, nor on the wrong side of the water's line on it. */
void behindGlass(bool above) {
	if (dot(vRel, uForward) < 0.5) discard;
	if (uBreach > 0.5 && (aboveLine(vRel) > 0.0) != above) discard;
}
`;

export const surfaceShaders = {
	vertex,
	/** From the air: the shared water's own light. */
	above: /* glsl */ `
${seaGlsl}
${patternGlsl}
${skyMapGlsl}
uniform vec3 uSunDir;
uniform float uNight;
uniform float uGlint;
/** The light of the sun, of the sky and off the ground, linear. */
uniform vec3 uAirSun;
uniform vec3 uAirSky;
uniform vec3 uAirGround;
vec3 sunLight() { return uAirSun; }
vec3 skyLight() { return uAirSky; }
vec3 ambientOn(vec3 n) { return mix(uAirGround, uAirSky, n.y * 0.5 + 0.5); }
vec3 mirrored(vec3 r) { return fromScreen(skyAt(r)); }
vec3 bedAt(vec2 p, float depth, float footprint) { return vec3(0.0); }
${waterGlsl(openSea)}
void main() {
	behindGlass(true);
	vec2 dx = dFdx(vLaid);
	vec2 dy = dFdy(vLaid);
	float dist = length(vRel);
	vec3 way = vRel / dist;
	float footprint = max(abs(dx.x) + abs(dy.x), abs(dx.y) + abs(dy.y));
	Wet w;
	w.at = uCam.xz + vRel.xz;
	w.laid = vLaid;
	w.dx = dx;
	w.dy = dy;
	w.under = rippled(vLaid, footprint);
	w.state = 0.4;
	w.amount = ${f(HIGH)};
	w.depth = 500.0;
	vec3 c = pow(max(waterLit(w, -way, dist, footprint, uGlint * 0.7), vec3(0.0)), vec3(1.0 / 2.2));
	// Haze toward the horizon.
	c = mix(c, skyAt(way) * 0.96, 0.85 * (1.0 - exp(-dist / 2600.0)));
	if (uBreach > 0.5) c += vec3(0.5, 0.6, 0.62) * exp(-abs(aboveLine(vRel)) * 90.0) * 0.25;
	gl_FragColor = vec4(c, 1.0);
}
`,
	/** From the water: the sky through it, bent, or the water mirrored in it. */
	below: /* glsl */ `
${noiseGlsl}
${litGlsl}
${patternGlsl}
${skyMapGlsl}
${waveGlsl(openSea)}
uniform vec3 uSeen;
uniform vec3 uSunDir;
uniform vec3 uSunColour;
uniform float uSunStrength;
void main() {
	behindGlass(false);
	vec2 dx = dFdx(vLaid);
	vec2 dy = dFdy(vLaid);
	float far = length(vRel);
	vec3 way = vRel / far;
	float footprint = max(abs(dx.x) + abs(dy.x), abs(dx.y) + abs(dy.y));
	float amount = ${f(HIGH)} * wavesShown(length(vRel.xz));
	vec2 slope = vec2(0.0);
	${openSea.cascades
		.map(
			(_, i) =>
				`slope += patchBack${i}(textureGrad(uSlope${i}, patchAt${i}(vLaid), patchAt${i}(dx), patchAt${i}(dy)).xy) * amount;`,
		)
		.join("\n\t")}
	slope += rippled(vLaid, footprint) * 1.4;
	vec3 down = normalize(vec3(slope.x, -1.0, slope.y));
	vec3 back = reflect(way, down);
	back.y = -abs(back.y);
	vec3 light = waterLight(normalize(back), 80.0, 1.0);
	// Past 48.6 degrees nothing comes through; waves too small to see blur where that begins.
	float across = 1.0 - pow(max(dot(way, -down), 0.0), 2.0);
	float opens = 1.0 - smoothstep(0.36, 0.64, across);
	if (opens > 0.0) {
		vec3 up = refract(way, down, min(1.33, 0.985 / max(sqrt(across), 1e-3)));
		float fresnel = 1.0 - 0.98 * opens;
		up = normalize(vec3(up.x, max(up.y, 0.02), up.z));
		vec3 sky = fromScreen(skyAt(up)) * 2.2;
		// The sun itself, broken up by the waves.
		float sun = max(dot(up, uSunDir), 0.0);
		sky += uSunColour * uSunStrength * (pow(sun, 700.0) * 30.0 + pow(sun, 24.0) * 1.2);
		light = mix(sky * uSeen, light, fresnel);
	}
	vec3 c = light * exp(-uSees * far) + waterLight(way, far, shaftAt(far)) + beamAt(way, min(far, 80.0)) + hazeOfLights(way, far);
	c = seaOut(c);
	if (uBreach > 0.5) c += vec3(0.5, 0.6, 0.62) * exp(-abs(aboveLine(vRel)) * 90.0) * 0.25;
	gl_FragColor = vec4(c, 1.0);
}
`,
};
