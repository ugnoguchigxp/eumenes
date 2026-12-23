/**
 * The deep stores (`Shop.convenience` … `Shop.drugstore`): rooms wider than their fronts and three times
 * as deep as the others, so that one who comes by aslant looks a long way in. All that stands in them is
 * found as the room is, by where the eye's ray enters a box or passes a flat shape; the pictures are
 * ./rooms.ts's. Needs what ./shop-glsl.ts declares.
 */
import {
	BOUTIQUE_BAND,
	SHEET,
	cells,
	type Cell,
	type CellName,
} from "./store-sheet";

const f = (n: number) => n.toFixed(4);
/** A cell of the sheet, as the first two arguments of `sheet`. */
export const cell = (name: CellName) => {
	const [x, y, w, h, wide, high]: Cell = cells[name];
	return `vec4(${f(x)}, ${f(y)}, ${f(w)}, ${f(h)}), vec2(${f(wide)}, ${f(high)})`;
};

const tools = /* glsl */ `
/** How much wider a pixel gets with every metre behind the front. */
float grow = 0.0;
/** What is at 'p', in metres, on a cell that is laid again and again along x; 't': metres behind the front; 'flatness': 1 where the ray meets it squarely. */
vec4 sheet(vec4 at, vec2 metres, vec2 p, float t, float flatness) {
	vec2 q = vec2(clamp(fract(p.x / metres.x), 0.003, 0.997), clamp(p.y / metres.y, 0.004, 0.996));
	vec2 whole = vec2(${f(SHEET.wide)}, ${f(SHEET.high)});
	vec2 uv = vec2(at.x + q.x * at.z, whole.y - at.y - (1.0 - q.y) * at.w) / whole;
	float fine = px * (1.0 + t * grow);
	return textureGrad(uRooms, uv, vec2(fine / max(flatness, 0.2) * at.z / metres.x / whole.x, 0.0), vec2(0.0, fine * at.w / metres.y / whole.y));
}
/** A store's walls stand this far beyond its window's ends: the next shop's window is 0.5 m away. */
const float party = 0.2;
/** Where the ray enters a box, or a long way off; and by which face: 0 a side, 1 its top or foot, 2 its front. */
float enter(vec3 o, vec3 inv, vec3 lo, vec3 hi, out int face) {
	vec3 a = (lo - o) * inv;
	vec3 b = (hi - o) * inv;
	vec3 near = min(a, b);
	vec3 far = max(a, b);
	float t0 = max(max(near.x, near.y), near.z);
	float t1 = min(min(far.x, far.y), far.z);
	face = near.x == t0 ? 0 : near.y == t0 ? 1 : 2;
	return t0 > 0.0 && t0 < t1 ? t0 : 1e5;
}
/** The room itself, from 'lo' to 'hi' across: 0 a side, 1 the floor, 2 the ceiling, 3 the back. */
int shell(vec3 o, vec3 d, vec3 inv, float lo, float hi, float roof, float back, out float t) {
	float tx = ((d.x > 0.0 ? hi : lo) - o.x) * inv.x;
	float ty = ((d.y > 0.0 ? roof : 0.0) - o.y) * inv.y;
	float tz = back * inv.z;
	t = min(min(tx, ty), tz);
	return t == tz ? 3 : t == tx ? 0 : d.y > 0.0 ? 2 : 1;
}
/** A picture in that light; what shines by itself on it does so alone. */
vec3 bright(vec4 picture, vec3 light) {
	return picture.rgb * mix(light, vec3(mix(0.7, 0.8, lampsOn())), smoothstep(0.97, 0.8, picture.a));
}
/** Mark i of the boards' sheet in a square, p from 0 to 1 in it; 'size' its metres, 'blur' times as soft. */
float glyph(float i, vec2 p, float size, float blur) {
	if (p.x < 0.0 || p.y < 0.0 || p.x > 1.0 || p.y > 1.0) return 0.0;
	float row = floor(i / 8.0);
	vec2 at = vec2(i - row * 8.0, 7.0 - row) + clamp(p, 0.02, 0.98);
	return textureGrad(uSigns, at / vec2(16.0, 8.0), vec2(px * blur / size / 16.0, 0.0), vec2(0.0, px * blur / size / 8.0)).r;
}
/** n marks beside one another from lo, each 'size' high. */
float name_(vec2 q, vec2 lo, float size, float n, float salt, float blur) {
	float pitch = size * 1.06;
	float i = floor((q.x - lo.x) / pitch);
	if (i < 0.0 || i >= n) return 0.0;
	return glyph(floor(hash(vec3(i, seed, salt)) * 39.99), vec2(q.x - lo.x - i * pitch, q.y - lo.y) / size, size, blur);
}
float inside(vec2 q, vec2 lo, vec2 hi) {
	vec2 a = clamp((q - lo) / px + 0.5, 0.0, 1.0) * clamp((hi - q) / px + 0.5, 0.0, 1.0);
	return a.x * a.y;
}
`;

