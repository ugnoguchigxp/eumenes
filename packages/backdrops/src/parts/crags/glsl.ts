import { rockGlsl } from "../rocks/glsl";
import type { RockName } from "../rocks/kinds";
import { mossGlsl } from "../woodland/floor";

/** How bare rock has weathered, 0 to 1 each: moss on what faces up, turf on its ledges, and the sea's dark up to `tide` metres. */
export type Weathering = { moss: number; turf: number; tide: number };

const f = (n: number) => n.toFixed(2);

/**
 * `vec3 bounced(vec3 n)`: the sunlight that the land round about throws back at a face, from the side more than from
 * elsewhere, so that a face in the shade still shows its shape. Needs `common`.
 */
export const bounceGlsl = /* glsl */ `
vec3 bounced(vec3 n) {
	float aside = dot(n, normalize(vec3(uSunDir.z, 0.45, -uSunDir.x)));
	return uSunColour * vec3(1.0, 0.93, 0.8) * (uSunStrength * 0.34 * smoothstep(-0.05, 0.6, uSunDir.y) * max(0.0, 0.8 - 0.45 * n.y + 0.6 * aside));
}
`;

/**
 * Rock out in the land's weather, near by: `vec3 lit(Rock rock, vec3 world)` for ../rocks/three.ts, and for
 * ./three.ts with the rock's shape without its edges, `grown`, which moss goes by: it grows across an edge; after `rockGlsl`. Needs `common`, `groundNoise`, `shadowGlsl` and `landLight`, and `uBase`, where the scene's
 * origin is on the land, so that the marks stay where they are.
 */
export const weatheringGlsl = ({ moss, turf, tide }: Weathering) => /* glsl */ `
${mossGlsl}
${bounceGlsl}
vec3 lit(Rock rock, vec3 world, vec3 grown) {
	vec3 toEye = cameraPosition - world;
	float dist = length(toEye);
	vec3 view = toEye / dist;
	vec3 n = rock.normal;
	vec3 colour = rock.colour;
	float px = max(length(dFdx(world)), length(dFdy(world)));
	vec3 at = world + vec3(uBase.x, 0.0, uBase.y);
	// (Noise in the round: laid on from above, it would run out into streaks on an upright face.)
	float patchy = 0.5 + 0.34 * rockNoise(at * 0.9).x + 0.2 * rockNoise(at * 2.3 + 5.0).x;
	float tufts = 0.5 + 0.5 * rockNoise(at * 7.0 + 11.0).x;
	float fluff = 0.5 + 0.5 * rockNoise(at * 37.0).x;
	float mossy = clamp(${f(moss)} * smoothstep(0.1, 0.85, 0.8 * grown.y + 2.3 * (patchy - 0.5) + 0.5 * (fluff - 0.5) + 1.0 * (tufts - 0.5)), 0.0, 1.0);
	vec3 green = mix(mossDark, mossPale, 0.45 + 0.4 * (tufts - 0.5) + 0.35 * (fluff - 0.5) * (1.0 - smoothstep(0.004, 0.03, px)));
	colour = mix(colour, green, mossy);
${
	turf > 0
		? `	float grassy = ${f(turf)} * smoothstep(0.42, 0.75, grown.y + 0.7 * (patchy - 0.5) + 0.3 * (tufts - 0.5)) * smoothstep(${f(tide * 0.6 + 0.01)}, ${f(tide + 0.02)}, world.y);
	colour = mix(colour, mix(vec3(0.19, 0.28, 0.1), vec3(0.32, 0.37, 0.17), patchy) * (0.6 + 0.5 * fluff + 0.3 * noise2(at.xz * 11.0)), grassy);
`
		: ""
}${
	tide > 0
		? `	colour *= 1.0 - 0.52 * (1.0 - smoothstep(${f(tide * 0.45)}, ${f(tide)}, world.y + 3.0 * (patchy - 0.5)));
`
		: ""
}	// Cracks along its beds and across them, each soon at its end.
	vec3 bent = at + 0.55 * vec3(rockNoise(at * 0.8 + 41.0).x, rockNoise(at * 0.7 + 43.0).x, rockNoise(at * 0.8 + 47.0).x) + 0.09 * rockNoise(at * 4.7).x;
	vec2 split = abs(fract(vec2(bent.y / 1.15, (bent.x + bent.z) / 1.9 + 0.37 * floor(bent.y / 1.15))) - 0.5) * vec2(1.15, 1.35);
	vec2 cracked = (1.0 - smoothstep(vec2(0.0), vec2(0.007 + 1.1 * px), split)) * smoothstep(0.12, 0.42, vec2(rockNoise(at * 0.9 + 53.0).x, rockNoise(at * 1.1 + 59.0).x));
	colour *= 1.0 - 0.42 * max(cracked.x, cracked.y) * (1.0 - smoothstep(0.012, 0.04, px)) * (1.0 - 0.7 * mossy);
	// Dark streaks where water runs down, rust here and there, and lichen where it is dry.
	float streak = smoothstep(0.55, 0.8, 0.5 + 0.5 * rockNoise(at * vec3(0.9, 0.06, 0.9) + 3.0).x) * (1.0 - smoothstep(0.2, 0.5, abs(n.y)));
	colour *= 1.0 - 0.26 * streak;
	colour = mix(colour, colour * vec3(1.12, 0.98, 0.8), 0.5 * smoothstep(0.4, 0.65, 0.5 + 0.5 * rockNoise(at * 0.5 + 7.0).x));
	float lichen = smoothstep(0.66, 0.74, 0.5 + 0.5 * rockNoise(at * 4.5 + 23.0).x) * smoothstep(0.4, 0.6, patchy);
	colour = mix(colour, vec3(0.55, 0.56, 0.47), 0.4 * lichen * (1.0 - mossy));
	vec3 light = (litWith(n, shadowAt(world, n)) + bounced(n)) * mix(0.62, 1.05, rock.open);
	return fogged(weathered(colour * light, n, view, light, 0.8), dist, view);
}
vec3 lit(Rock rock, vec3 world) {
	return lit(rock, world, rock.normal);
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
	gl_FragColor = vec4(lit(rock, vWorld, normalize(mix(own, n, 0.2))), 1.0);
}
`;
