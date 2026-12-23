import { BAY_KINDS, Bay, FOOTING, PER_BAY, TIMBER } from "./kinds";
import { storeys } from "./heights";

const f = (n: number) => n.toFixed(2);

/** Lines, openings and what is seen through them: for houses, towers and roofs. Needs `streetLight`. */
export const openings = /* glsl */ `
/** Metres to a picture element here. */
float px;
/** How much of an inked line of half the width 'w', in picture elements, is here: d metres from its middle. Gone from afar. */
float line(float d, float w) {
	return (1.0 - smoothstep(0.5, 1.5, abs(d) / px - w)) * (1.0 - smoothstep(0.035, 0.11, px));
}
/** Something thinner than a picture element keeps its share of it. */
float thin(float d, float half_, float e) {
	float h = max(half_, 0.5 * e);
	return clamp((h - d) / e + 0.5, 0.0, 1.0) * half_ / h;
}
/** An opening of half the width w from 'foot' up, whose head springs at 'spring': an arch, or nearly flat. Inside it is negative. */
float opening(vec2 p, float w, float foot, float spring, bool arch) {
	float d = arch && p.y > spring ? length(vec2(p.x, p.y - spring)) - w : abs(p.x) - w;
	if (!arch) d = max(d, p.y - spring - w * 0.35);
	return max(d, foot - p.y);
}
/** How bright a wall of cut stones is, a 'block' of so many metres in each row half a stone on. */
float masonry(vec2 m, vec2 block, float seed, float joint) {
	vec2 q = m / block;
	q.x += 0.5 * mod(floor(q.y), 2.0);
	vec2 to = (0.5 - abs(fract(q) - 0.5)) * block;
	return (0.86 + 0.24 * hash(vec3(floor(q), seed))) * (1.0 - joint * line(min(to.x, to.y), 0.3));
}
/** A lit room behind a curtain: brighter above, where its lamp hangs. */
vec3 roomGlow(vec2 p, float w, float high, float seed, float on) {
	vec3 tone = mix(vec3(0.94, 0.70, 0.40), vec3(0.96, 0.80, 0.55), hash(vec3(seed, 4.0, 2.0)));
	vec3 lit = tone * (0.62 + 0.55 * p.y / high) * (1.0 - 0.25 * abs(p.x) / w);
	float curtain = smoothstep(w * (0.45 + 0.35 * hash(vec3(seed, 6.0, 1.0))), w * 1.02, abs(p.x) + 0.05 * sin(p.y * 2.0));
	lit *= 1.0 - 0.38 * curtain * (0.7 + 0.3 * sin(abs(p.x) * 60.0));
	return mix(vec3(0.045, 0.06, 0.06) + uHaze * 0.35, lit * mix(0.5, 1.02, uLamps), on);
}
/** Whether a wall is grown over: 'often' of them are. */
bool ivied(float seed, float often) {
	return hash(vec3(seed, 12.0, 3.0)) < often;
}
/** A creeper on a wall, highest where it has its root, that keeps off the panes, d metres away: green, red in autumn, in winter mostly twigs. */
void ivy(inout vec3 col, vec3 light, vec2 m, float d, float seed, float fine) {
	float grown = 2.0 + 13.0 * noise2(vec2(m.x * 0.23 + seed, 3.0)) * noise2(vec2(m.x * 0.7, seed)) + 2.4 * (noise2(m * 0.9 + seed) - 0.5) + 1.2 * (noise2(m * 3.1) - 0.5);
	float in_ = min(smoothstep(-0.4, 1.4, grown - m.y), smoothstep(-0.02, 0.16, d));
	if (in_ <= 0.0) return;
	vec3 tone = mix(uEvergreen, uLeaf, 0.45) * mix(vec3(1.0), vec3(0.9, 0.62, 0.5), uAutumn);
	// Its stems, and over them its leaves: three layers, each leaf somewhere in a cell of its own.
	float stem = abs(m.x + 0.35 * sin(m.y * 0.8 + seed) + 0.1 * sin(m.y * 3.1) - 1.1 * floor(m.x / 1.1 + 0.5));
	col *= 1.0 - 0.55 * in_ * (1.0 - smoothstep(0.01, 0.01 + px, stem));
	float often = in_ * (1.0 - 0.72 * uBare);
	for (float i = 0.0; i < 3.0; i++) {
		// (Each layer lies askew to the others, or from afar they would show as a grid.)
		vec2 turn = vec2(cos(i * 0.9 + 0.4), sin(i * 0.9 + 0.4));
		vec2 q = vec2(dot(m, turn), dot(m, vec2(-turn.y, turn.x))) / (0.16 + 0.025 * i) + 0.37 * i;
		vec3 id = vec3(floor(q), seed + i);
		float own = hash(id);
		vec2 at = fract(q) - 0.5;
		at = vec2(dot(at, vec2(turn.x, -turn.y)), dot(at, turn.yx)) - 0.3 * (vec2(hash(id + 7.0), hash(id + 13.0)) - 0.5);
		// Broad above, pointed below.
		float leaf = length(vec2(at.x * (1.0 + 0.9 * max(-at.y, 0.0) * 2.0), at.y)) - 0.44;
		float there = step(own, often) * (1.0 - smoothstep(0.0, 0.06 + px * 5.0, leaf));
		vec3 one = tone * (0.36 + 0.14 * i + 0.32 * fract(own * 17.0)) * (1.0 - 0.35 * smoothstep(-0.12, 0.0, leaf) * fine);
		col = mix(col, one * light, mix(often * 0.6, there, fine));
	}
}
/** Where one who looks from p along 'slope', to a metre inwards, meets the inside of an arch: how deep in, and how far up along it. */
vec2 inArch(vec2 p, vec2 slope, float w, float spring) {
	float deep = ((slope.x > 0.0 ? w : -w) - p.x) / (abs(slope.x) < 1e-3 ? 1e-3 : slope.x);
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
vec3 passageAt(vec2 p, vec3 dir, float w, float spring, vec3 stone, vec3 light, float seed) {
	const float far = 9.0;
	vec2 slope = dir.xy / dir.z;
	vec2 vault = inArch(p, slope, w, spring);
	float floor_ = slope.y < -1e-3 ? -p.y / slope.y : 1e3;
	float deep = min(min(vault.x, floor_), far);
	vec3 at = vec3(p + slope * deep, deep);
	vec3 off = at - vec3(0.0, 2.6, 6.0);
	vec3 lamp = vec3(1.0, 0.68, 0.36) * uLamps * 1.5 / (0.5 + dot(off, off) * 0.6);
	if (deep > far - 0.01) {
		// Over there a wall with a window, in what daylight falls into a yard.
		vec2 c = vec2(at.x + 0.3, at.y - 1.7);
		vec3 yard = stone * 0.8 * masonry(at.xy, vec2(0.7, 0.36), seed, 0.4) * (light + lamp * 0.35);
		return max(abs(c.x) - 0.4, abs(c.y) - 0.6) < 0.0 ? mix(vec3(0.05, 0.06, 0.06), vec3(1.0, 0.7, 0.38), uLamps * 0.9) : yard;
	}
	vec3 inside = deep == floor_
		? vec3(0.2, 0.185, 0.15) * masonry(at.xz, vec2(0.3, 0.2), seed, 0.5)
		: stone * 0.7 * masonry(vault, vec2(0.7, 0.4), seed, 0.5);
	return inside * (light * (0.15 + 0.85 * exp(-deep * 0.7) + 0.5 * exp((deep - far) * 0.5)) + lamp);
}
/** A shop seen through its window: dir looks along the wall, up and in. Shelves at the back, a lamp in the middle. */
vec3 shopWithin(vec2 p, vec3 dir, float wide, float seed) {
	const float deep = 2.8;
	const float high = 3.3;
	vec2 slope = dir.xy / dir.z;
	float side = ((slope.x > 0.0 ? wide : -wide) - p.x) / (abs(slope.x) < 1e-3 ? 1e-3 : slope.x);
	float level = ((slope.y > 0.0 ? high : 0.0) - p.y) / (abs(slope.y) < 1e-3 ? 1e-3 : slope.y);
	float t = min(deep, min(max(side, 0.0), max(level, 0.0)));
	vec3 at = vec3(p + slope * t, t);
	vec3 off = at - vec3(0.0, 2.55, 1.2);
	vec3 paint = mix(vec3(0.62, 0.45, 0.28), vec3(0.5, 0.47, 0.34), hash(vec3(seed, 9.0, 3.0)));
	float fine = 1.0 - smoothstep(0.05, 0.16, px);
	if (t > deep - 0.01 || side < level) {
		// Shelves, and what stands on them: jars and boxes of one height and another.
		vec2 q = vec2(t > deep - 0.01 ? at.x : at.z, at.y) / vec2(0.24, 0.46);
		vec2 id = floor(q);
		vec2 f = fract(q);
		float pick = hash(vec3(id, seed));
		float thing = step(0.25, pick) * step(abs(f.x - 0.5), 0.2 + 0.24 * fract(pick * 7.0)) * step(f.y, 0.35 + 0.45 * fract(pick * 13.0));
		vec3 good = mix(vec3(0.34, 0.2, 0.12), vec3(0.42, 0.4, 0.3), fract(pick * 29.0));
		float shelved = step(at.y, 2.35) * step(0.5, at.y) * fine;
		paint = mix(paint, mix(paint * 0.45, good, thing), shelved);
		paint *= 1.0 - 0.6 * step(0.92, f.y) * shelved;
	} else paint *= slope.y > 0.0 ? 0.9 : 0.4;
	float lit = 1.9 / (0.75 + dot(off, off) * 0.55);
	return paint * vec3(1.0, 0.78, 0.5) * lit + vec3(1.0, 0.8, 0.52) * 1.6 * exp(-dot(off, off) * 14.0);
}
/** What the glass of a wall mirrors: the houses over the street, and over their roofs the sky. */
vec3 glassMirrors(float s, float u, float h, vec3 dir, vec3 ray) {
	vec2 w = softAt(s);
	// (Where the look meets the wall over there: along it, and up.)
	vec2 there = vec2(s, h) + dir.xy / dir.z * (w.x + w.y);
	vec3 id = vec3(floor(there / vec2(2.3, 3.3)), 5.0);
	vec2 c = abs(fract(there / vec2(2.3, 3.3)) - 0.5) * vec2(2.3, 3.3);
	float e = 0.12 + 2.0 * px;
	float pane = (1.0 - smoothstep(0.5 - e, 0.5 + e, c.x)) * (1.0 - smoothstep(0.95 - e, 0.95 + e, c.y));
	float tone = hash(vec3(floor(there.x / 13.8), 2.0, 5.0));
	vec3 houses = (uFill * 0.3 + uSunlight * 0.05) * mix(vec3(0.95, 0.88, 0.7), vec3(0.72, 0.8, 0.7), tone) + uHaze * 0.12;
	houses *= (1.0 - 0.42 * pane) * (0.6 + 0.4 * smoothstep(0.0, 7.0, there.y));
	houses += vec3(1.0, 0.68, 0.34) * 0.5 * uLamps * pane * step(hash(id), 0.4);
	return mix(houses, skyAt(ray), smoothstep(-0.6, 0.6, there.y - eavesAt(s)));
}
`;

