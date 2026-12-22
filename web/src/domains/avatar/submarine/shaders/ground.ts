import { rangeGlsl } from "../../mountains";
import { groundGlsl } from "../ground";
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
/** Three sizes of roughness on a rock face: how high (in x), and its slope. */
vec3 rough(vec2 p, float footprint) {
	vec3 a = bumpy(p / 5.3, uSeed + 5u);
	vec3 b = bumpy(p / 1.9 + 7.0, uSeed + 6u) * shows(1.9, footprint);
	vec3 c = bumpy(p / 0.62 + 3.0, uSeed + 8u) * shows(0.62, footprint);
	// The middle ones crease where they turn: broken rock, not waves.
	float crease = b.x > 0.5 ? -1.0 : 1.0;
	return vec3(0.45 * a.x + 0.35 * (1.0 - abs(2.0 * b.x - 1.0)) + 0.2 * c.x, a.yz * 0.42 + b.yz * 0.62 * crease + c.yz * 0.32);
}
void main() {
	if (uBreach > 0.5 && aboveLine(vWorld - uEye) > 0.0) discard;
	vec2 p = vWorld.xz;
	vec2 dx = dFdx(p);
	vec2 dy = dFdy(p);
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
	float bare = 1.0 - smoothstep(0.735, 0.79, n.y + 0.34 * (0.5 - height) - 0.03 * clamp(hill.w, -3.0, 3.0));
	vec3 silt = bare < 1.0 ? silty(p, footprint) : vec3(0.0);
	bend = mix(vec3(silt.y, 0.0, silt.z), bend, bare);
	vec3 rn = normalize(n - (bend - dot(bend, n) * n));

	// Sand in the shallows, mud in the deep; ripples the swell has left on the sand.
	float grain = silt.x;
	vec3 sand = mix(vec3(0.76, 0.71, 0.6), vec3(0.56, 0.53, 0.485), deep) * (0.72 + 0.5 * grain);
	sand *= 0.9 + 0.2 * fbm2(mat2(0.8, 0.6, -0.6, 0.8) * p * 0.4, uSeed + 25u);
	float swept = (1.0 - bare) * (1.0 - deep) * shows(0.9, footprint) * (1.0 - smoothstep(20.0, 60.0, down) * 0.7);
	if (swept > 0.02) {
		float phase = p.x * 5.6 + p.y * 2.2 + 5.0 * noise2(p * 0.23, uSeed + 11u) + 2.0 * noise2(p * 0.9, uSeed + 12u);
		rn = normalize(rn - vec3(0.93, 0.0, 0.37) * cos(phase) * 0.2 * swept);
		sand *= 1.0 + 0.07 * sin(phase) * swept;
	}
	// The rock's beds, pale and dark, tilted and broken; darker in the deep, where it is crusted black.
	float bed = vWorld.y * 0.62 + p.x * 0.07 - p.y * 0.05 + 2.6 * height;
	float beds = noise2(vec2(bed, 3.5), uSeed + 13u) * 0.65 + noise2(vec2(bed * 3.1, 9.5), uSeed + 14u) * 0.35 * shows(1.0, footprint);
	vec3 rock = mix(vec3(0.34, 0.315, 0.285), vec3(0.62, 0.57, 0.5), smoothstep(0.25, 0.75, beds)) * (0.66 + 0.6 * height);
	rock = mix(rock, rock * vec3(0.9, 0.9, 0.94), deep);
	// Hard beds stand out in ledges, dark under each.
	float ledge = fract(bed * 0.41 + 0.8 * beds);
	float stands = bare * (1.0 - lies) * shows(2.4, footprint);
	rock *= 1.0 - 0.5 * smoothstep(0.72, 0.97, ledge) * stands;
	rn = normalize(rn + vec3(0.0, 0.55 * (1.0 - smoothstep(0.0, 0.16, ledge)) - 0.35 * smoothstep(0.72, 0.97, ledge), 0.0) * stands);
	// Where the sun reaches it is overgrown: olive turf, and crusts of mauve and rust.
	float sunlit = 1.0 - smoothstep(18.0, 75.0, down);
	if (sunlit > 0.0) {
		float grown = noise2(p * 0.31 + vWorld.y * 0.2, uSeed + 15u);
		float crust = noise2(p * 0.83 - vWorld.y * 0.6, uSeed + 16u);
		rock = mix(rock, vec3(0.3, 0.33, 0.17) * (0.7 + 0.6 * height), sunlit * smoothstep(0.38, 0.62, grown) * 0.75);
		rock = mix(rock, mix(vec3(0.56, 0.36, 0.42), vec3(0.55, 0.36, 0.2), step(0.5, grown)) * (0.7 + 0.6 * height), sunlit * smoothstep(0.6, 0.78, crust) * 0.7);
	}
	vec3 albedo = mix(sand, rock, bare);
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
