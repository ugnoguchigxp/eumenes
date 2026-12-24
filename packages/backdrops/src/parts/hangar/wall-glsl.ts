/** All that is built of boxes and cylinders in the hangar (./kinds.ts, `Kind`). */
import { boxVaryings, boxVertexOf } from "../megacity/box-glsl";
import { streetLight } from "../megacity/light-glsl";
import { BLOCK } from "../megacity/kinds";
import {
	ASIDE,
	BACK,
	BAY,
	BEYOND,
	DEEP,
	GATE,
	Kind,
	LAMPS,
	MARKED,
	Out,
	RAILS,
	SCRAP,
	STOREY,
	Shows,
	Stands,
	WALL,
	type KindName,
} from "./kinds";
import { hangarLit, isAt } from "./light-glsl";
import { DARK } from "./contact";
import { yardRustGlsl } from "./yard-glsl";

const is = (kind: KindName) => `kind == ${Kind[kind]}`;
const f = (n: number) => n.toFixed(3);
/** Metres from a machine's middle to that of either foot, to its side and to its front (scripts/hangar). */
const FOOT = [3.36, 0.36] as const;

export const hangarVertex = boxVertexOf({});

export const hangarFragment = hangarLit(/* glsl */ `
${streetLight}
${boxVaryings}
${yardRustGlsl}
/** How dark the floors of the scrapyard and the halls are beneath what is there (./contact.ts). */
uniform sampler2D uFloorDark;
/** Straight cuts between sheets of a size: 1 on them, less the smaller they are to the eye. */
float seams(vec2 m, vec2 cell, vec2 fw, float wide) {
	vec2 at = fract(m / cell) * cell;
	vec2 to = min(at, cell - at);
	vec2 cut = 1.0 - smoothstep(vec2(wide), vec2(wide * 1.8) + fw, to);
	return max(cut.x, cut.y) * min(1.0, wide * 5.0 / max(max(fw.x, fw.y), 1e-3)) * (1.0 - smoothstep(0.2, 0.7, max(fw.x / cell.x, fw.y / cell.y)));
}
/** Heads of bolts, 'every' metres apart. */
float bolts(vec2 m, vec2 every, float r) {
	vec2 q = (fract(m / every) - 0.5) * every;
	return smoothstep(r, r * 0.7, length(q));
}
/** The dark on the floor below a machine, at 'p' along the way and towards it from the machine's middle: two feet, each longer than wide. */
float shadeOf(vec2 p) {
	vec2 foot = vec2(abs(p.x) - ${f(FOOT[0])}, p.y - ${f(FOOT[1])});
	float dark = 1.0 - smoothstep(0.7, 2.3, length(foot * vec2(1.0, 0.62)));
	return max(dark, 0.55 * (1.0 - smoothstep(2.0, 6.5, length(p))));
}
/** How much of a line 'wide' metres to either side of its middle there is, 'off' metres from it; it goes pale rather than thin. */
float line(float off, float wide, float px) {
	return (1.0 - smoothstep(wide, wide + px, abs(off))) * min(1.0, wide * 2.0 / max(px, 1e-4));
}
/** A pair of rails let into the floor, 'off' metres from the middle between them: the steel, and the groove beside it. */
vec2 railsAt(float off, float px) {
	float to = abs(off) - ${f(RAILS.half)};
	return vec2(line(to, 0.07, px), max(line(to - 0.13, 0.05, px), line(to + 0.13, 0.05, px)));
}
/** What a screen shows at q, each from 0 to 1: how bright, and how far it is amber. None of it can be read. */
vec2 shown(vec2 q, vec2 size, float seed, int which, float px) {
	vec2 m = q * size;
	float soft = max(px, 0.002);
	if (which == ${Shows.keys}) {
		// Rows of keys, a few of them lit.
		vec2 cell = vec2(0.105, 0.1);
		vec2 id = floor(m / cell);
		vec2 to = abs(fract(m / cell) - 0.5) * cell;
		float what = hash(vec3(id, seed));
		float wide = what < 0.4 ? 0.034 : 0.022;
		float key = (1.0 - smoothstep(wide, wide + soft, to.x)) * (1.0 - smoothstep(0.026, 0.026 + soft, to.y)) * step(0.3, hash(vec3(id, seed + 5.0)));
		return vec2(key * (what > 0.84 ? 1.0 : what > 0.7 ? 0.55 : 0.13), step(0.93, what));
	}
	// Three fields side by side, each with rings or with rows of marks.
	float fields = which == ${Shows.wall} ? 1.0 : 3.0;
	float field = floor(q.x * fields);
	vec2 at = (vec2(fract(q.x * fields), q.y) - 0.5) * vec2(size.x / fields, size.y);
	vec2 half_ = vec2(size.x / fields, size.y) * 0.5;
	float inside = step(abs(at.x), half_.x - 0.03) * step(abs(at.y), half_.y - 0.02);
	float kind = hash(vec3(field, seed, 3.0));
	float bright = 0.0;
	if (kind < 0.55) {
		vec2 c = at - vec2(hash(vec3(field, seed, 4.0)) - 0.5, 0.0) * 0.12;
		float r = length(c * vec2(0.86, 1.0));
		float ring = abs(fract(r / 0.062) - 0.5) * 0.062;
		bright = 0.62 * smoothstep(0.031 - 0.0022 - soft, 0.031 - 0.0008, ring) * step(r, 0.36);
		float turn = 6.28 * hash(vec3(field, seed, 6.0));
		vec2 hand = vec2(cos(turn), sin(turn));
		bright = max(bright, 0.8 * (1.0 - smoothstep(0.0016, 0.0016 + soft, abs(dot(c, vec2(-hand.y, hand.x))))) * step(0.0, dot(c, hand)) * step(r, 0.27));
		vec2 id = floor(at / 0.055);
		vec2 dot_ = (fract(at / 0.055) - 0.5) * 0.055;
		bright = max(bright, step(0.9, hash(vec3(id, seed + field))) * (1.0 - smoothstep(0.006, 0.006 + soft, length(dot_))));
	} else {
		vec2 cell = vec2(0.115, 0.04);
		vec2 id = floor(at / cell);
		vec2 in_ = fract(at / cell);
		float long_ = 0.25 + 0.65 * hash(vec3(id, seed + 2.0));
		bright = 0.75 * step(0.32, hash(vec3(id, seed + field))) * step(in_.x, long_) * step(0.08, in_.x) * (1.0 - smoothstep(0.1, 0.1 + soft / cell.y, abs(in_.y - 0.5)));
	}
	return vec2(bright * inside * min(1.0, 0.012 / soft + 0.25), step(0.9, hash(vec3(field, seed, floor(at.y / 0.04)))) * 0.7);
}
void main() {
	indoors = 1.0;
	int kind = int(vSize.w + 0.5);
	vec3 colour = vTint.rgb;
	vec3 n = normalize(vNormal);
	vec3 face = normalize(vFace);
	vec3 view = vWorld - cameraPosition;
	float dist = length(view);
	view /= dist;
	float s = vPath.x;
	float u = vPath.y;
	float h = levelAt(s, u);
	int where = districtAt(s);
	bool lofty = isHall(where);
	bool yard = ${isAt("scrap")};
	vec3 there = vec3(s - 240.0 * floor(s / 240.0), h, u);
	vec3 acrossOwn = dFdx(vec3(s, h, u));
	vec3 downOwn = dFdy(vec3(s, h, u));
	vec3 acrossWorld = dFdx(vWorld);
	vec3 downWorld = dFdy(vWorld);
	int flag = int(vBend.y + 0.5);
	bool beyond = !(${is("slab")}) && (flag / ${BEYOND}) % 2 == 1;
	if (${is("wall")} || ${is("shutter")}) {
		// Seen from out there the ship's halls are not to be seen: only what is behind them.
		int out_ = flag % ${BEYOND};
		if ((out_ == ${Out.side} && n.z * sign(u) > 0.5) || (out_ == ${Out.back} && n.x < -0.5) || (out_ == ${Out.on} && n.x > 0.5) || (out_ == ${Out.up} && n.y > 0.5)) {
			gl_FragColor = vec4(spaceAt(view), 1.0);
			return;
		}
	}
	if (${is("lamp")}) {
		// Each lamp's frame shows close by; those that are out at night are only pale.
		vec2 q = abs(vAt.xz) / vSize.xz;
		float rim = smoothstep(0.5, 0.46, max(q.x, q.y));
		bool high = lofty && h > 10.0 && abs(u) < 10.0;
		float on = high ? burning(floor(s / ${f(LAMPS.every)})) : yard && h > 10.0 ? yardLamp(floor(s / ${f(SCRAP.lamps.every)})) : 1.0;
		vec3 glow = colour * mix(0.35, 1.0, clamp(uRoom.g, 0.0, 1.0)) * (high ? 1.9 : 1.35);
		gl_FragColor = vec4(hazed(mix(vec3(0.16), mix(vec3(0.1), glow, on), abs(n.y) > 0.5 ? rim : 1.0), dist * 0.5), 1.0);
		return;
	}
	bool flatly = abs(n.y) > 0.5;
	bool along = abs(n.z) > 0.5;
	vec2 m = flatly ? vAt.xz + vSize.xz * 0.5 : vec2(along ? vAt.x + vSize.x * 0.5 : vAt.z + vSize.z * 0.5, vAt.y);
	vec2 size = flatly ? vSize.xz : vec2(along ? vSize.x : vSize.z, vSize.y);
	vec2 fw = max(fwidth(m), vec2(1e-4));
	float px = max(fw.x, fw.y);
	float fine = 1.0 - smoothstep(0.012, 0.07, px);
	float seed = floor(vTint.w + 0.5);
	vec2 to = min(m, size - m);
	vec4 dirt = texture2D(uGrime, (flatly ? vPath : m + vec2(s - vAt.x, 0.0)) / 3.1 + seed * 0.137);
	vec4 small = texture2D(uGrime, m / 0.7 + seed * 0.31);
	float rough = 0.42;
	float metal = 0.25;
	float edge = 1.0 - smoothstep(0.0, 0.02 + 0.5 * px, min(to.x, to.y));

	if (${is("tube")}) {
		// Its corners are those of a box: only the way it faces is round.
		bool lengthways = vSize.x >= vSize.z;
		float thick = vSize.y;
		vec2 at = vec2(lengthways ? vAt.z : vAt.x, vAt.y - 0.5 * thick) / thick;
		vec2 r = normalize(at + 1e-4);
		// (The box's own way along and across, turned as its face is.)
		vec2 flat_ = along || !flatly ? normalize(vFace.xz * (lengthways == along ? sign(lengthways ? n.z : n.x) : 1.0) + 1e-5) : vec2(0.0);
		if (flatly) {
			vec2 way = wayAt(s);
			flat_ = lengthways ? vec2(-way.y, way.x) : way;
		}
		if (lengthways == along || flatly) face = normalize(vec3(flat_.x * r.x, r.y, flat_.y * r.x));
		float run = lengthways ? vAt.x : vAt.z;
		if (thick > 0.12) {
			float joint = abs(abs(fract(run / 2.6 + 0.5) - 0.5) * 2.6);
			colour *= 1.0 + 0.2 * smoothstep(0.09, 0.07, joint) * fine - 0.35 * smoothstep(0.02, 0.0, abs(joint - 0.1)) * fine;
		}
		edge = 0.0;
		metal = 0.6;
		rough = 0.3 + 0.3 * dirt.r;
	} else if (${is("pipe")}) {
		float joint = abs(fract(vAt.y / 3.1) - 0.5) * 3.1;
		if (vSize.x > 0.14) colour *= 1.0 + 0.2 * smoothstep(0.09, 0.07, joint) * fine;
		edge = 0.0;
		metal = 0.6;
		rough = 0.3 + 0.3 * dirt.r;
	} else if (${is("wall")} || ${is("shutter")}) {
		if (${is("shutter")}) {
			// Slats that slide one behind the other, and a band across with marks that say nothing.
			float slat = fract((h + ${f(DEEP)}) / 1.55);
			colour *= 1.0 - 0.5 * smoothstep(0.05, 0.0, slat - fw.y) + 0.14 * smoothstep(0.9, 1.0, slat);
			colour *= 0.9 + 0.2 * hash(vec3(floor((h + ${f(DEEP)}) / 1.55), floor(u / 5.6 + 0.5), 3.0));
		} else colour *= 1.0 - 0.42 * seams(m, vec2(2.4, 1.5), fw, 0.008);
		colour *= 0.92 + 0.16 * hash(vec3(floor(m / vec2(2.4, 1.5)), seed)) * (1.0 - smoothstep(0.3, 1.2, px));
		colour *= 1.0 - 0.3 * bolts(m, vec2(0.6, 1.5), 0.02) * fine;
		rough = 0.5;
	} else if (${is("slab")}) {
		// Large plates of the hall's floor; the bay's edge in yellow, a drain along each side, the dark at the machines' feet.
		vec2 p = vec2(vAt.x, vAt.z);
		colour *= 1.0 - 0.45 * seams(p + vec2(${f(BAY / 2)}, 200.0), vec2(4.0, 3.2), fw, 0.012);
		colour *= 0.9 + 0.2 * hash(vec3(floor((p + 200.0) / vec2(4.0, 3.2)), seed));
		float off = abs(p.y);
		int stands = int(vBend.y + 0.5);
		bool gate = (stands / (p.y < 0.0 ? ${Stands.gateLeft} : ${Stands.gateRight})) % 2 == 1;
		// From the middle of the block, where a gate is.
		float on = s - ${BLOCK}.0 * floor(s / ${BLOCK}.0) - ${BLOCK / 2}.0;
		float yellow = 1.0 - smoothstep(0.07, 0.09 + px, abs(off - 3.6));
		if (!gate) yellow = max(yellow, step(3.6, off) * step(off, 12.6) * (1.0 - smoothstep(0.07, 0.09 + px, ${f(BAY / 2)} - abs(p.x))));
		// The rails under the machines, along the row; before a gate they lie on a plate that turns, and go on out through it.
		vec2 rail = railsAt(off - ${f(ASIDE)}, px);
		float turning = length(vec2(on, off - ${f(ASIDE)}));
		if (gate) {
			vec2 across_ = railsAt(on, px) * step(${f(ASIDE)}, off);
			rail = turning < ${f(RAILS.turn)} ? railsAt(on, px) : max(rail * step(0.0, abs(on) - ${f(RAILS.turn)}), across_);
			float ring = turning - ${f(RAILS.turn)};
			rail.y = max(rail.y, line(ring, 0.06, px));
			float dash = step(0.5, fract(atan(off - ${f(ASIDE)}, on) * 6.366));
			yellow = max(yellow, line(ring + 0.42, 0.16, px) * dash);
			colour *= 1.0 - 0.14 * step(ring, 0.0);
			// Nobody stands where the machines go.
			yellow = max(yellow, (line(abs(on) - ${f(GATE.half - 0.4)}, 0.1, px)) * step(${f(ASIDE + RAILS.turn)}, off));
		}
		colour = mix(colour, vec3(0.46, 0.38, 0.19), yellow * 0.6 * smoothstep(0.25, 0.5, dirt.a + 0.2));
		colour = mix(colour * (1.0 - 0.72 * rail.y), vec3(0.43, 0.42, 0.4), rail.x * 0.85);
		metal = mix(metal, 0.8, rail.x);
		float drain = step(abs(off - 2.9), 0.3);
		colour *= 1.0 - drain * mix(0.45, 0.75 * step(0.5, fract(p.x / 0.12)), 1.0 - smoothstep(0.03, 0.08, px));
		if (stands % 2 == ${Stands.left}) colour *= 1.0 - 0.82 * shadeOf(vec2(p.x, p.y + ${f(ASIDE)}));
		if ((stands / ${Stands.right}) % 2 == 1) colour *= 1.0 - 0.82 * shadeOf(vec2(p.x, -p.y + ${f(ASIDE)}));
		// Oil that has been trodden about.
		colour *= 1.0 - 0.35 * smoothstep(0.52, 0.72, texture2D(uGrime, vPath / 9.0).r);
		rough = 0.17 + 0.2 * dirt.r;
	} else if (${is("yard")}) {
		// Sheets of steel laid on the deck; rust in drifts, less where one walks; water that dripped, and bright scratches.
		vec2 cell = vec2(3.0, 2.0);
		vec2 q = vPath + vec2(0.0, 1.0);
		colour *= 0.78 + 0.3 * hash(vec3(floor(q / cell), 11.0)) * (1.0 - smoothstep(0.4, 2.0, px));
		vec4 broad = texture2D(uGrime, vPath / 14.0 + 0.17);
		float walked = smoothstep(2.8, 0.7, abs(u) + 1.6 * (broad.g - 0.5));
		Corroded with = rusted(there, n, h, 0.0, mix(0.42 + 0.34 * smoothstep(0.35, 0.65, broad.r) + 0.14 * smoothstep(3.0, 8.0, abs(u)), 0.3, walked), acrossOwn, downOwn, colour, 0.0, 0.42);
		// (Trodden to dust it is paler than on the walls.)
		colour = mix(with.colour, vec3(dot(with.colour, vec3(0.3, 0.59, 0.11))), 0.28) * with.open;
		rough = with.rough;
		face = risen(face, with.slope, acrossOwn, downOwn, acrossWorld, downWorld);
		float scratch = smoothstep(0.66, 0.84, texture2D(uGrime, vec2(vPath.x / 6.0 + vPath.y * 0.04, vPath.y / 0.35)).b) * smoothstep(0.5, 0.7, broad.b);
		colour = mix(colour, vec3(0.3, 0.28, 0.255), 0.35 * scratch * fine);
		float pool = smoothstep(0.6, 0.66, texture2D(uGrime, vPath / 8.3 + 0.43).r + 0.05 * (dirt.g - 0.5)) * (1.0 - 0.7 * walked);
		// (Oil that has long soaked in. Any darker it would look like the shadow of something that hangs in the air.)
		colour *= (1.0 - 0.3 * pool) * (1.0 - 0.55 * seams(q, cell, fw, 0.012));
		rough = mix(rough, 0.12, pool);
		face = normalize(mix(face, vec3(0.0, 1.0, 0.0), pool));
		metal = 0.35 * pool;
		// Little light gets down between what is piled up to either side.
		colour *= 1.0 - 0.5 * smoothstep(5.0, 9.5, abs(u) + 1.5 * (broad.g - 0.5));
	} else if (${is("track")}) {
		// Beyond a gate: plates, the rails out to where the machines leave, chevrons between them.
		float in_ = abs(u) - ${f(WALL)};
		colour *= 1.0 - 0.45 * seams(vec2(vAt.x + 200.0, in_), vec2(3.2, 4.0), fw, 0.012);
		vec2 rail = railsAt(vAt.x, px);
		float chevron = step(0.5, fract((in_ - abs(vAt.x) * 0.9) / 4.0 - 0.1)) * step(0.35, fract((in_ - abs(vAt.x) * 0.9) / 4.0 + 0.25)) * step(abs(vAt.x), 0.9);
		colour = mix(colour, vec3(0.46, 0.38, 0.19), max(0.7 * chevron, line(abs(vAt.x) - 5.0, 0.12, px)) * 0.6);
		colour = mix(colour * (1.0 - 0.72 * rail.y), vec3(0.43, 0.42, 0.4), rail.x * 0.85);
		rough = 0.22 + 0.3 * dirt.r;
	} else if (${is("hull")}) {
		// Plates of several sizes, set edge to edge, some of them darker; scorched and worn.
		vec2 q = flatly ? vPath : m + vec2(s - vAt.x, 0.0);
		float large = seams(q, vec2(4.0, 3.4), fw, 0.02);
		vec2 id = floor(q / vec2(4.0, 3.4));
		float cut = hash(vec3(id, 21.0));
		vec2 part = cut < 0.35 ? vec2(2.0, 3.4) : cut < 0.6 ? vec2(4.0, 1.7) : vec2(4.0, 3.4);
		colour *= 1.0 - 0.6 * max(large, seams(q, part, fw, 0.014));
		colour *= 0.86 + 0.22 * hash(vec3(floor(q / part), 5.0)) * (1.0 - smoothstep(0.4, 2.0, px));
		colour *= 1.0 - 0.35 * bolts(q + 0.12, vec2(0.5, 1.7), 0.025) * fine;
		colour *= 1.0 - 0.45 * smoothstep(0.55, 0.8, texture2D(uGrime, q / 13.0).r) * (0.5 + dirt.r);
		rough = 0.55;
		metal = 0.0;
	} else if (${is("screen")}) {
		// (Nothing here may be thrown away with "discard": what is hidden behind would then be worked out as well.)
		if (n.y < 0.5 && flag != ${Shows.wall}) {
			gl_FragColor = vec4(vec3(0.02), 1.0);
			return;
		}
		// (A desk's screens lie across the way, and rise with it.)
		vec2 q = flag == ${Shows.wall} ? m / size : m.yx / size.yx;
		vec2 wide = flag == ${Shows.wall} ? size : size.yx;
		vec2 sees = shown(q, wide, seed, flag, px);
		vec3 glass = flag == ${Shows.keys} ? vec3(0.045) : vec3(0.012, 0.03, 0.029);
		vec3 mark = mix(vec3(0.5, 0.74, 0.64), vec3(0.86, 0.5, 0.17), sees.y);
		vec3 up_ = lightAt(s, u, h, face);
		vec3 seen = glass * (0.6 + up_) + mark * sees.x * 0.85;
		seen += hallIn(reflect(view, face), wayAt(s), s, u, h, 0.24) * (0.025 + 0.35 * pow(1.0 - max(-dot(view, face), 0.0), 5.0));
		gl_FragColor = vec4(hazed(seen, dist), 1.0);
		return;
	} else if (${is("hot")}) {
		// A skin of dross on what is molten drifts and tears; what sets goes dark from its edges, and at last is only steel.
		float heat = vBend.y * 0.1;
		float runs = smoothstep(0.75, 0.95, heat);
		vec2 q = flatly ? vAt.xz + uClock * runs * vec2(0.021, 0.013) : vec2(vAt.x + vAt.z, vAt.y * 0.35 + uClock * runs * 0.5);
		float skin = 0.6 * texture2D(uGrime, q / 1.9 + seed * 0.137).r + 0.4 * texture2D(uGrime, q / 0.62 - uClock * runs * 0.017 + 0.3).g;
		float rim = 1.0 - smoothstep(0.0, 0.16, min(to.x, to.y));
		// (What one sees in a door is the bright bath low down, and the dimmer brick above it.)
		float above = !flatly && size.y > 1.0 ? 0.3 * smoothstep(0.05, 0.85, vAt.y / size.y + 0.4 * (skin - 0.5)) : 0.0;
		// (What falls has no time to grow one.)
		float warm_ = heat * (1.0 - (flatly ? 0.45 : 0.14) * smoothstep(0.44, 0.62, skin) - 0.16 * rim * (1.0 - runs) - above);
		vec3 glow = mix(vec3(0.34, 0.125, 0.09), vec3(0.8, 0.38, 0.2), smoothstep(0.2, 0.62, warm_));
		glow = mix(glow, vec3(1.0, 0.78, 0.5), smoothstep(0.6, 0.95, warm_));
		float share_ = smoothstep(0.06, 0.4, warm_);
		vec3 cold = vec3(0.2, 0.19, 0.185) * (0.6 + 0.8 * skin) * lightAt(s, u, h, face);
		gl_FragColor = vec4(hazed(cold * (1.0 - 0.8 * share_) + glow * share_ * (1.0 + 0.35 * runs), dist * 0.8), 1.0);
		return;
	} else if (${is("plate")}) {
		colour *= 1.0 - 0.45 * seams(m, vec2(2.0, 1.3), fw, 0.006);
		rough = 0.3 + 0.2 * dirt.r;
	} else if (${is("grating")}) {
		// Bars across and thinner ones along; each edge as soft as what one element of the picture takes in.
		vec2 cell = vAt.xz / vec2(0.055, 0.11);
		vec2 soft = clamp(fwidth(cell) * 1.4, vec2(1e-4), vec2(0.5));
		vec2 to_ = abs(fract(cell) - 0.5) * 2.0;
		vec2 gap = 1.0 - smoothstep(vec2(0.56, 0.86) - soft, vec2(0.56, 0.86) + soft, to_);
		colour *= mix(0.62, mix(1.45, 0.16, gap.x * gap.y), 1.0 - smoothstep(0.008, 0.028, px));
		metal = 0.5;
	} else if (${is("stripe")}) {
		// The broader the band, the broader its stripes.
		float every = clamp(1.4 * min(size.x, size.y), 0.36, 1.4);
		float way_ = abs(fract((m.x + m.y * 0.9 + (flatly ? 0.0 : s)) / every) - 0.5) * every;
		vec3 black = vec3(0.09);
		float soft = max(px, 0.004);
		colour = mix(mix(colour, black, 0.5), mix(colour, black, smoothstep(-soft, soft, way_ - 0.25 * every)), 1.0 - smoothstep(0.15, 0.6, px / every));
		colour = mix(colour, vec3(0.2, 0.17, 0.14), smoothstep(0.55, 0.65, small.r) * 0.8 * fine);
	} else if (${is("crate")}) {
		if (!flatly) {
			float make = hash(vec3(seed, 2.0, 7.0));
			float px2 = 1.0 - smoothstep(0.02, 0.09, px);
			vec2 q = m / size;
			if (make < 0.36) {
				// A cabinet: two doors, slots, a handle to each.
				colour *= 1.0 - 0.5 * (1.0 - smoothstep(0.005, 0.009 + px, abs(q.x - 0.5) * size.x)) * px2;
				colour *= 1.0 - 0.4 * step(0.72, q.y) * step(q.y, 0.9) * step(0.5, fract(m.y / 0.05)) * step(abs(fract(q.x * 2.0) - 0.5), 0.36) * px2;
				colour *= 1.0 - 0.6 * step(abs(abs(q.x - 0.5) * size.x - 0.09), 0.015) * step(abs(q.y - 0.5), 0.08) * px2;
			} else if (make < 0.7) {
				// A case for goods: a deep rim, ribs, a pale label.
				float rim = 1.0 - smoothstep(0.05, 0.06 + px, min(to.x, to.y));
				colour *= mix(0.72 + 0.12 * step(0.5, fract(m.x / 0.3)), 1.12, rim);
				colour = mix(colour, vec3(0.5, 0.5, 0.48), step(abs(q.x - 0.3), 0.12) * step(abs(q.y - 0.62), 0.09) * 0.8 * px2);
			} else {
				// Machinery with lamps and dials on it.
				vec2 cell = vec2(0.26, 0.2);
				vec2 id = floor(m / cell);
				vec2 at = fract(m / cell) - 0.5;
				float what = hash(vec3(id, seed));
				colour *= 0.86 + 0.3 * what * px2;
				float dot_ = smoothstep(0.3, 0.24, length(at * vec2(1.3, 1.0)));
				colour = mix(colour, vec3(0.07), dot_ * step(0.7, what) * px2);
				colour = mix(colour, mix(vec3(0.75, 0.6, 0.35), vec3(0.4, 0.75, 0.62), step(0.95, what)) * 1.2, smoothstep(0.14, 0.09, length(at)) * step(0.86, what) * px2);
			}
		}
	} else if (${is("pane")}) {
		vec2 q = m / size;
		float bar = max(step(0.47, abs(fract(q.x * 3.0) - 0.5)), step(0.46, abs(q.y - 0.5)));
		float inside = 0.35 + 0.5 * q.y + 0.25 * hash(vec3(floor(q.x * 9.0), seed, 1.0)) * step(q.y, 0.45);
		vec3 room = colour * inside * (0.75 + 0.25 * clamp(uRoom.g, 0.0, 1.0));
		gl_FragColor = vec4(hazed(mix(room, vec3(0.08), bar), dist * 0.8), 1.0);
		return;
	} else {
		// Girders: rivets along their edges, their paint gone brown in runs.
		colour *= 1.0 - 0.3 * bolts(vec2(to.x < to.y ? to.x - 0.07 : m.x, to.x < to.y ? m.y : to.y - 0.07), vec2(0.24, 0.24), 0.018) * fine;
		if ((flag / ${MARKED}) % 2 == 1 && !flatly) {
			// The great marks on a crane's girder: shapes in a row, none of them a letter.
			vec2 q = vec2(m.x - size.x * 0.5, m.y - size.y * 0.5);
			float place = floor(q.x / 0.95);
			float there = step(1.0, size.y) * step(abs(place + 0.5), min(3.0, size.x * 0.5 - 0.6)) * step(0.18, hash(vec3(place, seed, 9.0)));
			float stroke = markOf(vec2(fract(q.x / 0.95) - 0.5, q.y / 0.95), hash(vec3(place, 1.0, seed)), px);
			colour = mix(colour, vec3(0.1), there * stroke * 0.8 * smoothstep(0.75, 0.6, dirt.a));
		}
	}
	// What is old: rust in runs from above, dust on what faces up, paint gone from the edges.
	float old = smoothstep(0.5, 0.75, texture2D(uGrime, (flatly ? vPath : vec2(m.x + s - vAt.x, h)) / 7.3 + seed * 0.05).r);
	float run = smoothstep(0.58, 0.86, dirt.b) * (flatly ? 0.4 : 1.0) * old;
	if (!(${is("slab")}) && !(${is("plate")}) && !(${is("track")})) colour = mix(colour, vec3(0.27, 0.185, 0.13) * (0.7 + 0.6 * small.r), run * 0.55);
	float openly = 1.0;
	// What lies there takes the light from the floor below it, and what the floor would mirror.
	float below = 0.0;
	if (${is("yard")} || ${is("slab")}) below = texture2D(uFloorDark, vec2(s / ${f(DARK.every)}, u / ${f(DARK.across)} + 0.5)).r;
	if (${is("slab")}) below *= 1.0 - smoothstep(${f(DARK.across / 2 - 1.5)}, ${f(DARK.across / 2 - 0.5)}, abs(u));
	if (yard && h - vAt.y > ${f(SCRAP.lamps.high - 0.1)}) {
		// Up at the ceiling, where it is dark and nobody comes near, a stain does for rust.
		Corroded with = stained(there, n.y, 0.0, 0.59, corrosionPixel(acrossOwn, downOwn), colour);
		colour = with.colour;
		metal = with.metal;
		rough = with.rough;
	} else if (yard && !(${is("yard")})) {
		// (The walls most of all low down, where it is damp.)
		float gone = 0.42 + 0.4 * hash(vec3(seed, floor(vRoad.x + 0.5), 85.0));
		Corroded with = rusted(there, n, h, 0.5 * edge, ${is("wall")} ? mix(0.62, 0.4, smoothstep(0.5, 8.0, h)) : gone, acrossOwn, downOwn, colour, metal, rough);
		colour = with.colour;
		metal = with.metal;
		rough = with.rough;
		openly = with.open;
		face = risen(face, with.slope, acrossOwn, downOwn, acrossWorld, downWorld);
	}
	colour *= 1.0 + 0.4 * edge * fine;
	colour *= 0.82 + 0.3 * dirt.r + 0.12 * (small.g - 0.5) * fine;
	vec3 light = lightAt(s, u, h, face);
	if (beyond) {
		vec2 way = wayAt(s);
		light = beyondLight(abs(u) - ${f(WALL)}, h, vec3(dot(face.xz, way), dot(face.xz, vec2(-way.y, way.x)), face.y));
	}
	// Behind the columns, storey upon storey, it is dark but for the lamps there.
	else if (lofty && abs(u) > ${f(WALL + 0.6)} && !(${is("slab")}) && !(${is("shutter")})) {
		float under = fract((h + ${f(DEEP)}) / ${f(STOREY)});
		light *= mix(0.55, 0.9, smoothstep(0.2, 0.95, under)) * mix(1.0, 0.75, smoothstep(${f(WALL + 0.6)}, ${f(WALL + BACK)}, abs(u)));
		light += mix(uRoom, uLow, 0.4) * 0.16 * smoothstep(0.0, 0.8, under) * (1.0 - 0.3 * uFew);
		light += mix(uRoom, uLow, 0.45) * 0.75 * smoothstep(0.35, 0.62, noise2(vec2(s * 0.19, floor((h + ${f(DEEP)}) / ${f(STOREY)}) * 7.0 + sign(u)))) * smoothstep(0.1, 0.9, under) * (1.0 - 0.3 * uFew);
	}
	light *= openly * (1.0 - below);
	vec3 lit = colour * light * (1.0 - 0.5 * metal);
	// A share of the lamps lies in what is smooth.
	float facing = max(-dot(view, face), 0.0);
	float share = mix(0.035, 0.16, metal) + 0.5 * pow(1.0 - facing, 5.0) * (1.0 - rough);
	if (${is("yard")}) share = mix(0.05, 0.12 + 0.75 * pow(1.0 - facing, 4.0), metal);
	if (${is("slab")}) share = (0.11 + 0.6 * pow(1.0 - facing, 4.0)) * (1.0 - 0.6 * dirt.r);
	if (!lofty || abs(u) < ${f(WALL + 0.6)}) lit += hallIn(reflect(view, face), wayAt(s), s, u, h, rough) * mix(vec3(1.0), colour * 2.2, ${is("yard")} ? 0.0 : metal) * share * (1.0 - below);
	gl_FragColor = vec4(hazed(lit, dist), 1.0);
}
`);
