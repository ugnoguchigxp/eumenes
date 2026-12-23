import { boxVaryings, boxVertexOf } from "../megacity/box-glsl";
import { LAP } from "../megacity/kinds";
import { streetLight } from "../megacity/light-glsl";
import { algaeGlsl } from "./algae-glsl";
import { bendGlsl, bentVertex, roomLit } from "./bend";
import { aquaGlsl, netGlsl, tankGlsl } from "./aqua-glsl";
import {
	ASPECT,
	CLAD,
	FALL,
	HOUSE,
	Kind,
	SHAFT,
	SHEER,
	SPRAY,
	Shows,
	Plant,
	TANK,
	Tube,
	accents,
	districts,
	type District,
} from "./kinds";
import { liftGlsl, rideGlsl } from "./lifts";
import { leavesGlsl } from "./leaves-glsl";
import { plantsGlsl } from "./plants-glsl";
import { CLUMP, GROWN, MODELLED } from "./props";
import { shaftGlsl } from "./shaft-glsl";
import { skyGlsl } from "./space-glsl";
import { surfacesGlsl } from "./surfaces-glsl";
import { watersGlsl } from "./waters-glsl";

const is = (kind: keyof typeof Kind) => `kind == ${Kind[kind]}`;

const isDistrict = (district: District) =>
	`k == ${districts.indexOf(district)}`;

/** The city's box and cylinder. Washing on its line hangs in the draught that goes through every street of the ring. */
export const ringVertex = bentVertex(
	boxVertexOf({
		declares: liftGlsl,
		moves: /* glsl */ `${rideGlsl}
	// (The leaves at a heap's sides stand up over its top.)
	if (abs(aSize.w - ${Kind.crop}.0) < 0.5 && normal.y > 0.5) p.y -= min(0.3 * aSize.y, 0.13);
	// (Each corner of a fall's sheets lies where the water is by then: ./falling.ts, as a series.)
	if (abs(aSize.w - ${Kind.fall}.0) < 0.5 && abs(aBend.y - ${SHEER}.0) < 0.5) {
		float down = ${FALL.top.toFixed(1)} - (aPlace.y + p.y - uRing.y);
		float gone = sqrt(max(down * (2.0 * uRing.z - ${(FALL.top * 2).toFixed(1)} + down), 0.0)) / (uRing.z - ${FALL.top.toFixed(1)});
		p.x -= uRing.z * gone * gone * gone * (0.33333 - 0.2 * gone * gone);
	}
	if (abs(aSize.w - ${Kind.cloth}.0) < 0.5)
		p.z += (1.0 - position.y) * aSize.y * (0.05 + 0.05 * sin(uClock * 1.1 + aTint.w) + 0.02 * sin(uClock * 2.9 + aTint.w * 1.7 + p.x * 4.0));
`,
	}),
);

const inDistrict = (...of: District[]) => of.map(isDistrict).join(" || ");
const flagged = (flag: number) => `abs(vBend.y - ${flag}.0) < 0.5`;

