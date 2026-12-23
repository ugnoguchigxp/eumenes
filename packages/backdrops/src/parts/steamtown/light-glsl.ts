import { LAMP_ARM, LAMPS } from "../megacity/kinds";
import { LAMP_HIGH } from "./kinds";

const f = (n: number) => n.toFixed(2);

/**
 * The town's own light, by where it comes from, so that whatever leans in a face shows it: the open
 * sky, the sun, the nearest street lamp, and the lanterns on a wall. Needs `streetLight`. Ways are
 * along s, along u and up; in a face they are along it, up it, and out of it.
 */
export const townLight = /* glsl */ `
const vec3 flame = vec3(1.0, 0.63, 0.32);
/** The face that is being drawn: the way out of it, the way along it, and the look into it (along, up, inwards). */
vec3 outward;
vec3 aside;
vec3 look;
/** What falls on it from everywhere, from the sun, and from the street lamp: the way there and how strong it is. */
vec3 softly;
vec3 sunny;
vec3 sunWay;
vec3 lampWay;
float lampNear;
/** The two lanterns on the wall that are nearest: metres to each, along, up and out, and how far it is on. */
vec4 lanternA = vec4(0.0);
vec4 lanternB = vec4(0.0);

/** 'front': a house's, whose own lanterns light it one by one (above); all else has them from the wall's picture. */
void fallsOn(float s, float u, float h, vec3 face, bool front) {
	float hidden = shadowAt(vWorld, face);
	vec2 way = wayAt(s);
	vec2 over = vec2(-way.y, way.x);
	float at = clamp(u, -40.0, 40.0);
	softly = uFill * (0.6 + 0.4 * outward.z) * openness(s, at, h);
	// The lit houses over the street; what stands free has it from both sides.
	vec2 w = softAt(s);
	vec2 to = max(vec2(at + w.x, w.y - at), 0.35);
	vec2 seen = front ? step(vec2(0.0), vec2(-outward.y, outward.y)) * abs(outward.y) : 0.42 + 0.58 * max(vec2(-outward.y, outward.y), 0.0);
	vec2 lod = clamp(log2(to * 4.8) + 0.6, 2.6, 6.0);
	vec3 houses = wallLight(0.0, s, h * 0.6 + 1.8, lod.x) * seen.x / (1.0 + to.x * 0.09) + wallLight(1.0, s, h * 0.6 + 1.8, lod.y) * seen.y / (1.0 + to.y * 0.09);
	softly += houses * (0.85 - 0.25 * outward.z) * mix(0.8, 0.62, uLamps);
	vec3 n = vec3(outward.xy, outward.z);
	softly += lampColour * floodlit(s, u, h, n) * uLamps;
	if (!front) softly += washed(s, at, h) * (1.0 - 0.55 * abs(outward.z)) * 0.8 * uLamps;
	sunWay = vec3(dot(uSunDir.xz, way), dot(uSunDir.xz, over), uSunDir.y);
	sunny = uSunlight * smoothstep(-0.02, 0.12, dot(outward, sunWay));
	if (sunny.r > 0.0) sunny *= overRoofs(s, at, h, way) * (1.0 - hidden);
	// The street lamp.
	vec4 section = sectionAt(s);
	float ds = ${LAMPS}.0 * floor(s / ${LAMPS}.0 + 0.5) - s;
	lampWay = vec3(ds, sign(section.w) * (lampRow(section) - ${f(LAMP_ARM)}) - u, ${f(LAMP_HIGH)} - h);
	float d2 = dot(lampWay, lampWay);
	lampNear = 7.0 / (4.0 + d2) * uLamps;
	lampWay /= sqrt(d2 + 1e-3);
}
/** What one of the lanterns throws on a face that leans there by 'own', in the wall's own ways. */
vec3 lanternOn(vec4 one, vec3 own) {
	if (one.w <= 0.0) return vec3(0.0);
	float d2 = dot(one.xyz, one.xyz);
	return flame * one.w * (max(dot(own, one.xyz), 0.0) * inversesqrt(d2) * 1.5 / (0.3 + d2) + 0.24 * exp(-d2 * 0.2));
}
vec3 lanternIn(vec4 one, vec3 own, vec3 to, float gloss) {
	if (one.w <= 0.0) return vec3(0.0);
	float d2 = dot(one.xyz, one.xyz);
	return flame * one.w * pow(max(dot(own, normalize(one.xyz * inversesqrt(d2) + to)), 0.0), gloss) * 1.6 / (0.3 + d2);
}
/** The light on it where it leans by 'slope' (along it and up it), 'hollow' being how much of the sky and the street it sees. */
vec3 lit(vec2 slope, float hollow) {
	vec3 b = normalize(outward + aside * slope.x + vec3(0.0, 0.0, slope.y));
	vec3 light = softly * hollow * (1.0 + 0.7 * (b.z - outward.z));
	light += sunny * max(dot(b, sunWay), 0.0);
	light += flame * lampNear * max(dot(b, lampWay), 0.0) * (0.4 + 0.6 * hollow);
	vec3 own = normalize(vec3(slope, 1.0));
	return light + hollow * (lanternOn(lanternA, own) + lanternOn(lanternB, own));
}
/** The lanterns, the lamp and the sun in a face that is painted or polished; sun: how much of the sun, which is so much stronger. */
vec3 gleam(vec2 slope, float gloss, float sun) {
	vec3 to = vec3(-look.xy, look.z);
	vec3 own = normalize(vec3(slope, 1.0));
	vec3 b = normalize(outward + aside * slope.x + vec3(0.0, 0.0, slope.y));
	vec3 back = outward * to.z + aside * to.x + vec3(0.0, 0.0, to.y);
	vec3 light = flame * lampNear * pow(max(dot(b, normalize(lampWay + back)), 0.0), gloss);
	light += sunny * sun * pow(max(dot(b, normalize(sunWay + back)), 0.0), gloss);
	return light + lanternIn(lanternA, own, to, gloss) + lanternIn(lanternB, own, to, gloss);
}
/** The lit walls and the sky in something polished; 'ray' goes from it along s, along u and up, and is 'far' in the world. */
vec3 streetIn(vec3 ray, vec3 far, float s, float u, float h) {
	vec2 w = softAt(s);
	float side = step(0.0, ray.y);
	float t = min(max(side > 0.5 ? w.y - u : u + w.x, 0.3) / max(abs(ray.y), 0.05), 40.0);
	float up = h + ray.z * t;
	vec3 wall = wallLight(side, s + ray.x * t, max(up, 0.2), clamp(log2(t * 1.2), 1.0, 5.0)) * 2.6 * mix(0.3, 1.0, uLamps) + uFill * 0.07;
	return mix(wall, skyAt(vec3(far.x, max(far.y, 0.02), far.z)) * 0.6, smoothstep(13.0, 21.0, up)) * smoothstep(-0.7, 0.1, ray.z);
}
`;
