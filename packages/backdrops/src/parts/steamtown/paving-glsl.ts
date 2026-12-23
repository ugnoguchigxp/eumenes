import { floorFragmentOf } from "../megacity/floor-glsl";
import { LAMP_HIGH } from "./kinds";

/** Half the width of the carriageway's cobbles; beyond them a kerb, and slabs to the houses. */
const COBBLED = 3.75;
const KERB = 4.05;

/**
 * Worn cobbles in rows, a gutter and a kerb on either side, and a walk of large slabs. In a lane
 * (3) they go from house to house, and the gutter runs down the middle; by the canal (2) the bank
 * is laid with slabs; and on the square (6) they are laid in arcs.
 */
const cobbles = /* glsl */ `
Ground pavingAt(vec2 p, vec2 fw, float fine, float inward, float shut, float wall, float sort, bool road, float wet) {
	vec4 dirt = texture2D(uGrime, p / 3.3);
	vec4 broad = texture2D(uGrime, p / 17.0 + 0.31);
	float side = abs(p.y);
	float e = max(fw.x, fw.y);
	bool lane = sort > 2.5 && sort < 3.5;
	bool bank = sort > 1.5 && sort < 2.5 && inward > 1.75;
	// The square is laid in arcs, row behind row, but for a path of slabs along its lamps.
	bool arcs = sort > 5.5 && sort < 6.5 && (side < ${COBBLED} || inward > 5.2);
	bool walk = !lane && !arcs && (side > ${KERB} || bank && inward > 1.95);
	bool kerb = !lane && !arcs && !walk && (side > ${COBBLED} || bank);
	bool cobbled = !walk && !kerb;

	vec2 cell = walk ? vec2(0.95, 0.62) : kerb ? vec2(1.1, 0.3) : vec2(0.155, 0.235);
	vec2 q = p;
	if (kerb) q.y -= (bank ? 1.75 : ${COBBLED}) * sign(p.y);
	// No two cobbles are alike, and no row of them runs true.
	if (arcs) q.x += 0.62 * pow(1.3 * (fract(p.y / 1.3) - 0.5), 2.0);
	if (cobbled) q += (vec2(noise2(p * 2.1), noise2(p * 2.3 + 9.0)) - 0.5) * 0.07;
	q /= cell;
	if (walk) q.x += 0.5 * mod(floor(q.y), 2.0);
	if (cobbled) q.y += 0.5 * mod(floor(q.x), 2.0);
	vec2 id = floor(q);
	vec2 at = fract(q) - 0.5;
	float tone = hash(vec3(id, 3.0));
	float keep = 1.0 - smoothstep(0.35, 1.0, e / min(cell.x, cell.y) * 1.6);
	vec2 to = (0.5 - abs(at)) * cell;
	float seam = (1.0 - smoothstep(0.008, 0.014 + e, min(to.x, to.y))) * keep;

	vec3 colour = walk ? vec3(0.33, 0.315, 0.26) : kerb ? vec3(0.36, 0.34, 0.28) : mix(vec3(0.235, 0.225, 0.19), vec3(0.32, 0.28, 0.225), tone);
	colour *= (0.78 + 0.36 * tone) * (0.62 + 0.5 * dirt.r + 0.55 * (broad.r - 0.3));
	// (By lamplight the stone gives back more than by day, or it would be a black hole between the houses.)
	colour *= 1.0 + 1.1 * uLamps;
	float pool = smoothstep(0.46, 0.62, fbm2(p * vec2(0.32, 0.55) + 4.0) * 0.8 + 0.2 * broad.b) * smoothstep(0.15, 0.75, wet);
	float film = min(mix(0.55 + 0.3 * tone, 1.0, pool) * smoothstep(0.0, 0.55, wet), 1.0);
	float rough = mix(mix(0.5, 0.07 + 0.05 * tone, smoothstep(0.0, 0.6, wet)), 0.02, pool);
	// A cobble is round on top; the pools lie over it.
	vec2 dome = cobbled ? at * vec2(0.55, 0.5) * (1.0 - 0.75 * pool) : vec2(0.0);
	vec2 lean = (vec2(tone, hash(vec3(id, 8.0))) - 0.5) * 0.035;
	vec2 slope = (dome + lean) * keep + (dirt.gr - 0.5) * 0.05;
	colour *= 1.0 - 0.6 * seam;
	film *= 1.0 - 0.5 * seam;
	if (kerb) colour *= 1.0 - 0.5 * (1.0 - smoothstep(0.0, 0.03 + e, side - (bank ? 1.75 : ${COBBLED})));
	// The gutter is the last to dry.
	if (cobbled && !arcs && (lane ? side < 0.2 : side > ${COBBLED - 0.3} || sort > 1.5 && sort < 2.5 && inward > 1.45)) {
		colour *= 0.72;
		film = max(film, wet);
	}
	colour *= 1.0 - 0.3 * (1.0 - smoothstep(0.0, 0.7, wall));
	return Ground(colour, normalize(vec3(slope.x, 1.0, slope.y)), film, rough);
}
`;
export const pavingFragment = floorFragmentOf(cobbles, LAMP_HIGH);