/** What the fragment is of: all that the kinds below are drawn from. */
const spot = /* glsl */ `
struct Spot {
	/** The way one looks, the way its face looks, and that before the ring bends it. */
	vec3 view, face, n;
	/** Metres along and up its face, how large that is, what a picture element is of it, and metres to its edges. */
	vec2 m, size, fw, to;
	/** Metres along its face from its middle; along the way, across it, over the floor, and from the eye. */
	float across, s, u, up, dist;
	/** How far small things still show; its number. */
	float fine, seed;
	/** It looks up or down; it runs along the way. */
	bool flatly, along;
	/** Which of the ring's districts it is in. */
	int k;
};
Spot spotHere() {
	Spot p;
	p.n = normalize(vNormal);
	p.face = normalize(vFace);
	p.seed = floor(vTint.w + 0.5);
	p.dist = length(cameraPosition - vWorld);
	p.view = (vWorld - cameraPosition) / p.dist;
	p.s = vPath.x;
	p.u = vPath.y;
	p.up = vWorld.y - uFloor;
	p.along = abs(p.n.z) > 0.5;
	p.flatly = abs(p.n.y) > 0.5;
	p.across = p.along ? vAt.x * sign(p.n.z) : -vAt.z * sign(p.n.x);
	p.size = vec2(p.along ? vSize.x : vSize.z, vSize.y);
#ifdef ROUND
	// (Round a pipe one counts along its skin.)
	if (!p.flatly) {
		p.across = atan(vAt.z, vAt.x) * 0.5 * vSize.x;
		p.size.x = 3.14159 * vSize.x;
	}
#endif
	p.m = p.flatly ? vAt.xz + vSize.xz * 0.5 : vec2(p.across + p.size.x * 0.5, vAt.y);
	if (p.flatly) p.size = vSize.xz;
	p.fw = max(fwidth(p.m), vec2(1e-4));
	p.fine = 1.0 - smoothstep(0.03, 0.16, max(p.fw.x, p.fw.y));
	p.to = min(p.m, p.size - p.m);
	p.k = districtOf(sectionAt(p.s).w);
	return p;
}
float grazing(Spot p) {
	return pow(max(1.0 - abs(dot(p.view, p.face)), 0.0), 4.0);
}
/** The same as it looks from where one is; share of the air between counts. */
vec4 seen(vec3 colour, Spot p, float share) {
	return vec4(hazed(colour, p.dist * share), 1.0);
}
`;

/** What shines, or is seen through: no lamp falls on it. */
const shining = /* glsl */ `
vec3 screenFace(Spot p) {
	// (Of the picture's width a narrower screen shows the middle.)
	vec2 q = (p.m - p.size * 0.5) / p.size.y;
	vec3 shown = ${flagged(Shows.shaft)}
		// Straight up the lifts' shaft from the middle of the hall.
		? shaftUp(vec2(0.0), normalize(vec3(q.x, 1.35, q.y))) * 0.8
		: texture2D(uBuoy, vec2(q.x / ${ASPECT.toFixed(3)}, q.y) + 0.5).rgb;
	// Its elements show close by; its frame is dark, and shines a little.
	vec2 cell = abs(fract(p.m * 40.0) - 0.5);
	shown = shown * 1.35 * (1.0 - 0.25 * smoothstep(0.36, 0.48, max(cell.x, cell.y)) * p.fine) + vec3(0.012, 0.02, 0.026);
	float rim = min(p.to.x, p.to.y);
	shown = mix(vec3(0.05, 0.055, 0.06), shown, smoothstep(0.09, 0.09 + p.fw.x, rim));
	return shown + vec3(0.3, 0.6, 0.65) * (1.0 - smoothstep(0.012, 0.02 + p.fw.x, abs(rim - 0.13))) * 0.5;
}
/** The shaft's mouth in the ceiling; round it that goes on, and says so by a negative red. */
vec3 shaftMouth() {
	float r = length(vAt.xz);
	if (r >= ${SHAFT.toFixed(1)}) return vec3(-1.0);
	vec3 ray = normalize(ringBent(vWorld) - cameraPosition);
	ray.y = max(ray.y, 0.02);
	return mix(shaftUp(vAt.xz, ray), vec3(1.15, 1.0, 0.78), smoothstep(${(SHAFT - 0.34).toFixed(2)}, ${(SHAFT - 0.28).toFixed(2)}, r));
}
/** Whether it stands in a tank of fish, seen through the water: and what it looks like then. */
vec3 submerged(vec3 colour, Spot p) {
	if (!(p.${isDistrict("aquaria")}) || abs(p.u) < ${(TANK.glass + 0.06).toFixed(2)} || p.up > ${TANK.high.toFixed(1)}) return colour;
	return through(colour, p.view, abs(p.u) - ${TANK.glass.toFixed(1)}, p.up);
}
vec3 waterWall(Spot p) {
	vec3 colour = p.along ? waterCell(p.m, p.size, vec2(p.view.x * sign(p.n.z), p.view.y), p.seed, 1.0 - smoothstep(0.02, 0.08, max(p.fw.x, p.fw.y))) : vec3(0.03, 0.09, 0.1);
	return colour + uRoom * 0.16 * grazing(p);
}
vec3 lampFace(vec3 colour, Spot p) {
	bool house = vBend.y > ${(HOUSE - 0.5).toFixed(1)};
	bool lengthways = vSize.x > vSize.z;
	float off = min(2.0 * (p.flatly ? abs(lengthways ? vAt.z / vSize.z : vAt.x / vSize.x) : abs(p.m.y / p.size.y - 0.5)), 1.0);
	return colour * (1.0 + 0.3 * (0.35 - off * off) * p.fine) * (house ? uHouse : vec3(1.7));
}
/** A lit room behind a blind or a curtain. */
vec3 paneFace(vec3 colour, vec3 light, Spot p) {
	vec2 at = p.m / p.size;
	float on = step(0.3, hash(vec3(p.seed, 3.0, 1.0)));
	float drawn = step(1.0 - 0.75 * hash(vec3(p.seed, 5.0, 2.0)), at.y);
	float slat = step(0.5, fract(at.y * 16.0)) * p.fine;
	// (Unlit, a pale blind is drawn.)
	vec3 room = mix(vec3(0.27, 0.29, 0.31) * (0.12 + 0.75 * uRoom) * (0.92 + 0.08 * slat), colour * (0.75 + 0.6 * at.y) * mix(1.0, 0.7 + 0.15 * slat, drawn), on);
	float bar = max(step(abs(at.x - 0.5) * p.size.x, 0.03), 1.0 - smoothstep(0.05, 0.06 + p.fw.x, min(p.to.x, p.to.y)));
	return mix(room, vec3(0.3) * light, bar) + uRoom * 0.25 * grazing(p);
}
`;

