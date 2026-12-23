import { MASSIF } from "../mountains/erosion";
import { SITES } from "../mountains/layout";
import { FILLED, HOLLOW } from "./crater";
import { LAVA, LOST } from "./lava";
import { stageGlsl, stages, type Stage } from "./stages";

const f = (x: number) => (Number.isInteger(x) ? `${x}.0` : String(x));
/** A stage as the shaders number it. */
const n = (stage: Stage) => stages.indexOf(stage);

export const volcanoHeader = /* glsl */ `#version 300 es
precision highp float;
precision highp int;
precision highp sampler3D;
`;

/**
 * `vec3 lavaGlow(float kelvin)`: the light of glowing rock, by Planck's law through the eye's three
 * curves, one exponential each (as ../vision/fire.ts); its red is 1 at 1430 K.
 */
export const lavaGlowGlsl = /* glsl */ `
vec3 lavaGlow(float kelvin) {
	float t = 1.0 / kelvin;
	return exp(23000.0 * (1.0 / 1430.0 - t)) * vec3(1.0, exp(3750.0 * (1.0 / 3900.0 - t)), 0.09 * exp(12000.0 * (1.0 / 2200.0 - t)));
}
`;

/**
 * The craters of the volcanoes set down in the land, for a program that also holds the mountains'
 * GLSL (../mountains/glsl.ts): `Hollow hollowAt(vec2 p)`, the one p lies in or nearest to.
 * `layers`: for each mountain in stock which volcano it is, or -1 for one that is none (any more).
 */
export const craterGlsl = (layers: readonly number[]) => /* glsl */ `
${stageGlsl}
const int VOLCANOES[${layers.length}] = int[${layers.length}](${layers.join(", ")});
/** Each volcano's crater in stock: its middle, metres from its square's, and the height of its floor. */
uniform vec3 uCraters[${Math.max(...layers) + 1}];
struct Hollow {
	/** Metres from its middle, along the world's axes; far more where none is near. */
	vec2 off;
	/** How large its mountain is against the one in stock. */
	float size;
	/** How high the lava or the water in it stands, as \`massifs\` counts heights; where it holds none, far below. */
	float level;
	int stage;
	/** 0 to 1, its own. */
	float own;
};
/** The site in cell k, if a volcano stands there: its first texel and its second, and which volcano it is. */
int volcanoIn(ivec2 k, out vec4 a, out vec4 b) {
	if (k.x < 0 || k.y < 0 || k.x >= ${SITES} || k.y >= ${SITES}) return -2;
	b = texelFetch(uSites, ivec2(k.x * 2 + 1, k.y), 0);
	if (b.y < 0.0) return -2;
	a = texelFetch(uSites, ivec2(k.x * 2, k.y), 0);
	return VOLCANOES[int(b.y + 0.5)];
}
Hollow hollowAt(vec2 p) {
	Hollow h = Hollow(vec2(1e5), 1.0, -1e5, -1, 0.0);
	ivec2 c = ivec2(floor((p - uSiteCells.xy) / uSiteCells.z));
	for (int j = -1; j <= 1; j++)
		for (int i = -1; i <= 1; i++) {
			ivec2 k = c + ivec2(i, j);
			vec4 a, b;
			int which = volcanoIn(k, a, b);
			if (which < 0) continue;
			vec3 crater = uCraters[which];
			float size2 = 1.0 / dot(a.zw, a.zw);
			vec2 way = vec2(b.x * crater.x, crater.y) * size2;
			vec2 off = p - a.xy - vec2(way.x * a.z + way.y * a.w, way.y * a.z - way.x * a.w);
			if (dot(off, off) >= dot(h.off, h.off)) continue;
			int stage = stageIn(k);
			float level = stage == ${n("steaming")} ? -1e5 : (crater.z + ${f(FILLED)}) * b.z + b.w;
			h = Hollow(off, sqrt(size2), level, stage, ownIn(k));
		}
	// (Outside the crater the same height is the mountain's own side.)
	if (length(h.off) > ${f(HOLLOW)} * h.size) h.level = -1e5;
	return h;
}
`;

