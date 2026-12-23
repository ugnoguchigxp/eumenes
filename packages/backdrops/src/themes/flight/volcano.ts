import { craterGlsl, lavaGlsl } from "../../parts/volcano";
import { cratersNear, volcanoOf } from "./ground";
import { TILE } from "../../parts/noise";
import type { FlightPose } from "./course";

/**
 * The land of volcanoes: one after the other at every stage of a volcano's life
 * (../../parts/volcano). Ash and cinders, black runs of lava over them, the newest still hot; steam
 * and sulphur where the fire has gone; and where it has been gone for long, heath and wood nearly up
 * to a lake in the crater.
 */

/** The craters round the flight, the nearest first, counted from the corner of its tile. */
export function cratersRound({ tile, x, z }: FlightPose) {
	const [fromX, fromZ] = [tile[0] * TILE, tile[1] * TILE];
	return cratersNear(fromX + x, fromZ + z, 3).map((vent) => ({
		...vent,
		x: vent.x - fromX,
		z: vent.z - fromZ,
	}));
}

/**
 * Fills the craters in the land: `vec4 fill(vec2 p, vec4 land)`, what stands in one lying level. It
 * also leaves the nearest crater in `hollow`, and in `filled` how deep what fills it is there,
 * metres, far below 0 where nothing does. `foot`: GLSL for the height at `middle` of the land the
 * mountains stand on.
 */
export const fillGlsl = (foot: string) => /* glsl */ `
${craterGlsl(volcanoOf)}
Hollow hollow;
float filled;
vec4 fill(vec2 p, vec4 land) {
	hollow = hollowAt(p);
	filled = -1e5;
	if (hollow.level < -1e4) return land;
	vec2 middle = p - hollow.off;
	float level = hollow.level + ${foot};
	filled = level - land.x;
	return filled > 0.0 ? vec4(level, 0.0, 0.0, land.w) : land;
}`;

