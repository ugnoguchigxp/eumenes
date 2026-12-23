import { boxVaryings } from "./box-glsl";
import { BARE, Bore, Kind, LANE_LAMP } from "./kinds";
import { streetLight } from "./light-glsl";

const is = (kind: keyof typeof Kind) => `kind == ${Kind[kind]}`;

/** Windows of the far towers, 2 m by 3.2 m: many on some, few on others, and whole floors dark; and one large board on some of them. */
const tower = /* glsl */ `
/** The advertisements' pictures (./sign-pictures.ts). */
uniform sampler2D uPictures;
vec3 towerWall(vec3 colour, vec3 light, vec2 m, vec2 fw, vec2 size, float seed) {
	vec2 cell = vec2(2.0, 3.2);
	vec2 q = m / cell;
	vec2 id = floor(q);
	vec2 at = fract(q);
	vec2 e = fw / cell;
	float fine = 1.0 - smoothstep(0.25, 0.7, max(e.x, e.y));
	float pick = hash(vec3(id, seed));
	float busy = 0.35 + 0.4 * hash(vec3(seed, 4.0, 1.0));
	float window = step(1.0 - busy, pick) * step(0.16, hash(vec3(id.y, seed, 8.0)));
	vec2 in2 = smoothstep(vec2(0.18, 0.34) - e, vec2(0.18, 0.34) + e, at) * (1.0 - smoothstep(vec2(0.82, 0.76) - e, vec2(0.82, 0.76) + e, at));
	vec3 lamp = roomLamp(id, seed);
	colour = mix(colour * light, lamp, mix(0.27 * window, in2.x * in2.y * window, fine));
	vec2 a = m / size;
	vec2 board = (a - vec2(0.22, 0.52)) / vec2(0.5, 0.24);
	if (hash(vec3(seed, 2.0, vNormal.x + vNormal.z * 3.0)) > 0.45 && all(greaterThan(board, vec2(0.0))) && all(lessThan(board, vec2(1.0)))) {
		float roll = hash(vec3(seed, 3.0, 3.0));
		vec3 tone = roll < 0.35 ? vec3(0.47, 0.34, 0.66) : roll < 0.65 ? vec3(0.68, 0.38, 0.6) : roll < 0.85 ? vec3(0.34, 0.54, 0.62) : vec3(0.72, 0.55, 0.32);
		float k = floor(hash(vec3(seed, 3.0, 5.0)) * 5.99);
		// (As much of the picture as fits between the board's sides.)
		float shown = clamp(0.5 * size.x / (0.24 * size.y) / 1.5, 0.1, 1.0);
		vec2 at_ = vec2(0.5 + (board.x - 0.5) * shown, board.y);
		float v = texture2D(uPictures, (vec2(mod(k, 2.0), 2.0 - floor(k / 2.0)) + clamp(at_, 0.01, 0.99)) / vec2(2.0, 3.0)).r;
		// By day it is hardly brighter than the wall it hangs on.
		vec3 lit = mix(tone * 0.22, mix(tone * 1.5, vec3(1.2), smoothstep(0.6, 1.0, v)), smoothstep(0.05, 0.75, v));
		colour = mix(mix(colour, lit, 0.45), lit, lampsOn());
	}
	float beacon = step(0.96, a.y) * step(0.9, fract(a.x * 5.0)) * lampsOn();
	return colour + vec3(0.8, 0.22, 0.2) * beacon;
}
`;