/**
 * The volcanoes' lava, for a program that holds the craters' GLSL as well, and the land's noise and
 * `shows` (../noise.ts), and tells the time in `uTime`:
 *
 * - `Volcanic volcanicAt(vec2 p, vec2 dx, vec2 dy)`: what volcanoes have left at p, and how much
 *   of the land there belongs to those at each stage;
 * - `vec2 runRelief(…)`: the slope of what it has built up: a run lies between banks of its own,
 *   higher than what flows in it, and one long cold lies on the land as a bank (Hulme 1974);
 * - `vec3 runLight(…)`: the light of a run of lava on the land;
 * - `vec3 lakeLight(…)`: that of a lake of lava in a crater.
 *
 * How much of the lava is skinned over is told from its speed, 0.9 exp(-0.16 v) of it, and how hot
 * the skin is from how long it has been one (Harris and Rowland 2001). Near its crater a run is
 * narrow, smooth and open; farther down the skin breaks into plates; its front is dark rubble; and
 * it sets from its edges inwards (Cashman and others 1999).
 */
export const lavaGlsl = /* glsl */ `
${lavaGlowGlsl}
/** How bright glowing rock is drawn against sunlight on the land. */
const float LAVA_BRIGHT = 3.4;
uniform highp sampler2DArray uLava;
struct Volcanic {
	/** Hot lava: how far within a run (half: its edge), and how hot; the runs long cold. */
	vec3 here;
	/** Which way, and how fast per metre, it goes further in: the hot run's x and z, and the cold ones'. */
	vec4 inward;
	/** The same as \`here\`, spread over some hundred metres, and over a kilometre: for its light on the land. */
	vec3 near;
	vec3 round;
	float erupting;
	float open;
	float cooling;
	float steaming;
	/** Also those worn down. */
	float asleep;
};
Volcanic volcanicAt(vec2 p, vec2 dx, vec2 dy) {
	Volcanic v = Volcanic(vec3(0.0), vec4(0.0), vec3(0.0), vec3(0.0), 0.0, 0.0, 0.0, 0.0, 0.0);
	float all = 0.02;
	ivec2 c = ivec2(floor((p - uSiteCells.xy) / uSiteCells.z));
	for (int j = -1; j <= 1; j++)
		for (int i = -1; i <= 1; i++) {
			ivec2 k = c + ivec2(i, j);
			vec4 a, b;
			int which = volcanoIn(k, a, b);
			if (which < -1) continue;
			vec2 d = p - a.xy;
			vec2 q = vec2(d.x * a.z - d.y * a.w, d.x * a.w + d.y * a.z) / ${f(MASSIF)};
			if (max(abs(q.x), abs(q.y)) >= 0.5) continue;
			float belongs = 1.0 - smoothstep(0.16, 0.42, length(q));
			if (which < 0) {
				all += 0.7 * belongs;
				v.asleep += 0.7 * belongs;
				continue;
			}
			all += belongs;
			int stage = stageIn(k);
			vec2 turn = a.zw / ${f(MASSIF)};
			vec3 at = vec3(b.x * q.x + 0.5, q.y + 0.5, float(which));
			vec2 du = vec2(b.x * (dx.x * turn.x - dx.y * turn.y), dx.x * turn.y + dx.y * turn.x);
			vec2 dv = vec2(b.x * (dy.x * turn.x - dy.y * turn.y), dy.x * turn.y + dy.y * turn.x);
			vec3 m = textureGrad(uLava, at, du, dv).rgb;
			// (Read a cell to either side; turned to the world's axes as the mountains' slope is.)
			if (max(m.r, m.b) > 0.04) {
				const vec3 e = vec3(${(1 / LAVA).toFixed(8)}, 0.0, ${(LAVA / 2 / MASSIF).toFixed(8)});
				vec2 u = (textureGrad(uLava, at + e.xyy, du, dv).rb - textureGrad(uLava, at - e.xyy, du, dv).rb) * e.z * b.x;
				vec2 w = (textureGrad(uLava, at + e.yxy, du, dv).rb - textureGrad(uLava, at - e.yxy, du, dv).rb) * e.z;
				vec4 way = vec4(u.x * a.z + w.x * a.w, w.x * a.z - u.x * a.w, u.y * a.z + w.y * a.w, w.y * a.z - u.y * a.w);
				if (stage <= ${n("cooling")} && m.r > v.here.r) v.inward.xy = way.xy;
				if (m.b > v.here.b) v.inward.zw = way.zw;
			}
			if (stage >= ${n("steaming")}) {
				// Nothing runs here any more, and what ran has weathered.
				v.here.b = max(v.here.b, m.b * (stage == ${n("asleep")} ? 0.86 : 0.96));
				if (stage == ${n("asleep")}) v.asleep += belongs;
				else v.steaming += belongs;
				continue;
			}
			if (stage == ${n("erupting")}) v.erupting += belongs;
			if (stage == ${n("lake")}) v.open += belongs;
			if (stage == ${n("cooling")}) v.cooling += belongs;
			float wide = log2(520.0 * length(turn) * ${f(LAVA)});
			v.here = max(v.here, m);
			v.near = max(v.near, textureLod(uLava, at, wide).rgb);
			v.round = max(v.round, textureLod(uLava, at, wide + 1.5).rgb);
		}
	v.erupting /= all;
	v.open /= all;
	v.cooling /= all;
	v.steaming /= all;
	v.asleep /= all;
	return v;
}
/** How fast smoothstep(a, b, x) climbs at x. */
float climbs(float a, float b, float x) {
	float t = clamp((x - a) / (b - a), 0.0, 1.0);
	return 6.0 * t * (1.0 - t) / (b - a);
}
/** \`uneven\`: a noise that breaks the banks. */
vec2 runRelief(Volcanic v, float uneven) {
	float w = v.here.r + 0.7 * uneven;
	float o = v.here.b + 0.8 * uneven;
	return v.inward.xy * (11.0 * climbs(0.1, 0.42, w) - 6.5 * climbs(0.42, 0.56, w)) + v.inward.zw * 12.0 * climbs(0.2, 0.62, o);
}
/**
 * How much of the lava lies open, where the share \`skin\` of it is skinned over: the cracks follow
 * the lines a noise is 0 along, wider the less skin there is. (The noise lies about 0 as a bell curve.)
 * Where a picture element, a step of dx and dy, is wider than a crack, the crack is drawn as wide
 * and as much fainter: it would break into dots that flicker.
 */
float openAt(vec3 noise, float skin, vec2 dx, vec2 dy) {
	float free = 1.0 - skin;
	float reach = 0.21 * sqrt(-1.57 * log(max(1.0 - free * free, 1e-3))) + 0.003;
	float soft = max(0.3 * reach, 0.8 * (abs(dot(noise.yz, dx)) + abs(dot(noise.yz, dy))));
	return (1.0 - smoothstep(max(reach - soft, 0.0), reach + soft, abs(noise.x))) * min(1.0, 2.0 * reach / (reach + soft));
}
/** \`slope\`: the land's; \`uneven\`: a noise that breaks the run's edge; \`cooling\`: how far it has set, 0 to 1. */
vec3 runLight(vec2 q, vec2 dx, vec2 dy, vec2 slope, Volcanic v, float uneven, float cooling, float footprint) {
	float steep = length(slope);
	vec2 way = steep > 1e-4 ? -slope / steep : vec2(0.0);
	/** How far down its run it is, and how far in from its edge. */
	float along = clamp((1.0 - v.here.g) / ${f(LOST)}, 0.0, 1.0);
	float core = smoothstep(0.5, 0.92, v.here.r + 0.5 * uneven);
	float speed = mix(8.0, 1.2, sqrt(along)) * clamp(0.35 + 1.3 * steep, 0.35, 1.2) * mix(0.42, 1.0, core) * (1.0 - cooling);
	// (Now and then a surge comes down, brighter than the rest.)
	float surge = 0.5 + 0.5 * sin(6.2832 * (5.0 * along - 0.006 * uTime) + 3.0 * noised(q, 17).x);
	float skin = mix(0.9 * exp(-0.16 * speed), 0.955, max(cooling, smoothstep(0.7, 1.0, along)));
	skin = mix(skin, 1.0, 0.45 * (1.0 - core) + 0.3 * (1.0 - surge) * smoothstep(0.05, 0.3, along));
	// It is carried on down its slope, two pictures of it by turns (flow maps, Vlachos 2010); which
	// of the two shows changes from place to place, or the whole run would pulse.
	float shift = 1.3 * noised(q, 61).x;
	float open = 0.0;
	for (int i = 0; i < 2; i++) {
		float ph = fract(uTime / 9.0 + shift + 0.5 * float(i));
		vec2 at = q - way * speed * 9.0 * (ph - 0.5) + 700.0 * float(i);
		// Plates some thirty metres across, broken into smaller ones, and between them rubble.
		float plates = openAt(noised(at, 131), skin, dx, dy);
		plates = max(plates, 0.85 * openAt(noised(at, 353), mix(skin, 1.0, 0.35), dx, dy) * shows(11.6, footprint));
		plates = max(plates, 0.7 * openAt(noised(at + 40.0, 997), mix(skin, 1.0, 0.6), dx, dy) * shows(4.1, footprint));
		open += plates * (1.0 - abs(2.0 * ph - 1.0));
	}
	// Too far off to tell them, so much of it as lies open.
	open = mix(1.15 * (1.0 - skin), open, shows(31.0, footprint));
	float inner = mix(1385.0, 1290.0, along) - 30.0 * (1.0 - core);
	inner = mix(inner, 1255.0, cooling);
	float outer = mix(1075.0, 800.0, smoothstep(0.0, 0.55, along)) - 110.0 * (1.0 - core);
	outer = mix(outer, 800.0, cooling);
	return LAVA_BRIGHT * mix(lavaGlow(outer), lavaGlow(inner), open);
}

/** (Counted from the crater, not the tile: it is the same wherever the eye is.) */
vec3 lakeNoise(vec2 c, int m) {
	return noisedIn(c, m, ivec2(0));
}
vec2 plateHash(vec2 cell) {
	uint h = hash2(ivec2(cell));
	return vec2(float(h & 0xffffu), float(h >> 16u)) / 65535.0;
}
/** Metres from c to the nearest edge between two plates about \`across\` metres wide; which plate it is (w). */
float plateEdge(vec2 c, float across, out float which) {
	vec2 p = c / across;
	vec2 cell = floor(p);
	vec2 f = p - cell;
	vec2 best = vec2(0.0);
	vec2 to = vec2(0.0);
	float least = 1e3;
	for (int j = -1; j <= 1; j++)
		for (int i = -1; i <= 1; i++) {
			vec2 o = vec2(float(i), float(j));
			vec2 r = o + 0.1 + 0.8 * plateHash(cell + o) - f;
			if (dot(r, r) < least) {
				least = dot(r, r);
				best = o;
				to = r;
			}
		}
	which = plateHash(cell + best + 91.0).x;
	float edge = 1e3;
	for (int j = -2; j <= 2; j++)
		for (int i = -2; i <= 2; i++) {
			vec2 o = best + vec2(float(i), float(j));
			vec2 r = o + 0.1 + 0.8 * plateHash(cell + o) - f;
			vec2 d = r - to;
			if (dot(d, d) > 1e-4) edge = min(edge, dot(0.5 * (to + r), normalize(d)));
		}
	return edge * across;
}
/**
 * A lake of lava: dark plates that drift from where the lava wells up to where it sinks, half a
 * metre a second, and between them the hot line where they part, all in zigzags. \`rim\`: metres to
 * its shore; \`cooling\`: how far it has set; \`stirred\`: how much an eruption churns it, both 0 to 1.
 */
vec3 lakeLight(Hollow h, vec2 dx, vec2 dy, float rim, float cooling, float stirred, float footprint) {
	float turn = h.own * 40.0;
	vec2 way = vec2(cos(turn), sin(turn));
	vec2 c = h.off - way * mod(uTime * 0.5 * (1.0 - 0.9 * cooling), 40000.0);
	vec2 bent = vec2(lakeNoise(c, 211).x, lakeNoise(c + 300.0, 211).x);
	vec2 torn = vec2(lakeNoise(c, 787).x, lakeNoise(c + 300.0, 787).x);
	float which;
	float edge = plateEdge(c + 9.0 * bent + 4.5 * torn, 36.0, which);
	float width = mix(1.5, 0.8, cooling) * (0.6 + 0.8 * which) + 0.35 * footprint;
	float line = 1.0 - smoothstep(0.4 * width, width, edge);
	line *= width > 0.0 ? min(1.0, (mix(1.5, 0.8, cooling) * (0.6 + 0.8 * which)) / width + 0.15) : 1.0;
	// Cracks not yet open all the way.
	float fine = openAt(lakeNoise(c, 443), mix(0.95, 0.985, cooling), dx, dy) * shows(9.2, footprint) * 0.45;
	// Where it sinks it is thrown up along the shore.
	float sinks = smoothstep(0.35, 1.0, dot(normalize(h.off + 1e-3), way)) * (1.0 - smoothstep(4.0, 17.0, rim + 7.0 * torn.x)) * (1.0 - cooling);
	float churned = stirred * smoothstep(-0.32, 0.25, lakeNoise(h.off + vec2(uTime * 2.0, uTime * 0.7), 173).x + 0.4 * torn.y + 0.5 * exp(-length(h.off) / 45.0));
	float open = clamp(max(max(line, fine), max(sinks, churned)), 0.0, 1.0);
	float outer = mix(mix(930.0, 1010.0, which), 760.0, cooling) + 90.0 * stirred;
	float inner = mix(1400.0, 1230.0, cooling);
	return LAVA_BRIGHT * mix(lavaGlow(outer), lavaGlow(inner), open);
}
`;
