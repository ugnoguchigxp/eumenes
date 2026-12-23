import { floorFragmentOf } from "../megacity/floor-glsl";
import { pavingGlsl, surfaceGlsl } from "../paths/surfaces";
import { GRIME } from "../megacity/grime";
import { LAID } from "./grain";
import { LAMP_HIGH } from "./kinds";

/** Half the width of the carriageway; beyond it a kerb, and a walk to the houses. */
const ROAD = 3.75;
const KERB = 4.05;

/**
 * The square's (6): small cobbles laid in arcs, row behind row, a path of slabs along its lamps, and a
 * kerb and a walk of slabs before the houses.
 */
const square = /* glsl */ `
/** How the grain of stone leans, along and across, its grit and its pits (./grain.ts). */
uniform sampler2D uGrain;
Ground squareAt(vec2 p, vec2 fw, float inward, float wall, float wet) {
	vec4 dirt = texture2D(uGrime, p / 3.3);
	vec4 broad = texture2D(uGrime, p / 17.0 + 0.31);
	float side = abs(p.y);
	float e = max(fw.x, fw.y);
	bool arcs = side < ${ROAD} || inward > 5.2;
	bool walk = !arcs && side > ${KERB};
	bool kerb = !arcs && !walk;

	vec2 cell = walk ? vec2(0.95, 0.62) : kerb ? vec2(1.1, 0.3) : vec2(0.155, 0.235);
	vec2 q = p;
	if (kerb) q.y -= ${ROAD} * sign(p.y);
	// No two cobbles are alike, and no row of them runs true.
	if (arcs) q += vec2(0.62 * pow(1.3 * (fract(p.y / 1.3) - 0.5), 2.0), 0.0) + (vec2(noise2(p * 2.1), noise2(p * 2.3 + 9.0)) - 0.5) * 0.07;
	q /= cell;
	if (walk) q.x += 0.5 * mod(floor(q.y), 2.0);
	if (arcs) q.y += 0.5 * mod(floor(q.x), 2.0);
	vec2 id = floor(q);
	vec2 at = fract(q) - 0.5;
	float tone = hash(vec3(id, 3.0));
	// Each stone's own tone goes into the whole before the stones do, or from afar they would glitter.
	float small = e / min(cell.x, cell.y);
	float keep = 1.0 - smoothstep(0.2, 0.62, small);
	float own = (tone - 0.5) * (1.0 - smoothstep(0.1, 0.45, small));
	float near = 1.0 - smoothstep(0.003, 0.014, e);
	vec4 grit = near > 0.0 ? textureLod(uGrain, p / ${LAID.toFixed(2)}, log2(max(e * ${(GRIME / LAID).toFixed(1)}, 1.0))) : vec4(0.5, 0.5, 0.5, 0.0);
	vec2 to = (0.5 - abs(at)) * cell;
	// Worn round at the corners, and sand in the joints.
	float edge_ = arcs ? min(min(to.x, to.y), 0.6 * (to.x + to.y) - 0.012) : min(to.x, to.y);
	float seam = (1.0 - smoothstep(0.004, 0.012 + e, edge_)) * keep;

	vec3 colour = walk ? vec3(0.33, 0.315, 0.26) : kerb ? vec3(0.36, 0.34, 0.28) : mix(vec3(0.255, 0.25, 0.225), vec3(0.3, 0.268, 0.22), 0.5 + own);
	colour *= (0.96 + (arcs ? 0.5 : 0.36) * own) * (1.0 + ((grit.b - 0.5) * 0.5 - 0.35 * grit.a) * near) * (0.62 + 0.5 * dirt.r + 0.55 * (broad.r - 0.3));
	colour *= 1.0 + 0.55 * uLamps;
	float pool = poolAt(p, broad.b, wet);
	float film = min(mix(0.55 + 0.3 * tone, 1.0, pool) * smoothstep(0.0, 0.55, wet), 1.0);
	float rough = mix(mix(0.5, 0.07 + 0.05 * tone, smoothstep(0.0, 0.6, wet)), 0.02, pool);
	// A cobble is round on top; the pools lie over it.
	vec2 dome = arcs ? at * vec2(0.55, 0.5) * (1.0 - 0.75 * pool) : vec2(0.0);
	vec2 lean = (vec2(tone, hash(vec3(id, 8.0))) - 0.5) * 0.035;
	vec2 slope = (dome + lean) * keep + (dirt.gr - 0.5) * 0.05;
	colour = mix(colour, vec3(0.105, 0.098, 0.08) * (0.7 + 0.6 * dirt.r) * (1.0 + 0.55 * uLamps), 0.72 * seam);
	slope += (grit.rg - 0.5) * 0.3 * near * (1.0 - pool);
	if (arcs) {
		// Rounded by the wheels: each has its light and its shade in the sun, and is darker towards its joints.
		vec2 way = wayAt(p.x);
		float sunward = dot(slope.x * way + slope.y * vec2(-way.y, way.x), uSunDir.xz) / max(uSunDir.y, 0.3);
		colour *= 1.0 + clamp(1.5 * sunward, -0.4, 0.35) * min(uSunlight.r, 1.0);
		colour *= mix(0.97, 1.1 - 0.75 * dot(at, at), keep);
	}
	film *= 1.0 - 0.5 * seam;
	if (kerb) colour *= 1.0 - 0.5 * (1.0 - smoothstep(0.0, 0.03 + e, side - ${ROAD}));
	colour *= 1.0 - 0.3 * (1.0 - smoothstep(0.0, 0.7, wall));
	return Ground(colour, normalize(vec3(slope.x, 1.0, slope.y)), film, rough);
}
`;