/** Slabs with seams, recessed panels and louvres, pilasters and ledges, a few small windows, and long streaks of dirt. */
const wall = /* glsl */ `
vec3 roomLamp(vec2 id, float seed) {
	float on = step(0.32 + 0.4 * (1.0 - uLit), hash(vec3(id, seed + 3.0))) * lampsOn();
	vec3 lamp = mix(vec3(0.95, 0.74, 0.44), vec3(0.62, 0.74, 0.82), step(0.78, hash(vec3(id, seed + 5.0))));
	// A dark pane shows the sky's haze.
	return mix(vec3(0.05, 0.055, 0.07) + uHaze * 0.32, lamp * (0.8 + 0.9 * hash(vec3(id.yx, seed + 7.0))), on);
}
vec3 houseWall(vec3 colour, vec3 light, vec2 m, vec2 fw, float fine, float seed, bool bare) {
	vec2 cell = vec2(1.6, 3.4);
	vec2 q = m / cell;
	vec2 id = floor(q);
	vec2 at = fract(q);
	vec2 e = fw / cell;
	float whole = 1.0 - smoothstep(0.25, 0.7, max(e.x, e.y));
	float pick = hash(vec3(id, seed));
	float seam = max(1.0 - smoothstep(0.0, 0.03 + e.x, min(at.x, 1.0 - at.x)), 1.0 - smoothstep(0.0, 0.018 + e.y, min(at.y, 1.0 - at.y)));
	float pilaster = step(fract(m.x / 4.8), 0.09);
	float ledge = step(fract(m.y / 6.8), 0.06);
	colour *= 1.0 - 0.45 * seam * whole;
	// Each panel catches the light along its upper edge, and is dark under the one above.
	vec2 rim = at * cell;
	colour *= 1.0 + (0.4 * smoothstep(0.05, 0.0, abs(rim.y - cell.y + 0.09)) - 0.3 * smoothstep(0.3, 0.0, cell.y - rim.y) + 0.25 * smoothstep(0.03, 0.0, abs(rim.x - 0.07))) * fine;
	colour *= mix(1.0, 0.62, step(0.55, pick) * step(pick, 0.75) * whole * step(0.12, at.y));
	// Bolts along the seams.
	vec2 bolt = abs(fract(vec2(rim.x, rim.y / 0.42)) - vec2(0.14, 0.5)) * vec2(1.0, 0.42);
	colour *= 1.0 + 0.55 * (smoothstep(0.035, 0.02, length(bolt)) - smoothstep(0.035, 0.02, length(bolt + vec2(0.0, 0.018)))) * fine * step(rim.x, 1.0);
	colour *= mix(1.0, 0.6 + 0.4 * step(0.5, fract(m.y * 6.0)), step(0.75, pick) * step(pick, 0.84) * whole * fine);
	colour *= 1.0 + 0.3 * max(pilaster, ledge);
	colour *= 0.7 + 0.3 * smoothstep(0.0, 0.22, fract(m.y / 6.8 + 0.94));
	// Rust running down from the ledges.
	float run = texture2D(uGrime, vec2(m.x / 3.1 + seed * 0.37, m.y / 11.0)).b;
	colour = mix(colour, colour * vec3(1.05, 0.72, 0.55), smoothstep(0.55, 0.8, run) * 0.6 * smoothstep(0.0, 0.9, fract(m.y / 6.8 + 0.06)));
	float window = bare ? 0.0 : step(0.86, pick);
	vec2 in2 = smoothstep(vec2(0.18, 0.34) - e, vec2(0.18, 0.34) + e, at) * (1.0 - smoothstep(vec2(0.82, 0.76) - e, vec2(0.82, 0.76) + e, at));
	vec3 lamp = roomLamp(id, seed);
	// Panes in a frame, with a blind drawn down some way, and brighter towards the top.
	vec2 pane = (at - vec2(0.18, 0.34)) / vec2(0.64, 0.42);
	float blind = step(1.0 - 0.7 * hash(vec3(id, seed + 9.0)), pane.y);
	lamp *= mix(1.0, 0.72 + 0.2 * step(0.4, fract(pane.y * 14.0)), blind * fine) * (0.72 + 0.4 * pane.y);
	float bars = max(step(abs(pane.x - 0.5), 0.035), step(abs(pane.y - 0.62), 0.025));
	lamp = mix(lamp, colour * light * 0.45, bars * fine);
	vec2 frame = smoothstep(vec2(0.13, 0.31) - e, vec2(0.13, 0.31) + e, at) * (1.0 - smoothstep(vec2(0.87, 0.79) - e, vec2(0.87, 0.79) + e, at));
	colour *= 1.0 + (0.5 * step(at.y, 0.34) - 0.3) * frame.x * frame.y * window * fine;
	return mix(colour * light, lamp, mix(0.27 * window, in2.x * in2.y * window, whole));
}
/** The front of a room built out from the wall, as it looks from afar. */
vec3 podWall(vec3 colour, vec3 light, vec2 m, vec2 fw, vec2 size, float seed) {
	vec2 lo = vec2(0.32, 0.75);
	vec2 hi = vec2(size.x - 0.32, 1.85);
	vec2 in2 = smoothstep(lo - fw, lo + fw, m) * (1.0 - smoothstep(hi - fw, hi + fw, m));
	float on = step(0.22, hash(vec3(seed, 2.0, 5.0))) * lampsOn();
	vec3 lamp = mix(vec3(0.08, 0.085, 0.11), vec3(0.88, 0.7, 0.42), on);
	// Panes in their frames, a blind some way down, the ceiling's lamp over them.
	vec2 pane = (m - lo) / (hi - lo);
	float near = 1.0 - smoothstep(0.03, 0.12, fw.x);
	float blind = step(1.0 - 0.6 * hash(vec3(seed, 2.0, 7.0)), pane.y);
	lamp *= mix(1.0, 0.5 + 0.75 * pane.y, 0.8) * mix(1.0, 0.7 + 0.18 * step(0.4, fract(pane.y * 11.0)), blind);
	float every = (hi.x - lo.x) / max(floor((hi.x - lo.x) / 0.75 + 0.5), 1.0);
	float bar = abs(fract((m.x - lo.x) / every + 0.5) - 0.5) * every;
	lamp = mix(lamp, colour * light * 0.5, (1.0 - smoothstep(0.025, 0.03 + fw.x, bar)) * near);
	return mix(colour * light, lamp, in2.x * in2.y * step(1.0, size.x));
}
`;

