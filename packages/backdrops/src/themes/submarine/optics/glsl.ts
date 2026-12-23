import { shadowGlsl, type ShadowMap } from "../../../parts/sun-shadows";
import { FORWARD } from "./daylight";
import { lampShadowGlsl } from "./lamp-shadows";
import { LAMPS, lampWaterGlsl } from "./lamps";
import { SCATTERED } from "./optics";
import { shaftsGlsl } from "./shafts";
import { websGlsl } from "./webs";

/** A number as GLSL writes it. */
const float = (value: number) => value.toFixed(6);

/**
 * The light the water itself sends to the eye (./daylight.ts holds the same formula, with its
 * source): `shafts` is how much brighter or darker the sunlight in it is, for the light webs and
 * the shadows it has passed through.
 */
const waterBetweenGlsl = /* glsl */ `
uniform vec3 uSunLight;
uniform vec3 uFloorLight;
uniform vec3 uSunWater;
uniform vec3 uScatter;
uniform vec3 uSees;
uniform vec3 uSinks;
float turned(float c) {
	return ${float((1 - FORWARD * FORWARD) / (4 * Math.PI))} / pow(${float(1 + FORWARD * FORWARD)} - ${float(2 * FORWARD)} * c, 1.5);
}
vec3 along(float far, vec3 k) {
	vec3 x = k * far;
	return mix((1.0 - exp(-x)) / k, vec3(far), lessThan(abs(x), vec3(1e-3)));
}
vec3 waterBetween(vec3 way, float far, float shafts) {
	vec3 rise = uSinks * way.y;
	vec3 down = uSunLight * turned(dot(way, uSunWater)) * shafts * along(far, uSees - rise);
	return uScatter * (down + uFloorLight * ${float(1 / (4 * Math.PI))} * along(far, uSees + rise));
}
`;

/** The brightest any light gets on the screen, before the last curve. */
const BRIGHTEST = 0.62;

/**
 * From amounts of light to the colour on the screen, once, at the end of every shader of the
 * scene: the brightness bent so that nothing glares, then 40 percent of the colour's strength
 * taken out, so shapes and distances still tell.
 */
const seaOutGlsl = /* glsl */ `
vec3 seaOut(vec3 light) {
	light = max(light, vec3(0.0));
	float l = dot(light, vec3(0.2126, 0.7152, 0.0722));
	float shown = l / (1.0 + l / ${float(BRIGHTEST)});
	vec3 c = light * (shown / max(l, 1e-5));
	// Blue counts for next to nothing in brightness: its grey is the plain mean, or it stays glaring.
	c = mix(c, vec3(dot(c, vec3(0.3333))), 0.4);
	// The one colour deep water lets through is seen as azure; a screen's own blue would look violet.
	c.rg += vec2(-0.14, 0.24) * max(c.b - c.g, 0.0);
	return pow(c, vec3(1.0 / 2.2));
}
/** From a colour on the screen to an amount of light. */
vec3 fromScreen(vec3 colour) { return pow(max(colour, vec3(0.0)), vec3(2.2)); }
`;

/** The window's glass stands this far in front of the eye: the water line runs across it. */
const GLASS = 0.5;
/** The shadow map of the sun over the sea floor: 96 metres across. */
export const SEA_SHADOWS: ShadowMap = {
	size: 2048,
	half: 48,
	away: 90,
	far: 200,
	soft: 0.25,
	lift: 0.06,
	bias: 0.08,
};
/** Even the deepest water is not quite black. */
const DARKEST = [0.0012, 0.0055, 0.0135] as const;

/** What every shader under water holds: the eye, the water, the light webs and the lamps. */
export const seaGlsl = /* glsl */ `
uniform vec3 uEye;
uniform vec3 uForward;
uniform vec3 uRight;
uniform float uTime;
uniform float uLamps;
uniform vec3 uLampAt[${LAMPS}];
uniform vec3 uLampAim[${LAMPS}];
uniform vec3 uLampColour[${LAMPS}];
/** The cosines within which its light is whole and past which there is none, and its reach. */
uniform vec3 uLampShape[${LAMPS}];
/** The sight's own lights: where and how far they reach, and their colours. */
uniform vec4 uLights[4];
uniform vec3 uLightColours[4];
uniform float uBreach;
uniform float uLevel;
${waterBetweenGlsl}
${seaOutGlsl}
${websGlsl}
${lampWaterGlsl}

/** Above zero where a point is seen through the part of the glass above the water line. */
float aboveLine(vec3 offset) {
	float f = dot(offset, uForward);
	if (f <= 1e-4) return -1.0;
	vec3 g = offset * (${GLASS.toFixed(2)} / f);
	float s = dot(g, uRight);
	float level = uLevel + 0.05 * sin(s * 7.0 + uTime * 1.6) + 0.025 * sin(s * 15.0 - uTime * 2.4);
	return uEye.y + g.y - level;
}
/** All the water's own light along a way, as strong beside what is lit as it is in the sea. */
vec3 waterLight(vec3 way, float far, float shafts) {
	return waterBetween(way, far, shafts) * vec3(${SCATTERED.map(float).join(", ")})
		+ vec3(${DARKEST.map(float).join(", ")}) * (1.0 - exp(-0.04 * far));
}
/** The craft's lamp i at a place: the way to it, and its light there as the eye, far off, sees it. */
vec3 lampLight(int i, vec3 world, float far, out vec3 to, out float r) {
	to = uLampAt[i] - world;
	r = length(to);
	to /= max(r, 1e-3);
	vec3 shape = uLampShape[i];
	float cone = smoothstep(shape.y, shape.x, dot(-to, uLampAim[i]));
	float fall = r / shape.z;
	return uLampColour[i] * cone / (1.0 + fall * fall) * exp(-uSees * lampWater(r + far));
}
/**
 * What is left of a light of its own after so many metres of water: it keeps most of its colour,
 * or molten rock would look green from forty metres off.
 */
vec3 glowLeft(float far) { return exp(-(0.012 + 0.05 * uSees) * far); }
`;

