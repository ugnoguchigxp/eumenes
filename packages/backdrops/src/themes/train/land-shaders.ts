import { rangeGlsl } from "../../parts/mountains/glsl";
import { shadowGlsl } from "../../parts/sun-shadows";
import { noiseGlsl } from "../../parts/value-noise";
import { DITCH, farmlandGlsl, KINDS, RIDGE, ROAD } from "./farmland";
import { FOOT, WATER } from "./land";
import { MEET } from "./ranges";
import { common, groundNoise } from "../../parts/climate/glsl";
import { trainShadowMap } from "./shadows";

/**
 * The ground: town paving, roofs of the far town, fields and paddies, villages, woods, rock, sand
 * and snow, all from what each corner of the height grid says the land is (see terrain.ts).
 */
export const groundVertex = /* glsl */ `
attribute vec4 aLand;
attribute vec4 aExtra;
attribute vec3 aRange;
varying vec3 vRange;
varying vec3 vWorld;
varying vec3 vNormal;
varying vec4 vLand;
varying vec4 vExtra;
void main() {
	vec4 world = modelMatrix * vec4(position, 1.0);
	vWorld = world.xyz;
	vNormal = normal;
	vLand = aLand;
	vExtra = aExtra;
	vRange = aRange;
	gl_Position = projectionMatrix * viewMatrix * world;
}
`;

