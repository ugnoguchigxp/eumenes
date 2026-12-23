import { rockGlsl } from "../rocks/glsl";
import type { RockName } from "../rocks/kinds";
import { mossGlsl } from "../woodland/floor";

/** How bare rock has weathered, 0 to 1 each: moss on what faces up, turf on its ledges, and the sea's dark up to `tide` metres. */
export type Weathering = { moss: number; turf: number; tide: number };

const f = (n: number) => n.toFixed(2);

/** `vec3 bounced(vec3 n)`: the sunlight that the ground round about throws back at a face. Needs `common`. */
export const bounceGlsl = /* glsl */ `
vec3 bounced(vec3 n) {
	return uSunColour * vec3(1.0, 0.93, 0.8) * (uSunStrength * 0.28 * max(uSunDir.y, 0.0) * (0.9 - 0.6 * n.y));
}
`;

/**
 * Rock out in the land's weather, near by: `vec3 lit(Rock rock, vec3 world)` for ../rocks/three.ts and
 * ./three.ts. Needs `common`, `groundNoise`, `shadowGlsl` and `landLight`, and `uBase`, where the scene's
 * origin is on the land, so that the marks stay where they are.
 */
export const weatheringGlsl = ({ moss, turf, tide }: Weathering) => /* glsl */ `
${mossGlsl}
${bounceGlsl}
vec3 lit(Rock rock, vec3 world) {
	vec3 toEye = cameraPosition - world;
	float dist = length(toEye);
	vec3 view = toEye / dist;
	vec3 n = rock.normal;
	vec3 colour = rock.colour;
	float px = max(length(dFdx(world)), length(dFdy(world)));
	vec3 at = world + vec3(uBase.x, 0.0, uBase.y);
	float patchy = fbm2(at.xz * 0.9 + at.y * 0.7);
	float fluff = noise2(at.xz * 41.0 + at.y * 29.0);
	float mossy = clamp(${f(moss)} * smoothstep(0.1, 0.85, 0.8 * n.y + 1.9 * (patchy - 0.5) + 0.5 * (fluff - 0.5) + 0.7 * (noise2(at.xz * 7.0 + at.y * 5.0) - 0.5)), 0.0, 1.0);
	vec3 green = mix(mossDark, mossPale, 0.2 + 0.5 * fbm2(at.xz * 3.0 + at.y) + 0.35 * (fluff - 0.5) * (1.0 - smoothstep(0.004, 0.03, px)));
	colour = mix(colour, green, mossy);
${
	turf > 0
		? `	float grassy = ${f(turf)} * smoothstep(0.42, 0.75, n.y + 0.35 * (patchy - 0.5)) * smoothstep(${f(tide * 0.6 + 0.01)}, ${f(tide + 0.02)}, world.y);
	colour = mix(colour, mix(vec3(0.19, 0.28, 0.1), vec3(0.32, 0.37, 0.17), patchy) * (0.6 + 0.5 * fluff + 0.3 * noise2(at.xz * 11.0)), grassy);
`
		: ""
}${
	tide > 0
		? `	colour *= 1.0 - 0.52 * (1.0 - smoothstep(${f(tide * 0.45)}, ${f(tide)}, world.y + 3.0 * (patchy - 0.5)));
`
		: ""
}	// Dark streaks where water runs down, rust here and there, and lichen where it is dry.
	float streak = smoothstep(0.55, 0.8, noise2(vec2((at.x + at.z) * 0.9, at.y * 0.06))) * (1.0 - smoothstep(0.2, 0.5, abs(n.y)));
	colour *= 1.0 - 0.26 * streak;
	colour = mix(colour, colour * vec3(1.12, 0.98, 0.8), 0.5 * smoothstep(0.4, 0.65, fbm2(at.xz * 0.5 + at.y * 0.4 + 7.0)));
	float lichen = smoothstep(0.66, 0.74, noise2(at.xz * 4.0 + at.y * 5.0)) * smoothstep(0.4, 0.6, patchy);
	colour = mix(colour, vec3(0.55, 0.56, 0.47), 0.4 * lichen * (1.0 - mossy));
	vec3 light = (litWith(n, shadowAt(world, n)) + bounced(n)) * mix(0.62, 1.05, rock.open);
	return fogged(weathered(colour * light, n, view, light, 0.8), dist, view);
}
`;

export const cragVertex = /* glsl */ `
uniform vec2 uBase;
attribute vec4 aRock;
varying vec3 vWorld;
varying vec3 vPlace;
varying vec3 vNormal;
varying vec4 vRock;
void main() {
	vec4 world = modelMatrix * vec4(position, 1.0);
	vWorld = world.xyz;
	vPlace = world.xyz + vec3(uBase.x, 0.0, uBase.y);
	vNormal = normal;
	vRock = aRock;
	gl_Position = projectionMatrix * viewMatrix * world;
}
`;
/** Its rock is drawn so much finer than a single one's, whose marks are for something held near. */
const FINER = 1.9;
/** `soft`: how far a face's edges are rounded off, 0 to 1. */
export const cragFragment = (
	kind: RockName,
	soft: number,
	light: string,
) => /* glsl */ `
varying vec3 vWorld;
varying vec3 vPlace;
varying vec3 vNormal;
varying vec4 vRock;
${rockGlsl(kind)}
${light}
void main() {
	vec3 across = dFdx(vWorld);
	vec3 along = dFdy(vWorld);
	vec3 face = normalize(cross(across, along));
	vec3 own = normalize(vNormal);
	if (dot(face, own) < 0.0) face = -face;
	vec3 n = normalize(mix(face, own, ${f(soft)}));
	Rock rock = rockAt(vPlace * ${f(FINER)}, n, vRock.x * 0.35, floor(vRock.z + 0.5), vRock.w, max(length(across), length(along)) * ${f(FINER)});
	rock.colour *= vRock.y;
	gl_FragColor = vec4(lit(rock, vWorld), 1.0);
}
`;