/** What the lamps fall on. */
const solid = /* glsl */ `
/** It falls in folds from the pegs that hold it, with a hem. */
vec3 clothFace(vec3 colour, Spot p) {
	float fold = noise2(vec2(p.m.x * 9.0 + p.seed, 0.6 * p.m.y)) * 0.6 + noise2(vec2(p.m.x * 21.0, p.seed)) * 0.4;
	float stripe = hash(vec3(p.seed, 4.0, 4.0)) > 0.65 ? step(0.5, fract(p.m.y / 0.16)) : 0.0;
	return colour * (0.72 + 0.5 * fold) * (1.0 - 0.22 * stripe) * (1.0 - 0.14 * step(p.to.y, 0.025) * p.fine);
}
/**
 * What lies round in a box: its two like sides are a circle's, the third its length. Moves the spot
 * from the box's face to the round's, or says that one looks past it. r: how far out on its end, in radii.
 */
bool rounded(inout Spot p, out float r, out float angle, out float run) {
	vec3 b = vSize.xyz;
	vec3 at = vec3(vAt.x, vAt.y - 0.5 * b.y, vAt.z);
	// (x: along its axis; yz: across it.)
	bool lengthways = abs(b.y - b.z) < 0.01;
	if (!lengthways) {
		at = at.zyx;
		b = b.zyx;
	}
	vec3 way = lengthways ? p.view : p.view.zyx;
	vec3 n = lengthways ? p.n : p.n.zyx;
	float wide = 0.5 * b.y;
	r = 0.0;
	if (abs(n.x) < 0.5) {
		float a = max(dot(way.yz, way.yz), 1e-6);
		float h = dot(at.yz, way.yz);
		float under = h * h - a * (dot(at.yz, at.yz) - wide * wide);
		if (under < 0.0) return false;
		at += way * (-h - sqrt(under)) / a;
		if (abs(at.x) > 0.5 * b.x) return false;
		n = vec3(0.0, at.yz / wide);
	} else r = length(at.yz) / wide;
	angle = atan(at.y, at.z);
	run = at.x;
	p.face = normalize(lengthways ? n : n.zyx);
	return r <= 1.0;
}
/** Its end: a plain lid, a valve's wheel, or a dial. No colour at all is a gap. */
vec4 lidOf(vec3 colour, float r, float angle, float wide, float px, float seed) {
	if (${flagged(Tube.wheel)}) {
		float spoke = abs(sin(angle * 2.0)) * r * wide;
		bool there = r > 0.8 || r < 0.2 || spoke < 0.055 * wide + 0.01;
		return vec4(colour * (0.8 + 0.4 * smoothstep(1.0, 0.9, r)), there ? 1.0 : 0.0);
	}
	if (${flagged(Tube.dial)}) {
		if (r > 0.86) return vec4(colour, 1.0);
		float fine = 1.0 - smoothstep(0.006, 0.02, px);
		vec3 lid = vec3(0.86, 0.86, 0.82) * (0.92 + 0.1 * sin(angle));
		float tick = step(0.66, r) * step(abs(fract(angle * 3.8197) - 0.5), 0.1) * step(-0.6, sin(angle));
		lid = mix(lid, vec3(0.6, 0.2, 0.14), step(0.68, r) * step(r, 0.76) * step(0.55, cos(angle)) * step(-0.3, sin(angle)));
		float to = 2.6 - 2.1 * hash(vec3(seed, 1.0, 5.0)) + 0.04 * sin(uClock * (1.0 + 2.0 * hash(vec3(seed, 2.0, 5.0))));
		float needle = step(abs(sin(angle - to)) * r, 0.045) * step(0.0, cos(angle - to)) * step(r, 0.62);
		return vec4(mix(lid, vec3(0.08), max(max(tick, needle), step(r, 0.1)) * fine), 1.0);
	}
	return vec4(colour * (r > 0.84 ? 1.1 : 0.94), 1.0);
}
/** Pipes: their joints go along their length, whichever way they lie. */
vec3 pipeSkin(vec3 colour, float at, float fine) {
	float off = abs(abs(fract(at / 2.6) - 0.5) * 2.6);
	return colour * (1.0 + 0.25 * smoothstep(0.07, 0.05, off) - 0.3 * smoothstep(0.02, 0.0, abs(off - 0.08)) * fine);
}
/** A case for goods: ribs, a band in its colour, two latches. */
vec3 crateSkin(vec3 colour, Spot p) {
	if (p.flatly) return colour;
	float rib = smoothstep(0.3, 0.42, abs(fract(p.m.x / 0.32) - 0.5));
	float band = step(abs(p.m.y - p.size.y * 0.62), p.size.y * 0.09);
	colour *= (1.0 - 0.22 * rib * (1.0 - band) * p.fine) * (1.0 - 0.5 * step(abs(p.m.y - p.size.y * 0.86), 0.02) * p.fine);
	return mix(colour, vec3(0.7, 0.7, 0.68) * 0.9, band * 0.8);
}
/** A wall, or the ceiling: in a home's own dress, or in the ring's sheets with what its district has let on to them. */
vec3 wallSkin(vec3 colour, inout vec3 light, Spot p, vec4 dirt) {
	if (${flagged(CLAD)}) return clad(colour, p.m, p.fw, p.fine, p.seed, dirt);
	colour = hullWall(colour, p.m, p.fw, p.fine, p.seed, dirt);
	int k = p.k;
	// (What the walls of water throw on the ceiling and the sheets over them.)
	if (${inDistrict("waterwall", "aquaria")})
		light += vec3(0.26, 0.4, 0.4) * netOf(p.flatly ? vPath : p.m, 1.0 - smoothstep(0.02, 0.09, max(p.fw.x, p.fw.y))) * (${isDistrict("waterwall")} ? 0.8 : 0.4);
	if (!p.along || vSize.x < 6.0) return colour;
	float px = max(p.fw.x, p.fw.y);
	if (${inDistrict("works", "engine", "water")}) return fitted(colour, p.s, p.up, px, p.fine, OWN[k], sign(p.u) + 3.0);
	if (${isDistrict("clinic")}) return nursed(colour, p.s, p.up, px, p.fine, OWN[k]);
	return colour;
}
`;