/** Rows of shelves that run away from the street, cold cases or the chemist's counter along the back. */
const aisles = /* glsl */ `
vec3 aisles(vec3 o, vec3 d, float wide) {
	bool chemist = kind > 6.5;
	float lo = -party;
	float hi = wide + party;
	float back = chemist ? 12.0 : 13.0;
	float roof = min(tall + 0.25, 3.2);
	vec3 inv = 1.0 / (d + vec3(1e-5));
	float t;
	int hit = shell(o, d, inv, lo, hi, roof, back, t);
	vec3 h = o + d * t;
	vec3 light = lamp * lit * mix(0.76, 0.5, lampsOn());
	float soft = min(px * (1.0 + t * grow), 0.3);
	vec3 col;
	if (hit == 3) col = bright(chemist ? sheet(${cell("medicine")}, h.xy, t, abs(d.z)) : sheet(${cell("fridge")}, h.xy, t, abs(d.z)), light);
	else if (hit == 0) col = bright(sheet(${cell("shelves")}, h.zy, t, abs(d.x)), light * 0.9);
	else {
		// Lines of light that run all the way back; and all that again in the polished floor.
		vec3 c = h;
		float mirror = 1.0;
		vec3 base = vec3(0.0);
		vec3 seen = vec3(0.0);
		bool deep_ = false;
		if (hit == 1) {
			float seam = max(band(h.x / 0.6 + 0.5, 0.012, soft), band(h.z / 0.6 + 0.5, 0.012, soft));
			base = vec3(0.5, 0.52, 0.53) * light * (1.0 - 0.13 * seam);
			mirror = 0.12 + 0.5 * pow(1.0 + d.y, 4.0);
			float up = roof / -d.y;
			float past = (back - h.z) * inv.z;
			c = h + vec3(d.x, -d.y, d.z) * min(up, past);
			deep_ = past < up;
			if (deep_) seen = bright(sheet(${cell("fridge")}, c.xy, t + past, abs(d.z) * 0.5), light) * 0.7;
		}
		if (!deep_) {
			float line = band(c.x / 1.7, 0.055, min(soft / 1.7 + 0.004, 0.2)) * (1.0 - 0.8 * band(c.z / 2.4 + 0.5, 0.02, soft));
			seen = mix(vec3(0.42, 0.44, 0.46) * light, vec3(1.0, 1.02, 1.04) * mix(1.0, 1.7, lampsOn()), line);
		}
		col = base + seen * mirror;
	}
	// The till stands by one end of the window; the shelves begin beyond it.
	float till = fract(seed * 0.37) < 0.5 ? 1.1 : wide - 1.1;
	int face;
	float pitch = chemist ? 1.75 : 2.15;
	vec2 size = chemist ? vec2(0.34, 1.6) : vec2(0.42, 1.4);
	// As many rows as leave a way through between them and along both walls.
	float rows = floor((hi - lo - 2.0 * (size.x + 0.9)) / pitch) + 1.0;
	float first = 0.5 * (lo + hi - (rows - 1.0) * pitch);
	for (int i = 0; i < 6; i++) {
		if (float(i) >= rows) break;
		float x = first + float(i) * pitch;
		bool byTill = abs(x - till) < 1.35;
		for (int k = 0; k < 2; k++) {
			float z0 = k == 0 ? (byTill ? 7.2 : 1.9 + 0.5 * hash(vec3(float(i), seed, 3.0))) : 7.2;
			float z1 = k == 0 && !byTill ? 6.1 : back - 1.9;
			float at = enter(o, inv, vec3(x - size.x, 0.0, z0), vec3(x + size.x, size.y, z1), face);
			if (at >= t) continue;
			t = at;
			h = o + d * t;
			vec2 on = face == 0 ? vec2(h.z + float(i) * 0.7, h.y) : vec2(h.x * 1.1 + float(i) * 1.3 + float(k), h.y);
			float flatness = face == 0 ? abs(d.x) : abs(d.z);
			if (face == 1) col = vec3(0.6, 0.62, 0.63) * light;
			else col = bright(chemist ? sheet(${cell("chemist")}, on, t, flatness) : sheet(${cell("gondola")}, on, t, flatness), light) * (0.74 + 0.28 * h.y);
		}
	}
	float at = enter(o, inv, vec3(till - 0.4, 0.0, 1.5), vec3(till + 0.4, 1.0, 5.8), face);
	if (at < t) {
		t = at;
		h = o + d * t;
		col = face == 1 ? vec3(0.8, 0.82, 0.82) * light : bright(sheet(${cell("till")}, vec2(face == 0 ? h.z : h.x * 1.2, h.y), t, face == 0 ? abs(d.x) : abs(d.z)), light);
	}
	if (!chemist) {
		// What is warm, in its lit case on the till.
		at = enter(o, inv, vec3(till - 0.3, 1.0, 1.7), vec3(till + 0.3, 1.5, 2.8), face);
		if (at < t) {
			t = at;
			h = o + d * t;
			col = bright(sheet(${cell("cakes")}, vec2(face == 0 ? h.z : h.x, 0.56 + (h.y - 1.0) * 1.05), t, 1.0), light) * vec3(1.0, 0.92, 0.8);
		}
	}
	at = enter(o, inv, vec3(till - 0.06, 2.0, 1.6), vec3(till + 0.06, 2.42, 5.6), face);
	if (at < t) {
		t = at;
		h = o + d * t;
		float each = fract((face == 0 ? h.z : h.x) / 0.7);
		vec3 board = chemist ? vec3(0.42, 0.66, 0.54) : vec3(0.9, 0.66, 0.4);
		col = mix(board, vec3(0.95, 0.92, 0.84), step(0.32, each) * step(each, 0.92) * step(2.08, h.y) * step(h.y, 2.34)) * mix(0.6, 0.8, lampsOn());
	}
	// Boards over the rows; in a drugstore cards at every height, too.
	for (int k = 0; k < 2; k++) {
		at = (k == 0 ? 3.4 : 8.4) * inv.z;
		vec3 p = o + d * at;
		float row = (p.x - first) / pitch + 0.5;
		float u = fract(row) - 0.5;
		if (at < t && abs(u) < 0.26 && p.y > 2.04 && p.y < 2.32 && row > 0.0 && row < rows) {
			vec2 m = vec2(u / 0.52 + 0.5, (p.y - 2.04) / 0.28);
			float ink = glyph(floor(hash(vec3(floor(row), seed, 21.0 + float(k))) * 39.99), vec2(m.x * 3.4 - 0.15, m.y * 1.2 - 0.1), 0.26, 1.0 + at * grow);
			ink = max(ink, step(0.4, m.x) * step(m.x, 0.9) * step(abs(m.y - 0.5), 0.09) * 0.8);
			t = at;
			col = mix(chemist ? vec3(0.36, 0.58, 0.47) : vec3(0.2, 0.4, 0.47), vec3(0.95, 0.95, 0.88), ink) * mix(0.65, 0.8, lampsOn());
		}
	}
	if (chemist)
		for (int k = 2; k >= 0; k--) {
			at = (1.5 + 2.7 * float(k)) * inv.z;
			vec3 p = o + d * at;
			float place = floor(p.x / 1.15);
			float roll = hash(vec3(place, seed, 41.0 + float(k)));
			vec2 q = vec2(p.x - (place + 0.2 + 0.25 * roll) * 1.15, p.y - 1.62 - 0.3 * fract(roll * 7.0));
			if (at < t && roll < 0.62 && p.x - q.x > lo && p.x - q.x + 0.6 < hi && q.x > 0.0 && q.x < 0.6 && q.y > 0.0 && q.y < 1.0) {
				vec4 card = sheet(${cell("cards")}, vec2(q.x + 0.6 * floor(fract(roll * 31.0) * 3.99), q.y), at, 1.0);
				if (card.a > 0.5) {
					t = at;
					col = card.rgb * light * 1.1;
				}
			}
		}
	return col;
}
`;

