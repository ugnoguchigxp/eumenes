import { corrosionGlsl } from "../../parts/corrosion/glsl";
import { corrosionDefaults, corrosionWith } from "../../parts/corrosion/kinds";

/** Steel's rust: the corrosion every theme shares (../../parts/corrosion), its values worked into the code. */
const steel = corrosionGlsl(
	corrosionWith("paintPeeling", "streaks", "barnacles"),
	{
		...corrosionDefaults,
		weatheringAmount: 1,
		rustAmount: 0.7,
		// A ship is large, and passed some ten metres off.
		globalScale: 2.2,
		streakIntensity: 1.25,
		// Clusters that can be told from the rust from where the craft passes.
		barnacleAmount: 0.5,
		barnacleScale: 0.11,
		barnacleClusterScale: 0.95,
		peelContrast: 0.3,
		bumpStrength: 1.5,
		// Redder than in the air: what of it comes through the water is the brown of rust.
		rustColorDeep: [0.3, 0.075, 0.04],
		rustColorBright: [0.78, 0.23, 0.095],
	},
);

/**
 * How the sights' wrecks have worn, for the parts' fragment shader: rusted steel and rotted
 * wood, read from each part's wear (see `Part.wear`). Uses the shader's `vWorld`, `vLocal` and
 * `vThin`, `noise2` and `fbm2` from the noise, and `fromScreen` from the light.
 */
