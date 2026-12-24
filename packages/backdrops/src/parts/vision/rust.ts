import { corrosionGlsl } from "../corrosion/glsl";
import { corrosionDefaults, corrosionWith } from "../corrosion/kinds";

/** Painted iron long left alone: the corrosion every theme shares, its values worked into the code. */
const iron = corrosionGlsl(corrosionWith("paintPeeling", "streaks"), {
	...corrosionDefaults,
	weatheringAmount: 1,
	rustAmount: 0.6,
	streakIntensity: 0.9,
	bumpStrength: 1.3,
	rustColorDeep: [0.27, 0.13, 0.085],
	rustColorBright: [0.66, 0.34, 0.16],
});

/**
 * All that stands there as painted iron gone to rust: what is left of the paint has the thing's own
 * colours, and paint and rust alike lie in the light the thing was seen in. The sky is no thing: it
 * hangs dim and brown with dust, and what is far off fades into it. The host may say with a macro,
 * AIRY_AT, how much of what is seen somewhere is air as well, as for clouds.
 */
export const rustPicture = /* glsl */ `
#ifndef AIRY_AT
#define AIRY_AT(uv) 0.0
#endif
${iron}
const vec3 RUST_LIGHT = vec3(0.2126, 0.7152, 0.0722);
/** Colours of the air, from an amount of light and to one. */
vec3 dustyOf(vec3 own) {
	float light = dot(own, RUST_LIGHT);
	vec3 dust = light * mix(vec3(1.30, 0.94, 0.66), vec3(1.10, 0.98, 0.80), smoothstep(0.05, 0.7, light));
	return mix(own, dust, 0.82) * 0.86;
}
/**
 * The iron at a place, its patterns 'size' times as large as in metres. Every so often they come back
 * mirrored: the numbers stay small enough to be exact however far the eye has come, and there is no seam.
 */
Corroded ironAt(Seen s, vec3 paint, float size) {
	float turn = 2048.0 * size;
	vec3 at = mod(mod(uHigh, 2.0 * turn) + uLow + s.reach + vec3(0.37, 0.43, 0.59) * turn, 2.0 * turn) - turn;
	vec3 way = 1.0 - 2.0 * step(at, vec3(0.0));
	Corroded c = corrode(Corrodible(abs(at) / size, s.facing * way, vec3(0.0, way.y, 0.0), 0.0, 0.7 * s.edge, 1.0, corrosionPixel(s.dx, s.dy) / size, -s.reach * way), paint, 0.0, 0.6);
	c.slope *= way;
	return c;
}
vec3 vision(vec2 uv) {
	covers = COVERS_AT(uv);
	if (covers <= 0.0) return vec3(0.0);
	Seen s = seenAt(uv);
	vec3 shown = shownAt(uv);
	vec3 own = pow(shown, vec3(2.2));
	if (s.open) return pow(dustyOf(own), vec3(1.0 / 2.2));
	// The picture has the light in its colours already: taken out of them, and laid on again below.
	float light = max(dot(own, RUST_LIGHT), 0.0015);
	vec3 paint = min(own / light * 0.3, vec3(0.9));
	// As large as shows from there; between two sizes the one passes into the other.
	float level = log2(max(s.far, 2.0) / 9.0);
	float over = smoothstep(0.65, 1.0, fract(level));
	vec3 colour = vec3(0.0);
	vec3 slope = vec3(0.0);
	for (int i = 0; i < 2; i++) {
		float share = i == 0 ? 1.0 - over : over;
		if (share <= 0.0) continue;
		Corroded c = ironAt(s, paint, exp2(floor(level) + float(i)));
		colour += share * c.colour * c.open;
		slope += share * c.slope;
	}
	// What stands up from it is lighter towards the light, from above and a little from the eye's side.
	vec3 lamp = normalize(vec3(0.35, 0.85, 0.25) - 0.5 * s.reach / s.far);
	vec3 bent = normalize(s.facing - slope);
	float relief = clamp((0.5 + dot(bent, lamp)) / max(0.5 + dot(s.facing, lamp), 0.25), 0.45, 1.6);
	colour *= relief * 3.1 * pow(light, 0.78);
	// Lamps and signs go on shining.
	float most = max(shown.r, max(shown.g, shown.b));
	float least = min(shown.r, min(shown.g, shown.b));
	colour = mix(colour, own, 0.8 * smoothstep(0.80, 0.98, most) * smoothstep(0.2, 0.5, 1.0 - least / max(most, 1e-3)));
	colour = mix(colour, dustyOf(own), max(0.8 * (1.0 - exp(-s.far / uWide)), AIRY_AT(uv)));
	return pow(clamp(colour, 0.0, 1.0), vec3(1.0 / 2.2));
}
`;
