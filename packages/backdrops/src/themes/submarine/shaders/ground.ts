import { rangeGlsl } from "../../../parts/mountains";
import { groundGlsl } from "../ground";
import { crustGlsl } from "../growth/crust-glsl";
import { gravelGlsl } from "../growth/gravel";
import { meadowGlsl } from "../growth/habitat";
import { Skin } from "../growth/kinds";
import { noiseGlsl } from "../noise";
import { litGlsl } from "../optics/glsl";
import { MEET } from "../relief";

const hills = rangeGlsl({ meet: MEET, reach: 1, none: 0 });

/**
 * The floor: a fine grid near the eye in a coarse one, both following the boat, raised by the same
 * formula the voyage uses (../ground.ts). The hills are read again for each picture element, finer
 * than the grid: that carries their ribs and gullies.
 */
export const groundShaders = {
	vertex: /* glsl */ `
${noiseGlsl}
${groundGlsl}
${hills}
uniform vec2 uGridAt;
/** The grid's step, and half its width where its rim goes down under the coarser one (0: it has none). */
uniform vec2 uGrid;
varying vec3 vWorld;
/** The slope of all the floor but the hills; how much of the hills stands; how deep the colour is. */
varying vec4 vFloor;
vec3 floorAt(vec2 p) {
	vec2 bed = bedAt(p);
	return vec3(bed.x + restAt(p, bed.y), hillsStand(p, bed.x), bed.y);
}
void main() {
	vec2 p = position.xz + uGridAt;
	vec3 here = floorAt(p);
	float hill = here.y > 0.0 ? massifs(p, vec2(uGrid.x, 0.0), vec2(0.0, uGrid.x)).x : 0.0;
	vec3 x = floorAt(p + vec2(0.6, 0.0));
	vec3 z = floorAt(p + vec2(0.0, 0.6));
	vFloor = vec4(vec2(x.x - here.x, z.x - here.x) / 0.6 + hill * vec2(x.y - here.y, z.y - here.y) / 0.6, here.y, here.z);
	vWorld = vec3(p.x, here.x + here.y * hill, p.y);
	if (uGrid.y > 0.0 && max(abs(position.x), abs(position.z)) > uGrid.y) vWorld.y -= 0.6;
	gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
}
`,
	fragment: /* glsl */ `
${noiseGlsl}
${litGlsl}
${groundGlsl}
${hills}
varying vec3 vWorld;
varying vec4 vFloor;
${meadowGlsl}
${gravelGlsl}
${crustGlsl}
/** Value noise with its slope. */
vec3 bumpy(vec2 p, uint seed) {
	vec2 i = floor(p);
	vec2 q = p - i;
	ivec2 c = ivec2(i);
	float a = hash2(c, seed);
	float b = hash2(c + ivec2(1, 0), seed);
	float d = hash2(c + ivec2(0, 1), seed);
	float e = hash2(c + ivec2(1, 1), seed);
	vec2 u = q * q * (3.0 - 2.0 * q);
	vec2 du = 6.0 * q * (1.0 - q);
	return vec3(a + (b - a) * u.x + (d - a) * u.y + (a - b - d + e) * u.x * u.y,
		du * vec2(b - a + (a - b - d + e) * u.y, d - a + (a - b - d + e) * u.x));
}
/** How much of a pattern this many metres long still shows. */
float shows(float wavelength, float footprint) {
	return 1.0 - smoothstep(0.18, 0.42, footprint / wavelength);
}
/** The mud's own roughness: low heaps, burrows and grit, how high (in x), and its slope. */
vec3 silty(vec2 p, float footprint) {
	vec3 a = bumpy(p / 3.7, uSeed + 21u);
	vec3 b = bumpy(p / 0.85 + 7.0, uSeed + 22u) * shows(0.85, footprint);
	vec3 c = bumpy(p / 0.21 + 3.0, uSeed + 23u) * shows(0.21, footprint);
	return vec3(0.4 * a.x + 0.35 * b.x + 0.25 * c.x, a.yz * 0.16 + b.yz * 0.26 + c.yz * 0.2);
}
/**
 * A crawler's trail, one in each square of 4 m at the most: a curving groove 5 cm wide (x), the
 * sand it has pushed up along both sides (y). Far off it is as faint as it is narrow beside a
 * picture element, or it would flicker, and farther still it is not worked out.
 */
vec2 trail(vec2 p, float footprint) {
	float near = 1.0 - smoothstep(0.05, 0.09, footprint);
	if (near <= 0.0) return vec2(0.0);
	vec2 q = p / 4.0;
	ivec2 cell = ivec2(floor(q));
	float own = hash2(cell, uSeed + 71u);
	vec2 at = (fract(q) - 0.5) * 4.0 - (vec2(hash2(cell, uSeed + 72u), hash2(cell, uSeed + 73u)) - 0.5) * 0.5;
	float turn = own * 6.2832;
	at = mat2(cos(turn), sin(turn), -sin(turn), cos(turn)) * at;
	float reach = mix(0.6, 1.4, hash2(cell, uSeed + 74u));
	float curve = (hash2(cell, uSeed + 79u) - 0.5) * 0.7;
	float soft = 0.006 + 0.5 * footprint;
	float arc = at.y - curve * at.x * at.x + 0.28 * curve;
	if (abs(at.x) >= reach || abs(arc) > 0.19 + soft) return vec2(0.0);
	// It wanders as it goes: an arc, and the small turns of one feeling its way.
	float off = abs(arc - 0.22 * (noise2(vec2(at.x * 2.1, own * 90.0), uSeed + 72u) - 0.5));
	float shown = (1.0 - smoothstep(reach * 0.6, reach, abs(at.x))) * min(1.0, 0.08 / footprint) * near;
	float groove = 1.0 - smoothstep(0.025 - soft, 0.025 + soft, off);
	float rim = smoothstep(0.02, 0.035 + soft, off) * (1.0 - smoothstep(0.045, 0.075 + soft, off));
	return vec2(groove, rim) * shown;
}
/**
 * The heaps burrowers have thrown up, thick in some places and none in others, a hole at the top
 * of some: how much of a hole is here (x), and the heap's slope.
 */
vec3 burrow(vec2 p) {
	vec2 q = p / 1.3;
	ivec2 cell = ivec2(floor(q));
	float own = hash2(cell, uSeed + 75u);
	if (own > 0.75 * smoothstep(0.3, 0.75, noise2(p * 0.17, uSeed + 76u))) return vec3(0.0);
	float wide = fract(own * 61.7);
	float size = mix(0.1, 0.32, wide * wide);
	vec2 at = (fract(q) - 0.5 - (vec2(hash2(cell, uSeed + 77u), hash2(cell, uSeed + 78u)) - 0.5) * 0.55) * 1.3;
	// Neither heap nor hole is round.
	at += (vec2(noise2(p * 11.0, uSeed + 81u), noise2(p * 11.0, uSeed + 82u)) - 0.5) * size * 0.6;
	float r = length(at) / size;
	if (r >= 1.0) return vec3(0.0);
	float open = step(0.45, fract(own * 217.3)) * (1.0 - smoothstep(0.1, 0.11 + 0.17 * fract(own * 33.1), r));
	return vec3(open, at / size * (-2.3 * (1.0 - r * r)));
}
/** A stone too small to be a part of its own: how much of one is here, the shade it throws about its foot, its own number, and how its sides fall. */
struct Pebble { float here; float shade; float own; vec2 falls; };
/** One at the most in each square of this many metres, where 'often' of the squares have one: angular, higher in the middle. */
Pebble pebble(vec2 p, float wide, float often, uint seed) {
	vec2 q = p / wide;
	ivec2 cell = ivec2(floor(q));
	float own = hash2(cell, seed);
	if (own >= often) return Pebble(0.0, 0.0, 0.0, vec2(0.0));
	float mark = fract(own * 97.0);
	float size = mix(0.08, 0.26, hash2(cell, seed + 1u) * mark);
	vec2 at = q - vec2(cell) - vec2(0.3) - 0.4 * vec2(hash2(cell, seed + 2u), hash2(cell, seed + 3u));
	float turn = own * 60.0;
	mat2 turned = mat2(cos(turn), sin(turn), -sin(turn), cos(turn));
	at = turned * at * vec2(0.75, 1.0) / size;
	// Six sides, one of them broken off nearer the middle.
	vec2 a = abs(at);
	float r = max(max(a.x * 0.87 + a.y * 0.5, a.y), (at.x - at.y) * mix(0.7, 1.1, mark));
	vec2 side = r > a.y ? vec2(0.87 * sign(at.x), 0.5 * sign(at.y)) : vec2(0.0, sign(at.y));
	return Pebble(1.0 - smoothstep(0.88, 1.0, r), 1.0 - smoothstep(0.95, 1.3, r), mark, side * turned * smoothstep(0.3, 0.55, r));
}
/** Four sizes of roughness on a rock face: how high (in x), and its slope. */
vec3 rough(vec2 p, float footprint) {
	vec3 a = bumpy(p / 5.3, uSeed + 5u);
	vec3 b = bumpy(p / 1.9 + 7.0, uSeed + 6u) * shows(1.9, footprint);
	vec3 c = bumpy(p / 0.62 + 3.0, uSeed + 8u) * shows(0.62, footprint);
	vec3 d = bumpy(p / 0.17 + 5.0, uSeed + 10u) * shows(0.17, footprint);
	// The middle ones crease where they turn: broken rock, not waves.
	float crease = b.x > 0.5 ? -1.0 : 1.0;
	return vec3(0.4 * a.x + 0.32 * (1.0 - abs(2.0 * b.x - 1.0)) + 0.2 * c.x + 0.1 * d.x, a.yz * 0.42 + b.yz * 0.62 * crease + c.yz * 0.4 + d.yz * 0.24);
}
void main() {
	if (uBreach > 0.5 && aboveLine(vWorld - uEye) > 0.0) discard;
	vec2 p = vWorld.xz;
	// Read here, before any branch.
	vec3 worldX = dFdx(vWorld);
	vec3 worldY = dFdy(vWorld);
	vec2 dx = worldX.xz;
	vec2 dy = worldY.xz;
	float footprint = max(length(dx), length(dy));
	vec4 hill = vFloor.z > 0.0 ? massifs(p, dx, dy) * vFloor.z : vec4(0.0);
	vec2 slope = vFloor.xy + hill.yz;
	vec3 n = normalize(vec3(-slope.x, 1.0, -slope.y));
	float deep = vFloor.w;
	float down = -vWorld.y;
	// The roughness, laid flat on what lies flat and upright on what stands.
	bool acrossX = abs(n.x) > abs(n.z);
	float lies = smoothstep(0.42, 0.72, n.y);
	vec3 top = lies > 0.0 ? rough(p, footprint) : vec3(0.0);
	vec3 wall = lies < 1.0 ? rough(acrossX ? vWorld.zy : vWorld.xy, footprint) : vec3(0.0);
	float height = mix(wall.x, top.x, lies);
	vec3 bend = mix(acrossX ? vec3(0.0, wall.z, wall.y) : vec3(wall.y, wall.z, 0.0), vec3(top.y, 0.0, top.z), lies);
	// Rock stands bare where it is too steep for mud to lie, and on the ribs before it does in the gullies.
	float bare = 1.0 - smoothstep(0.79, 0.85, n.y + 0.36 * (0.5 - height) - 0.03 * clamp(hill.w, -3.0, 3.0));
	vec3 silt = bare < 1.0 ? silty(p, footprint) : vec3(0.0);
	// What lives in the sand and the mud leaves its marks where it lies flat.
	float soft = (1.0 - bare) * lies;
	// (Past 'shows' there is nothing left of a heap.)
	vec3 heap = soft > 0.0 && footprint < 0.126 ? burrow(p) * soft * shows(0.3, footprint) : vec3(0.0);
	vec2 crawled = soft > 0.0 ? trail(p, footprint) * soft : vec2(0.0);
	silt.yz += heap.yz;
	bend = mix(vec3(silt.y, 0.0, silt.z), bend, bare);
	vec3 rn = normalize(n - (bend - dot(bend, n) * n));

	// Sand in the shallows, mud in the deep; ripples the swell has left on the sand.
	float grain = silt.x;
	vec3 sand = mix(vec3(0.55, 0.5, 0.4), vec3(0.222, 0.208, 0.188), deep) * (0.66 + 0.6 * grain);
	sand *= 0.74 + 0.42 * fbm2(mat2(0.8, 0.6, -0.6, 0.8) * p * 0.4, uSeed + 25u);
	float swept = (1.0 - bare) * (1.0 - deep) * shows(0.9, footprint) * (1.0 - smoothstep(20.0, 60.0, down) * 0.7);
	if (swept > 0.02) {
		float phase = p.x * 5.6 + p.y * 2.2 + 5.0 * noise2(p * 0.23, uSeed + 11u) + 2.0 * noise2(p * 0.9, uSeed + 12u);
		rn = normalize(rn - vec3(0.93, 0.0, 0.37) * cos(phase) * 0.2 * swept);
		sand *= 1.0 + 0.07 * sin(phase) * swept;
	}
	// The sea grass's floor, where the blades that stand on it are too far off or too thin to be seen.
	if (bare < 1.0 && down > 3.0 && down < 40.0)
		sand = mix(sand, vec3(0.23, 0.3, 0.17) * (0.7 + 0.6 * grain), meadowAt(p, down, lies) * 0.8);
	sand *= (1.0 - 0.2 * crawled.x + 0.13 * crawled.y) * (1.0 - 0.42 * heap.x);
	// The rock's beds, pale and dark, tilted and broken; darker in the deep, where it is crusted black.
	float bed = vWorld.y * 0.62 + p.x * 0.07 - p.y * 0.05 + 2.6 * height;
	float beds = noise2(vec2(bed, 3.5), uSeed + 13u) * 0.65 + noise2(vec2(bed * 3.1, 9.5), uSeed + 14u) * 0.35 * shows(1.0, footprint);
	// Pocked and stained close by.
	vec2 on = mat2(0.8, 0.6, -0.6, 0.8) * (lies > 0.5 ? p : acrossX ? vWorld.zy : vWorld.xy) + 0.9 * height;
	float stained = (0.55 * noise2(on * 1.7 + 1.3 * noise2(on * 3.1, uSeed + 44u), uSeed + 43u) + 0.45 * noise2(on * 6.3, uSeed + 45u)) * shows(0.3, footprint);
	vec3 rock = mix(vec3(0.34, 0.315, 0.285), vec3(0.62, 0.57, 0.5), smoothstep(0.3, 0.7, beds)) * (0.66 + 0.6 * height) * (1.0 - 0.26 * smoothstep(0.42, 0.75, stained));
	rock = mix(rock, rock * vec3(0.9, 0.9, 0.94), deep);
	// Hard beds stand out in ledges, dark under each.
	float ledge = fract(bed * 0.41 + 0.8 * beds);
	float stands = bare * (1.0 - lies) * shows(2.4, footprint);
	rock *= 1.0 - 0.5 * smoothstep(0.72, 0.97, ledge) * stands;
	rn = normalize(rn + vec3(0.0, 0.55 * (1.0 - smoothstep(0.0, 0.16, ledge)) - 0.35 * smoothstep(0.72, 0.97, ledge), 0.0) * stands);
	// Grown over as the parts are: thickest and brightest where the sun reaches, sparse in the deep.
	if (bare > 0.03) {
		// The face it is read on, the choice frayed by the rock's own roughness.
		bool flatly = lies + 0.6 * (height - 0.5) > 0.5;
		vec2 at = flatly ? p : acrossX ? vWorld.zy : vWorld.xy;
		mat2 along = flatly ? mat2(dx, dy) : acrossX ? mat2(worldX.zy, worldY.zy) : mat2(worldX.xy, worldY.xy);
		float depth = down + 24.0 * (height - 0.5);
		float amount = depth < 45.0 ? 0.8 : depth < 200.0 ? 0.5 : 0.3;
		float skin = depth < 45.0 ? ${Skin.shallow.toFixed(1)} : depth < 200.0 ? ${Skin.sponge.toFixed(1)} : ${Skin.deep.toFixed(1)};
		vec3 on = rn;
		rock = skinned(rock, on, at, amount, skin, down, mat2x3(worldX, worldY), along);
		rn = normalize(mix(rn, on, bare));
	}
	vec3 albedo = mix(sand, rock, bare);
	// Grit and small stones on what lies flat, thick in some places and none in others: the larger
	// ones that lie there are parts (../growth/lay-stone.ts).
	float thick = (1.0 - bare) * lies > 0.02 ? gravelAt(p) : 0.0;
	for (int k = 0; k < 3; k++) {
		float wide = k == 0 ? 0.95 : k == 1 ? 0.31 : 0.13;
		float seen = shows(wide * 0.8, footprint) * smoothstep(0.0, 0.3, (1.0 - bare) * lies);
		if (thick * seen < 0.02) continue;
		Pebble it = pebble(p + float(k) * 3.7, wide, 0.8 * thick, uSeed + 51u + uint(k) * 7u);
		if (it.shade <= 0.0) continue;
		vec3 kind = mix(mix(vec3(0.5, 0.47, 0.41), vec3(0.34, 0.31, 0.28), it.own), mix(vec3(0.27, 0.25, 0.24), vec3(0.46, 0.43, 0.4), it.own), deep);
		albedo = mix(albedo * (1.0 - 0.2 * it.shade * seen), kind, it.here * seen * 0.85);
		rn = normalize(rn + vec3(it.falls.x, 0.0, it.falls.y) * it.here * seen * mix(0.4, 0.8, deep));
	}
	// Less light comes down between the hills than on their crests.
	albedo *= 0.66 + 0.34 * smoothstep(-3.5, 1.5, hill.w);

	vec3 emit = vec3(0.0);
	for (int i = 0; i < 2; i++) {
		int mode = int(uGround0[i].w + 0.5);
		if (uGround0[i].w < 0.5 || mode == 2) continue;
		vec2 d = p - uGround0[i].xy;
		float r = length(d);
		if (mode == 1 && r < 80.0) {
			// Dark basalt on the cone; molten rock in the crater and in cracks near the top.
			albedo = mix(albedo, vec3(0.22, 0.2, 0.19) * (0.7 + 0.6 * height), 1.0 - smoothstep(50.0, 80.0, r));
			float flow = fbm2(p * 0.18 + vec2(uTime * 0.02, -uTime * 0.015), uSeed + 9u);
			float crater = 1.0 - smoothstep(9.0, 13.0, r);
			float crack = smoothstep(0.84, 0.95, ridge2(p * 0.12, uSeed + 3u)) * (1.0 - smoothstep(16.0, 40.0, r));
			// Rivers of lava down the flanks from the rim, dimming as they cool.
			float angle = atan(d.y, d.x) / 6.2832 + fbm2(p * 0.05, uSeed + 4u) * 0.35;
			float channel = abs(fract(angle * 7.0) - 0.5);
			float river = (1.0 - smoothstep(0.0, 0.06, channel)) * (1.0 - smoothstep(14.0, 52.0, r)) * step(0.45, noise2(vec2(floor(angle * 7.0), 1.0), uSeed + 7u));
			float glow = crater * (0.45 + 0.5 * flow) + crack * 0.5 + river * (0.5 + 0.4 * flow);
			emit = vec3(0.98, 0.52, 0.3) * glow * (0.9 + 0.1 * sin(uTime * 0.4));
		} else if (mode == 3) {
			float along = dot(d, uGround2[i].xy);
			float across = -d.x * uGround2[i].y + d.y * uGround2[i].x;
			float e = length(vec2(along - clamp(along, -60.0, 0.0), across));
			albedo = mix(albedo, vec3(0.24, 0.23, 0.24), 1.0 - smoothstep(2.0, 8.0, e));
		}
	}
	gl_FragColor = vec4(lightWater(albedo, rn, vWorld, emit), 1.0);
}
`,
};