/** Racks with their load in a store whose door is drawn up, lit from its ceiling by day as well, as the shops are. */
const store = /* glsl */ `
vec3 storeRoom(vec2 m, vec2 size, float fine, float seed) {
	vec2 q = m / vec2(0.85, 0.66);
	vec2 id = floor(q);
	vec2 at = fract(q);
	float load = step(0.28, hash(vec3(id, seed))) * step(abs(at.x - 0.5), 0.4) * step(at.y, 0.5 + 0.36 * hash(vec3(id, seed + 1.0)));
	vec3 goods = mix(vec3(0.42, 0.24, 0.17), vec3(0.24, 0.27, 0.26), step(0.5, hash(vec3(id, seed + 2.0))));
	vec3 back = vec3(0.86, 0.68, 0.43) * (0.45 + 0.55 * m.y / size.y);
	float rack = max(step(0.93, at.y), step(mod(m.x, 2.55), 0.09));
	return mix(mix(back, goods, 0.8 * load), vec3(0.12, 0.1, 0.09), rack * 0.8 * fine) * mix(0.6, 0.95, lampsOn());
}
`;

/** The parapet of a road overhead: hazard stripes now and then, and the lights of the cars going by over its edge. */
const parapet = /* glsl */ `
vec3 parapetEdge(vec3 colour, vec2 m) {
	float stripe = step(0.5, fract((m.x + m.y) * 0.7));
	return mix(colour, mix(vec3(0.54, 0.42, 0.18), vec3(0.12), stripe), step(mod(m.x, 22.0), 5.0));
}
/** Way: on which side of its road the parapet stands, and so which way the cars beside it go. */
vec3 carsOver(float along, float way, vec2 m, float high) {
	float run = fract(along / 36.0 - uClock * 0.27 * way);
	float beam = smoothstep(0.93, 0.97, run) * (1.0 - smoothstep(0.985, 1.0, run)) * smoothstep(0.45, 0.8, m.y / high);
	return (way > 0.0 ? vec3(0.95, 0.85, 0.65) : vec3(0.8, 0.24, 0.2)) * beam * 2.0 * lampsOn() * abs(way);
}
`;

/** In a lane between two houses, `long` metres to its other end: what comes in from the street and down from the sky, its one lamp's light, and the next street's. */
const lane = /* glsl */ `
vec3 laneLight(vec3 light, float s, float u, float h, float long_) {
	vec2 w = softAt(s);
	float deep = max(abs(u) - (u < 0.0 ? w.x : w.y), 0.0);
	float left = max(mix(mix(0.32, 0.07, lampsOn()), 1.0, exp(-max(deep - 0.8, 0.0) / 2.6)), 0.5 * smoothstep(8.0, 34.0, h));
	float off = deep - long_ * ${LANE_LAMP.toFixed(2)};
	float lamp = 0.75 * exp(-(off * off + (h - 2.4) * (h - 2.4) * 0.8) / 4.0) * smoothstep(0.8, 2.5, deep);
	float other = 0.9 * exp(-max(long_ - deep, 0.0) / 2.2) * exp(-max(h - 3.0, 0.0) / 3.0);
	return light * left + lampColour * lampsOn() * (lamp + other);
}
`;

