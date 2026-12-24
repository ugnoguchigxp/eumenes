/**
 * Clouds as a volume, one part for every backdrop's clouds (the flight's sea of clouds and cumulus,
 * the sky over the train and the walk): a layer between two heights, where a weather map says how
 * much cloud stands and how tall; inside it a density, not a surface, shaped as Guerrilla Games and the
 * Frostbite team made theirs (after a lecture's account of them): billowing Perlin-Worley noise
 * cut back by the cover, rounded by a height profile for the kind of cloud, and its edges worn
 * by finer cellular noise. It is marched in long strides until a cloud is met, then in short
 * ones; each step's light comes by Beer's law from a second march towards the sun, with two
 * Henyey-Greenstein lobes, the powder effect and several fainter scatterings. The noises are made
 * once on the GPU and tile seamlessly.
 */

/**
 * Metres one turn of the coverage map spans, of the shape noise, and of the detail: whole parts of
 * one another, and whole turns to the flight's tiles of ground (TILE in ../../themes/flight/ground.ts).
 */
export const COVER = 16384;
export const SHAPE = 2048;
export const DETAIL = 256;
/** Texels of the coverage map along a side, and of the 3D noises: the shape and the detail. */
export const COVER_SIZE = 512;
export const SHAPE_SIZE = 64;
export const DETAIL_SIZE = 32;
/** How far the clouds are drawn in full detail, and with some (metres); past that, plainly. */
const CLOUD_NEAR = 1500;
const CLOUD_MID = 5000;
/** Metres out to which the fine noise wears the cloud's edges, and its edge across the wind is found. */
const CLOUD_FINE = 3000;
/** Metres up to the cirrus, and the metres its patches and its fibres span along and across the wind. */
const CIRRUS = 9000;
const CIRRUS_SPAN = [14000, 7000, 3000, 1600] as const;
/** How the clouds drift, metres a second (x, z); the cirrus streaks along it. */
export const cloudWind = [4.2, 1.6] as const;
const windGlsl = (() => {
	const [x, z] = cloudWind;
	const l = Math.hypot(x, z);
	return `vec2(${(x / l).toFixed(4)}, ${(z / l).toFixed(4)})`;
})();

/** One place's or one moment's cloud: all that differs from sky to sky. */
export type CloudLayer = {
	/** The underside and the top, metres, and how far towers climb above the top. */
	base: number;
	top: number;
	towers: number;
	/** How much of the sky is cloud (0 to 1), and how dense the cloud is. */
	cover: number;
	density: number;
	/** 1: a deck, flat-topped and spreading; 0: heaped cumulus. */
	deck: number;
	/** How much thin, high cirrus streaks the sky above (0 to 1). */
	cirrus: number;
	/** Metres one turn of the shape noise spans here: the size of the clouds' billows. */
	billow: number;
	/** How deep the fine noise wears into the edges (0 to 1). */
	wear: number;
};
/**
 * How far the noises are shifted for a scene whose origin lies at `origin` (absolute metres x, z),
 * the clouds having drifted by `drift`: whole turns fall away, so the numbers stay small.
 */
export function cloudOffsets(
	origin: readonly [number, number],
	drift: readonly [number, number],
) {
	const turn = (metres: number, period: number) => {
		const t = metres / period;
		return t - Math.floor(t);
	};
	const at = (period: number) =>
		[
			turn(origin[0] - drift[0], period),
			turn(origin[1] - drift[1], period),
		] as const;
	// The cirrus is read along and across the wind, so its shift is too.
	const [wx, wz] = cloudWind;
	const wl = Math.hypot(wx, wz);
	const ox = origin[0] - drift[0];
	const oz = origin[1] - drift[1];
	const along = (ox * wx + oz * wz) / wl;
	const across = (-ox * wz + oz * wx) / wl;
	const cirrus = [
		turn(along, CIRRUS_SPAN[0]),
		turn(across, CIRRUS_SPAN[1]),
		turn(along, CIRRUS_SPAN[2]),
		turn(across, CIRRUS_SPAN[3]),
	] as const;
	return { cover: at(COVER), shape: at(SHAPE), detail: at(DETAIL), cirrus };
}

const header = /* glsl */ `#version 300 es
precision highp float;
precision highp int;
precision highp sampler3D;
`;

/** One triangle over the whole target. */
export const fullVertex = /* glsl */ `${header}
out vec2 vUv;
void main() {
	vec2 corner = vec2(float((gl_VertexID & 1) * 4 - 1), float((gl_VertexID & 2) * 2 - 1));
	vUv = corner * 0.5 + 0.5;
	gl_Position = vec4(corner, 0.0, 1.0);
}
`;