/** A house's front: 'm' counts from its left foot, its storeys and bays come with it (./house.ts). */
export const houseFront = /* glsl */ `
/** What the house has on the ground there (./kinds.ts, Bay). */
int bayAt(float bay) {
	float code = floor(vRoad.w + 0.5);
	for (float i = 0.0; i < bay; i++) code = floor(code / ${BAY_KINDS}.0);
	return int(mod(code, ${BAY_KINDS}.0) + 0.5);
}
vec3 houseFront(vec3 stone, vec3 light, vec2 m, float wide, vec3 dir, vec3 ray, float seed, float fine) {
	const float highs[${storeys.length}] = float[${storeys.length}](${storeys.map(f).join(", ")});
	float coded = floor(vBend.y + 0.5);
	bool timber = coded > ${TIMBER}.0 - 0.5;
	if (timber) coded -= ${TIMBER}.0;
	float bays = floor(coded / ${PER_BAY}.0);
	int floors = int(coded - bays * ${PER_BAY}.0 + 0.5);
	float base = 0.0;
	int storey = 0;
	for (int i = 0; i < floors - 1; i++) {
		if (m.y < base + highs[i]) break;
		base += highs[i];
		storey++;
	}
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
	vec4 dirt = texture2D(uGrime, m / 3.7 + seed * 0.137);
	vec4 broad = texture2D(uGrime, m / 15.0 + seed * 0.31);

	vec3 wall = stone;
	if (shop) {
		// A front of painted boards set before the stone.
		wall = style < 0.55 ? vec3(0.235, 0.155, 0.11) : style < 0.8 ? vec3(0.15, 0.19, 0.165) : vec3(0.18, 0.135, 0.12);
		float panel = max(abs(cell * 0.5 - abs(p.x) - 0.17) - 0.09, abs(p.y - 1.4) - 1.0);
		wall *= (1.0 - 0.3 * line(panel, 0.6) - 0.12 * step(panel, 0.0)) * (0.8 + 0.4 * dirt.b);
	} else if (timber && !ground) {
		// Posts at the bays' joints, beams under and over the windows, braces below: between them plaster.
		float slope = (foot - 0.3) / (cell * 0.5);
		float brace = abs(p.y - 0.14 - (mod(floor(pick * 16.0), 2.0) < 0.5 ? abs(p.x) : cell * 0.5 - abs(p.x)) * slope) / sqrt(1.0 + slope * slope);
		float beam = min(min(cell * 0.5 - abs(p.x) - 0.1, abs(p.y - 0.1) - 0.13), min(abs(p.y - foot + 0.2) - 0.07, abs(p.y - high + 0.16) - 0.08));
		if (p.y < foot - 0.2) beam = min(beam, brace - 0.055);
		vec3 oak = mix(vec3(0.2, 0.14, 0.1), vec3(0.17, 0.145, 0.12), style) * (0.75 + 0.5 * dirt.b);
		wall = mix(mix(vec3(0.46, 0.42, 0.33), vec3(0.42, 0.34, 0.24), style), oak, 1.0 - smoothstep(-px, px, beam));
		wall *= 1.0 - 0.6 * line(beam, 0.3);
	} else {
		// Deep joints on the ground, fine ones above; there plaster has gone over some of them.
		vec2 block = ground ? vec2(0.95, 0.46) : vec2(0.85, 0.36);
		vec2 q = m / block;
		q.x += 0.5 * mod(floor(q.y), 2.0);
		vec2 to = (0.5 - abs(fract(q) - 0.5)) * block;
		wall *= 0.86 + 0.24 * hash(vec3(floor(q), seed));
		wall *= 1.0 - (ground ? 0.55 : 0.3) * line(min(to.x, to.y), ground ? 0.8 : 0.25) * (0.5 + 0.5 * step(0.35, dirt.r));
		if (!ground && hash(vec3(floor(m / 3.0), seed + 4.0)) > 0.5) wall = mix(wall, stone * 1.08, 0.55 * smoothstep(0.35, 0.6, broad.g));
	}
	wall *= 0.62 + 0.62 * broad.r + 0.22 * dirt.r;
	wall = mix(wall, wall * vec3(0.8, 0.95, 0.85), smoothstep(0.55, 0.8, broad.b) * 0.6);
	// The shade under the ledge.
	wall *= 0.72 + 0.28 * smoothstep(0.0, 1.1, high - p.y);

	// Round the opening: its surround, a keystone, a pediment on the first floor, a sill.
	float rim = d - 0.17;
	if (rim < 0.0 && d > 0.0 && p.y > foot - 0.02) {
		wall = (shop ? wall * 1.35 : timber && !ground ? vec3(0.22, 0.155, 0.11) : stone * 1.28) * (0.75 + 0.4 * dirt.r);
		wall *= 1.0 + 0.25 * smoothstep(0.06, 0.0, abs(d - 0.12));
	}
	float crown = spring + w;
	if (arch && !shop && abs(p.x) < 0.11 + 0.1 * (p.y - crown) && p.y > crown - 0.03 && p.y < crown + 0.3) wall = stone * 1.4;
	if (storey == 1 && !arch && !timber) {
		float gable = max(p.y - (spring + 0.62 - abs(p.x) * 0.42), max(spring + 0.36 - p.y, abs(p.x) - 0.86));
		if (gable < 0.0) wall = stone * (gable > -0.07 ? 1.45 : 1.0);
		wall *= 1.0 - 0.7 * line(gable, 0.4);
	}
	if (!shop && foot > 0.5 && as != ${Bay.entry} && abs(p.x) < w + 0.22 && p.y < foot && p.y > foot - 0.14) wall = stone * 1.4;
	wall *= 1.0 - 0.75 * line(rim, 0.3) * step(foot - 0.1, p.y);
	vec3 col = wall * light;
	// Round the lamps on the wall, at every other joint of the bays.
	float lamp = (floor(m.x / (cell * 2.0)) * 2.0 + 1.0) * cell;
	vec2 g = vec2(m.x - lamp, m.y - 3.0);
	col += wall * vec3(1.0, 0.76, 0.48) * uLamps * (0.95 * exp(-dot(g, g) / 0.55) + 0.38 * exp(-dot(g, g * vec2(1.0, 0.6)) / 2.6)) * step(lamp, wide - 0.5 * cell);
	if (!shop && !timber && ivied(seed, 0.13)) ivy(col, light, m, d, seed, fine);
	if (d > 0.0) return col;
	if (passage) return passageAt(p, dir, w, spring, stone, light, seed) * (1.0 - 0.8 * line(d, 0.6));

	// What lies in the opening is set back by the depth of the wall.
	vec2 b = p + dir.xy / dir.z * (shop ? 0.12 : 0.24);
	float within = opening(b, w, foot, spring, arch);
	if (within > 0.0) {
		col = stone * 0.62 * light + vec3(0.5, 0.31, 0.14) * uLamps * step(pick, 0.6) * 0.45;
	} else if (shut) {
		float slat = abs(fract(b.y / 0.13) - 0.5);
		col = mix(vec3(0.17, 0.19, 0.17), vec3(0.2, 0.145, 0.11), step(0.5, pick)) * (0.7 + 0.5 * dirt.r) * light;
		col *= 1.0 - 0.45 * smoothstep(0.36, 0.5, slat) * fine;
	} else {
		float on = (shop ? 1.0 : step(pick, ground ? 0.7 : 0.45)) * uLamps;
		vec3 room = shop ? shopWithin(b, dir, cell * 0.5, seed + bay * 7.0) * mix(vec3(0.32, 0.4, 0.5), vec3(1.4), uLamps)
			: roomGlow(b, w, crown, seed + bay * 7.0 + float(storey) * 31.0, on) * (1.0 + 0.4 * on);
		float mirrors = 0.05 + 0.75 * pow(1.0 - dir.z, 4.0) + 0.22 * (1.0 - uLamps);
		col = mix(room, glassMirrors(vPath.x, vPath.y, m.y, dir, ray), min(mirrors, 0.85) * (1.0 - on * 0.6));
		// Bars up and across, in the arch a fan of them.
		vec2 c = vec2(b.x, b.y - spring);
		float bars;
		if (arch && c.y > 0.0) {
			float spoke = abs(fract(atan(c.y, c.x) / 0.5236) - 0.5) * 0.5236 * length(c);
			bars = min(min(spoke, abs(length(c) - w * 0.45)), abs(c.y));
		} else {
			float row = shop ? 9.0 : 0.26 - abs(fract((b.y - foot) / 0.52) - 0.5) * 0.52;
			bars = min(min(abs(b.x), shop ? abs(abs(b.x) - w * 0.5) : 9.0), row);
		}
		float half_ = ground ? 0.028 : 0.022;
		float bar = max(1.0 - smoothstep(half_, half_ + px * 1.2, bars), smoothstep(-0.075 - px, -0.075, within));
		vec3 frame = shop || door ? vec3(0.2, 0.125, 0.085) : vec3(0.16, 0.12, 0.09);
		if (door && b.y < 2.1) {
			// Two leaves of panels, glazed above the hand.
			vec2 leaf = vec2(abs(abs(b.x) - w * 0.5), b.y);
			float panel = max(leaf.x - 0.18, abs(b.y - 0.52) - 0.36);
			frame *= (0.8 + 0.4 * dirt.b) * (1.0 - 0.45 * line(panel, 0.5));
			bar = b.y < 1.0 ? 1.0 : max(bar, step(0.19, leaf.x));
			frame = mix(frame, vec3(0.5, 0.36, 0.2), step(length(vec2(abs(b.x) - 0.07, b.y - 1.02)), 0.035));
		}
		col = mix(col, frame * (light + vec3(0.7, 0.42, 0.18) * on * 0.8), bar * mix(0.55, 1.0, fine));
	}
	return col * (1.0 - 0.8 * line(d, 0.6));
}
/** The front of a house or a tower far off: storeys and lit windows. */
vec3 farFront(vec3 colour, vec3 light, vec2 m, vec2 fw, float seed) {
	const vec2 cell = vec2(2.7, 4.0);
	vec2 q = m / cell;
	vec2 at = (fract(q) - 0.5) * cell;
	float e = max(fw.x, fw.y);
	float d = at.y > 0.2 ? length(at - vec2(0.0, 0.2)) - 0.5 : max(abs(at.x) - 0.5, -1.0 - at.y);
	float on = step(0.72, hash(vec3(floor(q), seed))) * uLamps;
	colour *= 1.0 - 0.25 * step(0.9, fract(m.y / 12.0));
	vec3 pane = mix(vec3(0.05, 0.06, 0.06), vec3(1.0, 0.7, 0.35), on);
	return mix(colour * light, pane, (1.0 - smoothstep(-e, e, d)) * (1.0 - smoothstep(0.5, 1.6, e)) * mix(0.5, 1.0, on));
}
/** A wall of storeys, each 'high', with an arched window in every 'cell' metres, or in so many of them: 'often'. d: metres to the nearest pane. */
vec3 windowed(vec3 stone, vec3 light, vec2 m, float cell, float often, float seed, float fine, out float d) {
	const float high = 3.2;
	vec2 id = floor(m / vec2(cell, high));
	vec2 c = vec2(mod(m.x, cell) - cell * 0.5, mod(m.y, high));
	float w = min(0.5, cell * 0.32);
	stone *= masonry(m, vec2(0.8, 0.4), seed, 0.35);
	d = id.y < 0.0 || hash(vec3(id, seed + 2.0)) > often ? 9.0 : opening(c, w, 0.9, 2.0, true);
	if (d < 0.13 && d > 0.0) stone *= 1.35;
	stone *= 1.0 - 0.6 * line(min(abs(d - 0.13), abs(c.y - 0.1)), 0.4);
	if (d > 0.0) return stone * light;
	vec3 room = roomGlow(c, w, 2.0 + w, seed + id.x, step(hash(vec3(id, seed)), 0.7) * uLamps) * (1.0 + 0.3 * uLamps);
	float bars = min(abs(c.x), abs(mod(c.y, 0.45) - 0.22));
	return mix(room, vec3(0.1, 0.07, 0.05), (1.0 - smoothstep(0.02, 0.02 + px, bars)) * fine);
}
/** A turret's wall: 'm' runs round it. Eight windows to a storey, and more in a wide one. */
vec3 turretWall(vec3 stone, vec3 light, vec2 m, float around, float seed, float fine) {
	float d;
	return windowed(stone, light, m, around / max(8.0, floor(around / 2.6 + 0.5)), 1.0, seed, fine, d);
}
`;
