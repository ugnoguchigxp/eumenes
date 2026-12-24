/**
 * The scrapyard (./scrap.ts) for the hangar's shaders: its lamps, some of which are out for good, its air
 * full of rust, and what the years have done to all that lies there (../corrosion).
 */
import { corrosionGlsl } from "../corrosion/glsl";
import { corrosionDefaults, corrosionWith } from "../corrosion/kinds";
import { BLOCK, LAP } from "../megacity/kinds";
import { SCRAP, long } from "./kinds";

const f = (n: number) => n.toFixed(3);
const { lamps, mast } = SCRAP;
/** Rust where it is old, and where it is young. */
const deep = [0.2, 0.147, 0.12] as const;
const bright = [0.42, 0.315, 0.25] as const;

/** Needs `hash`, `uRoom` and `uFew`, `vWorld` and `uFloor`. */
export const yardLightGlsl = /* glsl */ `
/** The scrapyard at hand and the next, if that is near too: where in the scene one comes into it, and which way it goes from there. */
uniform vec4 uYard[2];
/** What is molten in them, two and two: how far along the yard, off the way and up, and how bright. */
uniform vec4 uMelt[4];
/** Where in the scene the first of them is. */
uniform vec3 uGlow;
const vec3 MOLTEN = vec3(1.0, 0.55, 0.29);
/** Of the metres from the eye to what is being drawn, those up to the yard at hand and those in it. */
vec2 yardAlong(float dist) {
	float from = dot(cameraPosition.xz - uYard[0].xy, uYard[0].zw);
	float to = dot(vWorld.xz - uYard[0].xy, uYard[0].zw);
	float in_ = clamp(to, 0.0, ${f(long.scrap)}) - clamp(from, 0.0, ${f(long.scrap)});
	float share = abs(to - from) > 0.01 ? clamp(in_ / (to - from), 0.0, 1.0) : step(0.0, from) * step(from, ${f(long.scrap)});
	float before = abs(from - clamp(from, 0.0, ${f(long.scrap)})) / max(abs(to - from), 0.01);
	return dist * vec2(min(before, 1.0), share);
}
bool yardHasEye() {
	float from = dot(cameraPosition.xz - uYard[0].xy, uYard[0].zw);
	return from > 0.0 && from < ${f(long.scrap)};
}
/** How bright one of its lamps is: one in ${lamps.dead} has gone out for good, another is dim. (They are the same after a lap.) */
float yardLamp(float lamp) {
	float left = hash(vec3(mod(lamp, ${f(LAP / lamps.every)}), 5.0, 71.0));
	return (left < ${f(1 / lamps.dead)} ? 0.0 : left < 0.5 ? 0.45 : 1.0) * (1.0 - 0.55 * uFew * step(0.5, mod(lamp, 2.0)));
}
/** On a face there, n being its way along s, along u and up. */
vec3 yardLight(float s, float u, float h, vec3 n, float seen) {
	float first = floor(s / ${f(lamps.every)});
	float above = 0.0;
	for (int k = -1; k < 2; k++) {
		float lamp = first + float(k);
		vec3 to = vec3((lamp + 0.5) * ${f(lamps.every)} - s, -u, ${f(lamps.high)} - h);
		float far = dot(to, to);
		float slope = inversesqrt(far);
		above += yardLamp(lamp) * max(dot(n, to) * slope * 0.9 + 0.1, 0.0) * max(to.z * slope + 0.15, 0.0) / (0.3 + far / 95.0);
	}
	// A lamp on a mast, turned to what lies on its own side; from the block before and after it a little comes over.
	float in_ = dot(vWorld.xz - uYard[0].xy, uYard[0].zw);
	// (Between the one yard and the next there is a passage.)
	int melts = 0;
	if (in_ > ${f(long.scrap + 8)}) {
		melts = 2;
		in_ = dot(vWorld.xz - uYard[1].xy, uYard[1].zw);
	}
	float block = floor(in_ / ${BLOCK}.0);
	vec3 warm = vec3(0.0);
	for (int k = -1; k < 2; k++) {
		float side = sign(uMelt[melts].y) * (mod(block + float(k), 2.0) < 0.5 ? -1.0 : 1.0);
		vec3 to = vec3((block + float(k) + 0.5) * ${BLOCK}.0 - in_, side * ${f(mast.aside)} - u, ${f(mast.high + 0.25)} - h);
		float far = length(to);
		float ahead = smoothstep(-0.15, 0.6, -to.y * side / far);
		warm += vec3(1.0, 0.78, 0.53) * ahead * 3.0 * max(dot(n, to) / far * 0.85 + 0.15, 0.0) / (0.5 + 0.034 * far * far);
	}
	float molten = 0.0;
	for (int k = 0; k < 2; k++) {
		vec4 melt = uMelt[melts + k];
		vec3 to = melt.xyz - vec3(in_, u, h);
		float far = dot(to, to);
		molten += melt.w * max(dot(n, to) * inversesqrt(far + 1e-3) * 0.85 + 0.15, 0.0) / (0.8 + 0.075 * far);
	}
	vec3 dusty = vec3(1.0, 0.9, 0.78);
	return uRoom * dusty * ((0.64 - 0.09 * n.z) * mix(0.65, 1.0, seen) + 1.5 * above * mix(0.12, 1.0, seen)) + (warm + MOLTEN * molten) * mix(0.45, 1.0, seen);
}
/** The air there, over dist metres that begin so many before the eye: brown, and thicker than anywhere else on board. */
vec3 yardAir(vec3 colour, float before, float dist) {
	float thick = min(1.0 - exp(-pow(dist / 78.0, 1.35)), 0.9);
	vec3 air = mix(vec3(0.2, 0.163, 0.127), vec3(0.105, 0.089, 0.073), smoothstep(30.0, 110.0, dist)) * (0.3 + 0.7 * uRoom) * (1.0 - 0.2 * uFew);
	// Round what is molten the dust itself is lit: as much of it as one looks through there.
	vec3 ray = (vWorld - cameraPosition) / max(length(vWorld - cameraPosition), 1e-3);
	vec3 to = uGlow - cameraPosition;
	float nearest = dot(to, ray) - before;
	float aside = sqrt(max(dot(to, to) - (nearest + before) * (nearest + before), 0.0) + 1.0);
	float lit = (atan((dist - nearest) / aside) + atan(nearest / aside)) / aside;
	return mix(colour, air * (1.0 + 0.4 * smoothstep(0.0, 11.0, vWorld.y - uFloor)), thick) + MOLTEN * 0.05 * max(lit, 0.0) * uMelt[0].w;
}
`;