const tiling = /* glsl */ `
uvec3 h3(uvec3 v) {
	v = v * 1664525u + 1013904223u;
	v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
	v ^= v >> 16u;
	v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
	return v;
}
vec3 rand3(ivec3 c) {
	return vec3(h3(uvec3(c + 4096))) / 4294967295.0;
}
/** Cellular noise repeating every \`period\` cells: 1 at a cell's point, falling away from it. */
float worley(vec3 p, int period) {
	vec3 x = p * float(period);
	ivec3 c = ivec3(floor(x));
	vec3 f = x - floor(x);
	float best = 1e9;
	for (int k = -1; k <= 1; k++)
		for (int j = -1; j <= 1; j++)
			for (int i = -1; i <= 1; i++) {
				ivec3 o = ivec3(i, j, k);
				ivec3 w = (c + o + period * 64) % period;
				vec3 d = vec3(o) + rand3(w) - f;
				best = min(best, dot(d, d));
			}
	return 1.0 - clamp(sqrt(best), 0.0, 1.0);
}
/**
 * As worley, and a random number (0 to 1) for the cell whose point is nearest: blended with the
 * next cells' over about the last fifth of a cell before their border, so what is drawn from it
 * changes smoothly there, never in a step or a line.
 */
vec2 worleyCell(vec3 p, int period) {
	vec3 x = p * float(period);
	ivec3 c = ivec3(floor(x));
	vec3 f = x - floor(x);
	float best = 1e9;
	float id = 0.0;
	float weight = 0.0;
	for (int k = -1; k <= 1; k++)
		for (int j = -1; j <= 1; j++)
			for (int i = -1; i <= 1; i++) {
				ivec3 o = ivec3(i, j, k);
				ivec3 w = (c + o + period * 64) % period;
				vec3 d = vec3(o) + rand3(w) - f;
				float dd = dot(d, d);
				best = min(best, dd);
				float e = exp(-7.0 * dd);
				id += e * rand3(w + 311).x;
				weight += e;
			}
	return vec2(1.0 - clamp(sqrt(best), 0.0, 1.0), id / max(weight, 1e-6));
}
/** Gradient noise repeating every \`period\` cells, about -1 to 1. */
float perlin(vec3 p, int period) {
	vec3 x = p * float(period);
	ivec3 c = ivec3(floor(x));
	vec3 f = x - floor(x);
	vec3 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
	float v[8];
	for (int n = 0; n < 8; n++) {
		ivec3 o = ivec3(n & 1, (n >> 1) & 1, (n >> 2) & 1);
		ivec3 w = (c + o + period * 64) % period;
		vec3 g = rand3(w + 777) * 2.0 - 1.0;
		v[n] = dot(g, f - vec3(o));
	}
	return mix(
		mix(mix(v[0], v[1], u.x), mix(v[2], v[3], u.x), u.y),
		mix(mix(v[4], v[5], u.x), mix(v[6], v[7], u.x), u.y),
		u.z
	) * 1.4;
}
float remap(float v, float a, float b, float c, float d) {
	return c + (v - a) / (b - a) * (d - c);
}
`;

/**
 * One slice of the shape noise: red, Perlin-Worley (Perlin's billows remapped by cellular noise,
 * so they bunch up like cauliflower); green, blue and alpha, cellular noise summed over octaves
 * from coarse to fine, to carve the red further.
 */
export const shapeFragment = /* glsl */ `${header}
in vec2 vUv;
uniform float uSlice;
out vec4 colour;
${tiling}
void main() {
	vec3 p = vec3(gl_FragCoord.xy, uSlice + 0.5) / ${SHAPE_SIZE}.0;
	float pn = 0.5 + 0.5 * (perlin(p, 4) * 0.55 + perlin(p, 8) * 0.28 + perlin(p, 16) * 0.12 + perlin(p, 32) * 0.05);
	float w4 = worley(p, 4);
	float w8 = worley(p, 8);
	float w16 = worley(p, 16);
	float w32 = worley(p, 32);
	float wf = w4 * 0.625 + w8 * 0.25 + w16 * 0.125;
	float pw = clamp(remap(pn, wf - 1.0, 1.0, 0.0, 1.0), 0.0, 1.0);
	colour = vec4(pw, wf, w8 * 0.625 + w16 * 0.25 + w32 * 0.125, w16 * 0.7 + w32 * 0.3);
}
`;

/** One slice of the detail noise: cellular noise summed over octaves, at three sizes. */
export const detailFragment = /* glsl */ `${header}
in vec2 vUv;
uniform float uSlice;
out vec4 colour;
${tiling}
void main() {
	vec3 p = vec3(gl_FragCoord.xy, uSlice + 0.5) / ${DETAIL_SIZE}.0;
	float w2 = worley(p, 2);
	float w4 = worley(p, 4);
	float w8 = worley(p, 8);
	float w16 = worley(p, 16);
	colour = vec4(w2 * 0.625 + w4 * 0.25 + w8 * 0.125, w4 * 0.625 + w8 * 0.25 + w16 * 0.125, w8 * 0.7 + w16 * 0.3, 1.0);
}
`;

/**
 * The coverage map: red, where cloud stands; green, how tall it grows there; blue, a deck's cells,
 * high in their middles and low along the lanes between them (0.8 to 2.3 km across); alpha, a
 * random number for each of about 1.4 km, so each mass of cloud has its own density and shape.
 */
