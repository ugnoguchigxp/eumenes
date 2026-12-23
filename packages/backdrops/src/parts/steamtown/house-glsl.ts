import {
	BAYS,
	BAY_KINDS,
	Bay,
	FOOTING,
	LANTERN_HIGH,
	LANTERN_OUT,
	PER_BAY,
	TIMBER,
	UPPER_LANTERN,
} from "./kinds";
import { heightOf, storeys } from "./heights";

const f = (n: number) => n.toFixed(2);

/** A house's front: 'm' counts from its left foot, its storeys and bays come with it (./house.ts). Needs `stonework` and `rooms`. */
export const houseFront = /* glsl */ `
/** Whether a wall is grown over: 'often' of them are. */
bool ivied(float seed, float often) {
	return hash(vec3(seed, 12.0, 3.0)) < often;
}
/**
 * A creeper on a wall, highest where it has its root, that keeps off the openings and their frames, d
 * metres from a pane: green, red in autumn, in winter mostly twigs. From afar it is a mass of light
 * and dark; from close by leaves lie on that, no two of a size or hanging alike, the uppermost fewest.
 */
void ivy(vec2 m, float d, float seed) {
	float grown = 2.0 + 13.0 * noise2(vec2(m.x * 0.23 + seed, 3.0)) * noise2(vec2(m.x * 0.7, seed)) + 2.4 * (noise2(m * 0.9 + seed) - 0.5) + 1.2 * (noise2(m * 3.1) - 0.5);
	float ragged = noise2(m * 4.3 + seed) - 0.5;
	float in_ = min(smoothstep(-0.5, 1.1, grown - m.y), smoothstep(0.24, 0.46, d + 0.16 * ragged));
	if (in_ <= 0.0) return;
	float close = 1.0 - smoothstep(0.009, 0.028, px);
	vec3 tone = mix(uEvergreen, uLeaf, 0.45) * mix(vec3(1.0), vec3(0.9, 0.62, 0.5), uAutumn);
	float stem = abs(m.x + 0.35 * sin(m.y * 0.8 + seed) + 0.1 * sin(m.y * 3.1) - 1.1 * floor(m.x / 1.1 + 0.5));
	face_.colour *= 1.0 - 0.55 * in_ * thin(stem, 0.012, px);
	// The mass of it, in tufts that stand out and hollows between them.
	float tufts = 0.6 * noise2(m * 2.3 + seed) + 0.4 * noise2(m * 7.1 + seed);
	float thick = smoothstep(0.3, 0.62, in_ + 0.7 * ragged) * (1.0 - 0.86 * uBare);
	vec2 bulge = (vec2(noise2(m * 5.3 + 11.0 + seed), noise2(m * 5.3 + 37.0 + seed)) - vec2(0.5, 0.3)) * 1.1;
	face_ = Face(mix(face_.colour, tone * mix(0.24 + 0.42 * tufts, 0.17 + 0.26 * tufts, close), thick), mix(face_.slope, bulge, thick), mix(face_.hollow, 0.35 + 0.65 * tufts, thick), 0.0);
	shines *= 1.0 - thick;
	if (close <= 0.0) return;
	float often = smoothstep(0.1, 0.7, in_ + 0.5 * ragged) * (1.0 - 0.8 * uBare);
	for (float i = 0.0; i < 5.0; i++) {
		vec2 turn = vec2(cos(i * 0.9 + 0.4), sin(i * 0.9 + 0.4));
		vec2 q = vec2(dot(m, turn), dot(m, vec2(-turn.y, turn.x))) / (0.165 - 0.014 * i) + 0.37 * i + 0.3 * vec2(noise2(m * 3.0 + i), noise2(m * 3.0 + 9.0 + i));
		vec3 id = vec3(floor(q), seed + i);
		float own = hash(id);
		if (own > often * (1.05 - 0.13 * i) * (0.6 + 0.5 * tufts)) continue;
		float wide = 0.31 + 0.16 * fract(own * 83.0);
		vec2 at = fract(q) - 0.5 - (0.5 - wide) * 1.6 * (vec2(hash(id + 7.0), hash(id + 13.0)) - 0.5);
		// It hangs by its stalk, more or less askew: broad above, pointed below.
		float askew = i * 0.9 + 0.4 + 1.5 * (fract(own * 41.0) - 0.5);
		at = vec2(dot(at, vec2(cos(askew), -sin(askew))), dot(at, vec2(sin(askew), cos(askew))));
		float below = max(-at.y, 0.0) / wide;
		float leaf = length(vec2(at.x * (1.05 + 1.7 * below * below), at.y - 0.12 * wide * step(abs(at.x), 0.1 * wide))) - wide;
		float there = 1.0 - smoothstep(-0.5 * px / 0.14, 0.5 * px / 0.14 + 0.02, leaf);
		// Folded along its rib: each half has its own light.
		vec2 hangs = (vec2(fract(own * 29.0), fract(own * 53.0)) - vec2(0.5, 0.35)) * 0.9 + vec2(0.32 * sign(at.x) * cos(askew), 0.0);
		vec3 one = tone * (0.26 + 0.06 * i + 0.26 * fract(own * 17.0)) * (1.0 + 0.35 * (1.0 - smoothstep(0.0, 0.03, abs(at.x)))) * mix(vec3(1.0), vec3(1.25, 1.1, 0.7), fract(own * 61.0) * 0.6);
		float share = there * close;
		face_ = Face(mix(face_.colour, one, share), mix(face_.slope, hangs, share), mix(face_.hollow, 0.55 + 0.15 * i, share), 0.0);
		// (It throws a little shade on what lies under it.)
		face_.hollow *= 1.0 - 0.3 * close * (1.0 - share) * (1.0 - smoothstep(0.0, 0.16, leaf));
	}
}
/** Where one who looks from p along 'slope', to a metre inwards, meets the inside of an arch: how deep in, and how far up along it. */
vec2 inArch(vec2 p, vec2 slope, float w, float spring) {
	// (Straight on neither side is met, but far behind: never before the wall.)
	float deep = slope.x > 0.0 ? (w - p.x) / max(slope.x, 1e-3) : (-w - p.x) / min(slope.x, -1e-3);
	float high = p.y + slope.y * deep;
	if (high < spring) return vec2(deep, high);
	vec2 c = p - vec2(0.0, spring);
	float a = max(dot(slope, slope), 1e-4);
	float b = dot(c, slope);
	deep = (sqrt(max(b * b - a * (dot(c, c) - w * w), 0.0)) - b) / a;
	c += slope * deep;
	return vec2(deep, spring + w * atan(c.y, abs(c.x)));
}
/** The way through a house, seen into from p: its vault, the lamp in it, and the yard behind. */
vec3 passageAt(vec2 p, float w, float spring, vec3 stone, vec3 light, float seed) {
	const float far = 9.0;
	vec2 slope = look.xy / look.z;
	vec2 vault = inArch(p, slope, w, spring);
	float floor_ = slope.y < -1e-3 ? -p.y / slope.y : 1e3;
	float deep = min(min(vault.x, floor_), far);
	vec3 at = vec3(p + slope * deep, deep);
	vec3 off = at - vec3(0.0, 2.6, 6.0);
	vec3 lamp = flame * uLamps * 1.5 / (0.5 + dot(off, off) * 0.6);
	if (deep > far - 0.01) {
		// Over there a wall with a window, in what daylight falls into a yard.
		vec2 c = vec2(at.x + 0.3, at.y - 1.7);
		Face yard = Face(stone * 0.8, vec2(0.0), 1.0, 0.0);
		laidIn(yard, at.xy, vec2(0.7, 0.36), seed, 0.4);
		vec3 wall = yard.colour * yard.hollow * (light + lamp * 0.35);
		float to = max(abs(c.x) - 0.4, abs(c.y) - 0.6);
		if (to > 0.09) return wall;
		// Its frame of stone, its bars, and a curtain drawn half back before the lamp.
		if (to > 0.0) return wall * 1.35;
		float bars = max(thin(abs(c.x), 0.022, px), max(thin(abs(c.y - 0.2), 0.02, px), thin(-to, 0.03, px)));
		vec3 room = vec3(1.0, 0.66, 0.34) * (0.42 + 0.5 * exp(-dot(c - vec2(0.1, 0.25), c - vec2(0.1, 0.25)) * 5.0)) * mix(1.0, 0.55, smoothstep(0.02, 0.1, -c.x - 0.12 - 0.1 * c.y));
		return mix(mix(vec3(0.05, 0.06, 0.06), room, uLamps * 0.9), wall * 0.4, bars);
	}
	Face inside = Face(deep == floor_ ? vec3(0.2, 0.185, 0.15) : stone * 0.7, vec2(0.0), 1.0, 0.0);
	laidIn(inside, deep == floor_ ? at.xz : vault, deep == floor_ ? vec2(0.3, 0.2) : vec2(0.7, 0.4), seed, 0.6);
	return inside.colour * inside.hollow * (1.0 + 0.5 * inside.slope.x) * (light * (0.12 + 0.88 * exp(-deep * 0.9) + 0.5 * exp((deep - far) * 0.5)) + lamp);
}
/** What the house has on the ground there (./kinds.ts, Bay). */
int bayAt(float bay) {
	const int places[${BAYS}] = int[${BAYS}](${Array.from({ length: BAYS }, (_, i) => BAY_KINDS ** i).join(", ")});
	return int(vRoad.w + 0.5) / places[int(bay)] % ${BAY_KINDS};
}
/** Whether the house has a shop anywhere. */
bool trades() {
	for (int i = 0; i < ${BAYS}; i++) if (bayAt(float(i)) == ${Bay.shop}) return true;
	return false;
}
/** The paint on a shop's boards and on its door. */
vec3 paintOf(float pick) {
	return pick < 0.24 ? vec3(0.115, 0.165, 0.13) : pick < 0.45 ? vec3(0.225, 0.105, 0.085) : pick < 0.64 ? vec3(0.115, 0.145, 0.175) : pick < 0.82 ? vec3(0.235, 0.155, 0.1) : vec3(0.15, 0.13, 0.115);
}
void houseFront(vec3 stone, vec2 m, float wide, vec3 daylight, vec4 dirt, float seed, float fine) {
	const float highs[${storeys.length}] = float[${storeys.length}](${storeys.map(f).join(", ")});
	const float floorAt[${storeys.length + 1}] = float[${storeys.length + 1}](${Array.from({ length: storeys.length + 1 }, (_, i) => f(heightOf(i))).join(", ")});
	int coded = int(vBend.y + 0.5);
	int floors = coded % ${PER_BAY};
	float bays = float(coded / ${PER_BAY} % ${TIMBER / PER_BAY});
	bool timber = coded / ${TIMBER} % 2 > 0;
	int hung = coded / ${UPPER_LANTERN};
	int storey = min(int(${storeys
		.slice(1)
		.map((_, i) => `step(${f(heightOf(i + 1))}, m.y)`)
		.join(" + ")} + 0.5), floors - 1);
	float base = floorAt[storey];
	float tall = floorAt[floors];
	float high = highs[storey];
	float cell = wide / bays;
	float bay = clamp(floor(m.x / cell), 0.0, bays - 1.0);
	vec2 p = vec2(m.x - (bay + 0.5) * cell, m.y - base);
	float style = hash(vec3(seed, 7.0, 7.0));
	float pick = hash(vec3(bay, float(storey), seed));
	bool ground = storey == 0;
	int as = ground ? bayAt(bay) : -1;
	bool shop = as == ${Bay.shop};
	bool door = as == ${Bay.door};
	bool shut = as == ${Bay.shutter};
	bool passage = as == ${Bay.passage};
	// Doors and shops stand on the road, each at its own height where it climbs; what is above keeps the house's.
	if (ground) p.y -= clamp(groundAt(vPath.x + sign(vRoad.y) * p.x / max(1.0 - vBend.x * vRoad.y, 0.1)) - vWorld.y + m.y, -${f(FOOTING)}, ${f(FOOTING)});

	// The lanterns: on the ground between every other two bays, none of their light gets past the ledge; and one higher up.
	if (ground) {
		float next = floor(m.x / (cell * 2.0)) * 2.0 + 1.0;
		float other = m.x > next * cell ? next + 2.0 : next - 2.0;
		float under = uLamps * smoothstep(${f(heightOf(1) - 0.3)}, ${f(heightOf(1) - 0.36)}, m.y);
		lanternA = vec4(next * cell - m.x, ${f(LANTERN_HIGH)} - m.y, ${f(LANTERN_OUT)}, under * step(next, bays - 0.5));
		lanternB = vec4(other * cell - m.x, lanternA.yz, under * step(other, bays - 0.5) * step(0.5, other));
	} else if (hung > 0) lanternA = vec4(float(hung % 8) * cell - m.x, floorAt[hung / 8] + 2.12 - m.y, ${f(LANTERN_OUT)}, uLamps * 0.8);

	float w = storey == 1 ? 0.56 : 0.5;
	float foot = storey == 1 ? 0.12 : 0.7;
	float spring = high - 1.17;
	bool arch = !timber && (style > 0.62 || (storey == floors - 1 && style > 0.3));
	if (timber) foot = 0.95;
	if (ground) {
		w = shop || shut || passage ? min(cell * 0.41, 1.0) : door ? 0.6 : as == ${Bay.low} ? min(cell * 0.33, 0.78) : 0.55;
		foot = shop ? 0.52 : door || shut || passage ? 0.0 : as == ${Bay.low} ? 1.15 : 0.9;
		spring = shop ? 2.42 : 2.4;
		arch = !shut && as != ${Bay.low};
		if (as == ${Bay.entry}) {
			// Only the light over the door; the door stands before the wall.
			w = 0.42;
			foot = 2.44;
			spring = 2.5;
		}
	}
	float d = opening(p, w, foot, spring, arch);
	vec2 over = awayFrom(p, w, foot, spring, arch);
	vec4 broad = texture2D(uGrime, m / 15.0 + seed * 0.31);

	Face wall = Face(stone, vec2(0.0), 1.0, 0.0);
	float edge = min(m.x, wide - m.x);
	bool brick = !timber && hash(vec3(seed, 3.0, 9.0)) < 0.3;
	if (shop) {
		// A front of painted boards set before the stone: pilasters between the windows, panels under them.
		vec3 paint = paintOf(style);
		wall = Face(paint * (0.8 + 0.4 * dirt.b), vec2(0.0), 1.0, 0.5);
		panel(wall, vec2(cell * 0.5 - abs(p.x) - 0.17, p.y - 1.62) * vec2(p.x < 0.0 ? 1.0 : -1.0, 1.0), vec2(0.085, 0.98), 0.022, 1.0);
		panel(wall, vec2(p.x, p.y - 0.27), vec2(w - 0.06, 0.15), 0.026, 1.0);
		ledge(wall, p.y, 2.86, 2.95, step(w + 0.03, abs(p.x)), paint * 1.3);
		ledge(wall, p.y, 0.06, 0.13, 1.0, paint * 1.1);
		wall.slope += (texture2D(uGrime, m * vec2(1.0, 0.1) / 0.9 + seed).b - 0.5) * vec2(0.12, 0.0) * fine;
	} else if (timber && !ground) {
		// Posts at the bays' joints, beams under and over the windows, braces below: between them plaster.
		float slope = (foot - 0.3) / (cell * 0.5);
		float brace = abs(p.y - 0.14 - (mod(floor(pick * 16.0), 2.0) < 0.5 ? abs(p.x) : cell * 0.5 - abs(p.x)) * slope) / sqrt(1.0 + slope * slope);
		float beam = min(min(cell * 0.5 - abs(p.x) - 0.1, abs(p.y - 0.1) - 0.13), min(abs(p.y - foot + 0.2) - 0.07, abs(p.y - high + 0.16) - 0.08));
		if (p.y < foot - 0.2) beam = min(beam, brace - 0.055);
		vec3 oak = mix(vec3(0.17, 0.115, 0.08), vec3(0.15, 0.125, 0.1), style) * (0.6 + 0.8 * dirt.b);
		float in_ = 1.0 - smoothstep(-px, px, beam);
		wall.colour = mix(mix(vec3(0.46, 0.41, 0.33), vec3(0.42, 0.34, 0.25), style) * (0.8 + 0.4 * dirt.r), oak, in_);
		grain(wall, m, seed, mix(0.9, 0.5, in_));
		// The beams stand out of the plaster, their edges worn.
		wall.hollow *= 1.0 - 0.55 * exp(-max(beam, 0.0) / 0.045) * (1.0 - in_);
		wall.colour *= 1.0 + 0.5 * strip(beam + 0.02, 0.022) * in_;
	} else {
		bool corner = !ground && edge < (mod(floor(m.y / 0.36), 2.0) < 0.5 ? 0.5 : 0.33);
		if (ground) laidIn(wall, m, vec2(0.95, 0.46), seed, 1.0);
		else if (corner) {
			// Stones that bind the corner, long and short by turns.
			float row = floor(m.y / 0.36);
			float long_ = mod(row, 2.0) < 0.5 ? 0.5 : 0.33;
			wall.colour = stone * (1.0 + 0.3 * hash(vec3(row, seed, 8.0)));
			panel(wall, vec2((edge - long_ * 0.5) * (m.x < wide * 0.5 ? 1.0 : -1.0), m.y - (row + 0.5) * 0.36), vec2(long_ * 0.5, 0.18), 0.034, -1.0);
		} else if (brick) {
			wall.colour = mix(vec3(0.34, 0.215, 0.165), vec3(0.345, 0.255, 0.195), style);
			laidIn(wall, m, vec2(0.25, 0.082), seed, 0.6);
		} else {
			laidIn(wall, m, vec2(0.85, 0.36), seed, 0.22);
			// There plaster has gone over some of the stones, and come off again.
			float over_ = smoothstep(0.44, 0.5, broad.g + 0.25 * (dirt.r - 0.5)) * step(0.45, hash(vec3(seed, 4.0, 4.0)));
			wall.colour = mix(wall.colour, stone * 1.06, 0.8 * over_);
			wall.slope *= 1.0 - 0.8 * over_;
			wall.hollow = mix(wall.hollow, 1.0, 0.8 * over_);
		}
		grain(wall, m, seed, 1.0);
	}
	// Soot in the lee of the ledges, rain down from them, damp at the foot.
	wall.colour *= 0.6 + 0.66 * broad.r + 0.2 * dirt.r;
	wall.colour *= 1.0 - (shop ? 0.08 : ground ? 0.2 : 0.3) * smoothstep(0.5, 0.78, dirt.b);
	wall.colour = mix(wall.colour, wall.colour * vec3(0.78, 0.9, 0.82), smoothstep(0.55, 0.8, broad.b) * 0.5);
	if (ground) wall.colour *= 0.62 + 0.38 * smoothstep(0.0, 0.8, p.y + 0.3 * (dirt.r - 0.5));
	// The shade under the ledges and the eaves, over the ledge, and by the ground.
	if (ground) {
		float below = max(${f(heightOf(1) - 0.32)} - m.y, 0.0);
		wall.hollow *= (1.0 - 0.6 * exp(-below / 0.28)) * (1.0 - 0.5 * exp(-max(p.y, 0.0) / 0.16));
	} else if (storey == 1) wall.hollow *= 1.0 - 0.5 * exp(-p.y / 0.2);
	wall.hollow *= 1.0 - 0.66 * exp(-max(tall - 0.62 - m.y, 0.0) / 0.55);

	// Round the opening: its surround, a keystone, a pediment on the first floor, a sill.
	bool framed = p.y > max(foot - 0.02, 0.0) || shop;
	vec3 dressed = timber && !ground ? vec3(0.2, 0.14, 0.1) : stone * 1.24 * (0.72 + 0.45 * dirt.r);
	float crown = spring + w;
	if (d > 0.0) {
		if (framed) surround(wall, d, over, shop ? 0.09 : 0.17, shop ? paintOf(style) * 1.5 : dressed);
		if (arch && !shop) {
			float key = max(abs(p.x) - 0.11 - 0.1 * (p.y - crown), max(crown - 0.04 - p.y, p.y - crown - 0.3));
			if (key < 0.0) {
				wall.colour = dressed * 1.1;
				wall.slope = vec2(sign(p.x) * strip(key + 0.014, 0.028) * step(abs(p.y - crown - 0.13), 0.15), 0.9 * strip(crown + 0.286 - p.y, 0.03));
				wall.hollow = 1.0;
			} else if (abs(p.x) < 0.17 && p.y < crown) wall.hollow *= 1.0 - 0.4 * exp((p.y - crown) / 0.04);
		}
		if (storey == 1 && !arch && !timber) {
			float slant = spring + 0.62 - abs(p.x) * 0.42;
			float gable = max(p.y - slant, max(spring + 0.36 - p.y, abs(p.x) - 0.86));
			if (gable < 0.0) {
				wall.colour = dressed;
				wall.slope = vec2(0.38 * sign(p.x), 0.9) * strip(p.y - slant + 0.03, 0.06) - vec2(0.38 * sign(p.x), 0.9) * strip(p.y - slant + 0.095, 0.03) - vec2(0.0, 0.9) * strip(p.y - spring - 0.385, 0.05);
				wall.hollow = 1.0 - 0.5 * smoothstep(-0.13, -0.08, p.y - slant) * step(p.y - slant, -0.075);
			} else if (abs(p.x) < 0.86 && p.y < spring + 0.36) wall.hollow *= 1.0 - 0.6 * exp((p.y - spring - 0.36) / 0.09);
		}
		if (!shop && foot > 0.5 && as != ${Bay.entry}) ledge(wall, p.y, foot - 0.14, foot, step(abs(p.x), w + 0.22), dressed * 1.06);
	}
	bool glazing = !passage && !shut;
	float on = (shop ? 1.0 : step(pick, ground ? 0.7 : 0.45)) * uLamps;
	face_ = wall;
	if (d > 0.0) {
		// What the lit panes throw on their own frames.
		if (glazing) shines = wall.colour * flame * on * (shop ? 0.4 : 0.24) * exp(-d / 0.16);
		if (!timber && ivied(seed, 0.13) && !trades()) ivy(m, d, seed);
		return;
	}
	if (passage) {
		shines = passageAt(p, w, spring, stone, daylight, seed) * (1.0 - 0.4 * exp(d / 0.05));
		face_ = Face(vec3(0.0), vec2(0.0), 0.0, 0.0);
		return;
	}

	// What lies in the opening is set back by the depth of the wall.
	float depth = shop ? 0.14 : 0.26;
	vec2 slip = look.xy / look.z * depth;
	vec2 b = p + slip;
	float within = opening(b, w, foot, spring, arch);
	if (within > 0.0) {
		// The wall's own thickness: lit from the street in front, and from the room at its inner edge.
		float in_ = clamp(-d / (within - d), 0.0, 1.0);
		vec2 back = -awayFrom(b, w, foot, spring, arch);
		vec3 reveal = shop ? paintOf(style) * 1.2 : timber && !ground ? vec3(0.17, 0.12, 0.085) : stone * (0.72 + 0.4 * dirt.r);
		// (Its stones go round the corner with it.)
		vec2 round_ = vec2(in_ * depth, abs(back.x) > abs(back.y) ? m.y : m.x);
		face_ = Face(reveal, back * 2.4, 0.92 - 0.55 * in_, 0.0);
		if (!shop && !timber) {
			face_.colour *= 0.86 + 0.28 * hash(vec3(floor(round_.y / 0.36), seed, 6.0));
			face_.hollow *= 1.0 - 0.5 * strip(fract(round_.y / 0.36) * 0.36 - 0.18, 0.012);
		}
		face_.colour *= 0.7 + 0.6 * texture2D(uGrime, round_ / 1.1 + seed).g;
		// (Under a door it is a step, worn and dark.)
		if (back.y > 0.5 && foot < 0.05) face_ = Face(stone * 0.5 * (0.7 + 0.5 * dirt.r), vec2(0.0, 0.6), 0.7, 0.0);
		shines = face_.colour * flame * on * (0.06 + 0.5 * in_ * in_);
		return;
	}
	// The shade of the wall on what stands in it: deepest under its head.
	float shade_ = (1.0 - 0.45 * exp(within / 0.07)) * (1.0 - 0.3 * smoothstep(0.35, 0.0, crown - b.y));
	if (shut) {
		float slat = fract(b.y / 0.13);
		face_ = Face(mix(vec3(0.13, 0.155, 0.135), vec3(0.17, 0.11, 0.08), step(0.5, pick)) * (0.65 + 0.6 * dirt.r), vec2(0.0, mix(0.0, 0.8 - 1.5 * step(0.86, slat), fine)), shade_ * (1.0 - 0.6 * smoothstep(0.75, 1.0, slat) * fine), 0.12);
		return;
	}
	roomOn = on;
	paneAt = b;
	if (shop) {
		// Shops next to each other are one, and so is the room behind their windows.
		float from = bay;
		float to = bay;
		for (int i = 0; i < 6 && from > 0.5 && bayAt(from - 1.0) == ${Bay.shop}; i++) from -= 1.0;
		for (int i = 0; i < 6 && to < bays - 1.5 && bayAt(to + 1.0) == ${Bay.shop}; i++) to += 1.0;
		isShop = true;
		paneAt.x += (bay - from + 0.5) * cell;
		roomIs = vec4((to - from + 1.0) * cell, (bay - from + 0.5) * cell, foot, 0.0);
		roomSeed = seed + from * 7.0;
	} else {
		roomIs = vec4(w, foot, crown, high);
		roomSeed = seed + bay * 7.0 + float(storey) * 31.0;
	}
	// Bars up and across, in the arch a fan of them: q leads away from the nearest one's middle.
	vec2 c = vec2(b.x, b.y - spring);
	vec2 q;
	if (arch && c.y > 0.0) {
		float r = length(c);
		float turn = (fract(atan(c.y, c.x) / 0.5236) - 0.5) * 0.5236 * r;
		turn = turn - sign(turn) * 0.2618 * r;
		q = vec2(abs(turn), min(abs(r - w * 0.45), abs(c.y)));
		if (r < w * 0.45) q.x = 9.0;
	} else {
		q = vec2(shop ? min(abs(b.x), abs(abs(b.x) - w * 0.5)) : abs(b.x), shop ? 9.0 : 0.26 - abs(fract((b.y - foot) / 0.52) - 0.5) * 0.52);
	}
	float half_ = ground ? 0.024 : 0.019;
	float bar = max(max(thin(q.x, half_, px), thin(q.y, half_, px)), smoothstep(-0.062 - px, -0.062, within));
	Face frame = Face(shop || door ? paintOf(style) * 1.1 : vec3(0.15, 0.115, 0.085), vec2(0.0, 0.25), shade_, 0.3);
	if (door && b.y < 2.1) {
		// Two leaves of panels, glazed above the hand.
		vec2 leaf = vec2(abs(abs(b.x) - w * 0.5), b.y);
		frame.colour = paintOf(fract(style * 7.3)) * (0.75 + 0.5 * texture2D(uGrime, b * vec2(1.3, 0.12) + seed).b);
		frame.slope = vec2(0.0);
		vec2 to = vec2(abs(b.x) - w * 0.5, b.y - 0.55) * vec2(b.x < 0.0 ? -1.0 : 1.0, 1.0);
		panel(frame, to, vec2(0.185, 0.34), 0.03, 1.0);
		panel(frame, to, vec2(0.12, 0.27), 0.022, -1.0);
		frame.hollow *= 1.0 - 0.7 * strip(b.x, 0.012);
		bar = b.y < 1.0 ? 1.0 : max(bar, smoothstep(0.19 - px, 0.19 + px, leaf.x));
		float knob = length(vec2(abs(b.x) - 0.07, b.y - 1.02));
		if (knob < 0.035) frame = Face(vec3(0.5, 0.36, 0.17), vec2(abs(b.x) - 0.07, b.y - 1.02) / 0.035, shade_, 1.6);
	}
	face_ = frame;
	shines = frame.colour * flame * on * 0.12 * bar;
	pane = 1.0 - bar;
}
/** The front of a house or a tower far off: storeys and lit windows. */
vec3 farFront(vec3 colour, vec3 light, vec2 m, vec2 fw, float seed) {
	const vec2 cell = vec2(2.7, 4.0);
	vec2 q = m / cell;
	vec2 at = (fract(q) - 0.5) * cell;
	float e = max(fw.x, fw.y);
	float d = at.y > 0.2 ? length(at - vec2(0.0, 0.2)) - 0.5 : max(abs(at.x) - 0.5, -1.0 - at.y);
	float pick = hash(vec3(floor(q), seed));
	float on = step(0.72, pick) * uLamps;
	colour *= 1.0 - 0.25 * step(0.9, fract(m.y / 12.0));
	vec3 pane = mix(vec3(0.05, 0.06, 0.06), vec3(1.0, 0.68, 0.33) * (0.55 + 1.6 * fract(pick * 13.0) * smoothstep(0.7, -0.6, at.y)), on);
	return mix(colour * light, pane, (1.0 - smoothstep(-e, e, d)) * (1.0 - smoothstep(0.5, 1.6, e)) * mix(0.5, 1.0, on));
}
/** A lit room behind an opening of a wall that is 'deep' metres thick: c lies in it, d metres from its edge. own, on: whose room it is, and whether its lamp is lit. */
void pierced(vec3 stone, vec2 c, float d, float w, float foot, float spring, float high, float deep, float own, float on) {
	vec2 b = c + look.xy / look.z * deep;
	float within = opening(b, w, foot, spring, true);
	if (within > 0.0) {
		float in_ = clamp(-d / (within - d), 0.0, 1.0);
		face_ = Face(stone * 0.8, -awayFrom(b, w, foot, spring, true) * 2.4, 0.9 - 0.5 * in_, 0.0);
		shines = stone * flame * on * 0.4 * in_ * in_;
		return;
	}
	roomIs = vec4(w, foot, spring + w, high);
	paneAt = b;
	roomSeed = own;
	roomOn = on;
	face_ = Face(vec3(0.12, 0.09, 0.065), vec2(0.0, 0.3), 0.8, 0.3);
	pane = 1.0 - max(max(thin(abs(b.x), 0.02, px), thin(abs(mod(b.y, 0.45) - 0.22), 0.016, px)), smoothstep(-0.05 - px, -0.05, within));
}
/** A wall of storeys, each 'high', with an arched window in every 'cell' metres, or in so many of them: 'often'. d: metres to the nearest pane. */
void windowed(vec3 stone, vec2 m, float cell, float often, float seed, float fine, out float d) {
	const float high = 3.2;
	vec2 id = floor(m / vec2(cell, high));
	vec2 c = vec2(mod(m.x, cell) - cell * 0.5, mod(m.y, high));
	float w = min(0.5, cell * 0.32);
	bool open_ = id.y >= 0.0 && hash(vec3(id, seed + 2.0)) <= often;
	d = open_ ? opening(c, w, 0.9, 2.0, true) : 9.0;
	Face wall = Face(stone, vec2(0.0), 1.0, 0.0);
	laidIn(wall, m, vec2(0.8, 0.4), seed, 0.4);
	grain(wall, m, seed, 1.0);
	wall.colour *= 1.0 - 0.3 * smoothstep(0.5, 0.78, texture2D(uGrime, m / 3.7 + seed * 0.2).b);
	if (open_ && c.y > 0.88) surround(wall, d, awayFrom(c, w, 0.9, 2.0, true), 0.13, stone * 1.25);
	if (open_) ledge(wall, c.y, 0.78, 0.9, step(abs(c.x), w + 0.16), stone * 1.3);
	// A course of stone at every floor.
	if (id.y >= 0.0) ledge(wall, c.y, 0.0, 0.16, 1.0, stone * 1.18);
	face_ = wall;
	if (d > 0.0) return;
	pierced(stone, c, d, w, 0.9, 2.0, high, 0.2, seed + id.x * 3.0 + id.y * 17.0, step(hash(vec3(id, seed)), 0.6) * uLamps);
}
/** The wall of a hall or a covered way over the street, 'size' wide and high: posts, a row of arched windows between them, panels below and beams above. */
void galleryWall(vec3 paint, vec2 m, vec2 size, float seed) {
	float count = max(1.0, floor(size.x / 1.17 + 0.5));
	float cell = size.x / count;
	float floors = max(1.0, floor(size.y / 2.8));
	float high = size.y / floors;
	vec2 id = clamp(floor(m / vec2(cell, high)), vec2(0.0), vec2(count, floors) - 1.0);
	vec2 p = m - vec2((id.x + 0.5) * cell, id.y * high);
	float w = cell * 0.5 - 0.17;
	float spring = high - 0.5 - w;
	float d = opening(p, w, 1.06, spring, true);
	Face wall = Face(paint * (0.8 + 0.4 * hash(vec3(id, seed))), vec2(0.0), 1.0, 0.25);
	// What is set back between the posts, and they themselves.
	float post = cell * 0.5 - abs(p.x) - 0.1;
	if (post < 0.0) wall.colour = paint * 1.25;
	wall.slope.x -= sign(p.x) * strip(post, 0.036) * 0.9;
	wall.hollow *= 1.0 - 0.5 * exp(-max(post, 0.0) / 0.05) * step(0.0, post);
	panel(wall, vec2(p.x, p.y - 0.56), vec2(w - 0.02, 0.3), 0.03, 1.0);
	ledge(wall, p.y, 0.0, 0.14, 1.0, paint * 1.3);
	ledge(wall, p.y, 0.95, 1.04, step(abs(p.x), w + 0.1), paint * 1.45);
	ledge(wall, p.y, high - 0.24, high, 1.0, paint * 1.2);
	grain(wall, m, seed, 0.6);
	if (d > 0.0) surround(wall, d, awayFrom(p, w, 1.06, spring, true), 0.07, paint * 1.5);
	face_ = wall;
	if (d <= 0.0) pierced(paint, p, d, w, 1.06, spring, high, 0.09, seed + floor(id.x / 3.0) * 5.0 + id.y * 17.0, uLamps);
}
/** A turret's wall: 'm' runs round it. Eight windows to a storey, and more in a wide one. */
void turretWall(vec3 stone, vec2 m, float around, float seed, float fine) {
	float d;
	windowed(stone, m, around / max(8.0, floor(around / 2.6 + 0.5)), 1.0, seed, fine, d);
}
`;