/** For fragment shaders: everything that lights a thing in the water, and the water before it. */
export const litGlsl = /* glsl */ `
${seaGlsl}
#define uSunDir uSunWater
${shadowGlsl(SEA_SHADOWS, 8)}
#undef uSunDir
${lampShadowGlsl}
${shaftsGlsl}
uniform float uShadows;
uniform float uVeil;
uniform vec2 uSilhouette;
/** How much of what stands round a place hides the light from above: eight points over a wide disc. */
float wideShadowAt(vec3 world) {
	vec3 at = (uShadowMatrix * vec4(world, 1.0)).xyz * 0.5 + 0.5;
	if (uShadowStrength <= 0.01 || any(lessThan(at, vec3(0.02))) || any(greaterThan(at, vec3(0.98)))) return 0.0;
	at.z -= ${float(0.35 / (SEA_SHADOWS.far - 1))};
	float open = 0.0;
	for (int i = 0; i < 8; i++)
		open += texture(uShadowMap, vec3(at.xy + sunDisc[i] * ${float(1.2 / (2 * SEA_SHADOWS.half))}, at.z));
	return 1.0 - open * 0.125;
}
/** The sight's own lights, spread by the water round them, as far as is seen along a way. */
vec3 hazeOfLights(vec3 way, float far) {
	vec3 sum = vec3(0.0);
	for (int i = 0; i < 4; i++) {
		vec4 l = uLights[i];
		if (l.w <= 0.0) continue;
		vec3 to = l.xyz - uEye;
		float d = length(to);
		float a = max(dot(way, to / max(d, 1e-3)), 0.0);
		sum += uLightColours[i] * (pow(a, 160.0) * 0.3 + pow(a, 14.0) * 0.05) * (l.w / 60.0) * glowLeft(d)
			* smoothstep(0.2, 1.1, far / max(d, 1.0));
	}
	return sum;
}
vec3 lampsOn(vec3 world, vec3 n, float far) {
	vec3 sum = vec3(0.0);
	if (uLamps > 0.02)
		for (int i = 0; i < ${LAMPS}; i++) {
			if (uLampColour[i].g <= 0.0) continue;
			vec3 to;
			float r;
			vec3 light = lampLight(i, world, far, to, r);
			// The first gives things their shape; the rest go softly round them. What the lit floor and
			// the water throw back reaches into every hollow.
			float face = dot(n, to);
			sum += light * (i == 0 ? max(face, 0.0) * lampShadowAt(world, n, to, r) + 0.09 : max((face + 0.2) / 1.2, 0.0));
		}
	for (int i = 0; i < 4; i++) {
		vec4 l = uLights[i];
		if (l.w <= 0.0) continue;
		vec3 to = l.xyz - world;
		float r = length(to);
		float fall = max(0.0, 1.0 - r / l.w);
		sum += uLightColours[i] * pow(fall, 1.5) * (max(dot(n, to / max(r, 1e-3)), 0.0) * 0.7 + 0.3) * glowLeft(r + far);
	}
	return sum;
}
/** The light of a thing in the water as it comes to the eye; all colours are amounts of light. */
vec3 litThrough(vec3 albedo, vec3 n, vec3 world, vec3 emit) {
	vec3 off = world - uEye;
	float far = length(off);
	vec3 way = off / max(far, 1e-3);
	float hidden = shadowAt(world, n) * uShadowStrength * uShadows;
	// Webs and shadows are in the light that comes straight from the sun: less of it the deeper.
	float direct = exp(-uVeil * max(-world.y, 0.0) / uSunWater.y);
	// The eye goes by the lines of the web: they are kept longer than the light that makes them.
	float web = max(1.0 + (causticAt(world) - 1.0) * 1.7 * sqrt(direct), 0.12);
	float lit = web * (1.0 - hidden * mix(direct, 1.0, 0.5));
	vec3 sun = uSunLight * exp(clamp(uSinks * (world.y - uEye.y), vec3(-60.0), vec3(2.5)));
	float up = 0.5 + 0.5 * n.y;
	float round = 0.04 + 0.25 * up * up * (1.0 - 0.6 * wideShadowAt(world) * uShadows);
	vec3 bounce = uFloorLight * ${float(1 / Math.PI)} * exp(clamp(uSinks * (uEye.y - world.y), vec3(-60.0), vec3(2.5))) * (1.0 - up) * (1.0 - up);
	vec3 light = sun * (max(dot(n, uSunWater), 0.0) * lit * 0.75 + round) + bounce;
	// Far off a thing is a mere shape against the brighter water.
	float shape = smoothstep(uSilhouette.x, uSilhouette.y, far);
	return albedo * light * (1.0 - 0.6 * shape) * exp(-uSees * far)
		+ albedo * lampsOn(world, n, far)
		+ emit * glowLeft(far)
		+ waterLight(way, far, shaftAt(far))
		+ beamAt(way, far)
		+ hazeOfLights(way, far);
}
/** The same for the screen, from colours as they look on it. */
vec3 lightWater(vec3 albedo, vec3 n, vec3 world, vec3 emit) {
	return seaOut(litThrough(fromScreen(albedo), n, world, fromScreen(emit) * 2.5));
}
`;
