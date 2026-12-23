/** The sun in the ring: it comes in by the ceilings' glass, and as the ring turns its light goes over the floor and the walls once a turn. */
import {
	AREA,
	RADIUS,
	SHAFT,
	ceilings,
	dims,
	districts,
	skylights,
	type Area,
	type District,
} from "./kinds";

/** The way to the sun, in the ring's own turning frame: x the way on, y up to the axis, z to the right. */
export const SUNWARD = [0.35, 0.75, -0.3] as const;

/** The glass lies so many metres over the ceiling. */
const OVER = 0.5;
/** Of what comes down in the wood its trees let so much through. */
const THROUGH = 0.6;

const smooth = (from: number, to: number, x: number) => {
	const t = Math.min(1, Math.max(0, (x - from) / (to - from)));
	return t * t * (3 - 2 * t);
};
/** 0 to 1: how much of the sun comes down there once the ring has turned `by` against the stars, its place round it reckoned in. The ribs' shadows are left out. */
export function sunOn(
	{ from, district, open }: Pick<Area, "district" | "open"> & { from: number },
	[s, u, h]: readonly [number, number, number],
	by: number,
) {
	const length = Math.hypot(...SUNWARD);
	const [c, t] = [Math.cos(by), Math.sin(by)];
	const [x, y, z] = [
		(SUNWARD[0] * c + SUNWARD[1] * t) / length,
		(SUNWARD[1] * c - SUNWARD[0] * t) / length,
		SUNWARD[2] / length,
	];
	if (y < 0.12) return 0;
	const { half, aside } = skylights[district];
	const way = (ceilings[district] + OVER - h) / y;
	const [on, across] = [s - from + x * way, u + z * way - open * aside];
	// (In the lifts' hall there is the shaft.)
	const shaft = Math.max(Math.abs(on - AREA / 2), Math.abs(across));
	if (district === "lift" && shaft < SHAFT + 0.3) return 0;
	return (
		(dims[district] ?? 1) *
		(district === "woods" ? THROUGH : 1) *
		smooth(0.12, 0.4, y) *
		smooth(half + 0.5, half - 0.5, Math.abs(across)) *
		smooth(0, 1.5, on) *
		smooth(AREA, AREA - 1.5, on)
	);
}

/** (More than one of the shaders' parts asks for it.) */
export const sunGlsl = /* glsl */ `
#ifndef SUNWARD
#define SUNWARD
/** How far the ring has turned, and how far round it the eye is, in radians. */
uniform vec2 uAround;
/** The way to the sun once this view has turned so far against the stars. */
vec3 sunAt(float turn) {
	vec2 cs = vec2(cos(turn), sin(turn));
	vec3 sun = normalize(vec3(${SUNWARD.join(", ")}));
	return vec3(sun.x * cs.x + sun.y * cs.y, -sun.x * cs.y + sun.y * cs.x, sun.z);
}
#endif
`;

const f = (n: number) => n.toFixed(2);
const glass = (district: District) => {
	const { half, aside } = skylights[district];
	return `vec3(${f(ceilings[district] + OVER)}, ${f(half)}, ${f(aside)})`;
};
/**
 * `sunThrough`: what of the sun falls on a face there. One follows the way to the sun up to the
 * ceiling: there it is glass or it is not, and its ribs throw their shadows. No light comes from
 * beyond a bulkhead. Needs `sectionAt`, `aheadOf` (../megacity/light-glsl.ts) and `districtOf`.
 */
export const sunlightGlsl = /* glsl */ `
${sunGlsl}
/** The sun's light behind the glass, which is darkened by night. */
uniform vec3 uSunIn;
/** Of each district's glass: how high it lies, half its width, and its middle towards the open side. */
const vec3 GLASS[${districts.length}] = vec3[](${districts.map(glass).join(", ")});
/** The shadow of a bar half as wide as thin, off from its middle; its edge is as soft as the sun is wide from there. */
float barred(float off, float thin, float soft) {
	return smoothstep(thin + soft, max(thin - soft, 0.0), abs(off)) * min(1.0, 1.6 * thin / soft);
}
vec3 sunThrough(float s, float u, float h, vec3 face) {
	if (uSunIn.r <= 0.0) return vec3(0.0);
	vec3 sun = sunAt(uAround.x + uAround.y + aheadOf(s) / ${RADIUS.toFixed(1)});
	float facing = dot(face, sun);
	if (sun.y < 0.12 || facing <= 0.0) return vec3(0.0);
	vec4 section = sectionAt(s);
	int k = districtOf(section.w);
	vec3 over = GLASS[k];
	if (h > over.x) return vec3(0.0);
	float t = (over.x - h) / sun.y;
	float soft = 0.05 + 0.005 * t + 0.0016 * length(cameraPosition - vWorld);
	float across = u + sun.z * t - over.z * sign(section.w);
	float within = smoothstep(over.y + soft, over.y - soft, abs(across));
	if (within <= 0.0) return vec3(0.0);
	float from = floor(s / ${AREA}.0) * ${AREA}.0;
	float on = s + sun.x * t - from;
	within *= smoothstep(0.7 - soft, 0.7 + soft, on) * smoothstep(${AREA}.0 - 0.7 + soft, ${AREA}.0 - 0.7 - soft, on);
	// (In the lifts' hall there is the shaft.)
	if (k == ${districts.indexOf("lift")}) within *= 1.0 - step(abs(on - ${f(AREA / 2)}), ${f(SHAFT + 0.3)}) * step(abs(across), ${f(SHAFT + 0.3)});
	float rib = mod(on + 6.0, 12.0) - 6.0;
	within *= (1.0 - barred(rib, 0.15, soft)) * (1.0 - 0.8 * barred(6.0 - abs(rib), 0.06, soft));
	if (k == ${districts.indexOf("woods")}) within *= ${f(THROUGH)};
	return uSunIn * SHARE[k] * within * facing * smoothstep(0.12, 0.4, sun.y);
}
`;