/** A boutique: stone and brass, a few things far apart, and figures on lit steps in its windows. */
const boutique = /* glsl */ `
/** Stone in wide slabs: pale with a grain that lies level, or black with white veins. */
vec3 stoneAt(vec2 q, float soft) {
	bool black = fract(seed * 0.613) < 0.36;
	vec2 slab = vec2(1.2, 0.9);
	vec2 at = q / slab + vec2(0.5 * mod(floor(q.y / slab.y), 2.0), 0.0);
	float tone = hash(vec3(floor(at), seed));
	vec2 edge = (0.5 - abs(fract(at) - 0.5)) * slab;
	float joint = 1.0 - smoothstep(0.004, 0.006 + soft, min(edge.x, edge.y));
	vec3 col;
	if (black) {
		// Veins that run aslant, long and thin, and give out.
		vec2 p = vec2(q.x * 0.8 + q.y * 0.6, q.y * 0.8 - q.x * 0.6) * vec2(0.55, 1.9) + tone * 9.0;
		p.y += 0.7 * noise2(p * 1.6) + 0.25 * noise2(p * 5.1);
		float vein = abs(fract(p.y * 0.8) - 0.5);
		float there = smoothstep(0.35, 0.75, noise2(p * vec2(1.1, 0.7) + 3.0));
		col = vec3(0.07, 0.066, 0.074) + 0.03 * noise2(q * 3.0) + vec3(0.36, 0.33, 0.29) * smoothstep(0.03, 0.0, vein) * there;
	} else {
		float grain = noise2(vec2(q.x * 0.9 + tone * 7.0, q.y * 13.0)) * 0.6 + noise2(vec2(q.x * 3.0, q.y * 41.0)) * 0.4;
		col = vec3(0.47, 0.445, 0.41) * (0.74 + 0.16 * tone + 0.26 * grain);
	}
	return col * (1.0 - 0.4 * joint);
}
vec3 boutiqueRoom(vec3 o, vec3 d, float wide) {
	float lo = -party;
	float hi = wide + party;
	float back = 11.0;
	float roof = tall + 0.4;
	vec3 inv = 1.0 / (d + vec3(1e-5));
	float t;
	int hit = shell(o, d, inv, lo, hi, roof, back, t);
	vec3 h = o + d * t;
	vec3 light = lamp * lit * mix(0.82, 0.52, lampsOn());
	float soft = min(px * (1.0 + t * grow), 0.3);
	vec3 gold = vec3(0.66, 0.5, 0.29);
	vec2 grid = vec2(2.4, 2.6);
	vec2 spot = (fract(h.xz / grid) - 0.5) * grid;
	float pool = exp(-dot(spot, spot) * 0.9);
	vec3 col;
	if (hit == 3) col = bright(sheet(${cell("niches")}, h.xy, t, abs(d.z)), light);
	else if (hit == 0) col = bright(sheet(${cell("mirrors")}, h.zy, t, abs(d.x)), light * 0.9);
	else {
		vec3 c = hit == 1 ? h + vec3(d.x, -d.y, d.z) * roof / -d.y : h;
		// Frames of light let into a pale ceiling.
		vec2 on = abs((fract(c.xz / vec2(3.6, 3.4)) - 0.5) * vec2(3.6, 3.4));
		float frame = smoothstep(0.035 + soft, 0.03, abs(max(on.x - 0.95, on.y - 0.85)));
		float dot_ = smoothstep(0.05 + soft, 0.04, length((fract(c.xz / grid) - 0.5) * grid));
		vec3 ceil_ = vec3(0.42, 0.39, 0.35) * light + vec3(1.0, 0.9, 0.74) * max(frame, dot_) * mix(0.9, 1.6, lampsOn());
		if (hit == 2) col = ceil_;
		else {
			vec2 slab = h.xz / 1.2;
			vec2 edge = (0.5 - abs(fract(slab) - 0.5)) * 1.2;
			float vein = abs(noise2(h.xz * 1.3 + 5.0) + 0.5 * noise2(h.xz * 3.7) - 0.75);
			vec3 marble = vec3(0.6, 0.58, 0.55) - vec3(0.2) * smoothstep(0.05, 0.0, vein);
			marble *= 1.0 - 0.25 * smoothstep(0.012 + soft, 0.004, min(edge.x, edge.y));
			col = marble * light * (0.5 + 0.7 * pool);
			if (c.z < back) col += ceil_ * (0.1 + 0.5 * pow(1.0 + d.y, 4.0));
		}
	}
	int face;
	// Low blocks of stone, one bag on each in its own light.
	for (int i = 0; i < 4; i++) {
		vec2 c = vec2(wide * (0.2 + 0.2 * float(i)), mod(float(i), 2.0) < 0.5 ? 3.3 : 6.4);
		float at = enter(o, inv, vec3(c.x - 0.5, 0.0, c.y), vec3(c.x + 0.5, 0.82, c.y + 0.6), face);
		if (at < t) {
			t = at;
			h = o + d * t;
			col = face == 1 ? vec3(0.78, 0.72, 0.62) * light * 1.25 : mix(vec3(0.44, 0.4, 0.36) * (0.7 + 0.45 * h.y), gold * 1.2, smoothstep(0.02 + soft, 0.01, abs(h.y - 0.79))) * light;
		}
		at = (c.y + 0.3) * inv.z;
		vec3 p = o + d * at;
		if (at < t && abs(p.x - c.x) < 0.25 && p.y > 0.82 && p.y < 1.26) {
			vec4 one = sheet(${cell("bags")}, vec2(p.x - c.x + 0.25 + 0.5 * floor(hash(vec3(float(i), seed, 4.0)) * 5.99), p.y - 0.82), at, 1.0);
			if (one.a > 0.5) {
				t = at;
				col = one.rgb * light * 1.2;
			}
		}
	}
	// Rails of clothes that run away from the street.
	for (int i = 0; i < 4; i++) {
		float x = i == 0 ? 0.45 : i == 1 ? wide * 0.32 : i == 2 ? wide * 0.68 : wide - 0.45;
		float z0 = i == 0 || i == 3 ? 2.6 : 7.6;
		float at = (x - o.x) * inv.x;
		vec3 p = o + d * at;
		if (at > 0.0 && at < t && p.z > z0 && p.z < z0 + 3.0 && p.y > 0.4 && p.y < 1.64) {
			vec4 worn = sheet(${cell("garments")}, vec2(p.z - z0, p.y - 0.4), at, abs(d.x));
			if (worn.a > 0.5) {
				t = at;
				col = worn.rgb * light * (0.62 + 0.4 * p.y);
			}
		}
	}
	return col;
}
/** What is let into the stone: from 'lo' to 'hi' across and up, 'deep' metres. */
struct Bay {
	vec2 lo;
	vec2 hi;
	float deep;
	bool door;
};
vec3 boutique(vec2 q, vec3 d, float wide, vec3 rd, vec3 N, float facing, vec3 outside) {
	vec3 gold = vec3(0.66, 0.5, 0.29);
	vec3 warm = vec3(1.0, 0.89, 0.74) * lampsOn();
	float middle = wide * 0.5;
	float pier = 0.42;
	Bay bay;
	bay.door = abs(q.x - middle) < 1.05;
	if (bay.door) bay = Bay(vec2(middle - 0.85, 0.0), vec2(middle + 0.85, tall - 0.12), 1.0, true);
	else if (q.x < middle) bay = Bay(vec2(pier, 0.24), vec2(middle - 1.2, tall - 0.12), 0.32, false);
	else bay = Bay(vec2(middle + 1.2, 0.24), vec2(wide - pier, tall - 0.12), 0.32, false);
	bool open_ = q.x > bay.lo.x && q.x < bay.hi.x && q.y > bay.lo.y && q.y < bay.hi.y;
	if (!open_) {
		vec3 light = outside + warm * (0.5 * exp(-max(q.y, 0.0) * 1.3) + 0.62 * exp(-abs(q.y - tall - 0.05) * 1.7) * step(tall, q.y));
		vec3 col = stoneAt(q, px) * light;
		// A brass edge round every opening, a line of light where the band begins, brass at the very top.
		vec2 off = max(bay.lo - q, q - bay.hi);
		float trim = smoothstep(0.035 + px, 0.03, max(off.x, off.y));
		trim = max(trim, smoothstep(0.03 + px, 0.025, abs(q.y - tall - ${f(BOUTIQUE_BAND - 0.05)})));
		col = mix(col, gold * (light * 0.9 + 0.25 * lampsOn() + 0.08) * (0.8 + 0.5 * pow(1.0 - facing, 2.0)), trim);
		col = mix(col, vec3(1.0, 0.86, 0.64) * mix(0.5, 1.6, lampsOn()), smoothstep(0.014 + px, 0.01, abs(q.y - tall - 0.03)));
		// Its name in thin strokes that stand off the stone, the light behind them.
		vec2 at = q - vec2(middle - 1.5, tall + 0.44);
		if (at.x > 0.0 && at.x < 3.0 && at.y > 0.0 && at.y < 0.375) {
			at.x += 3.0 * floor(hash(vec3(seed, 2.0, 6.0)) * 3.99);
			// (What lies beside it on the sheet must not show.)
			float own = smoothstep(0.0, 0.05, at.y) * smoothstep(0.375, 0.325, at.y);
			float fine = px;
			px = max(px, 0.02);
			col += warm * sheet(${cell("names")}, at, 0.0, 1.0).a * 0.8 * own;
			px = fine;
			vec3 face = mix(gold * (outside + 0.35), vec3(1.0, 0.95, 0.86) * 1.5, 0.8 * lampsOn());
			col = mix(col, face, sheet(${cell("names")}, at, 0.0, 1.0).a * own);
		}
		return col;
	}
	// Through the opening to the glass, or to the stone at its sides.
	vec3 o = vec3(q, 0.0);
	vec3 inv = 1.0 / (d + vec3(1e-5));
	float tx = ((d.x > 0.0 ? bay.hi.x : bay.lo.x) - q.x) * inv.x;
	float ty = ((d.y > 0.0 ? bay.hi.y : bay.lo.y) - q.y) * inv.y;
	float tz = bay.deep * inv.z;
	if (min(tx, ty) < tz) {
		vec3 h = o + d * min(tx, ty);
		vec3 light = outside * 0.6 + warm * 0.55 + vec3(0.05);
		if (tx < ty) return stoneAt(vec2(h.z + 3.0, h.y), px) * light * (1.0 - 0.35 * h.z / bay.deep);
		if (d.y > 0.0) return mix(stoneAt(h.xz, px) * light, vec3(1.0, 0.88, 0.68) * mix(0.5, 1.7, lampsOn()), smoothstep(0.05 + px, 0.04, length(vec2((fract(h.x / 0.7) - 0.5) * 0.7, h.z - bay.deep * 0.5))));
		// Before the door a dark mat in a brass frame.
		vec2 on = vec2(abs(h.x - middle), abs(h.z - 0.5));
		float mat = bay.door ? step(max(on.x - 0.68, on.y - 0.36), 0.0) : 0.0;
		return mix(stoneAt(h.xz + 7.0, px) * 1.1, vec3(0.1, 0.085, 0.09), mat) * light * 1.3;
	}
	vec3 g = o + d * tz;
	vec3 col = boutiqueRoom(vec3(g.xy, 0.0), d, wide);
	vec3 light = lamp * lit * mix(0.86, 0.6, lampsOn());
	vec3 inside_ = 1.0 / (d + vec3(1e-5));
	if (!bay.door) {
		// The window's step, and who stands on it; behind some a panel that glows.
		vec3 from = vec3(g.xy, 0.0);
		float centre = 0.5 * (bay.lo.x + bay.hi.x);
		float half_ = 0.5 * (bay.hi.x - bay.lo.x);
		float t = 1e4;
		int face;
		float roll = hash(vec3(seed, centre > middle ? 1.0 : 0.0, 31.0));
		float at = 1.5 * inside_.z;
		vec3 p = from + d * at;
		if (roll < 0.55 && abs(p.x - centre) < min(half_ * 0.62, 0.95) && p.y > 0.24 && p.y < tall - 0.35) {
			float rib = 0.84 + 0.16 * smoothstep(0.1, 0.4, abs(fract(p.x / 0.09) - 0.5));
			col = mix(vec3(0.5, 0.36, 0.3), vec3(0.42, 0.44, 0.4), step(0.28, roll)) * rib * (0.35 + 0.9 * exp(-max(p.y - 0.3, 0.0) * 0.9)) * light * 1.5;
		}
		at = enter(from, inside_, vec3(bay.lo.x - 0.4, 0.0, 0.12), vec3(bay.hi.x + 0.4, 0.34, 1.35), face);
		if (at < t) {
			t = at;
			p = from + d * at;
			col = face == 1 ? vec3(0.74, 0.69, 0.62) * light * 1.1 : vec3(0.4, 0.37, 0.33) * light;
			col += warm * 0.5 * smoothstep(0.03 + px, 0.02, abs(p.y - 0.3)) * (face == 1 ? 0.0 : 1.0);
		}
		float n = half_ > 1.15 ? 2.0 : 1.0;
		at = 0.72 * inside_.z;
		p = from + d * at;
		float place = clamp(floor((p.x - bay.lo.x) / (half_ * 2.0) * n), 0.0, n - 1.0);
		float across = p.x - (bay.lo.x + (place + 0.5) * half_ * 2.0 / n);
		if (abs(across) < 0.49 && p.y > 0.34 && p.y < 2.3) {
			float which = mod(floor(hash(vec3(seed, 3.0, 34.0)) * 3.99) + 2.0 * place + (centre > middle ? 1.0 : 0.0), 4.0);
			vec4 body = sheet(${cell("figures")}, vec2(which + 0.5 + across, (p.y - 0.34) / 1.06), at, 1.0);
			col = mix(col, body.rgb * light * (0.8 + 0.4 * p.y / 1.8), smoothstep(0.3, 0.7, body.a));
		}
	}
	// Clear glass: only the street in it, and a thin frame of brass.
	float mirror = 0.04 + 0.7 * pow(1.0 - facing, 4.0);
	vec3 r = reflect(rd, N);
	col = mix(col, mix(outside * 0.4 + uHaze * 0.18, skyAt(r), smoothstep(0.15, 0.55, r.y)), mirror);
	vec2 edge = min(g.xy - bay.lo, bay.hi - g.xy);
	float frame = smoothstep(0.03 + px, 0.025, min(edge.x, edge.y));
	if (bay.door) {
		// Two leaves, with a tall bar on each.
		frame = max(frame, smoothstep(0.014 + px, 0.01, abs(g.x - middle)));
		frame = max(frame, smoothstep(0.02 + px, 0.016, abs(abs(g.x - middle) - 0.1)) * step(0.75, g.y) * step(g.y, 1.95));
	}
	return mix(col, gold * (outside * 0.8 + 0.35 * lit), frame);
}
`;