const ground = /* glsl */ `
uniform vec3 uField;
uniform float uFieldWater;
uniform float uRows;
uniform float uSnowLine;
${groundNoise}
${shadowGlsl(trainShadowMap)}
/** How the rice stands in autumn: how far it has turned, the share of it that is cut. */
uniform vec2 uHarvest;
${noiseGlsl}
${farmlandGlsl}
/**
 * The woods on a slope as one sees them from the train: crown behind crown, each hiding the foot of the one
 * above it, in the colours of the trees that stand there (./trees.ts), lit on top and dark below. n: the
 * slope's; view: the way to the eye; wide: metres to a pixel across.
 */
vec3 woods(vec2 p, float h, vec3 n, vec3 view, float wide) {
	vec2 blocks = blocksAt(p, h);
	float pointed = max(blocks.x, blocks.y);
	// Away from the eye over the land, and how fast the slope climbs past the line of sight that way.
	vec2 away = -normalize(view.xz);
	vec2 beside = vec2(-away.y, away.x);
	float climbs = clamp(-dot(n.xz, away) / max(n.y, 0.2) + view.y / length(view.xz), 0.42, 1.6);
	const float cell = 7.0;
	vec2 here = p / cell;
	float leafy = noise2(vec2(p.x + 0.6 * p.y, h * 1.3) * 0.55 + 31.0);
	float front = -1.0;
	vec3 round_ = vec3(0.0, 0.0, 1.0);
	float own = hash(vec3(floor(here), 57.0));
	float dark = 0.42;
	for (int i = 0; i < 4; i++)
		for (int k = -1; k <= 1; k++) {
			// Cells from here on towards the eye, and either side of that way.
			vec2 at = floor(here - away * float(i) * 0.92 + beside * float(k) * 0.98);
			float h1 = hash(vec3(at, 51.0));
			vec2 foot = (at + 0.12 + 0.76 * vec2(h1, fract(h1 * 37.7))) * cell;
			vec2 off = p - foot;
			float behind = dot(off, away);
			if (behind <= front) continue;
			float high = climbs * behind;
			float tall = mix(8.5, 13.0, pointed) * (0.75 + 0.5 * fract(h1 * 13.1));
			float up = high / tall;
			if (up < 0.0 || up > 1.0) continue;
			float half_ = mix(sqrt(max(1.0 - pow(abs(up * 2.0 - 1.0), 2.6), 0.0)) * 5.2, (1.05 - up) * 4.4, pointed);
			half_ *= 0.74 + 0.52 * leafy;
			float side = dot(off, beside) / max(half_, 0.01);
			if (abs(side) > 1.0) continue;
			front = behind;
			round_ = vec3(side, up, sqrt(1.0 - side * side));
			own = fract(h1 * 57.9);
		}
	if (front > 0.0) {
		vec3 faces = normalize(vec3(beside.x, 0.0, beside.y) * round_.x + vec3(0.0, round_.y * 1.5 - 0.35, 0.0) - vec3(away.x, 0.0, away.y) * round_.z * 0.7);
		dark = (0.52 + 0.4 * round_.y) * (0.74 + 0.34 * max(dot(faces, uSunDir), 0.0) * uSunStrength) * (0.8 + 0.4 * leafy);
	}
	vec3 turned = own < 0.28 ? vec3(0.55, 0.30, 0.20) : own < 0.54 ? vec3(0.62, 0.47, 0.22) : own < 0.74 ? vec3(0.60, 0.38, 0.20) : vec3(0.45, 0.45, 0.24);
	vec3 broad = mix(uLeaf * (0.84 + 0.3 * own), turned, uAutumn);
	broad = mix(broad, vec3(0.39, 0.35, 0.32) * (0.88 + 0.24 * own), uBare);
	broad = mix(broad, vec3(0.84, 0.72, 0.75), step(0.93, own) * uBlossom * 0.75);
	vec3 cedar = uEvergreen * vec3(0.74, 0.8, 0.7) * (0.84 + 0.3 * own);
	vec3 larch = mix(mix(uLeaf, vec3(0.64, 0.49, 0.27), uAutumn), vec3(0.42, 0.37, 0.32), uBare) * (0.86 + 0.24 * own);
	vec3 colour = mix(mix(broad, larch, blocks.y), cedar, blocks.x);
	// (Where a crown is but a few pixels wide the wood is seen as a whole.)
	return colour * mix(dark, 0.62, smoothstep(0.9, 2.6, wide));
}
/** The floor of a wood on level ground: earth, the leaves of the season on it, and low green in summer. */
vec3 woodFloor(vec2 p, float patchy, float pixel) {
	float fine = mix(0.5, 0.6 * noise2(p * 3.4) + 0.4 * noise2(p * 8.3 + 4.0), 1.0 - smoothstep(0.1, 0.35, pixel));
	float clumps = noise2(p * 0.85 + 13.0);
	vec3 leaves = mix(vec3(0.31, 0.28, 0.21), vec3(0.45, 0.35, 0.25), uAutumn);
	vec3 earth = mix(vec3(0.21, 0.2, 0.16), leaves, smoothstep(0.2, 0.8, 0.5 * clumps + 0.5 * fine));
	float low = smoothstep(0.24, 0.56, 0.55 * clumps + 0.45 * patchy) * (1.0 - 0.75 * uBare);
	vec3 green = mix(uLeaf * 0.6, uEvergreen * 0.72, 0.5) * (0.7 + 0.6 * fine);
	return mix(earth, green, low * 0.8);
}
/**
 * A paddy of the season: water with the sky in it, green rice, gold until it is cut, each plot in its turn, then
 * pale stubble with a green shoot out of every root. drill: its rows, 0 to 1; water: how much may lie on it.
 */
vec3 riceField(vec2 p, float own, float drill, float water, vec3 sky) {
	// (Planted in rows a good foot apart, straight across the plot.)
	float cut = step(own, uHarvest.y);
	vec3 gold = vec3(0.71, 0.60, 0.34) * (0.93 + 0.14 * noise2(p / vec2(7.0, 2.4)));
	vec3 stubble = mix(vec3(0.60, 0.54, 0.43), vec3(0.46, 0.53, 0.33), 0.55 * drill);
	vec3 paddy = mix(uField * (0.94 + 0.12 * own), mix(gold, stubble, cut), uHarvest.x);
	paddy *= mix(1.0, 0.84 + 0.2 * drill, max(uRows, 0.35 * uHarvest.x));
	return mix(paddy, mix(vec3(0.44, 0.39, 0.32), sky, 0.62), uFieldWater * water * (1.0 - uRows * (0.3 + 0.3 * drill)));
}
/** The grass on the ridges and banks between fields. */
vec3 bankTurf() {
	return mix(mix(uLeaf * 0.86 + vec3(0.03), vec3(0.56, 0.51, 0.35), 0.55 * uAutumn), vec3(0.55, 0.49, 0.38), uBare);
}
/**
 * Rice terraces: the slope cut into level paddies along its contours, each behind a bank of grass or of stones.
 * lift: how high the hill stands there, metres.
 */
vec3 terraced(vec2 p, float lift, vec3 sky) {
	// (By height alone, or the steps would run aslant over the slope: 1.7 to 2.1 metres each.)
	float level = lift / 1.9 + 0.35 * sin(lift / 7.0);
	float step_ = floor(level);
	float up = level - step_;
	float fine = fwidth(level);
	// A step is parted along its length into plots, by low ridges, none where the next step has one.
	float long_ = mix(20.0, 38.0, hash(vec3(step_, 61.0, 3.0)));
	float s = p.x / long_ + 7.0 * hash(vec3(step_, 62.0, 3.0)) + 0.16 * sin(p.y / 9.0);
	float own = hash(vec3(floor(s), step_, 63.0));
	float ridge = 1.0 - smoothstep(0.35, 0.35 + fwidth(p.x) * 1.4, (0.5 - abs(fract(s) - 0.5)) * long_);
	vec3 field = riceField(p, own, 0.5, 1.0, sky) * (0.86 + 0.22 * own);
	vec3 turf = bankTurf();
	vec3 stones = vec3(0.50, 0.48, 0.45) * (0.72 + 0.5 * hash(vec3(floor(vec2(p.x * 1.3, lift * 2.2)), 64.0)));
	vec3 bank = mix(turf * (0.58 + 0.2 * noise2(p * 0.9)), stones * 0.84, smoothstep(0.52, 0.6, noise2(p / 60.0 + 5.0)));
	// The bank first, dark at its foot, and then the field behind it.
	float edge = 0.4;
	bank *= 0.6 + 0.42 * smoothstep(0.0, edge, up);
	field = mix(field, turf, ridge);
	field = mix(field, turf * 1.06, 1.0 - smoothstep(edge + 0.08, edge + 0.08 + fine, up));
	vec3 colour = mix(bank, field, smoothstep(edge - 0.5 * fine, edge + 0.5 * fine, up));
	return mix(colour, mix(bank, riceField(p, own, 0.5, 1.0, sky), 0.6), smoothstep(0.3, 0.8, fine));
}
/** The fields: rice, vegetables and fallow ground, the ridges and the roads between them, and the ditches. */
vec3 farmland(vec2 p, vec2 fp, vec3 view, vec3 sky) {
	Plot plot = plotAt(p);
	float pixel = max(fp.x, fp.y);
	float kind = plotChance(plot.id, 0u);
	float own = plotChance(plot.id, 1u);
	float rice = step(kind, ${KINDS[0].toFixed(3)});
	float idle = step(${KINDS[1].toFixed(3)}, kind);
	float near = 1.0 - smoothstep(0.25, 0.9, pixel);
	float drill = mix(0.5, smoothstep(0.3, 0.7, 0.5 + 0.5 * cos(plot.at.x * 9.0)), 1.0 - smoothstep(0.12, 0.34, fp.x));
	vec3 paddy = riceField(p, own, drill, rice, sky);
	// Vegetables in beds, deep green or bare earth between two crops.
	float bed = smoothstep(0.25, 0.7, 0.5 + 0.5 * cos(plot.at.y * 4.5));
	vec3 earth = vec3(0.45, 0.38, 0.31) * (0.9 + 0.16 * own);
	vec3 leaves = mix(vec3(0.38, 0.49, 0.29), vec3(0.45, 0.51, 0.33), own) * (1.0 - 0.22 * uBare);
	vec3 crop = mix(earth, leaves, step(0.4, fract(own * 7.3)) * mix(0.7, bed, near));
	crop *= mix(1.0, 0.86 + 0.18 * bed, near);
	vec3 weeds = mix(uLeaf * 0.9, vec3(0.55, 0.49, 0.36), clamp(uBare + 0.6 * uAutumn, 0.0, 1.0)) * (0.78 + 0.22 * noise2(p * 0.9) + 0.16 * mix(0.5, noise2(p * 2.7), near));
	vec3 field = mix(mix(crop, paddy, rice), weeds, idle);
	field *= 1.0 + 0.05 * sin(p.x * 0.045 + p.y * 0.03 - uClock * 1.4) * (1.0 - uFieldWater) * (1.0 - uHarvest.x * step(own, uHarvest.y));
	// Too far off to tell one plot from the next, the fields are of one colour.
	vec3 mean = mix(mix(uField, mix(vec3(0.71, 0.60, 0.34), vec3(0.56, 0.54, 0.40), uHarvest.y), uHarvest.x), sky, uFieldWater * 0.5);
	field = mix(field, mix(mean, crop, 0.28), smoothstep(5.0, 15.0, fp.y));
	// The ridges stand up a little: lit on the sun's side, and with their shadow over the plot on the other.
	vec3 turf = bankTurf();
	vec2 sun = vec2(uSunDir.x * uAskew.x + uSunDir.z * uAskew.y, uSunDir.z * uAskew.x - uSunDir.x * uAskew.y) * step(0.02, uSunDir.y);
	float seen = 1.0 - smoothstep(1.2, 4.0, pixel);
	for (int i = 0; i < 2; i++) {
		float off = i == 0 ? plot.off.x : plot.off.y;
		bool road = i == 0 ? plot.road.x : plot.road.y;
		float across = i == 0 ? fp.x : fp.y;
		float side = i == 0 ? sun.x : sun.y;
		float half_ = road ? ${ROAD.toFixed(2)} + ${RIDGE.toFixed(2)} : ${RIDGE.toFixed(2)};
		float away = abs(off);
		float shaded = step(0.0, -off * side) * (1.0 - smoothstep(half_ + 0.1, half_ + 0.5, away)) * step(half_, away);
		field *= 1.0 - 0.34 * shaded * smoothstep(0.1, 0.5, abs(side)) * uSunStrength * near;
		float on = 1.0 - smoothstep(half_, half_ + across, away);
		float slope = clamp(off / half_, -1.0, 1.0);
		vec3 bank = turf * (0.86 + 0.24 * noise2(p * 1.7)) * (1.0 + 0.34 * slope * side * near);
		if (road) {
			// Two tracks of gravel with a crown of grass between them.
			float gravel = 1.0 - smoothstep(${ROAD.toFixed(2)}, ${ROAD.toFixed(2)} + across, away);
			float crown = 1.0 - smoothstep(0.18, 0.42 + across, away);
			vec3 track = vec3(0.56, 0.53, 0.47) * (0.9 + 0.18 * noise2(p * 2.1));
			bank = mix(bank, mix(track, turf * 0.95, crown * 0.6 * near), gravel);
		}
		field = mix(field, bank, on * seen);
	}
	if (plot.road.x) {
		// The ditch beside the road, between edges of concrete.
		float away = abs(plot.off.x - ${DITCH.off.toFixed(2)});
		float edge = 1.0 - smoothstep(${(DITCH.half + 0.16).toFixed(2)}, ${(DITCH.half + 0.16).toFixed(2)} + fp.x, away);
		float water = 1.0 - smoothstep(${DITCH.half.toFixed(2)}, ${DITCH.half.toFixed(2)} + fp.x, away);
		field = mix(field, vec3(0.60, 0.59, 0.56), edge * seen);
		field = mix(field, mix(sky, vec3(0.40, 0.42, 0.40), 0.45) * 0.8, water * seen);
	}
	return field;
}
`;

