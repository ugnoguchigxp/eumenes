/**
 * The boards, the paper and the paint of the street (`Kind.sign`, `Kind.paint`): a material of their
 * own, so no other pixel pays for them. A face is laid out in metres from its lower left as the one
 * who reads it sees it; marks and pictures come from one sheet (./signs.ts) at any distance.
 */
import { boxVaryings } from "./box-glsl";
import { Kind, Sign } from "./kinds";
import { streetLight } from "./light-glsl";

export const signFragment = /* glsl */ `
${streetLight}
${boxVaryings}
uniform sampler2D uSigns;
/** Six pictures more (./sign-pictures.ts). */
uniform sampler2D uPictures;

const vec3 darkInk = vec3(0.09, 0.075, 0.095);
const vec3 paleInk = vec3(0.92, 0.89, 0.9);
/** How the place on the face changes from pixel to pixel, and the metres to a pixel. */
vec2 gDx;
vec2 gDy;
float gPx;

void faceDerivatives(vec2 q) {
	gDx = dFdx(q);
	gDy = dFdy(q);
	gPx = max(max(length(gDx), length(gDy)), 1e-4);
}
/** Whether the board's large marks are bent out of glass tubes: only their outlines burn. */
bool gTubes = false;
/** Cell i of the sheet, size metres square, its lower left at lo. */
float mark(float i, vec2 q, vec2 lo, float size) {
	vec2 p = (q - lo) / size;
	if (p.x < 0.0 || p.y < 0.0 || p.x > 1.0 || p.y > 1.0) return 0.0;
	float row = floor(i / 8.0);
	vec2 at = vec2(i - row * 8.0, 7.0 - row) + clamp(p, 0.02, 0.98);
	vec2 cells = size * vec2(16.0, 8.0);
	float px = gPx / size;
	if (!gTubes || size < 0.28 || px > 0.07) return textureGrad(uSigns, at / vec2(16.0, 8.0), gDx / cells, gDy / cells).r;
	// Blurred on purpose: where it is half there runs the outline.
	float wide = max(1.0, 0.036 / px);
	float v = textureGrad(uSigns, at / vec2(16.0, 8.0), gDx * wide / cells, gDy * wide / cells).r;
	float tube = smoothstep(0.1, 0.36, v) * (1.0 - smoothstep(0.56, 0.86, v));
	return mix(tube, v, smoothstep(0.035, 0.07, px));
}
/** n marks in a line from lo, one to each 'step' metres. */
float line(vec2 q, vec2 lo, float size, float step_, float n, float seed) {
	float i = floor((q.x - lo.x) / step_);
	if (i < 0.0 || i >= n || q.y < lo.y || q.y > lo.y + size) return 0.0;
	return mark(floor(hash(vec3(i, seed, 71.0)) * 39.99), q, vec2(lo.x + i * step_, lo.y), size);
}
/** n marks one under another, the first one's top at top. */
float column(vec2 q, float left, float top, float size, float step_, float n, float seed) {
	float i = floor((top - q.y) / step_);
	if (i < 0.0 || i >= n || q.x < left || q.x > left + size) return 0.0;
	return mark(floor(hash(vec3(i, seed, 73.0)) * 39.99), q, vec2(left, top - i * step_ - size), size);
}
/** Lines of small writing from top down, 'pitch' apart, each of its own length up to len. */
float writing(vec2 q, vec2 top, float size, float pitch, float lines, float len, float seed) {
	float k = floor((top.y - q.y) / pitch);
	if (k < 0.0 || k >= lines || q.x < top.x) return 0.0;
	float n = floor(len * (0.55 + 0.45 * hash(vec3(k, seed, 2.0))) / size);
	return line(q, vec2(top.x, top.y - k * pitch - size), size, size * 1.04, n, seed + k * 7.0);
}
float box(vec2 q, vec2 lo, vec2 hi) {
	vec2 a = clamp((q - lo) / gPx + 0.5, 0.0, 1.0) * clamp((hi - q) / gPx + 0.5, 0.0, 1.0);
	return a.x * a.y;
}
/** Three slanted strokes, 'tall' metres high, from lo: 2.6 times as wide as high. */
float slashes(vec2 q, vec2 lo, float tall) {
	vec2 at = (q - lo) / tall;
	if (at.y < 0.0 || at.y > 1.0) return 0.0;
	float x = at.x - at.y * 0.5;
	if (x < 0.0 || x > 2.1) return 0.0;
	float soft = gPx / tall;
	float f = fract(x / 0.74);
	float sharp = smoothstep(0.0, soft, f) * (1.0 - smoothstep(0.56 - soft, 0.56 + soft, f));
	return mix(sharp, 0.6, smoothstep(0.2, 0.5, soft));
}
/** The dirt at q: broad stains, grit, streaks from above and scratches, each round a half. */
vec4 dirt(vec2 q, float seed) {
	return texture(uGrime, q / 3.7 + vec2(seed * 0.137, seed * 0.071));
}

/** Picture k of the twelve, laid over the rectangle from lo to hi without stretching it. */
float picture(float k, vec2 q, vec2 lo, vec2 hi) {
	vec2 room = hi - lo;
	float tall = max(room.y, room.x / 1.5);
	vec2 frame = vec2(1.5 * tall, tall);
	vec2 p = clamp((q - 0.5 * (lo + hi)) / frame + 0.5, 0.004, 0.996);
	bool more = k > 5.5;
	k -= more ? 6.0 : 0.0;
	float row = floor(k / 2.0);
	vec2 at = vec2((k - row * 2.0 + p.x) * 0.5, (2.0 - row + p.y) / 3.0);
	vec2 part = vec2(0.5, 1.0 / 3.0) / frame;
	if (more) return textureGrad(uPictures, at, gDx * part, gDy * part).r;
	const vec2 half_ = vec2(0.5, 1.0);
	return textureGrad(uSigns, vec2(0.5, 0.0) + at * half_, gDx * part * half_, gDy * part * half_).r;
}
/** A picture in the board's colour: mostly dark as the ground, its white nearly white. */
vec3 toned(float v, vec3 ground, vec3 tint) {
	return v < 0.64 ? mix(ground, tint * 1.08, pow(v / 0.64, 1.8)) : mix(tint * 1.08, vec3(1.05, 1.0, 1.05), (v - 0.64) / 0.36);
}
/** Only the writing of a dark board is bright enough to bleed into the air round it. */
float burning() {
	return mix(1.0, gTubes ? 2.3 : 1.8, lampsOn());
}

/** The marks on a board all of which shines: dark or pale as it is itself; on a light-box red, blue or black on what is pale. */
vec3 inkOn(vec3 base, float seed) {
	if (vBend.y > 1.5) {
		float least = min(base.r, min(base.g, base.b));
		if (least < 0.5 && base.g < 0.6) return paleInk * 1.05;
		float roll = hash(vec3(seed, 12.0, 4.0));
		vec3 red = vec3(0.66, 0.13, 0.13);
		return roll < 0.45 ? red : roll < 0.7 && least > 0.5 ? vec3(0.15, 0.27, 0.52) : darkInk;
	}
	return dot(base, vec3(0.3, 0.55, 0.15)) > 0.36 ? darkInk : paleInk;
}

/** A large advertisement: a picture, a headline, a line under it, a rule and small writing. */
vec3 advertisement(vec2 q, vec2 size, vec3 base, bool solid, float seed) {
	float w = size.x;
	float h = size.y;
	bool broad = w > h * 1.25;
	bool flip = hash(vec3(seed, 3.0, 5.0)) < 0.45;
	float margin = min(w, h) * 0.075;
	float slope = clamp(0.5 + 0.55 * (q.x / w - q.y / h), 0.0, 1.0);
	vec3 night = mix(vec3(0.04, 0.034, 0.062), base * 0.24, slope * slope);
	vec3 plate = solid ? base * mix(0.82, 1.04, slope) : night;
	vec3 headInk = !solid ? mix(base * 1.3, paleInk, 0.72) * burning() : inkOn(base, seed);
	vec3 subInk = !solid ? mix(base * 1.45, paleInk, 0.18) * burning() : headInk;

	// Where the picture and the writing stand.
	float pw = broad ? min(w * 0.5, h * 1.45) : w;
	float ph = broad ? h : h * 0.56;
	vec2 lo = broad ? vec2(flip ? 0.0 : w - pw, 0.0) : vec2(0.0, h - ph);
	vec2 hi = lo + vec2(pw, ph);
	float tx = broad && flip ? pw + margin : margin * 1.3;
	float tw = broad ? w - pw - margin * 2.0 : w - margin * 2.6;
	float th = broad ? h : h - ph;

	vec3 col = plate;
	float turn = 0.0;
	float edge = 0.0;
	if (solid && w > 5.0) {
		// The largest are screens: every ten seconds or so another picture comes in from one side.
		float t = uClock / (9.0 + 5.0 * hash(vec3(seed, 9.0, 2.0))) + hash(vec3(seed, 9.0, 3.0));
		float behind = (q.x - lo.x) / pw - fract(t) * 8.0;
		turn = mod(floor(t) + step(behind, 0.0), 97.0);
		edge = smoothstep(0.03, 0.0, abs(behind));
	}
	float k = floor(hash(vec3(seed, 9.0, 1.0 + 0.37 * turn)) * 11.99);
	if (solid) {
		// A dark window in the lit board.
		lo += margin;
		hi -= margin;
		float inside = box(q, lo, hi);
		if (inside > 0.0) col = mix(col, toned(picture(k, q, lo, hi), darkInk, base) + 0.5 * edge, inside);
	} else {
		float inner = broad ? (flip ? (hi.x - q.x) / (pw * 0.32) : (q.x - lo.x) / (pw * 0.32)) : (q.y - lo.y) / (ph * 0.3);
		float shown = clamp(inner, 0.0, 1.0);
		if (shown > 0.0) col = mix(col, toned(picture(k, q, lo, hi), night, base), shown * shown * (3.0 - 2.0 * shown));
	}

	// The headline fills the writing's width.
	float n = clamp(floor(tw / (th * 0.27) + 0.4), 2.0, 5.0);
	float a = min(th * 0.25, tw / n);
	float head = line(q, vec2(tx, th * 0.92 - a), a, a, n, seed);
	float b = a * 0.44;
	float subY = th * 0.89 - a - b * 1.2;
	float sub = line(q, vec2(tx, subY), b, b * 1.02, floor(n * a / (b * 1.02)), seed + 5.0);
	float ruleY = subY - th * 0.045;
	float rule = box(q, vec2(tx, ruleY), vec2(tx + tw * 0.42, ruleY + max(th * 0.012, 0.012)));
	// Small writing, as a list with square bullets on some boards.
	float small = th * 0.055;
	float listed = step(0.55, hash(vec3(seed, 6.0, 8.0)));
	float first = ruleY - small * 0.55;
	float body = writing(q, vec2(tx + listed * small * 1.7, first), small, small * 1.5, 3.0, tw * 0.9, seed + 11.0);
	float row = floor((first - q.y) / (small * 1.5));
	float inRow = first - row * small * 1.5 - q.y;
	float bullet = listed * step(0.0, row) * step(row, 2.0) * box(vec2(q.x, inRow), vec2(tx + small * 0.15, small * 0.15), vec2(tx + small * 0.9, small * 0.9));
	// At its foot: slashes, a pictogram and a code of bars.
	float foot = th * 0.085;
	float stripes = slashes(q, vec2(tx + tw - foot * 2.6, th * 0.055), foot);
	float badge = mark(40.0 + floor(hash(vec3(seed, 2.0, 9.0)) * 7.99), q, vec2(tx, th * 0.045), foot * 1.25);
	badge = max(badge, mark(56.0, q, vec2(tx + foot * 1.7, th * 0.03), foot * 1.5) * 0.8);

	col = mix(col, headInk, head);
	col = mix(col, subInk, max(sub, max(rule, max(bullet, badge))));
	col = mix(col, solid ? headInk : paleInk * 0.84, body * 0.92);
	col = mix(col, solid ? headInk : base * 1.45 * burning(), stripes);
	// Far off only its colour and weight are left.
	return mix(col, mix(plate, headInk, 0.14), smoothstep(h * 0.04, h * 0.1, gPx));
}

/** The band over a shop: a pictogram, its name in marks, small writing and slashes. */
vec3 shopBand(vec2 q, vec2 size, vec3 base, bool solid, float seed) {
	float w = size.x;
	float h = size.y;
	float margin = h * 0.14;
	vec3 night = vec3(0.065, 0.058, 0.088) + base * 0.08;
	vec3 plate = solid ? base * (0.96 + 0.08 * q.y / h) : night;
	vec3 ink = !solid ? mix(base * 1.34, paleInk, 0.1) * burning() : inkOn(base, seed);
	vec3 second = !solid ? paleInk * 0.82 : ink;
	vec3 col = plate;

	// The pictogram, in a disc of the other colour on some.
	float badge = h - margin * 2.0;
	// Over a shop that shows one, the pictogram of its trade (./shop-front.ts).
	float trade = floor(fract(vBend.y) * 20.0 + 0.5);
	float icon = trade > 0.5 ? 39.0 + trade : 41.0 + floor(hash(vec3(seed, 1.0, 6.0)) * 4.99);
	bool round_ = hash(vec3(seed, 1.0, 9.0)) < 0.5;
	vec2 centre = vec2(margin * 1.5 + badge * 0.5, h * 0.5);
	float disc = round_ ? 1.0 - smoothstep(badge * 0.5 - gPx, badge * 0.5 + gPx, length(q - centre)) : 0.0;
	col = mix(col, solid ? darkInk : base * 1.1, disc);
	float shrink = round_ ? 0.68 : 0.96;
	float glyph = mark(icon, q, centre - badge * shrink * 0.5, badge * shrink);
	col = mix(col, round_ ? (solid ? base * 1.15 : night) : ink, glyph);

	bool striped = hash(vec3(seed, 4.0, 2.0)) < 0.6;
	float x0 = margin * 2.6 + badge;
	float x1 = w - margin * 1.6 - (striped ? h * 0.62 : 0.0);
	float tw = x1 - x0;
	float a = h * 0.5;
	float most = 3.0 + floor(hash(vec3(seed, 8.0, 3.0)) * 3.99);
	float n = clamp(floor(tw / a), 1.0, most);
	a = min(h * 0.54, tw / n);
	float name_ = line(q, vec2(x0, h * 0.355), a, a, n, seed);
	float small = h * 0.165;
	float under = line(q, vec2(x0, h * 0.13), small, small * 1.03, floor(n * a / (small * 1.03)), seed + 3.0);
	// What the name leaves free holds a short list.
	float rest = x0 + n * a + margin * 1.4;
	float list = x1 - rest > h * 0.55 ? writing(q, vec2(rest, h * 0.83), h * 0.14, h * 0.24, 3.0, x1 - rest, seed + 21.0) : 0.0;
	float stripes = striped ? slashes(q, vec2(w - margin - h * 0.55, margin), h * 0.22) : 0.0;
	col = mix(col, ink, max(name_, stripes));
	col = mix(col, second, max(under, list) * 0.93);
	return mix(col, mix(plate, ink, 0.2), smoothstep(h * 0.09, h * 0.22, gPx));
}

/** An upright board: marks from top to bottom, a pictogram or arrow at its foot, a fine border. */
vec3 upright(vec2 q, vec2 size, vec3 base, bool solid, float seed) {
	float w = size.x;
	float h = size.y;
	vec3 night = mix(vec3(0.06, 0.054, 0.085), base * 0.2, q.y / h);
	vec3 plate = solid ? base * (0.94 + 0.1 * q.y / h) : night;
	vec3 ink = !solid ? mix(base * 1.34, paleInk, 0.2) * burning() : inkOn(base, seed);
	float make = hash(vec3(seed, 15.0, 2.0));
	bool crowned = h > w * 2.6 && make < 0.24;
	float foot = w * 0.78;
	float top = h - w * (crowned ? 1.02 : 0.16);
	float room = top - foot;
	float n = clamp(floor(room / (w * 0.72)), 1.0, 6.0);
	float pitch = room / n;
	float a = min(w * 0.72, pitch * 0.96);
	float text = column(q, (w - a) * 0.5, top - (pitch - a) * 0.5, a, pitch, n, seed);
	float roll = hash(vec3(seed, 5.0, 1.0));
	float sign = roll < 0.4 ? 46.0 : 40.0 + floor(roll * 9.9 - 4.0);
	float icon = mark(sign, q, vec2(w * 0.25, w * 0.14), w * 0.5);
	float edge = min(min(q.x, w - q.x), min(q.y, h - q.y));
	float border = smoothstep(w * 0.075 - gPx, w * 0.075 + gPx, edge) * (1.0 - smoothstep(w * 0.095 - gPx, w * 0.095 + gPx, edge));
	float divider = box(q, vec2(w * 0.18, foot - w * 0.05), vec2(w * 0.82, foot - w * 0.025));
	float shown = max(max(text, icon), max(border, divider) * 0.8);
	if (crowned) {
		// Its emblem, in a disc of the marks' colour.
		vec2 middle = vec2(w * 0.5, h - w * 0.56);
		float disc = 1.0 - smoothstep(w * 0.36 - gPx, w * 0.36 + gPx, length(q - middle));
		float glyph = mark(40.0 + floor(hash(vec3(seed, 15.0, 4.0)) * 5.99), q, middle - w * 0.25, w * 0.5);
		shown = max(shown, disc * (1.0 - glyph));
	}
	// Some are of two colours, the one the other's marks.
	if (solid && make > 0.76 && q.y < h * 0.36) shown = 1.0 - shown;
	vec3 col = mix(plate, ink, shown);
	return mix(col, mix(plate, ink, 0.22), smoothstep(w * 0.09, w * 0.22, gPx));
}

/** A small board near as wide as high: one great mark, an emblem in a ring, or a bill of fare; make says which. */
vec3 plaque(vec2 q, vec2 size, vec3 base, bool solid, float seed, float make) {
	float w = size.x;
	float h = size.y;
	float side = min(w, h);
	vec3 plate = solid ? base : mix(vec3(0.06, 0.054, 0.085), base * 0.2, q.y / h);
	vec3 ink = !solid ? mix(base * 1.34, paleInk, 0.2) * burning() : inkOn(base, seed);
	vec2 middle = size * 0.5;
	float shown;
	if (make < 0.3) {
		float a = side * 0.74;
		shown = mark(floor(hash(vec3(seed, 16.0, 1.0)) * 39.99), q, vec2(middle.x - a * 0.5, h * 0.55 - a * 0.5), a);
		float small = side * 0.1;
		float n = floor(w * 0.7 / small);
		shown = max(shown, line(q, vec2(middle.x - n * small * 0.5, h * 0.06), small, small, n, seed + 2.0));
	} else if (make < 0.52) {
		float r = length(q - middle) / side;
		float ring = (1.0 - smoothstep(0.42 - gPx / side, 0.42 + gPx / side, r)) * smoothstep(0.37 - gPx / side, 0.37 + gPx / side, r);
		float a = side * 0.52;
		shown = max(ring, mark(40.0 + floor(hash(vec3(seed, 16.0, 3.0)) * 5.99), q, middle - a * 0.5, a));
	} else {
		// A heading, and under it two by two what there is, each with its price.
		float head = h * 0.2;
		float bar = step(h - head, q.y);
		float a = head * 0.74;
		float n = floor(w * 0.84 / a);
		shown = bar * (1.0 - line(q, vec2(w * 0.08, h - head * 0.88), a, a, n, seed));
		vec2 cell = vec2(w * 0.5, (h - head) * 0.5);
		vec2 id = floor(q / cell);
		if (id.y < 1.5) {
			vec2 at = q - id * cell;
			float b = min(cell.x, cell.y) * 0.52;
			float own = seed + id.x * 3.0 + id.y * 7.0;
			shown = max(shown, mark(40.0 + floor(hash(vec3(own, 16.0, 5.0)) * 5.99), at, vec2(cell.x * 0.5 - b * 0.5, cell.y * 0.38), b));
			float c = cell.y * 0.17;
			shown = max(shown, line(at, vec2(cell.x * 0.14, cell.y * 0.12), c, c, floor(cell.x * 0.72 / c), own));
		}
	}
	return mix(mix(plate, ink, shown), mix(plate, ink, 0.24), smoothstep(side * 0.09, side * 0.2, gPx));
}

/**
 * One board in eight comes on part after part, a few seconds each, stays, and goes slowly dim: how
 * bright it is at q.
 */
float waking(vec2 q, vec2 size, float seed) {
	if (hash(vec3(seed, 14.0, 3.0)) > 0.125) return 1.0;
	bool tall = size.y > size.x;
	float n = clamp(floor((tall ? size.y / size.x : size.x / size.y) * 1.2) + 1.0, 3.0, 6.0);
	float part = floor(clamp(tall ? 1.0 - q.y / size.y : q.x / size.x, 0.0, 0.999) * n) / n;
	float t = fract(uClock / (10.0 + 6.0 * hash(vec3(seed, 14.0, 5.0))) + hash(vec3(seed, 14.0, 7.0)));
	return mix(0.3, 1.0, smoothstep(part * 0.5, part * 0.5 + 0.09, t) * (1.0 - smoothstep(0.86, 1.0, t)));
}
/** And one in ten goes over into another colour and back, slowly. */
vec3 turning(vec3 colour, float seed) {
	float roll = hash(vec3(seed, 14.0, 9.0));
	if (roll > 0.1) return colour;
	float t = 0.5 + 0.5 * sin(uClock * (0.35 + 1.5 * roll) + seed);
	// (With grey in it: turned about, a red or an amber would be a mere primary.)
	vec3 other = roll < 0.05 ? colour.brg : colour.gbr;
	other = mix(vec3(dot(colour, vec3(0.4, 0.4, 0.2))), other, 0.55);
	return mix(colour, other, smoothstep(0.15, 0.85, t));
}

/** Large painted numbers on a wall plate, small writing and a band of warning stripes. */
vec3 numbered(vec2 q, vec2 size, vec3 base, float seed, vec4 grime) {
	float w = size.x;
	float h = size.y;
	bool dark = hash(vec3(seed, 5.0, 5.0)) < 0.6;
	vec3 ground = mix(base, dark ? vec3(0.53, 0.54, 0.53) : vec3(0.12, 0.12, 0.135), 0.9);
	vec3 paint = dark ? vec3(0.1, 0.092, 0.1) : vec3(0.66, 0.64, 0.6);
	float a = min(w * 0.42, h * 0.46);
	float text = line(q, vec2(w * 0.08, h * 0.47), a, a * 1.02, 2.0, seed);
	float small = h * 0.1;
	text = max(text, writing(q, vec2(w * 0.09, h * 0.44), small, small * 1.3, 2.0, w * 0.75, seed + 4.0) * 0.9);
	vec3 col = mix(ground, paint, text * (0.55 + 0.45 * smoothstep(0.25, 0.55, grime.g)));
	if (q.y < h * 0.16 && q.x > w * 0.06 && q.x < w * 0.94) {
		float f = fract((q.x + q.y) / (h * 0.17));
		float stripe = mix(smoothstep(0.48, 0.52, f), 0.5, smoothstep(0.02, 0.06, gPx / h));
		col = mix(col, mix(vec3(0.66, 0.5, 0.14), vec3(0.11, 0.1, 0.11), stripe), box(q, vec2(w * 0.06, h * 0.04), vec2(w * 0.94, h * 0.16)));
	}
	return col;
}

/** A board's face: its layout, its frame and screws, the dirt run down it and the snow on top. */
vec3 face(vec2 q, vec2 size, float sort, float seed, vec3 lit) {
	bool solid = vBend.y > 0.5;
	vec3 base = vTint.rgb;
	float fine = 1.0 - smoothstep(0.008, 0.03, gPx);
	vec4 grime = dirt(q, seed);
	float edge = min(min(q.x, size.x - q.x), min(q.y, size.y - q.y));
	float frame = min(0.075, min(size.x, size.y) * 0.06);
	bool painted = sort > ${Sign.mark - 0.5};
	bool box_ = solid && !painted;
	if (sort > ${Sign.cloth - 0.5}) {
		// Printed cloth: its folds, and no frame.
		float fold = sin(q.x / size.x * 9.0 + uClock * 0.8 + seed) * (1.0 - q.y / size.y);
		return upright(q, size, base, true, seed) * (0.9 + 0.2 * grime.r + 0.1 * fold) * lit;
	}
	gTubes = !solid && hash(vec3(seed, 17.0, 1.0)) < 0.3;
	float make = hash(vec3(seed, 15.0, 1.0));
	bool plaque_ = sort < ${Sign.wide + 0.5} && size.x < 2.4 && size.y < size.x * 1.9 && make < 0.72;
	vec3 col = plaque_ ? plaque(q, size, base, solid, seed, make) : sort < ${Sign.wide + 0.5} ? advertisement(q, size, base, solid, seed)
		: sort < ${Sign.head + 0.5} ? shopBand(q, size, base, solid, seed)
		: sort < ${Sign.tall + 0.5} ? upright(q, size, base, solid, seed)
		: numbered(q, size, base, seed, grime);
	// Broad boards are made of sheets.
	float seam = abs(fract(q.x / 1.6 + 0.5) - 0.5) * 1.6;
	if (size.x > 3.0 && sort < ${Sign.head + 0.5}) col *= 1.0 - 0.22 * fine * (1.0 - smoothstep(0.006, 0.006 + gPx, seam));
	// On a light-box little of the dirt shows: it is lit from behind, most of all in its middle.
	float soiled = box_ ? mix(0.6, 0.18, lampsOn()) : 1.0;
	col *= 1.0 - soiled * (0.3 * smoothstep(0.54, 0.86, grime.r) + 0.22 * smoothstep(0.55, 0.9, grime.b) * smoothstep(0.1, 0.9, q.y / size.y));
	col += soiled * ((grime.g - 0.5) * 0.07 + (grime.a - 0.5) * 0.14);
	if (box_) {
		vec2 off = abs(q / size - 0.5) * 2.0;
		off *= off;
		// (So much light bleaches its colour a little.)
		col = (col + 0.06 * lampsOn()) * mix(1.0, 1.08 - 0.26 * max(off.x * off.x, off.y * off.y), lampsOn());
	}
	if (!painted && size.x < 5.0) col = turning(col, seed) * waking(q, size, seed);
	// The frame, a fine light edge inside it, and a screw in each corner.
	float rim = 1.0 - smoothstep(frame - gPx, frame + gPx, edge);
	float shine = (1.0 - smoothstep(frame + 0.012, frame + 0.012 + gPx, edge)) * (1.0 - rim);
	col *= 1.0 + 0.22 * shine * fine;
	col = mix(col, vec3(0.12, 0.108, 0.122) * (0.75 + 0.5 * grime.r) * (q.y > size.y - frame ? 1.6 : 1.0), rim);
	float screw = length(min(q, size - q) - vec2(frame * 0.5 + 0.004));
	col = mix(col, vec3(0.36, 0.34, 0.34), fine * (1.0 - smoothstep(0.014, 0.014 + gPx, screw)));
	float glow = painted ? 1.0 : (1.0 + 0.05 * sin(uClock * 0.7 + seed));
	col *= painted ? lit : vec3(glow);
	float snow = uCover * (1.0 - indoors) * smoothstep(size.y - 0.1, size.y - 0.04, q.y + 0.08 * (grime.r - 0.5));
	return mix(col, vec3(0.78, 0.8, 0.85) * (painted ? lit : vec3(0.9)), snow);
}

/** Paint on the ground: a forked arrow, an arrow over two marks, marks and chevrons, or stripes. */
vec4 onGround(vec2 q, vec2 size, float seed, vec4 grime) {
	float w = size.x;
	float h = size.y;
	float side = min(w, h);
	float roll = hash(vec3(seed, 6.0, 2.0));
	vec3 paint = hash(vec3(seed, 6.0, 4.0)) < 0.7 ? vec3(0.62, 0.61, 0.58) : vec3(0.68, 0.51, 0.14);
	vec2 mid = vec2((w - side) * 0.5, (h - side) * 0.5);
	float a;
	if (roll < 0.4) a = mark(54.0, q, mid, side);
	else if (roll < 0.65) a = max(mark(55.0, q, mid + vec2(side * 0.2, side * 0.4), side * 0.6), line(q, mid + vec2(side * 0.08, side * 0.04), side * 0.4, side * 0.44, 2.0, seed));
	else if (roll < 0.85) {
		vec2 turned = vec2(q.y - mid.y, side - (q.x - mid.x));
		faceDerivatives(turned);
		a = mark(46.0, turned, vec2(side * 0.42, side * 0.22), side * 0.56);
		faceDerivatives(q);
		a = max(a, line(q, mid + vec2(side * 0.04, side * 0.02), side * 0.45, side * 0.48, 2.0, seed + 2.0));
	} else {
		float f = fract((q.x + q.y) / (side * 0.34));
		a = smoothstep(0.46, 0.54, f) * box(q, size * 0.04, size * 0.96);
		paint = vec3(0.68, 0.51, 0.14);
	}
	a *= smoothstep(0.82, 0.55, grime.r) * smoothstep(0.2, 0.38, grime.g) * (1.0 - uCover);
	return vec4(paint * (0.82 + 0.36 * grime.g) * (1.0 - 0.18 * uWet), a);
}

/** Paper at eye level, torn and creased with an older sheet behind it, or a scrawl. */
vec4 onWall(vec2 q, vec2 size, float sort, float seed, vec4 grime) {
	float w = size.x;
	float h = size.y;
	if (sort < ${Sign.mark + 0.5}) {
		float a = max(line(q, vec2(w * 0.05, h * 0.4), min(w * 0.45, h * 0.55), min(w * 0.46, h * 0.56), 2.0, seed), writing(q, vec2(w * 0.07, h * 0.36), h * 0.11, h * 0.15, 2.0, w * 0.85, seed));
		return vec4(vec3(0.64, 0.62, 0.58), a * smoothstep(0.8, 0.45, grime.r));
	}
	float roll = hash(vec3(seed, 6.0, 2.0));
	if (roll < 0.22) {
		float side = max(w, h * 0.75);
		float a = mark(48.0 + floor(hash(vec3(seed, 2.0, 2.0)) * 5.99), q, vec2((w - side) * 0.5, h * 0.55 - side * 0.5), side);
		vec3 spray = roll < 0.07 ? vec3(0.66, 0.3, 0.58) : roll < 0.13 ? vec3(0.28, 0.55, 0.6) : roll < 0.18 ? vec3(0.7, 0.68, 0.66) : vec3(0.08, 0.07, 0.09);
		return vec4(spray, a * smoothstep(0.85, 0.5, grime.r));
	}
	vec3 paper = roll < 0.45 ? vec3(0.64, 0.61, 0.55) : roll < 0.62 ? vec3(0.55, 0.32, 0.29) : roll < 0.8 ? vec3(0.3, 0.43, 0.46) : vec3(0.63, 0.51, 0.24);
	float jag = (grime.g - 0.5) * 0.03;
	vec2 lo = vec2(w * 0.1, h * 0.03) + jag;
	vec2 hi = vec2(w * 0.97, h * 0.9) + jag;
	float sheet = box(q, lo, hi);
	// A corner come loose.
	vec2 corner = (q - lo) / (hi - lo);
	float peel = hash(vec3(seed, 3.0, 8.0)) < 0.45 ? corner.x + corner.y - 0.3 + jag * 3.0 : 1.0;
	sheet *= step(0.0, peel);
	float older = box(q, vec2(w * 0.02, h * 0.3) - jag, vec2(w * 0.66, h * 0.99) - jag);
	if (sheet < 0.5) {
		vec3 behind = mix(vec3(0.42, 0.4, 0.38), paper.gbr, 0.35);
		float scrap = line(q, vec2(w * 0.07, h * 0.9), w * 0.085, w * 0.09, 6.0, seed + 31.0);
		return vec4(mix(behind, darkInk, scrap), older);
	}
	float a = w * 0.36;
	float head = line(q, vec2(w * 0.17, h * 0.86 - a), a, a * 1.05, 2.0, seed);
	float blockOn = step(0.5, hash(vec3(seed, 7.0, 7.0)));
	float block = blockOn * box(q, vec2(w * 0.17, h * 0.32), vec2(w * 0.9, h * 0.53));
	float icon = blockOn * mark(40.0 + floor(hash(vec3(seed, 7.0, 1.0)) * 7.99), q, vec2(w * 0.4, h * 0.335), h * 0.18);
	float text = writing(q, vec2(w * 0.17, mix(h * 0.5, h * 0.29, blockOn)), w * 0.085, w * 0.13, 5.0 - 2.0 * blockOn, w * 0.72, seed + 9.0);
	vec3 col = mix(paper, darkInk, max(head, text) * 0.86);
	col = mix(col, darkInk * 1.6, block);
	col = mix(col, paper, icon);
	// Creases, and the shade by the loose corner.
	float crease = q.y - h * (0.35 + 0.35 * hash(vec3(seed, 4.0, 1.0))) - (q.x - w * 0.5) * 0.12;
	col *= 1.0 + 0.16 * exp(-abs(crease - 0.008) / 0.008) - 0.18 * exp(-abs(crease + 0.008) / 0.008);
	col *= 1.0 - 0.3 * (1.0 - smoothstep(0.0, 0.16, peel));
	col *= 0.92 + 0.16 * grime.g - 0.3 * smoothstep(0.52, 0.85, grime.r) - 0.15 * smoothstep(0.6, 0.9, grime.b);
	return vec4(col, 1.0);
}

void main() {
	float kind = floor(vSize.w + 0.5);
	float sort = floor(vRoad.w + 0.5);
	float seed = floor(vTint.w + 0.5);
	float s = vPath.x;
	float u = vPath.y;
	float dist = length(cameraPosition - vWorld);
	float up = vWorld.y - groundAt(s, u);
	indoors = indoorsAt(before(s, vFace), up);
	vec3 n = vNormal;
	bool front = vRoad.y < 0.0 ? n.z > 0.5 : n.z < -0.5;
	// The face's own place: across as the reader sees it, and up.
	float across = n.z > 0.5 ? vAt.x : n.z < -0.5 ? -vAt.x : n.x < -0.5 ? vAt.z : -vAt.z;
	float wide = abs(n.z) > 0.5 ? vSize.x : vSize.z;
	vec2 q = vec2(across + wide * 0.5, vAt.y);
	vec2 size = vec2(wide, vSize.y);
	bool flat_ = false;
	if (kind == ${Kind.paint}.0) {
		flat_ = vSize.y < 0.05;
		if (flat_) {
			q = vAt.zx + vSize.zx * 0.5;
			size = vSize.zx;
		}
	}
	faceDerivatives(q);

	if (kind == ${Kind.paint}.0) {
		if (flat_ ? n.y < 0.5 : !front) discard;
		vec4 grime = dirt(flat_ ? vPath : q, seed);
		vec4 paint = flat_ ? onGround(q, size, seed, grime) : onWall(q, size, sort, seed, grime);
		if (paint.a < 0.42) discard;
		gl_FragColor = vec4(hazed(paint.rgb * lightAt(s, u, up, vFace) * 0.94, dist), 1.0);
		return;
	}
	// Upright boards, and thin ones hung across the way, are read from along the road.
	bool sides = abs(sort - ${Sign.tall}.0) < 0.5 || vSize.x < 0.5;
	bool shown = sides ? abs(n.x) > 0.5 : front;
	if (!shown) {
		// A light-box shines a little through its sides too.
		vec3 through = vBend.y > 0.5 && sort < ${Sign.mark - 0.5} ? vTint.rgb * mix(0.12, 0.62, lampsOn()) : vec3(0.0);
		vec3 side = sort > ${Sign.cloth - 0.5} ? vTint.rgb : vec3(0.19, 0.175, 0.2);
		gl_FragColor = vec4(hazed(side * lightAt(s, u, up, vFace) + through, dist * 0.75), 1.0);
		return;
	}
	vec3 lit = sort > ${Sign.mark - 0.5} ? lightAt(s, u, up, vFace) : vec3(1.0);
	if (sort > ${Sign.cloth - 0.5}) lit = max(lit, lightAt(s, u, up, -vFace));
	vec3 board = face(q, size, sort, seed, lit);
	// Among the lamps the lit ones are the strongest light there is.
	if (sort < ${Sign.mark - 0.5}) board *= 1.0 + (vBend.y > 0.5 ? 1.0 : 0.26) * lampsOn();
	gl_FragColor = vec4(hazed(board, dist * 0.75), 1.0);
}
`;