export const coverFragment = /* glsl */ `${header}
in vec2 vUv;
out vec4 colour;
${tiling}
float fbm(vec2 uv, int period) {
	float s = 0.0;
	float a = 0.5;
	for (int i = 0; i < 5; i++) {
		s += a * perlin(vec3(uv, 0.37), period);
		a *= 0.5;
		period *= 2;
	}
	return s;
}
void main() {
	vec2 uv = gl_FragCoord.xy / ${COVER_SIZE}.0;
	float cells = worley(vec3(uv, 0.21), 24) * 0.7 + worley(vec3(uv, 0.63), 48) * 0.3;
	float broad = fbm(uv, 4);
	float cover = clamp(0.5 + 0.9 * broad + 0.55 * (cells - 0.55), 0.0, 1.0);
	float tall = clamp(0.5 + 1.1 * fbm(uv + 0.31, 8), 0.0, 1.0);
	vec2 cell = worleyCell(vec3(uv, 0.47), 12);
	float fine = worley(vec3(uv, 0.83), 24);
	// The cells' size changes from place to place: about 2.3 km, 1.4 km or 0.8 km across, blended
	// where one kind gives way to the next.
	float middle = cell.x * 0.75 + fine * 0.25;
	float big = worley(vec3(uv, 0.55), 7) * 0.75 + fine * 0.25;
	float small = worley(vec3(uv, 0.29), 20) * 0.75 + worley(vec3(uv, 0.71), 40) * 0.25;
	float region = fbm(uv + 0.71, 4);
	float lanes = region > 0.0
		? mix(middle, big, smoothstep(0.04, 0.24, region))
		: mix(middle, small, smoothstep(0.04, 0.24, -region));
	colour = vec4(cover, tall, lanes, cell.y);
}
`;