/**
 * What one sees in a tunnel's mouth: the ray goes on behind the face to the tunnel's road, walls or
 * roof, past lamp after lamp, until the haze in there takes it. `bore`: what lies in it (`Bore`).
 */
const tunnel = /* glsl */ `
vec3 tunnelIn(vec2 m, vec2 size, vec3 face, vec3 view, float dist, int bore) {
	bool passage = bore == ${Bore.passage};
	vec3 ray = vec3(dot(view.xz, vec2(face.z, -face.x)), view.y, max(-dot(view, face), 1e-3));
	float half_ = size.x * 0.5;
	vec2 from = vec2(m.x - half_, m.y);
	float across = (sign(ray.x) * half_ - from.x) / (abs(ray.x) < 1e-4 ? 1e-4 : ray.x);
	float upward = ((ray.y > 0.0 ? size.y : 0.0) - from.y) / (abs(ray.y) < 1e-4 ? 1e-4 : ray.y);
	if (across < 0.0) across = 1e4;
	if (upward < 0.0) upward = 1e4;
	float t = min(min(across, upward), 400.0);
	vec3 at = vec3(from, 0.0) + ray * t;
	bool beside = across < upward;
	// Metres that a pixel takes up along the tunnel there.
	float px = (dist + t) * 0.0009 / max(abs(beside ? ray.x : ray.y), 0.02);
	float fine = 1.0 - smoothstep(0.8, 3.0, px);
	float every = passage ? 3.0 : 7.0;
	float off = abs(fract(at.z / every) - 0.5) * every;
	float row = half_ * 0.56;
	float ring = mix(0.62, 0.36 + 0.64 * exp(-off * off / 3.5), fine);
	vec3 day = uFill * 0.7 * exp(-at.z / 4.0) * (1.0 - 0.8 * lampsOn());
	vec3 light = lampColour * ring * mix(0.5, 0.95, lampsOn()) + day;
	vec4 dirt = texture2D(uGrime, (beside ? at.zy : at.zx) / vec2(5.1, 4.3) + size.x * 0.1);
	vec3 colour;
	if (beside) {
		float seam = (1.0 - smoothstep(0.02, 0.05 + px, abs(fract(at.z / 2.4) - 0.5) * 2.4)) * fine;
		colour = mix(vec3(0.3, 0.285, 0.27), vec3(0.42, 0.41, 0.39), step(at.y, size.y * 0.55)) * (0.55 + 0.6 * dirt.r) * (1.0 - 0.5 * seam) * light;
		if (passage) {
			// White tiles, and lit advertisements in a row.
			colour = vec3(0.52, 0.5, 0.47) * (0.8 + 0.3 * dirt.r) * (1.0 - 0.4 * seam) * light;
			float bill = at.z / 3.6;
			vec2 in_ = vec2(abs(fract(bill) - 0.5) * 3.6, at.y - 1.55);
			vec3 tone = 0.52 + 0.14 * cos(vec3(0.0, 2.1, 4.2) + hash(vec3(floor(bill), sign(ray.x), size.x)) * 6.28);
			colour = mix(colour, tone * (0.75 + 0.45 * noise2(at.zy * vec2(2.7, 3.1)) + 0.25 * step(0.5, fract(at.y * 3.3)) * step(at.y, 1.5)), step(in_.x, 1.0) * step(abs(in_.y), 0.75));
		}
		// A line of light to steer by.
		colour = mix(colour, vec3(0.62, 0.74, 0.76) * mix(0.7, 1.2, lampsOn()), (1.0 - smoothstep(0.05, 0.07 + px * 0.05, abs(at.y - size.y * 0.24))) * 0.9);
	} else if (ray.y > 0.0) {
		colour = vec3(0.2, 0.19, 0.185) * (0.6 + 0.5 * dirt.r) * light;
		float tube = (1.0 - smoothstep(0.14, 0.18 + px * 0.05, abs(abs(at.x) - row))) * mix(0.4, 1.0 - smoothstep(1.3, 1.4 + px, off), fine);
		colour = mix(colour, vec3(1.0, 0.86, 0.62) * mix(1.1, 2.4, lampsOn()), tube);
	} else if (passage) {
		vec2 tile = abs(fract(at.zx / 0.6) - 0.5) * 0.6;
		float seam = (1.0 - smoothstep(0.006, 0.02 + px, min(0.3 - tile.x, 0.3 - tile.y))) * fine;
		colour = vec3(0.4, 0.385, 0.36) * (0.8 + 0.3 * dirt.r) * (1.0 - 0.3 * seam) * light;
		colour += lampColour * exp(-pow((abs(at.x) - row) * 0.9, 2.0)) * 0.22;
	} else if (bore == ${Bore.track}) {
		float rail = abs(abs(at.x) - 0.72);
		colour = vec3(0.12, 0.112, 0.11) * (0.6 + 0.6 * dirt.r) * light;
		colour = mix(colour, vec3(0.44, 0.41, 0.36) * light, 1.0 - smoothstep(0.035, 0.05 + dist * 0.0012, rail));
	} else if (bore == ${Bore.canal}) {
		float ripple = noise2(vec2(at.x * 3.1 + uClock * 0.5, at.z * 1.4 - uClock * 0.3)) + noise2(vec2(at.x * 6.7, at.z * 3.3 + uClock * 0.7)) - 1.0;
		float gleam = exp(-pow((abs(at.x + ripple * 0.5) - row) * 1.5, 2.0));
		colour = vec3(0.03, 0.04, 0.045) * light + lampColour * gleam * (0.3 + 0.5 * smoothstep(-0.1, 0.5, ripple)) * mix(0.7, 1.0, lampsOn());
	} else {
		colour = vec3(0.13, 0.125, 0.13) * (0.7 + 0.5 * dirt.r) * light;
		float dashes = min(abs(abs(at.x) - (size.x > 9.0 ? 1.75 : 0.0)), 9.0);
		float paint = (1.0 - smoothstep(0.06, 0.09 + dist * 0.0012, dashes)) * mix(0.5, step(fract(at.z / 9.0), 0.5), fine);
		paint = max(paint, 1.0 - smoothstep(0.06, 0.09 + dist * 0.0012, abs(abs(at.x) - half_ + 0.4)));
		colour = mix(colour, vec3(0.5, 0.48, 0.44) * light, paint * 0.75);
		// Worn smooth by the wheels, it gives the lamps back a little.
		colour += lampColour * exp(-pow((abs(at.x) - row) * 1.1, 2.0)) * 0.16;
	}
	return mix(lampColour * mix(0.2, 0.36, lampsOn()), colour, exp(-at.z / 95.0));
}
`;