export const wearGlsl = /* glsl */ `
/** Where on a face a pattern is read: along and up a side, or across a top. */
vec2 faceAt(vec3 n) {
	if (abs(n.y) > 0.7) return vWorld.xz;
	return vec2(abs(n.z) > abs(n.x) ? vWorld.x : vWorld.z, vWorld.y);
}
/**
 * Lines every 'spacing' along a coordinate of the part's own, 'width' of the spacing wide;
 * none on a face along which that coordinate does not change.
 */
float lines(float coordinate, float spacing, float width) {
	float u = coordinate / spacing;
	float across = fwidth(u);
	return smoothstep(0.5 - width, 0.5 - width * 0.4, abs(fract(u) - 0.5)) * smoothstep(0.0, 0.02, across) * (1.0 - smoothstep(0.3, 0.6, across));
}
/** Two octaves of noise, for the fine grain: the far detail of four is not seen. */
float fine2(vec2 p, uint seed) {
	return (noise2(p, seed) * 2.0 + noise2(p * 2.03 + vec2(17.3, -9.1), seed)) / 3.0;
}
/** Silt settled on whatever faces up. */
vec3 silted(vec3 c, vec3 n) {
	return mix(c, vec3(0.33, 0.31, 0.27), smoothstep(0.55, 0.95, n.y) * 0.45);
}
${steel}
/**
 * Steel long under the sea: rust over almost all of it, darker and lighter runs of it streaking
 * down its sides, a few scraps of paint left in flakes, the seams of its plates where rust gathers,
 * and silt on top. 'n' is bent as the rust and the flakes stand up from the plate.
 */
vec3 rusted(vec3 paint, inout vec3 n, float amount) {
	// The plates' seams: strakes along the hull and the deck, and butts across them.
	float along = max(lines(vLocal.y, 2.3, 0.06), lines(vLocal.z, 2.3, 0.06) * smoothstep(0.7, 0.9, abs(n.y)));
	float seam = max(lines(vLocal.x, 6.5, 0.04), along) * (1.0 - vThin);
	// A little finer than strict: the sea takes the edge off everything anyway.
	float pixel = 0.6 * corrosionPixel(dFdx(vWorld), dFdy(vWorld));
	// What paint is left is brown with slime: clean, it would look cut out and pasted on.
	Corroded plate = corrode(Corrodible(vWorld, n, vec3(0.0, 1.0, 0.0), vWorld.y, seam, amount, pixel, uEye - vWorld), mix(fromScreen(paint) * 0.25, vec3(0.11, 0.026, 0.012), 0.9), 0.0, 0.7);
	// Shells as grey as the silt on them: white, they would shine blue in what light the water lets by.
	float pale = min(plate.colour.r, min(plate.colour.g, plate.colour.b));
	plate.colour *= mix(vec3(1.0), vec3(0.68, 0.225, 0.11), smoothstep(0.012, 0.09, pale));
	// The lamps are beside the eye and throw no shade that is seen: the hollows have to be dark by themselves.
	vec3 c = pow(plate.colour * plate.open * plate.open, vec3(1.0 / 2.2)) * (1.0 - 0.3 * seam);
	// Here it has crusted over, there it is still a smooth plate.
	vec4 zone = corrosionFields(vWorld * 0.31, 41u);
	// Seen along the face, every step would run into the next.
	vec3 eye = normalize(uEye - vWorld);
	float facing = smoothstep(0.05, 0.45, abs(dot(n, eye)));
	// What stands up is paler above than below, the shells most of all: by the lamps alone they would be flat dots.
	c *= 1.0 - mix(0.12, 0.6, smoothstep(0.012, 0.09, pale)) * clamp(plate.slope.y, -0.6, 1.0) * facing;
	c *= 0.75 + 0.5 * smoothstep(0.3, 0.7, zone.y);
	// Scale come off in slabs a forearm across, here and there: from where the craft passes nothing finer has a shape.
	vec3 slab1;
	vec3 slab2;
	vec4 slabs = corrosionFields(CORROSION_TURN * vWorld * 1.3 + 0.5 * (zone.yzw - 0.5), 47u, slab1, slab2);
	vec3 rough1;
	vec3 rough2;
	float rough = corrosionFields(vWorld * 5.0, 48u, rough1, rough2).x;
	float level = 6.0 * slabs.y + 1.1 * (rough - 0.5);
	vec3 climbs = (slab2 * CORROSION_TURN) * 7.8 + 5.5 * rough1;
	float steep = max(length(climbs), 0.6);
	float scaly = smoothstep(0.4, 0.6, slabs.w) * smoothstep(0.3, 0.08, pixel * steep);
	float below = (1.0 - fract(level)) / steep;
	c *= 1.0 + scaly * (0.55 * (fract(floor(level) * 0.618034) - 0.5) - 0.6 * exp(-below / max(0.05, 2.0 * pixel)) + 0.2 * exp(-fract(level) / steep / max(0.03, 2.0 * pixel)));
	c *= mix(0.82, 1.12, smoothstep(0.34, 0.66, slabs.x)) * (1.0 + 0.45 * (corrosionSpeck(vWorld, pixel) - 0.5) * facing);
	// From close by there is too little water between to take the red away.
	c *= mix(vec3(0.4, 0.62, 0.56), vec3(1.0), smoothstep(22.0, 38.0, distance(uEye, vWorld)));
	vec3 face = n;
	// A bump turned from the eye is turned from the lamps beside it too: along a deck all would be black stripes.
	n -= (plate.slope + 0.2 * (slab1 * CORROSION_TURN)) * mix(0.15, 1.0, facing);
	n = normalize(n + eye * max(0.0, 0.1 - dot(n, eye)));
	// Silt lies thin over all of it, thicker in drifts whose edges the rust breaks up.
	float drift = 0.5 * slabs.z + 0.3 * zone.w + 0.2 * rough + 0.3 * (corrosionSpeck(vWorld, pixel) - 0.5);
	return mix(c, silted(c, face), mix(0.55, 1.35, smoothstep(0.38, 0.66, drift)));
}
/**
 * Wood centuries under the sea: its planks gone grey, dark where it has rotted soft, eaten
 * into by worms, and silt on top.
 */
vec3 rotted(vec3 wood, vec3 n, float amount) {
	vec2 f = faceAt(n);
	float grain = fine2(vec2(f.x * 0.15, f.y * 3.0), 51u);
	float soft = fbm2(f * 0.35, 53u);
	float worm = fine2(f * 3.1, 57u);
	vec3 grey = vec3(0.34, 0.32, 0.28);
	vec3 rot = vec3(0.13, 0.11, 0.09);
	vec3 c = mix(wood, grey, 0.35 + 0.35 * amount) * (0.8 + 0.35 * grain);
	c = mix(c, rot, smoothstep(0.45, 0.7, soft + amount * 0.25 - 0.1) * amount);
	c = mix(c, rot * 0.7, smoothstep(0.62, 0.8, worm) * amount * 0.7);
	// The planks: long strakes along it, their butts staggered.
	float r = floor(vLocal.y / 0.42);
	float seam = max(lines(vLocal.y, 0.42, 0.1), lines(vLocal.x + r * 1.55, 4.2, 0.015)) * (1.0 - vThin);
	c *= 1.0 - 0.45 * seam;
	return silted(c, n);
}
`;
