import { GRIME } from "../megacity/grime";
import { LAID, STEEP } from "./grain";

/** What the walls are made of, each with its own lean at every place: cut stone, brick, panels, and the frames round openings. Needs `townLight`. */
export const stonework = /* glsl */ `
/** How the grain of stone leans, along and up, its grit and its pits (./grain.ts). */
uniform sampler2D uGrain;
/** Metres to a picture element here. */
float px;
/** A place on a wall: its colour, how it leans along and up, how much of the sky and the street it sees, and how it shines. */
struct Face {
	vec3 colour;
	vec2 slope;
	float hollow;
	float shine;
};
/** Something thinner than a picture element keeps its share of it. */
float thin(float d, float half_, float e) {
	float h = max(half_, 0.5 * e);
	return clamp((h - d) / e + 0.5, 0.0, 1.0) * half_ / h;
}
/** How a wall looks in the light that falls on it (fallsOn). */
vec3 shown(Face at) {
	vec3 col = at.colour * lit(at.slope, at.hollow);
	return at.shine > 0.0 ? col + at.shine * gleam(at.slope, 46.0, 0.16) * at.hollow : col;
}
/**
 * What a place on a wall comes to: the face there, what shines there by itself, and where there is a
 * pane, how much of it and what room lies behind it. It is lit once, in the end (./wall-glsl.ts).
 */
Face face_;
vec3 shines = vec3(0.0);
float pane = 0.0;
/** The place in the pane; half its width, its foot, its crown and the room's height, or a shop's length, the window's middle and its sill. */
vec2 paneAt;
vec4 roomIs;
bool isShop = false;
float roomSeed;
float roomOn;
/** An opening of half the width w from 'foot' up, whose head springs at 'spring': an arch, or nearly flat. Inside it is negative. */
float opening(vec2 p, float w, float foot, float spring, bool arch) {
	float d = arch && p.y > spring ? length(vec2(p.x, p.y - spring)) - w : abs(p.x) - w;
	if (!arch) d = max(d, p.y - spring - w * 0.35);
	return max(d, foot - p.y);
}
/** The way out of it, over its nearest edge. */
vec2 awayFrom(vec2 p, float w, float foot, float spring, bool arch) {
	if (foot - p.y > abs(p.x) - w) return vec2(0.0, -1.0);
	if (arch && p.y > spring) return normalize(vec2(p.x, p.y - spring) + 1e-4);
	return !arch && p.y - spring - w * 0.35 > abs(p.x) - w ? vec2(0.0, 1.0) : vec2(p.x < 0.0 ? -1.0 : 1.0, 0.0);
}
/** 1 over the 'wide' metres where d is within half as much of nought, and its share of a picture element beyond that. */
float strip(float d, float wide) {
	return thin(abs(d), wide * 0.5, px);
}
/** The grain of hewn stone and old plaster, from close by. */
void grain(inout Face at, vec2 m, float seed, float much) {
	float near = much * (1.0 - smoothstep(0.004, 0.022, px));
	if (near <= 0.0) return;
	vec4 here = textureLod(uGrain, m / ${LAID.toFixed(2)} + seed * 0.21, log2(max(px * ${(GRIME / LAID).toFixed(1)}, 1.0)));
	at.slope += (here.rg - 0.5) * ${(2 * STEEP).toFixed(1)} * near;
	at.colour *= 1.0 + ((here.b - 0.5) * 0.32 - 0.3 * here.a) * near;
}
/**
 * Cut stones laid in rows, a 'block' of so many metres, each of its own length, tone and lean;
 * 'deep' from 0, finely joined, to 1, their edges cut back to deep joints.
 */
void laidIn(inout Face at, vec2 m, vec2 block, float seed, float deep) {
	float up = m.y / block.y;
	float row = floor(up);
	float x = m.x / block.x + 0.5 * mod(row, 2.0) + 0.2 * hash(vec3(row, seed, 4.0));
	float i = floor(x);
	float a = i + 0.36 * (hash(vec3(i, row, seed)) - 0.5);
	float b = i + 1.0 + 0.36 * (hash(vec3(i + 1.0, row, seed)) - 0.5);
	if (x < a) {
		b = a;
		i -= 1.0;
		a = i + 0.36 * (hash(vec3(i, row, seed)) - 0.5);
	} else if (x > b) {
		a = b;
		i += 1.0;
		b = i + 1.0 + 0.36 * (hash(vec3(i + 1.0, row, seed)) - 0.5);
	}
	up -= row;
	vec2 low = vec2(x - a, up) * block;
	vec2 high = vec2(b - x, 1.0 - up) * block;
	float own = hash(vec3(i, row, seed + 1.0));
	float turn = fract(own * 17.0);
	float gap = mix(0.0035, 0.009, deep) * min(block.y / 0.3, 1.0);
	float cut = mix(0.011, 0.034, deep) * min(block.y / 0.3, 1.0);
	float seen = 1.0 - smoothstep(0.35, 1.2, px / cut);
	vec2 l = 1.0 - smoothstep(vec2(gap), vec2(gap + cut), low);
	vec2 h = 1.0 - smoothstep(vec2(gap), vec2(gap + cut), high);
	at.slope += (h - l) * mix(0.45, 1.05, deep) * seen + (vec2(own, turn) - 0.5) * mix(0.1, 0.2, deep);
	float to = min(min(low.x, low.y), min(high.x, high.y));
	at.hollow *= 1.0 - mix(0.5, 0.78, deep) * thin(to, gap, px);
	at.colour *= (0.85 + 0.3 * own) * mix(vec3(1.05, 1.0, 0.93), vec3(0.97, 1.0, 1.03), turn);
}
/** A panel let into a face, or with 'way' -1 standing out of it: q from its middle, its half height and width, and how wide its moulding is. */
void panel(inout Face at, vec2 q, vec2 half_, float wide, float way) {
	vec2 d = abs(q) - half_;
	bool aside_ = d.x > d.y;
	float to = aside_ ? d.x : d.y;
	float band = strip(to + wide * 0.5, wide);
	vec2 over = aside_ ? vec2(q.x < 0.0 ? -1.0 : 1.0, 0.0) : vec2(0.0, q.y < 0.0 ? -1.0 : 1.0);
	at.slope -= over * way * band * 0.9;
	// Its upper edge throws a little shade into it.
	if (way > 0.0 && to < 0.0) at.hollow *= 1.0 - 0.42 * exp(-max(half_.y - q.y - wide, 0.0) / 0.035) * step(-half_.y, q.y);
}
/** The moulded stone round an opening, 'wide' metres of it, d metres from its edge, 'over' leading away from it; and the shade it throws beyond. */
void surround(inout Face at, float d, vec2 over, float wide, vec3 stone) {
	if (d > wide + 0.3) return;
	if (d > wide) {
		at.hollow *= 1.0 - 0.45 * exp(-(d - wide) / 0.055);
		return;
	}
	at.colour = stone * (0.92 + 0.16 * hash(vec3(floor(over * 3.0), 2.0)));
	at.slope = at.slope * 0.35 + over * (strip(d - wide + 0.014, 0.028) - strip(d - 0.02, 0.04) + 0.8 * strip(d - wide * 0.55, 0.018) - 0.25 * strip(d - wide * 0.55 - 0.03, 0.04));
	at.hollow *= 1.0 - 0.4 * strip(d - wide * 0.55 + 0.012, 0.012);
	at.shine = 0.0;
}
/** A ledge from 'low' to 'top' that stands out a little, and its shade below; up: metres over the wall's foot; in_: 0 to 1, how far it reaches there. */
void ledge(inout Face at, float up, float low, float top, float in_, vec3 stone) {
	if (in_ <= 0.0) return;
	if (up > low && up < top) {
		at.colour = mix(at.colour, stone, in_);
		at.slope = vec2(at.slope.x * 0.35, 0.95 * strip(top - up - 0.014, 0.028) - 1.0 * strip(up - low - 0.022, 0.044));
		at.shine = 0.0;
	} else if (up <= low) at.hollow *= 1.0 - 0.62 * in_ * exp((up - low) / 0.1);
	else at.hollow *= 1.0 - 0.3 * in_ * exp((top - up) / 0.05);
}
`;