/**
 * A hall's glass roof from below: the sky and the towers over it, whose windows are lit by night,
 * between its bars. Snow lies on it.
 */
const glass = /* glsl */ `
vec3 glassRoof(vec3 view, vec4 dirt, vec3 light) {
	float high = max(view.y, 0.02) / max(length(view.xz), 1e-3);
	vec3 seen = skyAt(normalize(vec3(view.x, max(view.y, 0.02), view.z))) + uHaze * 0.3 * uLamps;
	float round_ = atan(view.z, view.x);
	for (int i = 0; i < 2; i++) {
		// The further ones first: narrower, lower and paler.
		float near = float(i);
		float wide = mix(0.075, 0.16, near);
		float id = floor(round_ / wide + near * 0.4);
		float top = (0.35 + 1.1 * hash(vec3(id, near, 5.0))) * mix(0.8, 1.25, near);
		float side = abs(fract(round_ / wide + near * 0.4) - 0.5);
		if (hash(vec3(id, near, 2.0)) < 0.4 || high > top || side > 0.42) continue;
		vec2 cell = vec2(round_ / mix(0.006, 0.011, near), high / mix(0.022, 0.038, near));
		float lit = step(0.68, hash(vec3(floor(cell), id + 40.0 * near))) * step(abs(fract(cell.x) - 0.5), 0.33) * step(abs(fract(cell.y) - 0.5), 0.3);
		seen = uHaze * mix(0.75, 0.5, near) + lit * uLamps * mix(vec3(0.62, 0.45, 0.25), vec3(0.4, 0.5, 0.54), step(0.7, hash(vec3(floor(cell), 9.0))));
	}
	seen = mix(seen, uFill * 0.4 + 0.03, uCover * 0.75);
	// Dust on it, and the lamps below in it.
	seen = seen * (0.62 + 0.3 * dirt.r) + light * 0.035;
	vec2 fw = max(fwidth(vAt.xz), vec2(1e-4));
	vec2 to = vec2(vSize.x * 0.5 - abs(vAt.x), abs(fract(vAt.z / 1.5) - 0.5) * 1.5);
	vec2 bar = 1.0 - smoothstep(vec2(0.035), vec2(0.04) + fw, to);
	return mix(seen, vec3(0.16, 0.15, 0.16) * light, max(bar.x, bar.y));
}
`;

