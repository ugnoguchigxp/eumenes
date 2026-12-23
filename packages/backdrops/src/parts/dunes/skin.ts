import { RIPPLES } from "./ripples";

/**
 * What the sand and its rocks look like close by, finer than their heights: `Sand sandSkin(...)`,
 * their colour (in linear light) and how their surface lies; the light is the theme's. Needs
 * ./land.ts, and `landNoiseGlsl` and `bendGlsl` (../noise.ts).
 */
export const sandSkinGlsl = /* glsl */ `
uniform highp sampler2DArray uRipples;
/**
 * Soft streaks along \`way\` (in the field's frame), \`wide\` metres across and \`far\` long: how much
 * there (-1 to 1), then the same as a slope across them. The way is one of sixteen, two blended, so
 * a streak keeps its place while the slope it runs down turns.
 */
vec3 streaks(vec2 way, float wide, float far, vec2 dx, vec2 dy) {
	float turn = atan(way.y, way.x) * ${(8 / Math.PI).toFixed(5)};
	float k = floor(turn);
	float w = smoothstep(0.25, 0.75, turn - k);
	vec3 sum = vec3(0.0);
	for (int i = 0; i < 2; i++) {
		float share = i == 0 ? 1.0 - w : w;
		if (share <= 0.0) continue;
		float a = (k + float(i)) * ${(Math.PI / 8).toFixed(6)};
		vec2 d = vec2(cos(a), sin(a));
		mat2 on = mat2(-d.y / wide, d.x / far, d.x / wide, d.y / far);
		float s = textureGrad(uRipples, vec3(on * inField * 0.01, 0.0), on * dx * 0.01, on * dy * 0.01).w;
		sum += share * s * vec3(1.0, -d.y, d.x);
	}
	return sum;
}
/** Sand of one colour, a shade paler or redder from place to place. */
vec3 sandColour(vec2 q, float dunes, float slope) {
	float patches = noised(q, 23).x;
	vec3 c = mix(vec3(0.44, 0.255, 0.13), vec3(0.475, 0.3, 0.17), smoothstep(-0.45, 0.45, patches));
	// Between the dunes it is coarser and greyer; on the slip faces loose and pale.
	c = mix(c, vec3(0.385, 0.275, 0.19), 0.55 * (1.0 - smoothstep(0.5, 11.0, dunes + 3.0 * patches)));
	return c * (1.0 + 0.06 * smoothstep(0.45, 0.6, slope));
}
struct Sand {
	vec3 colour;
	vec3 normal;
	/** 0 on sand, 1 on bare rock. */
	float rock;
	/** How the land falls there, without its finer marks, in x and z; and how steeply. */
	vec2 slope;
	float steep;
};
/**
 * At a place whose land, bare and dunes come from dunesAt; footprint: metres of it that a picture
 * element covers; open: 1, or less where the wind's marks are to fade (by water).
 */
Sand sandSkin(vec3 at, vec3 land, float bare, float dunes, vec2 dx, vec2 dy, float footprint, float open) {
	vec2 q = at.xz;
	float slope = length(land.yz);
	float rock = smoothstep(-1.8, 0.4, bare + 1.5 * noised(q, 331).x);
	// The sand banked up against a rock lies gently, however steep the rock goes on under it.
	float most = mix(1.0, min(1.0, 0.15 / max(slope, 1e-3)), smoothstep(-5.0, -3.0, bare) * (1.0 - rock));
	land.yz *= most;
	slope *= most;
	vec3 n = normalize(vec3(-land.y, 1.0, -land.z));
	vec3 albedo = sandColour(q, dunes, slope);
	float loose = (1.0 - rock) * open;
	if (loose > 0.0 && footprint < 3.0) {
		dx = fieldTurn * dx;
		dy = fieldTurn * dy;
		float sliding = smoothstep(0.46, 0.56, slope);
		// (Where two fields of dunes run into each other there are none: each has its own.)
		float within = smoothstep(0.55, 0.8, ofField);
		vec2 on = vec2(0.0);
		// The wind draws long, faint streaks over the open sand.
		vec3 drawn = streaks(vec2(1.0, 0.0), 2.4, 34.0, dx, dy) + 1.4 * streaks(vec2(1.0, 0.2), 9.0, 120.0, dx, dy);
		on += drawn.yz * 0.011 * (1.0 - sliding) * within;
		albedo *= 1.0 + 0.02 * drawn.x * (1.0 - sliding) * within;
		// Down the slip faces it has run in tongues.
		if (sliding > 0.0) {
			vec3 run = streaks(fieldTurn * land.yz, 0.55, 16.0, dx, dy) + 0.8 * streaks(fieldTurn * land.yz, 2.2, 40.0, dx, dy);
			on += run.yz * 0.025 * sliding * within;
			albedo *= 1.0 + 0.02 * run.x * sliding * within;
		}
		// Ripples across the wind, bending a little: in some reaches the sand is covered with them, in
		// others there is hardly a trace.
		float reach = smoothstep(-0.12, 0.4, noised(q, 9).x + 0.35 * noised(q, 37).x);
		float rippled = (0.06 + 0.94 * reach) * (1.0 - smoothstep(0.38, 0.5, slope)) * within;
		if (rippled > 0.0 && footprint < 0.9) {
			vec2 bend = 5.0 * vec2(noised(q, 41).x, noised(q, 29).x);
			vec4 r = textureGrad(uRipples, vec3((inField + bend) / ${RIPPLES}.0, 0.0), dx / ${RIPPLES}.0, dy / ${RIPPLES}.0);
			on += r.yz * rippled;
			albedo *= 1.0 + (3.0 * r.x + 0.04 * r.w) * rippled;
		}
		n = bent(n, (on * loose) * fieldTurn);
	}
	if (rock > 0.0) {
		// Bare rock: dark beds with paler ones between, cracks taken across the face they are on, and
		// sand on every ledge that holds it.
		vec4 r1 = sided(at, n, 199);
		vec4 r2 = sided(at, n, 683);
		vec4 r3 = sided(at, n, 1777);
		vec3 face = bent3(n, (-sign(r1.x) * r1.yzw * 3.0 * shows(20.0, footprint) - sign(r2.x) * r2.yzw * 1.3 * shows(6.0, footprint) + r3.yzw * 0.45 * shows(2.3, footprint)) * rock);
		float beds = sin((at.y + 4.0 * r1.x) * 0.62) * 0.5 + 0.5;
		vec3 stone = mix(vec3(0.105, 0.07, 0.05), vec3(0.2, 0.135, 0.09), 0.55 * beds + 0.45 * smoothstep(-0.4, 0.5, r1.x + 0.5 * r2.x));
		stone *= 0.8 + 0.4 * smoothstep(-0.5, 0.5, r2.x);
		float held = smoothstep(0.72, 0.9, n.y + 0.12 * r1.x) * (1.0 - smoothstep(20.0, 60.0, bare) * 0.6);
		albedo = mix(albedo, mix(stone, albedo * 0.94, held * 0.85), rock);
		n = normalize(mix(n, face, 1.0 - 0.7 * held));
	}
	return Sand(albedo, n, rock, land.yz, slope);
}
`;
