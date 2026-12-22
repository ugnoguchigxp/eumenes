import type { ShoalLight } from "../../shoal/glsl";
import { noiseGlsl } from "../noise";
import { litGlsl, seaGlsl } from "../optics/glsl";

/**
 * The sea's light on the fish of a shoal (../../shoal), thousands of them at once: it is worked out
 * for each corner of a body, and only how it falls on the skin for each picture element.
 */
export const shoalLight: ShoalLight = {
	vertex: /* glsl */ `
${seaGlsl}
uniform float uVeil;
varying vec3 vDay;
varying vec3 vLamp;
varying vec3 vToLamp;
varying vec3 vWater;
void fishLight(vec3 world, vec3 fromEye) {
	float far = length(fromEye);
	vec3 to = fromEye / max(far, 1e-3);
	float direct = exp(-uVeil * max(-world.y, 0.0) / uSunWater.y);
	float web = max(1.0 + (causticAt(world) - 1.0) * 1.7 * sqrt(direct), 0.12);
	vDay = uSunLight * exp(clamp(uSinks * (world.y - uEye.y), vec3(-60.0), vec3(2.5))) * exp(-uSees * far);
	vDay *= mix(1.0, web, 0.6);
	vLamp = vec3(0.0);
	vToLamp = vec3(0.0);
	if (uLamps > 0.02)
		for (int i = 0; i < 5; i++) {
			vec3 at;
			float d;
			vec3 light = lampLight(i, world, far, at, d);
			// (Set for the floor, they would bleach what swims by right before them.)
			vLamp += light * 0.3 * smoothstep(0.0, 9.0, d + 3.0);
			vToLamp += at * light.g;
		}
	vToLamp = normalize(vToLamp - to * 1e-4);
	vWater = waterLight(to, far, 1.0);
}
`,
	fragment: /* glsl */ `
${noiseGlsl}
${litGlsl}
varying vec3 vDay;
varying vec3 vLamp;
varying vec3 vToLamp;
varying vec3 vWater;
vec4 fishLit(Fish fish, vec3 fromEye) {
	if (uBreach > 0.5 && aboveLine(fromEye) > 0.0) discard;
	float far = length(fromEye);
	vec3 way = fromEye / max(far, 1e-3);
	vec3 n = fish.normal;
	vec3 albedo = fromScreen(fish.colour);
	float up = 0.5 + 0.5 * n.y;
	vec3 day = vDay * (max(dot(n, uSunWater), 0.0) * 0.75 + 0.04 + 0.25 * up * up)
		+ uFloorLight * 0.318 * (1.0 - up) * (1.0 - up) * exp(-uSees * far);
	float face = max((dot(n, vToLamp) + 0.2) / 1.2, 0.0);
	vec3 light = albedo * (day + vLamp * face) * (1.0 - 0.8 * fish.silver);
	if (fish.silver > 0.01) {
		// The side mirrors the water it is turned to: swimming level it is lost against it, and it
		// flashes as it leans, or as it throws the lamps' light back.
		vec3 back = reflect(way, n);
		light += fish.silver * 0.8 * waterLight(back, 40.0, 1.0) * exp(-uSees * far);
		light += fish.silver * vDay * 0.7 * pow(max(dot(back, uSunWater), 0.0), 6.0);
		float flash = max(dot(n, normalize(vToLamp - way)), 0.0);
		light += fish.silver * vLamp * (0.05 + 0.9 * pow(flash, 30.0));
	}
	light += vDay * 0.1 * pow(max(dot(n, normalize(uSunWater - way)), 0.0), 24.0);
	light += fromScreen(fish.glow) * 2.0 * glowLeft(far);
	return vec4(seaOut(light + vWater), 1.0);
}
`,
};