/** Yards of concrete in slabs, gravel between them and rails across; far off, great flat roofs. */
const worksGround = /* glsl */ `
vec3 worksGround(vec2 p, float pixel, float d) {
	float close = 1.0 - smoothstep(0.4, 1.6, pixel);
	float patchy = fbm2(p / 17.0);
	vec2 slab = abs(fract(p / 5.0) - 0.5) * 5.0;
	float joint = (1.0 - smoothstep(0.04, 0.12 + pixel, 2.5 - max(slab.x, slab.y))) * close;
	vec3 concrete = vec3(0.50, 0.49, 0.46) * (0.88 + 0.24 * noise2(p / 3.1)) * (1.0 - 0.16 * joint);
	vec3 gravel = vec3(0.43, 0.41, 0.38) * (0.84 + 0.32 * mix(0.5, noise2(p * 2.3), close));
	vec3 yard = mix(concrete, gravel, smoothstep(0.46, 0.6, patchy));
	// Oil and rust, where things have stood.
	yard = mix(yard, vec3(0.33, 0.29, 0.26), 0.5 * smoothstep(0.62, 0.8, noise2(p / 7.0 + 40.0)));
	vec2 size = vec2(64.0, 46.0);
	vec2 lot = floor(p / size);
	vec2 at = fract(p / size) * size;
	vec2 wide = size * (0.62 + 0.26 * vec2(hash(vec3(lot, 41.0)), hash(vec3(lot, 42.0))));
	float shed = step(at.x, wide.x) * step(at.y, wide.y) * step(hash(vec3(lot, 43.0)), 0.82);
	float pick = hash(vec3(lot, 44.0));
	vec3 roof = pick < 0.34 ? vec3(0.45, 0.46, 0.47) : pick < 0.6 ? vec3(0.37, 0.43, 0.45) : pick < 0.8 ? vec3(0.44, 0.37, 0.34) : vec3(0.40, 0.45, 0.42);
	roof *= 0.9 + 0.12 * step(0.5, fract(at.y / 11.0));
	return mix(yard, roof, shed * smoothstep(320.0, 360.0, d));
}
`;