/**
 * Everywhere else hewn stones from house to house, the same as a stone path's (../paths/surfaces.ts),
 * and what a town does to them: a kerb and a gutter on either side, but in a lane (3), where the
 * gutter runs down the middle; by the canal (2) the kerb is the bank's. Moss keeps to the walls and
 * the gutters.
 */
const hewn = /* glsl */ `
/** 0 to 1: how far the rain stands there. */
float poolAt(vec2 p, float broad, float wet) {
	return smoothstep(0.46, 0.62, fbm2(p * vec2(0.32, 0.55) + 4.0) * 0.8 + 0.2 * broad) * smoothstep(0.15, 0.75, wet);
}
${square}
Ground pavingAt(vec2 p, vec2 fw, float near, float inward, float shut, float wall, float sort, bool road, float wet) {
	if (sort > 5.5 && sort < 6.5) return squareAt(p, fw, inward, wall, wet);
	lookFrom(p);
	vec4 dirt = texture2D(uGrime, p / 3.3);
	vec4 broad = texture2D(uGrime, p / 17.0 + 0.31);
	float side = abs(p.y);
	bool lane = sort > 2.5 && sort < 3.5;
	bool bank = sort > 1.5 && sort < 2.5 && inward > 1.75;
	bool walk = !lane && (side > ${KERB} || bank && inward > 1.95);
	bool kerb = !lane && !walk && (side > ${ROAD} || bank);
	float off = side - (bank ? 1.75 : ${ROAD});
	float gutter = lane ? 1.0 - smoothstep(0.12, 0.3, side) : kerb || walk ? 0.0 : smoothstep(-0.4, -0.2, off);

	// (The rows of the walk do not run on from the road's.)
	vec2 q = walk ? p + vec2(0.17, 0.3) : p;
	float untrodden = max(1.0 - smoothstep(0.1, 1.2, wall), 0.6 * gutter);
	Surface stone;
	if (kerb) {
		vec3 hewn = vec3(0.47, 0.46, 0.43) * (0.9 + 0.2 * noise2(p * 7.0)) * (1.0 - 0.5 * joints(p.x, 1.1, 0.006, ds));
		stone = Surface(hewn * (1.0 - 0.5 * (1.0 - smoothstep(0.0, 0.03 + du, off))), vec2(0.0), 0.0, 0.7, 0.0);
	} else stone = stonesPaving(q, q.y, untrodden);

	// The town's soot, and its warm light thrown from wall to wall.
	// (Darker than in the open country, and one stone more unlike the next.)
	vec3 colour = pow(stone.colour / 0.44, vec3(2.1));
	colour = mix(vec3(dot(colour, vec3(0.33))), colour, 0.6) * vec3(0.192, 0.184, 0.162) * (0.66 + 0.42 * dirt.r + 0.5 * (broad.r - 0.3));
	colour *= (walk ? 1.1 : 1.0) * (1.0 - 0.22 * gutter) * (1.0 - 0.3 * (1.0 - smoothstep(0.0, 0.7, wall)));
	// (By lamplight the stone gives back more than by day, or it would be a black hole between the houses.)
	colour *= 1.0 + 0.55 * uLamps;
	float pool = poolAt(p, broad.b, wet);
	// The joints drink the rain; the gutter is the last to dry, and the pools lie over it all.
	float film = min(mix(0.45 + 0.6 * stone.mirror * (0.7 + 0.5 * dirt.g), 1.0, pool) * smoothstep(0.0, 0.55, wet), 1.0);
	film = max(film, wet * gutter);
	float rough = mix(mix(0.5, 0.035 + 0.04 * dirt.b, smoothstep(0.0, 0.6, wet)), 0.02, pool);
	// In the sun every edge has its light and its shade.
	vec2 slope = -stone.tilt * mix(1.0, 0.7, smoothstep(0.0, 0.5, wet)) * (1.0 - 0.75 * pool) + (dirt.gr - 0.5) * 0.014;
	vec2 way = wayAt(p.x);
	float sunward = dot(slope.x * way + slope.y * vec2(-way.y, way.x), uSunDir.xz) / max(uSunDir.y, 0.3);
	colour *= 1.0 + clamp(1.6 * sunward, -0.45, 0.45) * min(uSunlight.r, 1.0);
	return Ground(colour, normalize(vec3(slope.x, 1.0, slope.y)), film, rough);
}
`;
export const pavingFragment = floorFragmentOf(
	`${surfaceGlsl}${pavingGlsl.stones}${hewn}`,
	LAMP_HIGH,
	true,
);