/** The cloud's density at a point, and its light and shadow: shared by the march and the ground. */
export const cloudGlsl = /* glsl */ `
float remap(float v, float a, float b, float c, float d) {
	return c + (v - a) / (b - a) * (d - c);
}
uniform sampler2D uCover;
uniform sampler3D uNoise;
uniform sampler3D uDetail;
/** How many turns of the shape noise go into SHAPE metres here, and how deep the detail wears. */
uniform vec2 uLayerShape;
uniform vec2 uCoverOff;
uniform vec2 uShapeOff;
uniform vec2 uDetailOff;
/** The cirrus's shift for this origin and drift: its patches along and across the wind, then its fibres. */
uniform vec4 uCirrusOff;
/** base, top, towers, cover; then density, deck. */
uniform vec4 uLayer;
uniform vec2 uLayerLook;
uniform float uCirrus;
/**
 * How much a cloud of density 1 takes out of the light, a metre: cloud is water vapour and fine
 * drops, and even the densest lets the eye some tens of metres in.
 */
#define CLOUD_SIGMA 0.05
/** The highest any cloud's top comes, metres: a deck has no towers (coverAt), so no higher than itself. */
float cloudTop() {
	return uLayer.y + uLayer.z * (1.0 - uLayerLook.y);
}
/**
 * The high cirrus seen from \`from\` along d: its light and how much of what is behind it it hides.
 * Thin patches on a plane far up, drawn out into fibres along the wind. soft (0 to 1) blurs
 * them, as a rough sea mirrors them: no fibres, a broad edge.
 */
vec4 cirrusAt(vec3 from, vec3 d, float soft) {
	if (uCirrus <= 0.0 || d.y < 0.015) return vec4(0.0);
	float t = (${CIRRUS}.0 - from.y) / d.y;
	vec2 q = from.xz + d.xz * t;
	vec2 w = ${windGlsl};
	vec2 u = vec2(dot(q, w), dot(q, vec2(-w.y, w.x)));
	// How many metres one picture element spans up there, across the fibres.
	float far = t * 0.0017 / max(d.y, 0.1);
	vec3 s1 = vec3(u.x / ${CIRRUS_SPAN[0]}.0 + uCirrusOff.x, u.y / ${CIRRUS_SPAN[1]}.0 + uCirrusOff.y, 0.37);
	vec4 a = textureLod(uNoise, s1, log2(max(far / ${(CIRRUS_SPAN[1] / SHAPE_SIZE).toFixed(1)}, 1.0)));
	// The fibres wander, bent by the larger noise, and break off: not lines to the horizon.
	vec3 s2 = vec3(u.x / ${CIRRUS_SPAN[2]}.0 + uCirrusOff.z, u.y / ${CIRRUS_SPAN[3]}.0 + uCirrusOff.w, 0.71) + a.gba * 0.45;
	vec4 b = textureLod(uNoise, s2, log2(max(far / ${(CIRRUS_SPAN[3] / SHAPE_SIZE).toFixed(2)}, 1.0)));
	float spread = smoothstep(0.64 - 0.2 * soft, 0.9 + 0.1 * soft, a.r + 0.3 * (a.g - 0.5));
	float fibre = mix(0.25 + 0.75 * smoothstep(0.4, 0.8, b.g + 0.35 * (b.r - 0.5)), 0.6, soft);
	float cover = spread * fibre * uCirrus * smoothstep(0.015, 0.12, d.y);
	float mu = dot(d, uSunDir);
	float forward = (1.0 - 0.36) / pow(1.0 + 0.36 - 1.2 * mu, 1.5);
	vec3 lit = sunLight() * (0.3 + 0.12 * forward) + uSkyAmbient * 1.3;
	return vec4(lit, cover * 0.75);
}
/**
 * The weather over this place: how much cloud stands (0 to 1), how far up its top is (metres),
 * a place for which side of its cloud this is across the wind (left 0 here: coverSide), and how
 * dense this mass of cloud runs (0 to 1). far: how many metres one reading stands for, so the
 * map is read no finer (else the far deck breaks up into grains).
 */
vec4 coverAt(vec2 xz, float far) {
	vec4 c = textureLod(uCover, xz / ${COVER}.0 + uCoverOff, log2(max(far / ${(COVER / COVER_SIZE).toFixed(1)}, 1.0)));
	vec4 c2 = textureLod(uCover, xz / ${(COVER / 4).toFixed(1)} + uCoverOff * 4.0 + 0.37, log2(max(far / ${(COVER / 4 / COVER_SIZE).toFixed(1)}, 1.0)));
	float cover = clamp(mix(c.r, c2.r, 0.35) + (uLayer.w - 0.5) * 1.4, 0.0, 1.0);
	// A deck breaks along the lanes between its cells, all over and not in a few wide holes: the
	// lanes' lowest part (below about 0.39 for a cover of 0.52) has none, and the cloud thins in over
	// the next tenth or so, where the cut by the shape noise opens it further: about a quarter open
	// sky seen from straight above (measured so). Over some kilometres it runs from wide gaps to
	// cells grown together.
	float inward = 0.0;
	if (uLayerLook.y > 0.5) {
		float edge = 0.4 + (0.5 - uLayer.w) * 0.6 - 0.22 * (c.r - 0.5);
		cover = smoothstep(edge - 0.04, edge + 0.14, c.b);
		inward = clamp((c.b - edge + 0.04) / 0.42, 0.0, 1.0);
	}
	float rise = uLayer.y - uLayer.x;
	// Heaped cloud stands taller the deeper into its patch: a dome, not a wall. A deck's top rolls,
	// from cells half as tall as the deck to its full height, and comes down toward the lanes over
	// a good part of each cell (farther in than its cover thins), so its cells are rounded heaps,
	// not walls standing straight up from the lanes.
	float dome = sqrt(smoothstep(0.04, 0.8, cover));
	float deck = (0.5 + 0.5 * smoothstep(0.2, 0.8, mix(c.g, c2.g, 0.5))) * (0.3 + 0.7 * sqrt(inward * (2.0 - inward)));
	float heap = dome * (0.35 + 0.65 * c.g);
	// A tower is a rounded heap on a broad base, never a spire on a small cloud (and none out of a
	// deck, whose cells would make them thin columns).
	float tower = smoothstep(0.55, 0.9, c2.g) * (1.0 - uLayerLook.y);
	tower *= (2.0 - tower) * smoothstep(0.35, 0.75, cover);
	float top = uLayer.x + rise * mix(heap, deck, uLayerLook.y) + uLayer.z * tower * dome;
	// Which edge of its cloud this is (coverSide) is found only where the cloud is read closely.
	return vec4(cover, top, 0.0, c.a);
}
vec4 coverAt(vec2 xz) {
	return coverAt(xz, 0.0);
}
/**
 * Which side of its cloud this place is across the wind: 1 on the windward edge, -1 on the lee
 * edge. The cover ahead downwind against behind it: where it grows downwind, the wind meets the
 * cloud here.
 */
float coverSide(vec2 xz) {
	vec2 wind = ${windGlsl};
	if (uLayerLook.y > 0.5) {
		float ahead = textureLod(uCover, (xz + wind * 150.0) / ${COVER}.0 + uCoverOff, 0.0).b;
		float behind = textureLod(uCover, (xz - wind * 150.0) / ${COVER}.0 + uCoverOff, 0.0).b;
		return clamp((ahead - behind) * 5.0, -1.0, 1.0);
	}
	vec2 at = xz / ${(COVER / 4).toFixed(1)} + uCoverOff * 4.0 + 0.37;
	vec2 step = wind * ${(120 / (COVER / 4)).toFixed(5)};
	return clamp((textureLod(uCover, at + step, 0.0).r - textureLod(uCover, at - step, 0.0).r) * 4.0, -1.0, 1.0);
}
/** The lowest any cloud's underside comes, metres. */
float cloudFloor() {
	return uLayer.x - (uLayerLook.y > 0.5 ? 0.0 : 45.0);
}
/** Where the cloud's underside is here: a deck's is flat; heaped cloud's stands higher and lower from cloud to cloud. */
float cloudBelly(vec4 cov) {
	return uLayer.x + (uLayerLook.y > 0.5 ? 0.0 : 90.0 * (cov.x - 0.5));
}
/** Above this no cloud stands here (its billows reach a little past the local top). */
float cloudCeiling(vec4 cov) {
	return cov.y + 0.08 * (cov.y - cloudBelly(cov)) + 10.0;
}
/**
 * Set by cloudAt: how far out on its billow the last point read stands (0 deep in a crease between
 * billows, 1 on a billow's crown). Less of the sky is open to the creases, so they are darker.
 */
float cloudCrown = 1.0;
/**
 * Set by the march before a fine read: how much of the detail's wear to give (1 near by, fading to
 * 0 toward ${CLOUD_FINE} m, so no ring shows where the detail ends).
 */
float cloudFine = 1.0;
/**
 * The cloud's density at p (metres from the scene's origin), 0 to 1. cov: the weather here (coverAt).
 * \`fine\` also wears the edges with the detail noise; \`far\` is how many metres one picture
 * element spans there, so the noises are read no finer.
 */
float cloudAt(vec3 p, vec4 cov, bool fine, float far) {
	if (cov.x <= 0.0) return 0.0;
	bool deck = uLayerLook.y > 0.5;
	float belly = cloudBelly(cov);
	// How far up the cloud p is: 0 at its underside, 1 at the local top.
	float h = (p.y - belly) / max(cov.y - belly, 1.0);
	if (h <= 0.0 || h >= 1.08) return 0.0;
	// The kind of cloud's profile: a deck thickens fast above its flat underside and rounds off at
	// its top; heaped cloud is flat beneath and thins upward, so the cover cuts it into domes.
	// Each mass has its own make: two numbers drawn from its random one (smoothly, so they change
	// only where it does). The first: domed or flat-topped; the second: big billows or small knobs.
	// (Slow functions of it: across the blend at a border between masses, which runs straight,
	// a fast one would swing back and forth and draw a line along the border.)
	float make1 = cov.w;
	float make2 = 0.5 + 0.5 * sin(cov.w * 7.0 + 0.7);
	float roof = mix(0.4, 0.78, make1);
	float profile = deck
		? smoothstep(0.0, 0.12, h) * (1.0 - smoothstep(roof, 1.06, h))
		: smoothstep(0.0, 0.06, h) * (1.0 - smoothstep(roof - 0.15, 1.06, h));
	float k = uLayerShape.x;
	vec3 s = (p / ${SHAPE}.0 + vec3(uShapeOff.x, 0.0, uShapeOff.y)) * k;
	// The noise repeats every turn; shifted by how tall the cloud stands here (which changes over
	// kilometres and never repeats within the weather map), no two clouds take the same billows.
	float rise = (cov.y - uLayer.x) / max(uLayer.y - uLayer.x, 1.0);
	s += vec3(0.61, 0.23, 0.37) * rise * 1.7;
	vec4 n = textureLod(uNoise, s, log2(max(far * k / ${SHAPE / SHAPE_SIZE}.0, 1.0)));
	// The wind presses the windward side flatter (its billows less deep) and tears the lee side.
	float windward = max(cov.z, 0.0);
	float lee = max(-cov.z, 0.0);
	// The billows, cut back by the cellular octaves: cauliflower, not blobs.
	float cells = mix(n.g * 0.625 + n.b * 0.25 + n.a * 0.125, n.g * 0.2 + n.b * 0.4 + n.a * 0.4, make2);
	float billows = mix(n.r, 0.75, 0.55 * windward);
	cloudCrown = smoothstep(0.3, 0.8, billows);
	float shape = remap(billows, cells - 1.0, 1.0, 0.0, 1.0) * profile;
	// The cover takes away all but the densest part where cloud is scarce; even a full sky keeps
	// its billows' hollows.
	float c = cov.x * (deck ? 0.9 : 0.8);
	// A deck's cells narrow upward and their edges wander with height, so their sides are not
	// the walls a map drawn straight up would make.
	if (deck) c *= (1.0 - 0.3 * h) * (0.8 + 0.4 * n.b);
	// Each mass of cloud runs a little denser or thinner than the next, so they stand apart.
	float density = clamp(remap(shape, 1.0 - c, 1.0, 0.0, 1.0), 0.0, 1.0) * c * mix(0.4, 1.4, cov.w);
	if (fine && density > 0.0) {
		vec3 e = p / ${DETAIL}.0 + vec3(uDetailOff.x, 0.0, uDetailOff.y) + n.gba * 0.12;
		float lod = log2(max(far / ${DETAIL / DETAIL_SIZE}.0, 1.0));
		vec3 d = textureLod(uDetail, e, lod).rgb;
		// The lee side frays finer (not the finest octave: a third of the picture's size makes
		// that grains of light).
		float fine1 = mix(d.r * 0.625 + d.g * 0.25 + d.b * 0.125, d.r * 0.3 + d.g * 0.7, 0.7 * lee);
		// Wisps beneath, where the cloud is forming; rounded billows above.
		float wear = mix(1.0 - fine1, fine1, smoothstep(0.05, 0.35, h));
		// A deck's: deeper toward the edge of its cover, so the sides of a cloud fray.
		wear *= uLayerShape.y * (deck ? 1.6 - 0.6 * c / 0.9 : 1.0) * (1.0 - 0.6 * windward) * (1.0 + 0.5 * lee) * (1.0 - smoothstep(2.0, 4.0, lod)) * cloudFine;
		// (Held below 1: past it the remap would turn round and make the thinnest edge the densest.)
		density = clamp(remap(density, min(wear, 0.95), 1.0, 0.0, 1.0), 0.0, 1.0);
	}
	return density;
}
/** How much sunlight passes the clouds above a point of the ground. */
float cloudShadow(vec3 p, float far) {
	if (uSunDir.y < 0.02 || p.y > cloudTop()) return 1.0;
	float depth = 0.0;
	for (int i = 0; i < 4; i++) {
		float y = mix(cloudFloor(), uLayer.y, (float(i) + 0.5) / 4.0);
		if (y < p.y) continue;
		vec3 s = p + uSunDir * ((y - p.y) / uSunDir.y);
		vec4 cov = coverAt(s.xz, far);
		depth += cloudAt(s, cov, false, far);
	}
	// Each of the four looks stands for a quarter of the layer's depth, as dense as the march sees
	// it; the light let through by scattering forward keeps the shade from going black.
	float optical = depth * (uLayer.y - cloudFloor()) * 0.25 * CLOUD_SIGMA * uLayerLook.x;
	return mix(0.3, 1.0, exp(-optical * 0.15 / max(uSunDir.y, 0.25)));
}
`;