/**
 * `rusted`: what has become of a face; `gone`: how far, 0 to 1. `at` in metres of the thing, `along` and `down` how
 * that changes to the next picture elements. The `slope` it answers is along the thing's own axes.
 */
export const yardRustGlsl = /* glsl */ `
${corrosionGlsl(corrosionWith("paintPeeling"), {
	...corrosionDefaults,
	weatheringAmount: 1,
	globalScale: 1.7,
	rustAmount: 0.68,
	peelContrast: 0.75,
	bumpStrength: 1.2,
	rustColorDeep: deep,
	rustColorBright: bright,
})}
/** Metres to a picture element (some ten metres off, and sixteen) between which its cracks, flakes and specks give way to its larger patterns alone. */
const vec2 AFAR = vec2(0.009, 0.014);
/**
 * The same with its larger patterns alone, at a small part of the cost, for what is far off or in the dark. They lie
 * where they do near by, and are as brown: the one passes into the other.
 */
Corroded stained(vec3 at, float upward, float hollow, float gone, float pixel, vec3 colour) {
	vec3 once = CORROSION_TURN * at / uGlobalScale;
	vec3 twice = CORROSION_TURN * once;
	vec4 broad = corrosionFields(once * 0.42, 1u);
	vec4 patchy = corrosionFields(twice * 1.7 + 1.2 * (broad.yzw - 0.5), 2u);
	vec4 small = corrosionFields(once * 6.8 + 1.1 * (patchy.yzw - 0.5), 3u);
	vec4 grain = vec4(0.5);
	float grainy = corrosionSeen(0.037 * uGlobalScale, pixel);
	if (grainy > 0.0) grain = mix(grain, corrosionFields(twice * 27.0 + 0.9 * (small.wyz - 0.5), 4u), grainy);
	float field = 0.5 + 1.9 * (0.42 * (broad.x - 0.5) + 0.32 * (patchy.x - 0.5) + 0.17 * (small.x - 0.5) + 0.07 * (grain.x - 0.5));
	float over = field - 1.05 + 1.1 * clamp(uRustAmount * smoothstep(0.05, 0.9, gone) * (1.0 + 0.5 * hollow + 0.2 * max(upward, 0.0)), 0.0, 1.0);
	float cover = smoothstep(-0.02, 0.02, over + 0.03 * (small.z - 0.5) + 0.02 * (grain.y - 0.5));
	float tone = 0.42 + 0.3 * (broad.z - 0.5) + 0.42 * (patchy.z - 0.5) + 0.42 * (small.z - 0.5) + 0.36 * (grain.z - 0.5) + 0.16 * (1.0 - smoothstep(0.06, 0.4, over));
	vec3 middle = sqrt(uRustColorDeep * uRustColorBright);
	vec3 rust = mix(uRustColorDeep * 0.7, uRustColorDeep, smoothstep(0.1, 0.32, tone));
	rust = mix(mix(rust, middle, smoothstep(0.3, 0.56, tone)), uRustColorBright, 0.9 * smoothstep(0.52, 0.86, tone));
	// The paint has gone dull, and is paler with age.
	vec3 paint = pow(colour, vec3(2.2));
	paint = mix(paint * (1.0 - gone * (0.09 + 0.3 * smoothstep(0.35, 0.75, small.y) + 0.2 * smoothstep(0.4, 0.75, grain.y))), vec3(0.4 * (paint.r + paint.g + paint.b) + 0.03), 0.1 * gone * (1.0 + patchy.y));
	return Corroded(pow(mix(paint, rust, cover), vec3(1.0 / 2.2)), 0.0, mix(0.38 + 0.2 * gone * (1.0 + patchy.y), 0.91, cover), vec3(0.0), 1.0, 1.0);
}
Corroded rusted(vec3 at, vec3 n, float h, float hollow, float gone, vec3 along, vec3 down, vec3 colour, float metal, float rough) {
	float pixel = corrosionPixel(along, down);
	float afar = smoothstep(AFAR.x, AFAR.y, pixel);
	Corroded plain;
	if (afar > 0.0) plain = stained(at, n.y, hollow, gone, pixel, colour);
	if (afar >= 1.0) return plain;
	// (Colours are here as they are to be seen, there as light is given back.)
	Corroded with = corrode(Corrodible(at, n, vec3(0.0, 1.0, 0.0), h, hollow, gone, pixel, vec3(0.0)), pow(colour, vec3(2.2)), metal, rough);
	with.colour = pow(max(with.colour, 0.0), vec3(1.0 / 2.2));
	if (afar <= 0.0) return with;
	return Corroded(mix(with.colour, plain.colour, afar), mix(with.metal, plain.metal, afar), mix(with.rough, plain.rough, afar), with.slope * (1.0 - afar), mix(with.open, plain.open, afar), 1.0);
}
/** 'n' bent as a surface rises along the thing's own axes, 'along' and 'down' being how those run over the picture. */
vec3 risen(vec3 n, vec3 slope, vec3 along, vec3 down, vec3 dx, vec3 dy) {
	vec3 r1 = cross(dy, n);
	vec3 r2 = cross(n, dx);
	float det = dot(dx, r1);
	return normalize(max(abs(det), 1e-9) * n - sign(det) * (dot(slope, along) * r1 + dot(slope, down) * r2));
}
`;