/** The surface; `land` is its shape as ./heights.ts gives it. */
export const volcanoSurface = (land: string) => /* glsl */ `
${land}
${lavaGlsl}
/** Water in an old crater: still, sour, and milky with fine sulphur; greyer where it is shallow. */
vec3 sourWater(float deep, vec3 view, float sun) {
	vec3 milk = mix(vec3(0.190, 0.215, 0.180), vec3(0.092, 0.150, 0.132), smoothstep(1.0, 22.0, deep));
	milk *= 0.92 + 0.16 * lakeNoise(hollow.off, 89).x;
	vec3 r = reflect(-view, vec3(0.0, 1.0, 0.0));
	float mirrors = 0.02 + 0.98 * pow(1.0 - max(view.y, 0.0), 5.0);
	vec3 lit = milk * (sunLight() * max(uSunDir.y, 0.0) * sun + ambientOn(vec3(0.0, 1.0, 0.0)));
	return mix(lit, skyColour(r), mirrors * 0.5);
}
vec3 shade(vec3 grid, vec3 view, float dist, float footprint, float sun) {
	vec2 q = vPos.xz;
	float y = vPos.y;
	vec2 dx = dFdx(q);
	vec2 dy = dFdy(q);
	vec4 m = landAt(q, dx, dy);
	float deep = filled;
	float relief = m.w;
	Volcanic v = volcanicAt(q, dx, dy);
	bool molten = hollow.stage >= 0 && hollow.stage <= 2;
	// Within the picture element its shore runs through, the lake and the land mix.
	float shore = clamp(0.5 + deep / max(0.2, 2.0 * footprint), 0.0, 1.0);
	vec3 lying = vec3(0.0);
	if (shore > 0.0) {
		if (molten)
			lying = lakeLight(hollow, dx, dy, max(deep, 0.0) * 2.2, hollow.stage == 2 ? 1.0 : 0.0, hollow.stage == 0 ? 1.0 : 0.0, footprint)
				+ vec3(0.022) * (sunLight() * max(uSunDir.y, 0.0) * sun + ambientOn(vec3(0.0, 1.0, 0.0)));
		else lying = sourWater(deep, view, sun);
		if (shore >= 1.0) return lying;
	}
	vec3 n = normalize(vec3(-m.y, 1.0, -m.z));
	vec3 m1 = noised(q, 9);
	vec3 m2 = noised(q, 61);
	vec4 m3 = sided(vPos, n, 199);
	vec4 r1 = footprint < 5.0 ? sided(vPos, n, 487) : vec4(0.0);
	vec4 r2 = footprint < 2.0 ? sided(vPos, n, 1201) : vec4(0.0);
	vec4 r3 = footprint < 0.6 ? sided(vPos, n, 3907) : vec4(0.0);
	float uneven = 0.14 * m3.x + 0.09 * r1.x + 0.05 * r2.x;
	// (No sharper than the picture element: far off a thin run would break into dots.)
	float soft = max(0.03, 0.75 * (abs(dot(v.inward.xy, dx)) + abs(dot(v.inward.xy, dy))));
	float hot = smoothstep(0.5 - soft, 0.5 + soft, v.here.r + uneven);
	float old = smoothstep(0.44, 0.56, v.here.b + 1.6 * uneven);
	// (Round a hot run its own banks, long black.)
	float bank = smoothstep(0.16, 0.34, v.here.r + 1.4 * uneven);
	float black = max(old, bank);
	float steep = 1.0 - smoothstep(0.7, 0.86, n.y + 0.05 * m3.x);
	vec3 crags = -sign(m3.x) * m3.yzw * 0.7 * shows(20.6, footprint)
		- sign(r1.x) * r1.yzw * 0.8 * shows(8.4, footprint)
		+ r2.yzw * 0.5 * shows(3.4, footprint) + r3.yzw * 0.25 * shows(1.0, footprint);
	// Wide fields of the oldest lava between the mountains: they end in fronts as high as a house,
	// and behind those the skin was pushed together into ridges, one after the other.
	float reach = m1.x + 0.22 * m2.x + 0.5 * uneven;
	vec2 further = m1.yz + 0.22 * m2.yz;
	float plain = (1.0 - smoothstep(190.0, 420.0, y + 60.0 * m2.x)) * (1.0 - cinder.x);
	float field = plain * smoothstep(0.02, 0.06 + 0.004 * footprint, reach);
	black = max(black, field * 0.9);
	vec2 built = runRelief(v, uneven) * shows(38.0, footprint);
	built += plain * further * (9.0 * climbs(0.0, 0.07, reach) * shows(30.0, footprint)
		+ field * 150.0 * cos(reach * 190.0 + 6.0 * m3.x) * smoothstep(0.55, 0.05, reach) * shows(15.0, footprint));
	vec3 lies = normalize(n - vec3(built.x, 0.0, built.y));
	// Ash lies smooth, lava rough.
	vec3 rn = bent3(lies, crags * (0.22 + 0.5 * steep + 0.8 * black));
	/** How far from the nearest crater, as if its mountain were as large as in stock. */
	float from = length(hollow.off) / hollow.size;
	float high = smoothstep(420.0, 900.0, y + 160.0 * m2.x);

	// Ash in wide sheets, dark and pale by turns as it fell; rock where it is too steep for it.
	float sheets = smoothstep(-0.35, 0.4, m1.x + 0.55 * m2.x + 0.25 * m3.x);
	vec3 ash = mix(vec3(0.046, 0.043, 0.044), vec3(0.150, 0.132, 0.112), sheets * sheets);
	// The land's own ground under it, burnt and steamed to ochre and rose in places.
	ash = mix(ash, mix(vec3(0.150, 0.098, 0.066), vec3(0.172, 0.112, 0.092), smoothstep(-0.3, 0.3, m3.x)), 0.55 * smoothstep(-0.15, 0.75, m2.x - 0.6 * m1.x + 0.45 * m3.x + 0.3 * r1.x));
	vec3 rock = mix(vec3(0.036, 0.035, 0.037), vec3(0.092, 0.078, 0.070), smoothstep(-0.4, 0.4, m2.x + 0.6 * m3.x));
	vec3 stone = mix(ash, rock, steep);
	// Pumice washed together in the gullies.
	stone = mix(stone, vec3(0.185, 0.175, 0.160), (1.0 - steep) * smoothstep(8.0, 60.0, -relief) * smoothstep(-0.1, 0.4, m2.x) * 0.55);
	// Cinders rusted red towards the top.
	stone = mix(stone, mix(vec3(0.118, 0.060, 0.046), vec3(0.082, 0.050, 0.046), smoothstep(-0.3, 0.3, m3.x)), high * (0.72 - 0.5 * v.asleep) * smoothstep(-0.25, 0.35, m2.x + 0.5 * m3.x));
	stone *= 0.75 + 0.45 * smoothstep(-90.0, 90.0, relief);
	// A cinder cone: black at its foot, rusted red round the rim and in the bowl.
	vec3 cinders = mix(vec3(0.040, 0.036, 0.037), mix(vec3(0.138, 0.066, 0.049), vec3(0.074, 0.052, 0.049), cinder.y), smoothstep(0.35, 0.95, cinder.x + 0.35 * m3.x));
	stone = mix(stone, cinders, smoothstep(0.0, 0.16, cinder.x + 0.12 * m3.x * step(0.001, cinder.x)));
	// Lava long cold: black, then greyer with the lichen on it, mossy where the fire is out.
	vec3 cold = vec3(0.022, 0.021, 0.023) * (0.8 + 0.6 * smoothstep(-0.4, 0.4, r1.x + r2.x));
	cold = mix(cold, vec3(0.074, 0.076, 0.070), (0.35 + 0.4 * (v.asleep + v.steaming)) * smoothstep(-0.1, 0.45, m3.x + 0.6 * m2.x) * (1.0 - bank));
	cold = mix(cold, vec3(0.070, 0.078, 0.036), (v.asleep + 0.5 * v.steaming) * smoothstep(-0.05, 0.35, m2.x + 0.5 * m3.x) * smoothstep(0.72, 0.86, n.y) * 0.7);
	stone = mix(stone, cold, black * (1.0 - 0.35 * v.asleep));
	// Steam has bleached the head of one gone out, and left its sulphur round the holes.
	stone = mix(stone, vec3(0.200, 0.184, 0.155), v.steaming * high * 0.8 * smoothstep(-0.35, 0.3, m2.x + 0.6 * m3.x));
	float sulphur = hollow.stage == 3 ? 0.85 * (1.0 - smoothstep(150.0, 430.0, from + 90.0 * m2.x)) * smoothstep(-0.2, 0.25, m3.x + 0.5 * m2.x + 0.3 * r1.x) : 0.0;
	if (hollow.stage == 4) sulphur = 0.7 * (1.0 - smoothstep(0.0, 14.0, -deep + 8.0 * m3.x));
	if (molten) sulphur = 0.3 * (1.0 - black) * smoothstep(150.0, 230.0, from) * (1.0 - smoothstep(260.0, 420.0, from)) * smoothstep(0.05, 0.4, m3.x + 0.6 * m2.x);
	stone = mix(stone, vec3(0.265, 0.238, 0.122), sulphur);
	// Heath far below, where nothing has run for long.
	float heath = (1.0 - smoothstep(20.0, 210.0, y + 90.0 * m1.x)) * (1.0 - black) * smoothstep(-0.05, 0.6, 0.6 * m2.x + 0.4 * m3.x - 0.6 * m1.x + 0.3 * r1.x) * smoothstep(0.84, 0.93, rn.y) * (1.0 - cinder.x);
	stone = mix(stone, mix(vec3(0.060, 0.064, 0.036), vec3(0.098, 0.090, 0.056), smoothstep(-0.3, 0.4, m2.x + 0.6 * m3.x)), heath * 0.8);
	// Asleep for long: wood and heath have climbed its sides.
	float wood = v.asleep * (1.0 - smoothstep(520.0, 760.0, y + 190.0 * m2.x)) * smoothstep(-0.7, 0.2, m2.x + 0.5 * m3.x + 0.25 * m1.x + 0.35 * r1.x) * smoothstep(0.62, 0.80, n.y) * (1.0 - 0.5 * old) * (1.0 - 0.6 * field);
	stone = mix(stone, mix(vec3(0.032, 0.040, 0.026), vec3(0.074, 0.074, 0.046), smoothstep(-0.6, 0.7, 0.5 * r1.x + 0.6 * m3.x + 0.7 * m2.x + 0.001 * (y - 300.0))), wood * 0.92);
	stone *= 0.8 + 0.4 * smoothstep(-0.5, 0.5, r2.x + 0.5 * r3.x);

	float open = clamp(0.5 + 0.5 * smoothstep(-170.0, 60.0, relief), 0.0, 1.0) * (0.75 + 0.25 * n.y);
	vec3 c = stone * (sunLight() * max(dot(rn, uSunDir), 0.0) * sun + ambientOn(rn) * open);
	// What the lava throws on the land: a run on its banks, a lake on its crater's walls, a fountain
	// on the slopes round it.
	float cooled = 1.0 - 0.8 * v.cooling;
	float thrown = cooled * (v.near.r * v.near.r * 4.0 * v.near.g + v.round.r * v.round.r * 7.0);
	// (Most of it on the rock right beside the run that faces it.)
	float within = max(length(v.inward.xy), 1e-4);
	vec3 toRun = normalize(vec3(v.inward.x, 0.45 * within, v.inward.y));
	float beside = max(0.5 - v.here.r - uneven, 0.0) / within;
	thrown += cooled * step(1e-3, v.here.r) * 7.0 * v.here.g * v.here.g * exp(-beside / 17.0) * max(dot(rn, toRun), 0.0) * shows(38.0, footprint);
	if (molten) {
		float a = from / 150.0;
		float b = from / 430.0;
		thrown += (hollow.stage == 2 ? 0.12 : 1.0) * 1.5 / (1.0 + a * a * a * a);
		if (hollow.stage == 0) thrown += 0.55 / ((1.0 + b * b) * (1.0 + b * b));
	}
	c += (stone + 0.02) * vec3(1.0, 0.27, 0.05) * thrown * (0.6 + 0.4 * rn.y);
	// Lumps fallen round an erupting crater still glow where they lie.
	if (hollow.stage == 0 && from < 900.0) {
		float lies = smoothstep(0.34, 0.5, noised(q, 1201).x + 0.35 * noised(q, 331).x + 0.12 - from / 2600.0);
		c += LAVA_BRIGHT * lavaGlow(1180.0 - 0.28 * from) * lies * exp(-from / 330.0) * mix(0.25, 1.0, shows(3.4, footprint));
	}
	if (hot > 0.0) {
		float cooling = v.cooling / max(v.cooling + v.open + v.erupting, 0.01);
		vec3 run = runLight(q, dx, dy, m.yz, v, uneven, smoothstep(0.35, 0.65, cooling), footprint);
		c = mix(c, vec3(0.02) * (sunLight() * max(dot(rn, uSunDir), 0.0) * sun + ambientOn(rn)) + run, hot);
	}
	return mix(c, lying, shore);
}
`;