/**
 * The march along each texel's ray, into the light the clouds send (already weighed) and the share
 * of what is behind them that shows. `air` (GLSL) gives the light: uSunDir, uSkyAmbient,
 * uGroundAmbient, sunLight(), skyColour(d), and hazeColour(d) for the far cloud's haze.
 *
 * Over a scene (`open` false) it stops at the scene's distance, uScene's alpha. With `open` the
 * clouds are drawn for themselves, and far ones thin away into whatever is drawn behind them: they
 * end only on what uScene has there (in red, 1 over its distance; 0: nothing), and none come within
 * uClear (its middle from the eye, x and z, and from how far out they thin in to where they are whole).
 */
export const cloudMarchFragment = (
	air: string,
	open = false,
) => /* glsl */ `${header}
in vec2 vUv;
uniform sampler2D uScene;
${open ? "uniform vec4 uClear;" : ""}
uniform mat4 uSkyRay;
uniform vec3 uCam;
uniform float uVisibility;
uniform float uTurn;
out vec4 colour;
${air}
${cloudGlsl}
#define SIGMA (CLOUD_SIGMA * uLayerLook.x)
#define LIGHT_SIGMA (CLOUD_SIGMA * mix(uLayerLook.x * 2.0, 3.0, uLayerLook.y))
float hg(float c, float g) {
	return (1.0 - g * g) / pow(1.0 + g * g - 2.0 * g * c, 1.5);
}
/**
 * How much cloud lies between p and the sun, as optical depth (growing steps as in
 * claude-3d-worlds, MIT; see THIRD-PARTY-LICENSES.txt of this package): up to four steps, longer and longer,
 * spread a little about the sun's direction (a cone, so the light is not banded), and one look
 * farther. The near steps read the detail too.
 */
float towardSun(vec3 p, vec4 cov, float far, int steps, float jitter) {
	vec3 side = normalize(cross(uSunDir, vec3(0.0, 1.0, 0.001)));
	vec3 up = cross(side, uSunDir);
	// About 150 m in four steps near by; farther, in one step as long, so the light is the same
	// across the change. And always the one look farther. The steps read no detail: the cloud they
	// pass through is the one the eye sees, which past the edges' wear is the same.
	bool few = steps < 4;
	float ds = few ? 150.0 : 8.0;
	float grow = few ? 3.5 : 2.2;
	float s = 0.0;
	float total = 0.0;
	for (int i = 0; i < 4; i++) {
		if (i >= steps) break;
		float a = 6.2831853 * fract(jitter + float(i) * 0.618034);
		vec3 q = p + (uSunDir + (side * cos(a) + up * sin(a)) * 0.12 * float(i) / float(steps)) * (s + 0.5 * ds);
		// (The first two are within 20 m, where the weather is the same as at p.)
		total += cloudAt(q, i < 2 && !few ? cov : coverAt(q.xz, far), false, far) * ds;
		s += ds;
		ds *= grow;
	}
	vec3 q = p + uSunDir * 320.0;
	total += cloudAt(q, coverAt(q.xz, far), false, far) * 140.0;
	// The sunlight is dimmed as by a denser cloud than the eye sees through (twice as dense; a
	// deck, as one of density 3): thin enough to look into, its billows still shade one another, so
	// each reads by its sunlit crown and its shaded side.
	return total * LIGHT_SIGMA;
}
void main() {
${
	open
		? `	vec2 uv = vUv;
	float nearness = texelFetch(uScene, ivec2(uv * vec2(textureSize(uScene, 0))), 0).r;
	float scene = nearness > 0.0 ? 1.0 / nearness : 1e9;`
		: `	// The ray through the middle picture element of the three by three this texel stands for, and
	// how far off the scene is there, read from that one element (not blended with its neighbours
	// across a peak's edge): the picture's clouds are matched to the scene by the same element.
	ivec2 full = textureSize(uScene, 0);
	ivec2 mid = min(ivec2(gl_FragCoord.xy) * 3 + 1, full - 1);
	vec2 uv = (vec2(mid) + 0.5) / vec2(full);
	float scene = texelFetch(uScene, mid, 0).a;`
}
	vec3 d = normalize((uSkyRay * vec4(uv * 2.0 - 1.0, 1.0, 1.0)).xyz);
	// The cirrus behind all the rest, where the sky shows (it stands far past any ground).
	vec4 high = scene > 50000.0 ? cirrusAt(uCam, d, 0.0) : vec4(0.0);
	vec4 bare = vec4(high.rgb * high.a, 1.0 - high.a);
	float low = cloudFloor();
	float top = cloudTop() + 0.08 * (cloudTop() - uLayer.x) + 10.0;
	// Where the ray is between the layer's floor and ceiling.
	float t0 = 0.0;
	float t1 = 1e9;
	if (abs(d.y) < 1e-4) {
		if (uCam.y < low || uCam.y > top) { colour = bare; return; }
	} else {
		float a = (low - uCam.y) / d.y;
		float b = (top - uCam.y) / d.y;
		t0 = max(0.0, min(a, b));
		t1 = max(a, b);
	}
	t1 = min(t1, min(scene, 42000.0));
	if (t1 <= t0) { colour = bare; return; }
	float jitter = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))) + uTurn);
	float mu = dot(d, uSunDir);
	vec3 sun = sunLight() * 1.7;
	vec3 sky = uSkyAmbient * 1.1;
	// Beneath and in the creases: the ground's light and the sky's. Into a deck's creases, seen from
	// above, only the sky's.
	vec3 under = mix(uGroundAmbient, uSkyAmbient, 0.5);
	if (uLayerLook.y > 0.5) {
		// The light of the sky overhead, with the brightness of all the sky's: blue-grey.
		vec3 zenith = skyColour(vec3(0.0, 1.0, 0.0));
		float bright = dot(uSkyAmbient, vec3(0.3333));
		under = zenith * bright / max(dot(zenith, vec3(0.3333)), 1e-4) * 0.8;
	}
	// The two lobes, forward (the silver lining) and back, for each of the fainter scatterings.
	bool deckLight = uLayerLook.y > 0.5;
	float phases[4];
	float ecc = 1.0;
	for (int j = 0; j < 4; j++) {
		// Held below 6, so the rim round the sun is bright, not a blown-out patch.
		phases[j] = 0.6 + 0.4 * min(mix(hg(mu, 0.8 * ecc), hg(mu, -0.3 * ecc), 0.3), 6.0);
		ecc *= 0.5;
	}
${open ? "	float hidden = 0.0;" : "	vec3 haze = hazeColour(d);"}
	float T = 1.0;
	vec3 light = vec3(0.0);
	float t = t0;
	// Long strides on the cheap density until a cloud is met; then back to the last clear place and
	// short steps with the detail, until the ray has been out of cloud for a while. The jitter comes
	// in where the short steps begin: a share of one step, however far off, so what the steps
	// miss shows as an even grain the picture's own softening takes away.
	bool close = false;
	int clear = 0;
	float from = t0;
	for (int i = 0; i < 160; i++) {
		if (t >= t1 || T < 0.04) break;
		// By distance: near (to ${CLOUD_NEAR} m) the light is found in four steps toward the sun,
		// farther in one as long. The steps lengthen about 1.3 times past ${CLOUD_NEAR} m and about
		// 1.7 times past ${CLOUD_MID} m, where the noise is also read twice as blurred; each change
		// comes on over some hundreds of metres, so no ring shows. The detail wears the edges only
		// to ${CLOUD_FINE} m, fading out over the last third (past it the wear is a picture element
		// or two, and the far cloud is read from the cheap density alone).
		int band = t < ${CLOUD_NEAR}.0 ? 0 : 1;
		float longer = smoothstep(${CLOUD_MID * 0.8}.0, ${CLOUD_MID * 1.2}.0, t);
		float stretch = mix(mix(1.0, 1.3, smoothstep(${CLOUD_NEAR * 0.7}.0, ${CLOUD_NEAR * 1.3}.0, t)), 1.7, longer);
		// The short step: finer near by, but never much finer than the cloud's own grain of light
		// (a quarter of the way the light goes into its densest part; a deck is seen into farther
		// than heaped cloud, so its steps are longer).
		float near = max(4.0 + t * 0.008, 0.25 / SIGMA) * stretch;
		// The long stride: not so long that a cloud's rim or a small one is stepped over by one ray
		// and met by the next, which would break its edge up into specks. (With \`open\` shorter near by: a thin tower
		// seen from below, alone against the sky, would break up into bands.)
		float stride = ${open ? "mix(1.5, 2.5, longer)" : "2.5"} * near;
		vec3 p = uCam + d * t;
		// Metres a texel of the march spans there (it is a third of the picture's size); far off the
		// noise is read as if twice that, and toward the horizon four times: billows a texel or two
		// across would only be grains.
		// Nor finer than half a step, or which billow a step lands on would be chance.
		float far = max(t * 0.004 * (1.0 + longer + 2.0 * smoothstep(8000.0, 20000.0, t)), near * 0.5);
		vec4 cov = coverAt(p.xz, far);
${open ? "		cov.x *= smoothstep(uClear.z, uClear.w, length(p.xz - uCam.xz - uClear.xy));" : ""}
		if (!close) {
			if (p.y <= cloudCeiling(cov) && cloudAt(p, cov, false, far) > 0.0) {
				close = true;
				clear = 0;
				t = from + near * jitter;
				continue;
			}
			from = t;
			// The last look is just short of the ground, so no cloud lying against it is missed.
			t = min(t + stride, max(t1 - 0.25 * near, t + 0.5 * near));
			continue;
		}
		bool fine = t < ${CLOUD_FINE}.0;
		cloudFine = 1.0 - smoothstep(${(CLOUD_FINE * 2) / 3}.0, ${CLOUD_FINE}.0, t);
		if (fine && p.y <= cloudCeiling(cov)) cov.z = coverSide(p.xz) * cloudFine;
		float dens = cloudAt(p, cov, fine, far);
		float crown = cloudCrown;
		if (dens > 0.001) {
			clear = 0;
			float rho = dens * SIGMA;
			float tau = towardSun(p, cov, far, band == 0 ? 4 : 1, jitter);
			// Light scattered many times, as fainter, wider copies of the first (each through less
			// of the cloud): Beer's law for each.
			float energy = 0.0;
			float atten = 1.0;
			float contrib = 1.0;
			for (int j = 0; j < 4; j++) {
				energy += contrib * exp(-tau * atten) * phases[j];
				// Fine drops pass the light on many times: the fainter copies stay strong, so a thick
				// cloud glows through rather than going grey.
				atten *= 0.4;
				contrib *= deckLight ? 0.5 : 0.6;
			}
			// The powder effect: just inside a cloud's sunlit skin less light has been scattered
			// toward the eye yet, so its edges are darker and its creases lighter. Seen with the
			// sun behind, the edges glow instead.
			float powder = 1.0 - exp(-2.0 * tau - 30.0 * rho);
			// (Little of it on a deck: there it would grey the very crowns that should be white.)
			energy *= mix(1.0, powder, (deckLight ? 0.1 : 0.3) * (1.0 - mu));
			float h = clamp((p.y - cloudBelly(cov)) / max(cov.y - cloudBelly(cov), 1.0), 0.0, 1.0);
			// Skylight, more toward the top, less deep inside and down in the hollows between the
			// billows, where less of the sky is open to see.
			float open = mix(0.6, 1.0, smoothstep(0.5, 0.95, h)) * mix(0.6, 1.0, crown);
			vec3 ambient = mix(under, sky, smoothstep(0.0, 1.0, h)) * mix(0.55, 1.0, exp(-tau * 0.25)) * open * (deckLight ? 1.8 : 1.0);
			// A deck: its crowns just reach white and no farther (brighter, the picture's own range
			// would press crown and shade together into one flat white), and the creases between its
			// billows get less of the sun as well as of the sky, so the shapes stand out by shade
			// alone; even the shade stays a pale blue-grey, as cloud is white.
			vec3 lit = ambient + sun * (energy * (deckLight ? 0.56 * mix(0.55, 1.0, crown) : 0.42) + 0.02);
			// Far off, the cloud goes into the haze like the ground.
			float clearness = exp(-t / (uVisibility * 1.4));
${open ? "" : "			lit = mix(lit, haze, 1.0 - clearness);"}
			// (The last step only as far as the ground.)
			float ds = min(near, t1 - t);
			float through = exp(-rho * ds);
			// Energy-conserving: the light scattered over the step, weighed by what still comes
			// through to the eye.
${
	open
		? `			light += T * (1.0 - through) * clearness * lit;
			hidden += T * (1.0 - through) * clearness;`
		: "			light += T * (1.0 - through) * lit;"
}
			T *= through;
			t += ds;
		} else {
			// Back to long strides only out of the cheap density too, or the next stride would meet
			// the same cloud and step back again.
			if (++clear > 4 && (!fine || cloudAt(p, cov, false, far) <= 0.0)) {
				close = false;
				from = t;
			}
			t += near;
		}
	}
	float shows = ${open ? "1.0 - hidden" : "T"};
	colour = vec4(light + shows * bare.rgb, shows * bare.a);
}
`;