/** A coffee shop: lamps on cords over tables, a lit bar, boards of light behind it. */
const cafe = /* glsl */ `
vec3 cafe(vec3 o, vec3 d, float wide) {
	float lo = -party;
	float hi = wide + party;
	float back = 8.6;
	float roof = min(tall + 0.4, 3.5);
	vec3 inv = 1.0 / (d + vec3(1e-5));
	float t;
	int hit = shell(o, d, inv, lo, hi, roof, back, t);
	vec3 h = o + d * t;
	vec3 light = lamp * lit * mix(0.95, 0.6, lampsOn());
	float soft = min(px * (1.0 + t * grow), 0.3);
	vec2 grid = vec2(1.9, 2.3);
	vec2 under = (fract(h.xz / grid) - 0.5) * grid;
	float pool = exp(-dot(under, under) * 1.3);
	vec3 col;
	if (hit == 3) col = bright(sheet(${cell("menu")}, h.xy, t, abs(d.z)), light);
	else if (hit == 0) col = bright(sheet(${cell("lounge")}, h.zy, t, abs(d.x)), light * 0.95);
	else if (hit == 2) {
		// Fins across a dark ceiling, a line of light between some.
		float fin = band(h.z / 0.3, 0.14, soft * 3.0);
		col = mix(vec3(0.09, 0.08, 0.08), vec3(0.3, 0.22, 0.16), fin) * light;
		col += vec3(1.0, 0.8, 0.54) * band(h.z / 2.4, 0.012, soft * 0.4) * mix(0.5, 1.2, lampsOn());
	} else {
		vec2 plank = vec2(h.x / 1.6 + 0.37 * floor(h.z / 0.2), h.z / 0.2);
		float tone = hash(vec3(floor(plank), 7.0));
		col = vec3(0.3, 0.255, 0.22) * (0.78 + 0.34 * tone) * (1.0 - 0.3 * band(plank.y + 0.5, 0.05, soft * 5.0)) * light * (0.45 + 0.85 * pool);
		vec3 c = h + vec3(d.x, -d.y, d.z) * 2.3 / -d.y;
		vec2 again = (fract(c.xz / grid) - 0.5) * grid;
		if (c.z < back) col += vec3(1.0, 0.8, 0.52) * exp(-dot(again, again) * 9.0) * (0.08 + 0.45 * pow(1.0 + d.y, 4.0)) * lampsOn();
	}
	// The bar stands across one half of the room.
	bool left = fract(seed * 0.41) < 0.5;
	vec2 bar = left ? vec2(lo + 0.6, wide * 0.52) : vec2(wide * 0.48, hi - 0.6);
	int face;
	float at = enter(o, inv, vec3(bar.x, 0.0, 5.3), vec3(bar.y, 1.15, 6.1), face);
	if (at < t) {
		t = at;
		h = o + d * t;
		col = face == 1 ? vec3(0.72, 0.67, 0.6) * light : bright(sheet(${cell("cakes")}, vec2(face == 0 ? h.z : h.x, h.y), t, face == 0 ? abs(d.x) : abs(d.z)), light);
	}
	// Tables with their chairs, in three rows, not in step.
	for (int k = 2; k >= 0; k--) {
		at = (1.75 + 1.25 * float(k)) * inv.z;
		vec3 p = o + d * at;
		if (at < t && p.y > 0.0 && p.y < 1.1 && p.x > lo + 0.4 && p.x < hi - 0.4) {
			vec4 seat = sheet(${cell("seats")}, vec2(p.x + float(k) * 1.1 + seed * 0.3, p.y), at, 1.0);
			if (seat.a > 0.5) {
				t = at;
				col = seat.rgb * light * (0.7 + 0.45 * p.y);
			}
		}
	}
	// Globes on their cords.
	for (int k = 3; k >= 0; k--) {
		float z = (float(k) + 0.5) * grid.y;
		if (z > back - 0.6) continue;
		at = z * inv.z;
		vec3 p = o + d * at;
		if (at > t || p.x < lo || p.x > hi) continue;
		float x = (fract(p.x / grid.x) - 0.5) * grid.x;
		float globe = length(vec2(x, p.y - 2.25));
		float wide_ = min(px * (1.0 + at * grow), 0.2);
		col = mix(col, vec3(0.04), smoothstep(0.008 + wide_, 0.006, abs(x)) * step(2.36, p.y) * step(p.y, roof) * 0.8);
		col += vec3(1.0, 0.76, 0.46) * exp(-globe * globe * 14.0) * 0.28 * lampsOn();
		col = mix(col, vec3(1.0, 0.88, 0.66) * mix(0.9, 1.7, lampsOn()) * (1.0 - globe * 1.6), smoothstep(0.15 + wide_, 0.145, globe));
	}
	// A board along the window with tall seats at it, but by the door.
	float to = wide - 2.0;
	at = 0.95 * inv.z;
	vec3 p = o + d * at;
	float gap = 0.72;
	if (p.x > 0.3 && p.x < to && p.y < 0.8) {
		float x = (fract(p.x / gap) - 0.5) * gap;
		float body = max(step(abs(x), 0.17) * step(0.7, p.y) * step(p.y, 0.77), step(abs(x), 0.014 + px));
		body = max(body, step(abs(x), 0.13) * step(p.y, 0.025));
		if (at < t && body > 0.0) col = (p.y > 0.7 ? vec3(0.5, 0.34, 0.23) : vec3(0.1)) * light;
	}
	at = 0.52 * inv.z;
	p = o + d * at;
	if (p.x > 0.15 && p.x < to && p.y > 1.04 && p.y < 1.44) {
		vec4 thing = sheet(${cell("cups")}, vec2(p.x + seed * 0.7, p.y - 1.04), at, 1.0);
		col = mix(col, thing.rgb * light, smoothstep(0.3, 0.7, thing.a));
	}
	at = enter(o, inv, vec3(0.1, 0.99, 0.3), vec3(to, 1.04, 0.72), face);
	if (at < 1e4) col = vec3(0.5, 0.36, 0.25) * light * (face == 1 ? 1.25 : 0.8);
	return col;
}
`;