export const groundFragment = /* glsl */ `
${common}
${ground}
${worksGround}
${rangeGlsl({ meet: MEET, reach: 1, none: 0 })}
uniform vec2 uRangeAt;
varying vec3 vRange;
varying vec3 vWorld;
varying vec3 vNormal;
varying vec4 vLand;
varying vec4 vExtra;
void main() {
	vec3 n = normalize(vNormal);
	// The mountains' own shape, finer than the grid: that carries their ridges and gullies far off.
	vec2 q0 = vWorld.xz + uRangeAt;
	vec2 qx = dFdx(q0);
	vec2 qy = dFdy(q0);
	// How far a place stands above the land round it (metres): a ridge, or below 0 a valley.
	float standing = 0.0;
	float lift = 0.0;
	if (vRange.x > 0.001) {
		vec4 mountain = massifs(q0, qx, qy);
		vec2 slopes = vRange.yz + vRange.x * mountain.yz;
		n = normalize(vec3(-slopes.x, 1.0, -slopes.y));
		standing = vRange.x * mountain.w;
		lift = vRange.x * mountain.x;
	}
	vec3 toEye = cameraPosition - vWorld;
	float distance = length(toEye);
	vec3 view = toEye / distance;
	float along = vExtra.y;
	vec2 p = vec2(along, vWorld.z);
	float h = vWorld.y;
	float d = -vWorld.z;
	// None of these climbs a hill: far off the grid's corners stand too wide apart to say where one begins.
	float level = 1.0 - smoothstep(${FOOT[0].toFixed(1)}, ${FOOT[1].toFixed(1)}, h);
	float town = vLand.x * level;
	float forest = vLand.y;
	float farm = vLand.z * level;
	float village = vLand.w * level;
	float sea = vExtra.x;
	float slope = 1.0 - n.y;
	// Pixel sizes, before any branch.
	vec2 fp = max(fwidth(p), vec2(1e-3));
	float pixel = max(fp.x, fp.y);
	// Grass and scrub, the colour of the season.
	float patchy = fbm2(p / 35.0);
	vec3 colour = mix(uLeaf * 0.88, vec3(0.46, 0.43, 0.35), 0.32 + 0.5 * uBare) * (0.82 + 0.34 * patchy);
	// Woods: on a slope one sees the crowns, between the trees that stand there (./trees.ts) and past them; on
	// level ground, and near by, the floor under them.
	float wooded = smoothstep(0.32, 0.56, forest + (patchy - 0.5) * 0.36);
	if (wooded > 0.0) {
		float crowned = max(smoothstep(2.5, 5.0, h) * smoothstep(130.0, 230.0, d), smoothstep(600.0, 900.0, d));
		vec3 cover = crowned < 1.0 ? woodFloor(vec2(p.x, p.y - h), patchy, pixel) : vec3(0.0);
		if (crowned > 0.0) cover = mix(cover, woods(p, h, n, view, fp.x), crowned);
		colour = mix(colour, cover, wooded);
	}
	float farmed = smoothstep(0.2, 0.45, farm) * (1.0 - village);
	if (farmed > 0.0) {
		vec3 sky = skyAt(reflect(-view, vec3(0.0, 1.0, 0.0))) * 0.72;
		colour = mix(colour, farmland(p, fp, view, sky), farmed);
	}
	if (vExtra.w > 0.01) {
		vec3 sky = skyAt(reflect(-view, vec3(0.0, 1.0, 0.0))) * 0.8;
		float cut = smoothstep(0.42, 0.5, vExtra.w + 0.24 * (noise2(p / 11.0) - 0.5));
		colour = mix(colour, terraced(p, lift, sky), cut);
	}
	// Villages: yards of beaten earth, asphalt lanes, and garden green.
	if (village > 0.2) {
		vec3 yard = mix(colour, vec3(0.48, 0.45, 0.39), 0.2 + 0.24 * smoothstep(0.5, 0.8, noise2(p / 5.0)));
		float vLane = (1.0 - smoothstep(1.2, 1.8, min(abs(fract(p.x / 46.0) - 0.5) * 46.0, abs(fract(p.y / 38.0) - 0.5) * 38.0))) * (1.0 - smoothstep(1.5, 5.0, pixel));
		yard = mix(yard, vec3(0.36, 0.37, 0.38), vLane * 0.6);
		colour = mix(colour, yard, smoothstep(0.2, 0.6, village));
		// Far hamlet roofs.
		vec2 lot = floor(p / 24.0);
		vec2 inLot = fract(p / 24.0) - 0.5 + 0.12 * (vec2(hash(vec3(lot, 21.0)), hash(vec3(lot, 22.0))) - 0.5);
		float roof = step(hash(vec3(lot, 20.0)), 0.55) * step(abs(inLot.x), 0.22) * step(abs(inLot.y), 0.16);
		vec3 tile = mix(vec3(0.32, 0.35, 0.39), vec3(0.48, 0.40, 0.36), step(0.8, hash(vec3(lot, 23.0))));
		colour = mix(colour, tile, roof * smoothstep(0.45, 0.7, village) * smoothstep(300.0, 340.0, d));
	}
	// Town paving with asphalt grain, curbs, subtle road blocks, and far roofs.
	if (town > 0.25) {
		vec2 block = floor(p / 13.0);
		float grain = noise2(p * 0.75) - 0.5;
		vec2 tCell = fract(p / 28.0);
		float tRoad = step(tCell.x, 0.14) + step(tCell.y, 0.14);
		float tCurb = step(0.14, tCell.x) * step(tCell.x, 0.17) + step(0.14, tCell.y) * step(tCell.y, 0.17);
		vec3 paving = vec3(0.34, 0.35, 0.36) * (0.94 + 0.12 * grain);
		paving = mix(vec3(0.44, 0.44, 0.42), paving, clamp(tRoad, 0.0, 1.0) * 0.7 + 0.25);
		paving = mix(paving, vec3(0.54, 0.54, 0.52), clamp(tCurb, 0.0, 1.0) * 0.45 * (1.0 - smoothstep(1.0, 4.0, pixel)));
		vec3 roofs = mix(vec3(0.40, 0.41, 0.43), vec3(0.52, 0.47, 0.44), hash(vec3(block, 2.0))) * (0.82 + 0.26 * hash(vec3(block, 3.0)));
		vec2 inBlock = fract(p / 13.0);
		roofs *= 0.65 + 0.35 * step(0.08, min(min(inBlock.x, inBlock.y), min(1.0 - inBlock.x, 1.0 - inBlock.y)));
		vec3 townColour = mix(paving, roofs, smoothstep(330.0, 420.0, d));
		if (vExtra.z > 0.01) townColour = mix(townColour, worksGround(p, pixel, d), smoothstep(0.35, 0.65, vExtra.z));
		colour = mix(colour, townColour, smoothstep(0.25, 0.5, town));
	}
	// Bare rock only on genuinely steep cliffs (keeps Japanese mountains lush and forested).
	float steepMask = smoothstep(0.54, 0.78, slope + (patchy - 0.5) * 0.14);
	float strataBand = 0.0;
	float rockGrain = 0.0;
	if (steepMask > 0.0) {
		vec2 strataUv = vec2(along * 0.14, h * 0.22);
		strataBand = 0.5 + 0.5 * sin(h * 0.28 + fbm2(strataUv * 0.45) * 5.2);
		rockGrain = fbm2(strataUv * 1.6);
		vec3 rock = vec3(0.42, 0.41, 0.39) * (0.72 + 0.36 * rockGrain + 0.08 * strataBand);
		colour = mix(colour, rock, steepMask);
	}
	float sand = smoothstep(0.1, 0.3, sea) * (1.0 - smoothstep(1.0, 2.6, h - ${WATER.toFixed(1)}));
	colour = mix(colour, vec3(0.70, 0.65, 0.56) * (0.92 + 0.12 * patchy), sand);
	// Snow: above the season's snow line, or lying everywhere after snowfall; less on steep rock.
	float line = uSnowLine + (patchy - 0.5) * 220.0;
	float snowy = max(smoothstep(line - 60.0, line + 60.0, h), uCover * (0.75 + 0.25 * patchy));
	snowy *= smoothstep(0.35, 0.75, n.y + 0.15);
	colour = mix(colour, vec3(0.86, 0.87, 0.9), snowy);
	colour *= 1.0 - 0.22 * uWet * (1.0 - snowy);
	// Gentle derivative normal relief on cliffs only (avoids facet hatching on lower slopes).
	vec3 dpdx = dFdx(vWorld);
	vec3 dpdy = dFdy(vWorld);
	float relief = (rockGrain * 0.85 + strataBand * 0.15) * steepMask * (1.0 - snowy * 0.7);
	vec3 r1 = cross(dpdy, n);
	vec3 r2 = cross(n, dpdx);
	float det = dot(dpdx, r1);
	vec3 shadeN = abs(det) > 1e-6 && steepMask > 0.05
		? normalize(abs(det) * n - sign(det) * (r1 * dFdx(relief) + r2 * dFdy(relief)) * 0.06)
		: n;
	float occ = shadowAt(vWorld, shadeN);
	float sOcc = occ * uShadowStrength;
	float sun = max(dot(shadeN, uSunDir), 0.0) * uSunStrength * (1.0 - sOcc * 0.90);
	vec3 ambient = mix(uGroundAmbient, uSkyAmbient, shadeN.y * 0.5 + 0.5) * mix(vec3(1.0), vec3(0.74, 0.78, 0.86), sOcc);
	vec3 light = ambient + uSunColour * sun;
	colour *= light;
	// Less of the sky reaches down into a valley.
	colour *= 1.0 + 0.3 * vRange.x * (smoothstep(-35.0, 35.0, standing) - 0.7);
	if (uWet > 0.0) {
		float puddle = uWet * step(0.68, fbm2(p / 5.0)) * smoothstep(0.2, 0.5, max(town, village)) * (1.0 - snowy);
		float sheen = uWet * pow(1.0 - max(dot(view, shadeN), 0.0), 3.0) * (0.3 + 0.5 * town) + puddle;
		colour = mix(colour, skyAt(reflect(-view, shadeN)) * 0.8, sheen * 0.5);
	}
	// The town's lamps and windows.
	if (uNight > 0.0 && town > 0.3) {
		float lights = step(hash(vec3(floor(p / 4.0), 9.0)), 0.25 * uLit) * uNight;
		float townMask = smoothstep(0.35, 0.8, town);
		vec2 lampGrid = abs(fract(p / 16.0) - 0.5) * 16.0;
		float streetPool = exp(-dot(lampGrid, lampGrid) * 0.085);
		colour += vec3(0.08, 0.065, 0.04) * uNight * townMask;
		colour += vec3(0.36, 0.28, 0.18) * streetPool * uNight * townMask * (1.0 - smoothstep(220.0, 360.0, d)) * (0.65 + 0.45 * uWet);
		// Among factories few windows are lit, but the lamps of the yards are, white and orange.
		float yards = smoothstep(0.35, 0.65, vExtra.z);
		float white = step(0.6, hash(vec3(floor(p / 4.0), 31.0)));
		vec3 lampColour = mix(vec3(0.84, 0.72, 0.52), mix(vec3(0.9, 0.62, 0.34), vec3(0.86, 0.87, 0.82), white), yards);
		lights *= mix(1.0, step(hash(vec3(floor(p / 4.0), 33.0)), 0.3), yards);
		colour += lampColour * lights * smoothstep(330.0, 420.0, d) * smoothstep(0.3, 0.55, town) * 0.81;
	}
	gl_FragColor = vec4(fogged(colour, distance, view), 1.0);
}
`;