/**
 * Everything built of boxes and cylinders in the ring but its boards and shops. With 'AIRY' it is what
 * has gaps in it: apart, as all of a shader is slower where any of it throws a pixel away, and
 * leaves take many steps.
 */
export const ringFragment = roomLit(/* glsl */ `
${streetLight}
${boxVaryings}
${bendGlsl}
/** How bright the ceilings' lamps burn at that time of day. */
uniform vec3 uHouse;
/** The station as the buoy sees it (./buoy.ts). */
uniform sampler2D uBuoy;
const vec3 OWN[${districts.length}] = vec3[](${districts.map((d) => `vec3(${accents[d].map((c) => c.toFixed(2)).join(", ")})`).join(", ")});
${skyGlsl}
${surfacesGlsl}
${netGlsl}
${tankGlsl}
${aquaGlsl}
${watersGlsl}
#ifdef AIRY
${plantsGlsl}
${leavesGlsl}
#endif
${shaftGlsl}
${spot}
${shining}
#ifndef AIRY
${algaeGlsl}
#endif
${solid}
/** Metal that is painted, piped or in cases. */
vec4 metalAt(int kind, vec3 colour, Spot p) {
	float round_ = 0.0;
	if (${is("pipe")}) {
#ifdef ROUND
		if (!p.flatly) colour = pipeSkin(colour, vAt.y, p.fine);
#elif defined(AIRY)
		if (abs(vSize.y - vSize.z) < 0.01 || abs(vSize.y - vSize.x) < 0.01) {
			float r, angle, run;
			if (!rounded(p, r, angle, run)) discard;
			if (r > 0.0 || ${flagged(Tube.wheel)}) {
				vec4 lid = lidOf(colour, r > 0.0 ? r : 1.0, angle, vSize.y, max(p.fw.x, p.fw.y), p.seed);
				if (lid.a < 0.5) discard;
				colour = lid.rgb;
			} else if (max(vSize.x, vSize.z) > 1.5) colour = pipeSkin(colour, run, p.fine);
			round_ = 1.0;
		}
#else
		colour = pipeSkin(colour, vSize.y > max(vSize.x, vSize.z) ? vAt.y : vSize.x > vSize.z ? vAt.x : vAt.z, p.fine);
#endif
	}
	vec3 light = lightAt(p.s, p.u, p.up, p.face);
	if (${is("pipe")}) light *= 0.6 + 0.75 * max(p.face.y * 0.4 + 0.5 + 0.3 * p.face.x, 0.0);
	vec4 dirt = texture2D(uGrime, (p.flatly ? vPath : p.m) / 3.7 + p.seed * 0.137);
	colour *= 0.92 + 0.14 * dirt.r + 0.1 * (dirt.a - 0.5) * p.fine;
	if (${is("crate")}) colour = crateSkin(colour, p);
	// Worn bright along its edges; and painted metal gives the lamps back a little.
	colour *= 1.0 + 0.22 * (1.0 - smoothstep(0.0, 0.025, min(p.to.x, p.to.y))) * p.fine * (1.0 - round_);
	vec3 shine = uRoom * 0.1 * smoothstep(0.2, 0.9, reflect(p.view, p.face).y);
	return seen(submerged(colour * light + shine, p), p, 1.0);
}
#ifdef AIRY
uniform float uGrown;
/** Whether what stands there is near enough to be modelled (./props.ts). */
bool modelled(Spot p) {
	if (vBend.y < ${MODELLED - 0.5}) return false;
	float from = 0.5 * vSize.x;
	// (As many pieces as clumpsIn has: ./props.ts.)
	float many = max(floor(vSize.x / ${CLUMP.toFixed(5)} + 0.01), 1.0);
	float clump = vSize.x / many;
	// (A box's end belongs to its last piece, and not to one beyond it.)
	float s = p.s - vAt.x - from + (clamp(floor((vAt.x + from) / clump), 0.0, many - 1.0) + 0.5) * clump;
	float off = mod(s - uGrown + ${LAP * 1.5}.0, ${LAP}.0) - ${LAP / 2}.0;
	return off > -${GROWN.behind}.0 && off < ${GROWN.ahead}.0;
}
/** What grows. (It is mostly gaps: these are out before any light is reckoned.) */
vec4 grownAt(int kind, vec3 colour, Spot p) {
	float px = max(p.fw.x, p.fw.y);
	int sort = int(vBend.y + 0.5) % ${MODELLED};
	vec4 grown;
	if (${is("plant")}) {
		if (!p.along || modelled(p)) discard;
		grown = plantAt(p.m, p.size.y, sort, p.seed, colour, px);
	} else if (modelled(p)) discard;
	else grown = leavesAt(p.m, p.size, p.flatly, sort, colour, p.seed, px);
	if (grown.a < 0.5) discard;
	if (${is("plant")} && sort == ${Plant.weed}) return seen(submerged(grown.rgb * tankLight(p.up), p), p, 0.5);
	vec3 light = lightAt(p.s, p.u, p.up, p.face);
	if (${is("plant")}) return seen(submerged(grown.rgb * (light + 0.1), p), p, 1.0);
	// (A heap is darker towards its foot, and light comes through its leaves.)
	float deep = p.flatly ? 1.0 : 0.62 + 0.38 * smoothstep(0.0, min(vSize.y, 0.9), vAt.y);
	return seen(grown.rgb * deep * (light + 0.12), p, 1.0);
}
vec4 fallAt(vec3 light, Spot p) {
	if (${flagged(SPRAY)}) {
		if (p.flatly || p.along || sprayAt(vec2(p.across, vAt.y), p.size, p.seed, max(p.fw.x, p.fw.y)) < 0.5) discard;
		return seen(vec3(0.86, 0.91, 0.92) * (0.35 + 0.75 * light), p, 1.0);
	}
#ifndef ROUND
	// (A sheet has no thickness.)
	if (p.flatly || p.size.x < 0.5) discard;
#endif
	vec4 water = falling(p.along ? vAt.x : vAt.z, p.up, p.size.x, p.seed);
	if (water.a < 0.35) discard;
	return seen(water.rgb * (0.35 + 0.75 * light), p, 1.0);
}
vec4 colourOf(int kind, vec3 colour, Spot p) {
	if (${is("plant")} || ${is("crop")}) return grownAt(kind, colour, p);
	if (${is("fall")}) return fallAt(lightAt(p.s, p.u, p.up, p.face), p);
	return metalAt(kind, colour, p);
}
#else
vec4 colourOf(int kind, vec3 colour, Spot p) {
	if (${is("screen")}) return seen(screenFace(p), p, 0.4);
	if (${is("tank")}) return seen(submerged(tankSide(vec3(p.s, p.up, p.u), p.n, p.up, 1.0 - smoothstep(0.02, 0.09, max(p.fw.x, p.fw.y))), p), p, 0.5);
	if (${is("cell")}) return seen(waterWall(p), p, 0.6);
	if (${is("algae")}) return seen(algaeIn(colour, p), p, 0.6);
	if (${is("lamp")}) return seen(lampFace(colour, p), p, 0.5);
	if (${is("shaft")}) {
		vec3 up = shaftMouth();
		if (up.r >= 0.0) return vec4(up, 1.0);
	}
	bool sheets = ${is("wall")} || ${is("shaft")};
	if (!sheets && !(${is("cloth")} || ${is("water")} || ${is("pane")} || ${is("vessel")})) return metalAt(kind, colour, p);

	vec3 light = lightAt(p.s, p.u, p.up, p.face);
	if (${is("cloth")}) return seen(clothFace(colour, p) * (light + 0.08), p, 1.0);
	if (${is("water")}) {
		float edge = min(p.to.x + 50.0 * step(p.size.x, 60.0), p.to.y);
		return seen(p.flatly ? waterFace(vPath, p.view, light, edge) : colour * light, p, 1.0);
	}
	if (${is("pane")}) return seen(paneFace(colour, light, p), p, 0.8);
	vec3 shine = vec3(0.0);
	if (sheets) colour = wallSkin(colour, light, p, texture2D(uGrime, (p.flatly ? vPath : p.m) / 3.7 + p.seed * 0.137));
	else {
		if (!p.flatly) colour = vesselSkin(colour, p.m, p.size.x, p.fw, p.fine, p.seed);
		// (Bent steel shows the rows of lamps as one tall gleam.)
		float turned = dot(normalize(p.view.xz), normalize(p.face.xz + vec2(1e-4, 0.0)));
		shine = uRoom * 0.22 * smoothstep(0.86, 1.0, -turned) * (1.0 - abs(p.n.y));
	}
	return seen(submerged(colour * light + shine, p), p, 1.0);
}
#endif
void main() {
	indoors = 1.0;
	gl_FragColor = colourOf(int(vSize.w + 0.5), vTint.rgb, spotHere());
}
`);