/** The bands over these stores (flag 2), each its own; none of them can be read. */
const bands = /* glsl */ `
vec3 bandOf(vec2 q, vec2 size) {
	float h = size.y;
	float w = size.x;
	vec4 grime = texture(uGrime, q / 3.7 + seed * 0.13);
	float on = mix(0.62, 1.0, lampsOn());
	float far = smoothstep(h * 0.08, h * 0.2, px);
	vec3 col;
	if (kind < 4.5) {
		// A lit white box, cut across aslant to a plum end; its name stands on the white.
		col = vec3(0.86, 0.87, 0.88);
		float slant = q.x + q.y * 0.6 - w * 0.64;
		col = mix(col, vec3(0.5, 0.76, 0.72), smoothstep(-px, px, slant));
		col = mix(col, vec3(0.42, 0.28, 0.46), smoothstep(-px, px, slant - h * 0.22));
		col = mix(col, vec3(0.42, 0.28, 0.46), inside(q, vec2(0.0), vec2(w, h * 0.1)));
		float a = h * 0.52;
		vec3 ink = vec3(0.34, 0.22, 0.4);
		col = mix(col, ink, glyph(59.0, (q - vec2(h * 0.35, h * 0.28)) / a, a, 1.0));
		float n = clamp(floor((w * 0.6 - h * 1.5) / (a * 1.0)), 2.0, 4.0);
		col = mix(col, ink, name_(q, vec2(h * 0.35 + a * 1.35, h * 0.3), a * 0.92, n, 72.0, 1.0));
		col = mix(col, vec3(0.92, 0.94, 0.93), name_(q, vec2(w - h * 1.5, h * 0.36), h * 0.32, 4.0, 74.0, 1.0));
		col = mix(col, vec3(0.7, 0.68, 0.74), far * 0.4) * 1.08 * on;
	} else if (kind < 6.5) {
		// Dark fins, a round badge and small letters with the light behind them.
		float fin = smoothstep(0.1, 0.4, abs(fract(q.x / 0.11) - 0.5));
		vec3 outside = lightAt(vPath.x, vPath.y, vWorld.y - groundAt(vPath.x), vFace);
		col = vec3(0.15, 0.125, 0.11) * (0.55 + 0.75 * fin) * (outside + vec3(0.7, 0.5, 0.3) * lampsOn() * (0.2 + 0.7 * smoothstep(h, 0.0, q.y)));
		vec2 c = vec2(h * 0.75, h * 0.5);
		float r = length(q - c);
		col += vec3(1.0, 0.72, 0.42) * exp(-max(r - h * 0.36, 0.0) * 7.0) * 0.45 * lampsOn();
		col = mix(col, vec3(0.93, 0.84, 0.7) * 1.25 * on, smoothstep(h * 0.38 + px, h * 0.38 - px, r));
		col = mix(col, vec3(0.26, 0.17, 0.13), glyph(58.0, (q - c) / (h * 0.52) + 0.5, h * 0.52, 1.0));
		float a = h * 0.36;
		vec2 lo = vec2(h * 1.4, h * 0.32);
		col += vec3(1.0, 0.74, 0.44) * name_(q, lo, a, 5.0, 72.0, 12.0) * 0.6 * lampsOn();
		col = mix(col, vec3(1.0, 0.9, 0.74) * 1.4 * on, name_(q, lo, a, 5.0, 72.0, 1.0));
		col = mix(col, vec3(0.34, 0.26, 0.2) * on, far * 0.5);
	} else {
		// Pale yellow, a green cross in its disc, its name large, and prices all along.
		col = mix(vec3(0.9, 0.8, 0.46), vec3(0.94, 0.9, 0.74), q.y / h);
		vec2 c = vec2(h * 0.62, h * 0.52);
		col = mix(col, vec3(0.3, 0.56, 0.43), smoothstep(h * 0.42 + px, h * 0.42 - px, length(q - c)));
		col = mix(col, vec3(0.97, 0.97, 0.92), glyph(40.0, (q - c) / (h * 0.6) + 0.5, h * 0.6, 1.0));
		float a = h * 0.56;
		float n = clamp(floor((w * 0.56 - h * 1.2) / (a * 1.06)), 2.0, 5.0);
		col = mix(col, vec3(0.72, 0.27, 0.32), name_(q, vec2(h * 1.2, h * 0.3), a, n, 72.0, 1.0));
		float x = h * 1.4 + n * a * 1.06;
		float place = floor((q.x - x) / (h * 0.62));
		if (place >= 0.0 && x + (place + 1.0) * h * 0.62 < w) {
			vec2 at = vec2(q.x - x - (place + 0.5) * h * 0.62, q.y - h * 0.58);
			float r = length(at);
			vec3 tone = mod(place, 2.0) < 0.5 ? vec3(0.8, 0.42, 0.48) : vec3(0.3, 0.56, 0.43);
			col = mix(col, tone, smoothstep(h * 0.27 + px, h * 0.27 - px, r));
			col = mix(col, vec3(0.97, 0.96, 0.9), glyph(floor(hash(vec3(place, seed, 5.0)) * 39.99), at / (h * 0.34) + 0.5, h * 0.34, 1.0));
		}
		col = mix(col, vec3(0.3, 0.56, 0.43), inside(q, vec2(0.0, h * 0.05), vec2(w, h * 0.16)));
		col = mix(col, vec3(0.84, 0.74, 0.5), far * 0.4) * 1.06 * on;
	}
	col *= 1.0 - 0.18 * smoothstep(0.55, 0.9, grime.r);
	float edge = min(min(q.x, w - q.x), min(q.y, h - q.y));
	return mix(col, vec3(0.1, 0.1, 0.11), smoothstep(0.03 + px, 0.03 - px, edge));
}
`;

export const storesGlsl = `${tools}${aisles}${boutique}${cafe}${bands}`;
