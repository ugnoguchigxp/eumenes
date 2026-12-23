import { DISPLAY, WALL, trades } from "./shop-pictures";

/** What is seen through the panes: rooms with their depth, shops with their wares, and what the glass mirrors. Needs `townLight` and `stonework`. */
export const rooms = /* glsl */ `
/** The shops' walls and what lies in their windows (./shop-pictures.ts). */
uniform sampler2D uWares;
/** Where the look from p, 'half_' and 'high' being the room's, meets its walls, floor or back; which: 0 the back, 1 a side, 2 above or below. */
vec3 roomAt(vec2 p, float half_, float high, float deep, out int which) {
	vec2 slope = look.xy / look.z;
	float side = slope.x > 0.0 ? (half_ - p.x) / max(slope.x, 1e-3) : (half_ + p.x) / max(-slope.x, 1e-3);
	float level = slope.y > 0.0 ? (high - p.y) / max(slope.y, 1e-3) : p.y / max(-slope.y, 1e-3);
	float t = min(deep, min(max(side, 0.0), max(level, 0.0)));
	which = t > deep - 0.01 ? 0 : side < level ? 1 : 2;
	return vec3(p + slope * t, t);
}
/** Metres from the look, from p inwards, to a place in the room. */
float passes(vec2 p, vec3 to) {
	vec3 ray = normalize(vec3(look.xy, look.z));
	vec3 off = vec3(p, 0.0) - to;
	return length(off - ray * dot(off, ray));
}
/** Somebody's room behind a window half as wide as w, whose floor is at 0: its papered walls, a picture, a lamp under a shade, and curtains. on: whether its lamp is. */
vec3 roomWithin(vec2 p, float w, float foot, float crown, float high, float seed, float on, vec3 day) {
	const float deep = 2.5;
	float own = hash(vec3(seed, 4.0, 2.0));
	float other = hash(vec3(seed, 6.0, 1.0));
	float near = 1.0 - smoothstep(0.03, 0.09, px);
	int which;
	vec3 at = roomAt(p, 1.35, high - 0.2, deep, which);
	vec3 paper = own < 0.3 ? vec3(0.5, 0.35, 0.22) : own < 0.55 ? vec3(0.34, 0.36, 0.26) : own < 0.8 ? vec3(0.45, 0.29, 0.23) : vec3(0.5, 0.44, 0.32);
	float along_ = which == 0 ? at.x : at.z;
	if (which == 2) paper = look.y > 0.0 ? vec3(0.6, 0.53, 0.42) : vec3(0.2, 0.12, 0.075);
	else {
		paper *= 1.0 - 0.1 * step(0.5, fract(along_ * 4.5)) * near;
		if (at.y < 0.95) paper = vec3(0.24, 0.15, 0.095) * (1.0 - 0.4 * strip(at.y - 0.92, 0.05));
		if (which == 0) {
			// A picture in its frame, or a dresser.
			vec2 c = vec2(at.x - 1.1 * (other - 0.5), at.y - 1.75);
			float frame = max(abs(c.x) - 0.34, abs(c.y) - 0.27);
			if (other < 0.6) paper = frame < -0.05 ? mix(vec3(0.16, 0.19, 0.16), vec3(0.42, 0.34, 0.2), smoothstep(-0.2, 0.2, c.y + 0.1 * sin(c.x * 11.0 + seed))) : frame < 0.0 ? vec3(0.34, 0.23, 0.1) : paper;
			else if (abs(c.x) < 0.62 && at.y < 2.05) paper = vec3(0.17, 0.1, 0.065) * (1.0 - 0.5 * strip(fract(at.y * 2.4) - 0.5, 0.05)) + vec3(0.12) * step(0.6, hash(vec3(floor(at.xy * vec2(11.0, 2.4)), seed))) * step(1.0, at.y);
		}
	}
	vec3 lamp = vec3(0.9 * (own - 0.5), high - 1.15, 1.25);
	vec3 off = at - lamp;
	vec3 tone = mix(vec3(1.0, 0.66, 0.34), vec3(1.0, 0.76, 0.48), other);
	vec3 lit_ = paper * tone * 3.1 / (0.55 + dot(off, off) * 0.62);
	float by = passes(p, lamp);
	lit_ += tone * (1.9 * (1.0 - smoothstep(0.1, 0.17, by)) + 0.2 * exp(-by * by * 3.5));
	vec3 col = mix(paper * (day * 0.16 + 0.012), lit_ * mix(0.35, 1.0, uLamps), on);
	// Its curtains hang close behind the glass: the lamp shines through them, by day the street's light falls on them.
	vec2 c = p + look.xy / look.z * 0.12;
	float drawn_ = 0.92 - 0.5 * other + 0.05 * sin(c.y * 2.3 + seed);
	float cloth = smoothstep(drawn_ - 0.02, drawn_ + 0.02, abs(c.x) / w);
	float fold = 0.5 + 0.5 * sin(abs(c.x) * 62.0 + 1.3 * sin(c.y * 1.7 + seed));
	vec3 stuff = own < 0.45 ? vec3(0.42, 0.39, 0.32) : own < 0.7 ? vec3(0.3, 0.19, 0.15) : vec3(0.21, 0.24, 0.2);
	float shade_ = mix(0.72, 0.45 + 0.55 * fold, near);
	col = mix(col, mix(stuff, vec3(0.42, 0.37, 0.3), 0.45 * on) * shade_ * mix(day * 0.42, tone * 1.05 * (0.7 + 0.3 * c.y / high) * mix(0.35, 1.0, uLamps), on), cloth);
	// Lace over the lower panes, in some.
	if (own > 0.62) {
		float top = mix(foot, crown, 0.46);
		// It hangs in folds from a thin rod, worked with flowers, and ends in points.
		vec2 knot = fract(vec2(c.x, c.y) / 0.11 + vec2(0.0, 0.5 * mod(floor(c.x / 0.11), 2.0))) - 0.5;
		float worked = (1.0 - smoothstep(0.1, 0.16, abs(length(knot) - 0.26))) * near;
		float drop_ = top - c.y;
		float lace = step(0.0, drop_) * (0.3 + 0.2 * mix(0.5, fold, near) + 0.16 * worked) * (1.0 - cloth);
		lace = max(lace, 0.8 * thin(abs(drop_), 0.012, px) * (1.0 - cloth));
		col = mix(col, mix(day * 0.2 * (0.7 + 0.5 * fold), tone * 0.42 * (0.8 + 0.3 * c.y / high), on * uLamps + 0.35 * on * (1.0 - uLamps)), lace);
	}
	return col;
}
/** A picture of the sheet: 'cell' counts from its lower left, in so many metres; e: metres to a picture element. */
vec4 wareAt(vec2 at, vec2 lower, vec2 size, float e) {
	const vec2 sheet = vec2(${WALL.wide * trades.length}.0, ${WALL.pixels + DISPLAY.pixels}.0);
	return textureGrad(uWares, (lower + clamp(at, 0.003, 0.997) * size) / sheet, vec2(e * size.x / sheet.x, 0.0), vec2(0.0, e * size.x / sheet.y));
}
/** Its paint, as it is under a lamp: calmer than on the sheet. */
vec3 toned(vec3 paint) {
	vec3 c = pow(paint, vec3(1.7));
	return mix(vec3(dot(c, vec3(0.3, 0.55, 0.15))), c, 0.78);
}
/**
 * A shop seen through one of its windows: x counts from its left end, 'long_' metres to the right one,
 * 'middle' being that of the window. Its walls of wares, its floor, its lamps, and what is laid out behind the glass on a board 'sill' high.
 */
vec3 shopWithin(vec2 p, float long_, float middle, float sill, float seed) {
	const float deep = 3.0;
	const float high = 3.2;
	float trade = floor(hash(vec3(seed, 9.0, 3.0)) * ${(trades.length - 0.01).toFixed(2)});
	int which;
	vec3 at = roomAt(vec2(p.x - long_ * 0.5, p.y), long_ * 0.5, high, deep, which);
	float e = px * (1.0 + at.z * 0.3);
	vec3 paint;
	if (which == 2) {
		paint = look.y > 0.0 ? vec3(0.4, 0.33, 0.24) * (1.0 - 0.35 * strip(fract(at.z * 1.2) - 0.5, 0.12)) : mix(vec3(0.3, 0.2, 0.13), vec3(0.14, 0.1, 0.075), mod(floor(at.x * 2.2) + floor(at.z * 2.2), 2.0));
	} else {
		float run = (which == 0 ? at.x + long_ * 0.5 : at.z + 0.7) / ${WALL.metres.toFixed(1)};
		float turn = mod(floor(run), 2.0);
		vec4 wares = wareAt(vec2(turn < 0.5 ? fract(run) : 1.0 - fract(run), at.y / ${WALL.metres.toFixed(1)}), vec2(trade * ${WALL.wide}.0, ${DISPLAY.pixels}.0), vec2(${WALL.wide}.0, ${WALL.pixels}.0), e / ${WALL.metres.toFixed(1)});
		paint = toned(wares.rgb) * (which == 1 ? 0.7 : 1.0);
	}
	// A lamp in every other window's middle, and what they throw on it all.
	float every = 2.3;
	float lampX = (floor((at.x + long_ * 0.5) / every) + 0.5) * every - long_ * 0.5;
	vec3 off = at - vec3(lampX, 2.5, 1.5);
	vec3 col = paint * vec3(1.0, 0.8, 0.56) * (0.4 + 2.9 / (0.8 + dot(off, off) * 0.75));
	vec2 q = vec2(p.x - long_ * 0.5, p.y);
	vec3 hangs = vec3((floor((q.x + look.x / look.z * 1.5 + long_ * 0.5) / every) + 0.5) * every - long_ * 0.5, 2.5, 1.5);
	float by = passes(q, hangs);
	col += vec3(1.0, 0.76, 0.46) * (2.6 * (1.0 - smoothstep(0.09, 0.14, by)) + 0.28 * exp(-by * by * 4.0));
	// What is laid out in the window, a board's depth behind the glass.
	vec2 slope = look.xy / look.z;
	vec2 c = vec2(p.x - middle, p.y) + slope * 0.32;
	vec2 cell = vec2(c.x / ${DISPLAY.metres.toFixed(1)} + 0.5, (c.y - sill) / ${(DISPLAY.metres / 2).toFixed(1)});
	if (cell.x > 0.0 && cell.x < 1.0 && cell.y > 0.0 && cell.y < 1.0) {
		vec4 shown_ = wareAt(vec2(fract(seed * 0.37) < 0.5 ? cell.x : 1.0 - cell.x, cell.y), vec2(trade * ${DISPLAY.wide}.0, 0.0), vec2(${DISPLAY.wide}.0, ${DISPLAY.pixels}.0), px / ${DISPLAY.metres.toFixed(1)});
		col = mix(col, toned(shown_.rgb) * vec3(1.0, 0.82, 0.6) * (0.9 + 0.5 * cell.y), smoothstep(0.3, 0.7, shown_.a));
	}
	// The board it lies on, seen from above.
	float down = (sill - p.y) / min(slope.y, -1e-3);
	if (slope.y < 0.0 && down > 0.0 && down < 0.5 && cell.y < 0.0) col = vec3(0.3, 0.19, 0.11) * (1.25 - down) * vec3(1.0, 0.78, 0.5);
	return col;
}
/** What grows under a dome of glass, seen in from 'at' along 'ray': two rings of leaves, the lamps that hang among them, and the dusk between. size: how wide and how high it is. */
vec3 gardenIn(vec3 at, vec3 ray, vec2 size, float seed, vec3 light) {
	const vec3 warm = vec3(1.0, 0.72, 0.4);
	float half_ = size.x * 0.5;
	vec3 hangs = vec3(0.0, size.y * 0.66, 0.0);
	vec3 to = hangs - at;
	float by = length(to - ray * dot(to, ray));
	vec3 col = light * vec3(0.085, 0.1, 0.08) + warm * uLamps * (0.05 + 0.42 * exp(-by * by * 0.3));
	float a = max(dot(ray.xz, ray.xz), 1e-4);
	float b = dot(at.xz, ray.xz);
	for (int i = 0; i < 2; i++) {
		// The far side of the outer ring, then its near side.
		float r = half_ * 0.72;
		float under = b * b - a * (dot(at.xz, at.xz) - r * r);
		if (under <= 0.0) break;
		float t = (-b + (i == 0 ? 1.0 : -1.0) * sqrt(under)) / a;
		if (t <= 0.0) continue;
		vec3 q = at + ray * t;
		float turn = atan(q.z, q.x);
		float wave = sin(turn * 3.0 + seed) + 0.7 * sin(turn * 7.0 + seed * 1.7 + float(i)) + 0.4 * sin(turn * 17.0);
		// Fronds that hang over from their tops, broad leaves below.
		vec2 leaf = vec2(turn * r * 2.6 + 0.8 * sin(q.y * 1.9 + turn * 5.0), q.y * 2.2);
		float broad = noise2(leaf + seed);
		float small = noise2(leaf * vec2(3.1, 2.3) + 7.0);
		float top = size.y * (i == 0 ? 0.5 : 0.36) + 0.42 * wave;
		float edge = top - q.y + 2.3 * (broad - 0.5) + 0.9 * (small - 0.5);
		float there = smoothstep(-0.12, 0.12, edge) * smoothstep(0.2, 0.3, broad * 0.6 + small * 0.4 + 0.35 * step(q.y, 1.4));
		vec3 off = hangs - q;
		vec3 green = mix(vec3(0.045, 0.08, 0.04), vec3(0.15, 0.2, 0.09), broad * small * 1.8);
		green *= light * (0.5 + 0.5 * smoothstep(0.0, 3.0, q.y)) + warm * uLamps * (0.12 + 3.0 / (1.0 + dot(off, off) * 0.45)) * (0.5 + 0.8 * small);
		col = mix(col, green, there);
	}
	// Its lamp, a globe on a chain, and four small ones lower down.
	col += warm * uLamps * 2.4 * (1.0 - smoothstep(0.24, 0.3, by));
	for (int i = 0; i < 4; i++) {
		float turn = 0.785 + 1.5708 * float(i);
		vec3 small = vec3(cos(turn) * half_ * 0.5, size.y * 0.45, sin(turn) * half_ * 0.5) - at;
		float near = length(small - ray * dot(small, ray));
		col += warm * uLamps * (1.7 * (1.0 - smoothstep(0.1, 0.14, near)) + 0.16 * exp(-near * near * 3.0));
	}
	return col;
}
/** What the glass of a wall mirrors: the houses over the street, and over their roofs the sky. */
vec3 glassMirrors(float s, float u, float h, vec3 ray) {
	vec2 w = softAt(s);
	// (Where the look meets the wall over there: along it, and up.)
	vec2 there = vec2(s, h) + look.xy / look.z * (w.x + w.y);
	vec3 id = vec3(floor(there / vec2(2.3, 3.3)), 5.0);
	vec2 c = abs(fract(there / vec2(2.3, 3.3)) - 0.5) * vec2(2.3, 3.3);
	float e = 0.12 + 2.0 * px;
	float pane = (1.0 - smoothstep(0.5 - e, 0.5 + e, c.x)) * (1.0 - smoothstep(0.95 - e, 0.95 + e, c.y));
	float tone = hash(vec3(floor(there.x / 13.8), 2.0, 5.0));
	vec3 houses = (uFill * 0.3 + uSunlight * 0.05) * mix(vec3(0.95, 0.88, 0.7), vec3(0.72, 0.8, 0.7), tone) + uHaze * 0.12;
	// (Over a square or a canal they are too far for their windows to be told.)
	pane *= 1.0 - smoothstep(12.0, 22.0, w.x + w.y);
	houses *= (1.0 - 0.42 * pane) * (0.6 + 0.4 * smoothstep(0.0, 7.0, there.y));
	houses += vec3(1.0, 0.68, 0.34) * 0.5 * uLamps * pane * step(hash(id), 0.4);
	return mix(houses, skyAt(ray), smoothstep(-0.6, 0.6, there.y - eavesAt(s)));
}
/** What one sees in the pane there (paneAt): the room behind it, and more of the street in it the flatter one looks along it. h: metres over the ground. */
vec3 throughPane(float s, float u, float h, vec3 ray, vec3 daylight) {
	vec3 room = isShop
		? shopWithin(paneAt, roomIs.x, roomIs.y, roomIs.z, roomSeed) * mix(vec3(0.34, 0.4, 0.48), vec3(1.0), uLamps)
		: roomWithin(paneAt, roomIs.x, roomIs.y, roomIs.z, roomIs.w, roomSeed, roomOn, daylight);
	float mirrors = 0.05 + 0.75 * pow(1.0 - look.z, 4.0) + 0.13 * (1.0 - uLamps);
	return mix(room, glassMirrors(s, u, h, ray), min(mirrors, 0.85) * (1.0 - roomOn * 0.6));
}
`;