/** Everything built of boxes and cylinders but the boards and the shops. */
export const wallFragment = /* glsl */ `
${streetLight}
${boxVaryings}
${wall}
${tower}
${parapet}
${lane}
${store}
${tunnel}
${glass}
void main() {
	int kind = int(vSize.w + 0.5);
	vec3 n = normalize(vNormal);
	vec3 face = normalize(vFace);
	float seed = floor(vTint.w + 0.5);
	float dist = length(cameraPosition - vWorld);
	float s = vPath.x;
	float u = vPath.y;
	// On the face, in metres: to the right as one looks at it, and up.
	bool along = abs(n.z) > 0.5;
	float across = along ? vAt.x * sign(n.z) : -vAt.z * sign(n.x);
	vec2 size = vec2(along ? vSize.x : vSize.z, vSize.y);
	vec2 m = vec2(across + size.x * 0.5, vAt.y);
	vec2 fw = max(fwidth(m), vec2(1e-4));
	float fine = 1.0 - smoothstep(0.04, 0.22, max(fw.x, fw.y));
	bool flatly = abs(n.y) > 0.5;
	vec4 dirt = texture2D(uGrime, (flatly ? vPath : m) / 3.7 + seed * 0.137);
	vec3 colour = vTint.rgb;
	if (${is("tower")}) {
		float high = clamp(vWorld.y - uFloor, 0.0, 60.0);
		vec3 light = uFill * (0.5 + 0.4 * n.y) * (0.6 + 0.4 * high / 60.0) + uHaze * 0.25 + uSunlight * max(dot(face, uSunDir), 0.0) * 0.35;
		// (By day they stand against the sky, and darker than it.)
		light *= mix(0.72, 1.0, lampsOn());
		colour *= 0.8 + 0.4 * dirt.r;
		gl_FragColor = vec4(hazed(flatly ? colour * light : towerWall(colour, light, m, fw, size, seed), dist), 1.0);
		return;
	}
	float up = vWorld.y - groundAt(s, u);
	indoors = indoorsAt(before(s, face), up);
	vec3 view = (vWorld - cameraPosition) / dist;
	if (${is("tunnel")}) {
		vec3 mouth = tunnelIn(m, size, face, view, dist, int(vBend.y + 0.5));
		gl_FragColor = vec4(hazed(mouth, dist), 1.0);
		return;
	}
	if (${is("glass")}) {
		vec3 pane = glassRoof(view, dirt, lightAt(s, u, up, face));
		gl_FragColor = vec4(hazed(pane, dist * 0.6), 1.0);
		return;
	}
	vec3 light = lightAt(s, u, up, face);
	bool laned = vBend.y > 0.5 && !(${is("parapet")});
	if (laned) light = laneLight(light, s, u, up, vBend.y);
	if (${is("lamp")} && vBend.y < ${(BARE / 2).toFixed(1)}) {
		gl_FragColor = vec4(hazed(storeRoom(m, size, fine, seed), dist), 1.0);
		return;
	}
	if (${is("lamp")}) {
		// A tube in its fitting: a cap at either end, and brightest along its middle.
		bool lengthways = vSize.x > vSize.z;
		float reach = 0.5 * max(vSize.x, vSize.z);
		float end = reach - abs(lengthways ? vAt.x : vAt.z);
		// (Far off a pixel's middle may lie well beside so thin a face.)
		float off = min(2.0 * (flatly ? abs(lengthways ? vAt.z / vSize.z : vAt.x / vSize.x) : abs(m.y / size.y - 0.5)), 1.0);
		colour *= 1.0 + 0.45 * (0.35 - off * off) * fine;
		colour = mix(colour, vec3(0.07), (1.0 - smoothstep(0.03, 0.04 + fwidth(end), end)) * step(0.2, reach));
		gl_FragColor = vec4(hazed(mix(vec3(0.45, 0.44, 0.42) * light, colour * 3.0, lampsOn()), dist * 0.6), 1.0);
		return;
	}
	if (${is("leaf")}) {
		// Leaf upon leaf, a few centimetres each, and a ragged outline all round the clump.
		vec2 q = (flatly ? vAt.xz : vec2(atan(vAt.z, vAt.x) * size.x * 0.5, vAt.y)) + seed;
		float leafy = noise2(q * 24.0) * 0.6 + noise2(q * 51.0 + 7.0) * 0.4;
		float whole = flatly
			? 1.0 - smoothstep(0.5, 1.0, length(vAt.xz) / (size.x * 0.5))
			: min(smoothstep(0.0, 0.55, abs(dot(face, normalize(vWorld - cameraPosition)))), smoothstep(0.0, 0.14, size.y - vAt.y));
		if (leafy < 0.7 - 0.7 * whole) discard;
		float clump = noise2(q * 7.0 + 3.0);
		colour = mix(colour, uEvergreen, 0.5) * mix(0.8, 0.3 + 1.0 * leafy, fine) * (0.65 + 0.6 * clump) * (0.5 + 0.6 * vAt.y / size.y) * light;
		gl_FragColor = vec4(hazed(snowed(colour, light, vec3(0.0, step(0.55, leafy) * 0.75, 0.0), s), dist), 1.0);
		return;
	}
	// Dirt: broad stains, streaks downwards on what stands, grit, scratches; rain darkens it all.
	float worn = 0.8 + 0.42 * dirt.r + (flatly ? 0.0 : 0.2 * (dirt.b - 0.5)) + (0.14 * (dirt.g - 0.5) + 0.3 * (dirt.a - 0.5)) * fine;
	// (Within a hall it is kept clean.)
	worn = mix(worn, 1.0, 0.5 * indoors);
	colour *= worn * (1.0 - 0.14 * uWet * (1.0 - indoors));
	float edge = min(min(m.x, size.x - m.x), min(m.y, size.y - m.y));
	if (${is("wall")} && !flatly) {
		// Among so many boards as a neon street has, its walls stand darker to the eye.
		if (abs(abs(sectionAt(s).w) - 4.0) < 0.5) colour *= mix(1.0, 0.68, lampsOn());
		bool platform = indoors > 0.5 && abs(sectionAt(s).w) > 8.5;
		if (platform && along && size.x > 4.0 && up > 0.0 && up < 3.3) {
			// A station's walls are tiled as high as one reaches.
			vec2 q = m / vec2(0.4, 0.2);
			q.x += 0.5 * mod(floor(q.y), 2.0);
			vec2 to = min(fract(q), 1.0 - fract(q)) * vec2(0.4, 0.2);
			float seam = (1.0 - smoothstep(0.004, 0.008 + fw.x, min(to.x, to.y))) * fine;
			vec3 tile = vec3(0.56, 0.55, 0.52) * (0.9 + 0.14 * mix(0.5, hash(vec3(floor(q), 4.0)), fine)) * (0.78 + 0.3 * dirt.r) * (1.0 - 0.35 * seam);
			tile = mix(tile, vec3(0.16, 0.15, 0.155), step(up, 0.22));
			gl_FragColor = vec4(hazed(tile * light, dist), 1.0);
			return;
		}
		colour = houseWall(colour, light, m, fw, fine, seed, vBend.y < ${(BARE / 2).toFixed(1)});
		if (platform) colour = mix(vec3(dot(colour, vec3(0.3, 0.5, 0.2))) * vec3(1.02, 1.0, 0.98), colour, 0.35);
		gl_FragColor = vec4(hazed(colour, dist), 1.0);
		return;
	}
	if (${is("pod")} && !flatly) {
		gl_FragColor = vec4(hazed(podWall(colour, light, m, fw, size, seed), dist), 1.0);
		return;
	}
	// Paint and rust in the open lose their strength.
	colour = mix(vec3(dot(colour, vec3(0.3, 0.5, 0.2))), colour, 0.74);
	vec3 shine = vec3(0.0);
	if (${is("awning")}) colour = mix(colour, vec3(0.5, 0.48, 0.44) * worn, step(0.5, fract(m.x / 0.7)) * step(abs(n.x), 0.5));
	else if (${is("crate")}) {
		// A box for bottles and greens: slats between posts, a hand's hole at either end, and its load dark inside the rim.
		if (flatly) {
			float rim = min(vSize.x * 0.5 - abs(vAt.x), vSize.z * 0.5 - abs(vAt.z));
			float load = noise2(vPath * 11.0) * 0.5 + noise2(vPath * 23.0) * 0.5;
			vec3 inside = mix(vec3(0.07, 0.065, 0.07), mix(vec3(0.2, 0.25, 0.14), vec3(0.3, 0.2, 0.13), step(0.5, fract(seed * 0.37))), smoothstep(0.42, 0.7, load));
			colour = mix(colour, inside * worn, smoothstep(0.045, 0.055, rim));
		} else {
			float slat = fract(m.y / 0.135);
			float gap = 1.0 - smoothstep(0.1, 0.1 + fw.y / 0.135 + 0.02, slat) * (1.0 - smoothstep(0.96, 1.0, slat));
			float post = 1.0 - smoothstep(0.07, 0.08, min(m.x, size.x - m.x));
			vec2 hole = abs(m - vec2(size.x * 0.5, size.y * 0.68)) - vec2(0.09, 0.02);
			colour *= mix(1.0, mix(1.0 - 0.72 * gap, 1.12, post), fine);
			colour *= 1.0 - 0.75 * step(max(hole.x, hole.y), 0.0) * fine;
			colour *= 0.62 + 0.38 * smoothstep(0.0, 0.3, m.y);
		}
	}
	else if (${is("pipe")}) {
		float ring = step(0.93, fract(max(vAt.y, abs(vAt.x)) / 1.7));
		colour *= 1.0 + 0.5 * ring;
		light *= 0.65 + 0.75 * max(n.y * 0.4 + 0.5 + 0.3 * n.x, 0.0);
	} else if (${is("parapet")}) {
		colour = parapetEdge(colour, m) * worn;
		// A road across the city runs its own way, one along the street with the street.
		float along = vBend.z == 0.0 ? s : vRoad.x + vAt.x;
		if (!flatly) shine = carsOver(along, sign(vBend.y), m, size.y);
	}
	// On a lane's wet ground the lights at its other end are mirrored towards the street.
	if (laned && n.y > 0.5) shine += lampColour * lampsOn() * uWet * 0.45 * exp(-pow((s - vRoad.x) * 1.3, 2.0)) * smoothstep(1.0, 14.0, vSize.z * 0.5 + sign(u) * vAt.z) * (0.4 + dirt.r);
	// A container: its sheets are folded, in a frame.
	if (${is("metal")} && !flatly && min(size.x, size.y) > 1.9 && size.y < 3.0) {
		float fold = smoothstep(0.1, 0.24, abs(fract(m.x / 0.3) - 0.5)) - 0.5;
		float inner = smoothstep(0.1, 0.12, edge);
		colour *= mix(1.25, 1.0 + 0.55 * fold * (1.0 - smoothstep(0.05, 0.16, fw.x)), inner) * mix(1.0, 0.55, smoothstep(0.17, 0.12, edge) * inner);
	}
	// Worn bright along its edges.
	if (${is("metal")} || ${is("crate")}) colour *= 1.0 + 0.35 * (1.0 - smoothstep(0.0, 0.03, edge)) * fine;
	gl_FragColor = vec4(hazed(snowed(colour * light, light, face, s) + shine, dist), 1.0);
}
`;
