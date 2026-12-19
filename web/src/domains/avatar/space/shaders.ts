import { STAR_DEPTH } from "./voyage";
import { WORLD_COUNT } from "./systems";

const precision = `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif`;

const noise = `
float hash(vec3 p) {
	p = fract(p * 0.3183099 + 0.1);
	p *= 17.0;
	return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}
float noise(vec3 x) {
	vec3 i = floor(x);
	vec3 f = fract(x);
	f = f * f * (3.0 - 2.0 * f);
	return mix(
		mix(mix(hash(i), hash(i + vec3(1, 0, 0)), f.x),
			mix(hash(i + vec3(0, 1, 0)), hash(i + vec3(1, 1, 0)), f.x), f.y),
		mix(mix(hash(i + vec3(0, 0, 1)), hash(i + vec3(1, 0, 1)), f.x),
			mix(hash(i + vec3(0, 1, 1)), hash(i + vec3(1, 1, 1)), f.x), f.y),
		f.z);
}
float fbm(vec3 p) {
	float sum = 0.0;
	float share = 0.5;
	for (int i = 0; i < 4; i++) {
		sum += share * noise(p);
		p = p * 2.03 + vec3(1.7);
		share *= 0.5;
	}
	return sum;
}`;

/**
 * A star is a point while coasting and a streak at speed: `tail` is 0 at its head and 1 at the
 * end of the streak, which lies farther from the viewer.
 */
export const starVertex = `
attribute vec4 star;
attribute float tail;
uniform float travel;
uniform float streak;
uniform float warp;
uniform float pixels;
uniform vec2 lens;
varying vec4 shade;
void main() {
	float depth = mod(star.z - travel, ${STAR_DEPTH}.0);
	float part = depth / ${STAR_DEPTH}.0;
	vec2 place = star.xy / (depth + 1.0 + tail * streak) * lens;
	gl_Position = vec4(place, 0.0, 1.0);
	float near = 1.0 - part;
	// A star comes out of the dark far away and is gone before it reaches the viewer.
	float show = (1.0 - smoothstep(0.9, 1.0, part)) * smoothstep(0.0, 0.03, part);
	float bright = (0.3 + 0.7 * star.w * star.w) * (0.5 + 0.5 * near);
	vec3 warm = mix(vec3(0.75, 0.82, 1.0), vec3(1.0, 0.9, 0.78), fract(star.w * 7.3));
	// At speed every star is the same pale blue.
	vec3 colour = mix(warm, vec3(0.72, 0.82, 1.0), warp);
	shade = vec4(colour, 1.0) * bright * show * (1.0 - 0.85 * tail) * (1.0 + 0.6 * warp);
	// Never white, not even the head of a near star's streak.
	shade = min(shade, vec4(0.85));
	gl_PointSize = min(pixels * (1.3 + 2.4 * near * star.w), 12.0 * pixels);
}`;

export const starFragment = `${precision}
uniform float dotted;
varying vec4 shade;
void main() {
	float soft = dotted > 0.5 ? 1.0 - smoothstep(0.15, 0.5, length(gl_PointCoord - 0.5)) : 1.0;
	gl_FragColor = shade * soft;
}`;

export const screenVertex = `
attribute vec2 corner;
uniform float aspect;
varying vec2 at;
void main() {
	// Across and up in half heights, from the middle of the area.
	at = corner * vec2(aspect, 1.0);
	gl_Position = vec4(corner, 0.0, 1.0);
}`;

export const skinVertex = `
attribute vec2 corner;
varying vec2 uv;
void main() {
	uv = corner * 0.5 + 0.5;
	gl_Position = vec4(corner, 0.0, 1.0);
}`;

/**
 * One world's whole surface, painted once into a picture that is laid round the globe: across is
 * the way round, up is from pole to pole. The colour is the ground as it is in plain light; the
 * fourth value is the height of the ground (or, on a world of volcanoes, how brightly its vents glow).
 * Where people live, the built-up ground is greyer, and a second picture holds the lights of the
 * same towns for the night side ("towns": how many, and which picture: 0 the ground, 1 the lights).
 * This is worked out with care, because it is done once for a world and not for every frame.
 */
export const skinFragment = `${precision}
varying vec2 uv;
uniform float kind;
uniform vec3 paintA;
uniform vec3 paintB;
uniform vec3 paintC;
uniform vec3 paintD;
uniform vec4 shapeA;
uniform vec4 shapeB;
uniform vec2 shapeC;
uniform vec2 towns;
vec3 hash33(vec3 p) {
	p = fract(p * vec3(0.1031, 0.1030, 0.0973));
	p += dot(p, p.yxz + 33.33);
	return fract((p.xxy + p.yxx) * p.zyx) * 2.0 - 1.0;
}
float grain(vec3 x) {
	vec3 i = floor(x);
	vec3 f = fract(x);
	vec3 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
	float a = dot(hash33(i), f);
	float b = dot(hash33(i + vec3(1, 0, 0)), f - vec3(1, 0, 0));
	float c = dot(hash33(i + vec3(0, 1, 0)), f - vec3(0, 1, 0));
	float d = dot(hash33(i + vec3(1, 1, 0)), f - vec3(1, 1, 0));
	float e = dot(hash33(i + vec3(0, 0, 1)), f - vec3(0, 0, 1));
	float g = dot(hash33(i + vec3(1, 0, 1)), f - vec3(1, 0, 1));
	float h = dot(hash33(i + vec3(0, 1, 1)), f - vec3(0, 1, 1));
	float k = dot(hash33(i + vec3(1, 1, 1)), f - vec3(1, 1, 1));
	return clamp(0.5 + 0.62 * mix(
		mix(mix(a, b, u.x), mix(c, d, u.x), u.y),
		mix(mix(e, g, u.x), mix(h, k, u.x), u.y), u.z), 0.0, 1.0);
}
// Six layers, each finer than the last; "rough" is how much each finer layer still counts.
float layers(vec3 p, float rough) {
	float sum = 0.0;
	float share = 1.0;
	float whole = 0.0;
	for (int i = 0; i < 6; i++) {
		sum += share * grain(p);
		whole += share;
		p = p * 2.03 + vec3(3.1, 1.7, 5.3);
		share *= rough;
	}
	return sum / whole;
}
// Sharp crests where the layers cross their middle: mountain chains, dunes.
float crests(vec3 p) {
	float sum = 0.0;
	float share = 1.0;
	float whole = 0.0;
	for (int i = 0; i < 5; i++) {
		float crest = 1.0 - abs(2.0 * grain(p) - 1.0);
		sum += share * crest * crest;
		whole += share;
		p = p * 2.1 + vec3(1.3, 4.7, 2.9);
		share *= 0.5;
	}
	return sum / whole;
}
// The place itself pulled about, so that nothing stays round or straight.
vec3 pulled(vec3 p, float amount) {
	return p + amount * (vec3(
		layers(p + 11.3, 0.5), layers(p + 27.1, 0.5), layers(p + 43.7, 0.5)) - 0.5) * 2.0;
}
// The nearest of the points scattered through space: how far it is, and a number of its own.
vec2 nearest(vec3 x) {
	vec3 i = floor(x);
	vec3 f = fract(x);
	float best = 8.0;
	float own = 0.0;
	for (int a = -1; a <= 1; a++) {
		for (int b = -1; b <= 1; b++) {
			for (int c = -1; c <= 1; c++) {
				vec3 cell = vec3(float(a), float(b), float(c));
				vec3 point = hash33(i + cell) * 0.5 + 0.5;
				vec3 away = cell + point - f;
				float far = dot(away, away);
				if (far < best) {
					best = far;
					own = point.x;
				}
			}
		}
	}
	return vec2(sqrt(best), own);
}
// Craters of three sizes: a bowl below the ground with a raised rim. "struck" is the share of
// places that were hit; "ray" comes back as the pale dust thrown out round the fresh ones.
// Every crater near a place counts, not the nearest alone: the ground has no step between two.
float craters(vec3 p, float seed, float struck, out float ray) {
	float dent = 0.0;
	float depth = 0.5;
	float size = 3.0;
	ray = 0.0;
	for (int i = 0; i < 3; i++) {
		vec3 x = p * size + seed + float(i) * 17.0;
		vec3 home = floor(x);
		vec3 f = fract(x);
		for (int a = -1; a <= 1; a++) {
			for (int b = -1; b <= 1; b++) {
				for (int c = -1; c <= 1; c++) {
					vec3 next = vec3(float(a), float(b), float(c));
					vec3 point = hash33(home + next) * 0.5 + 0.5;
					float there = step(1.0 - struck, fract(point.x * 7.31)) * depth;
					// No crater reaches further than its neighbouring cell: 2.2 of at most 0.42.
					float from = length(next + point - f) / (0.2 + 0.22 * point.x);
					float bowl = from < 1.0 ? (smoothstep(0.0, 1.0, from) - 1.0) * 0.6 : 0.0;
					float rim = exp(-(from - 1.0) * (from - 1.0) * 16.0) * 0.3
						* (1.0 - smoothstep(1.3, 1.6, from));
					dent += there * (bowl + rim);
					ray += there * exp(-(from - 1.05) * (from - 1.05) * 6.0)
						* (1.0 - smoothstep(1.7, 2.2, from)) * step(0.6, point.x);
				}
			}
		}
		depth *= 0.55;
		size *= 2.3;
	}
	return dent;
}
// How built-up a place is: cities scattered through the regions where people gathered, each a
// bright core, the larger the more crowded the region; smaller towns between them; a faint spread
// of suburbs; and the grain of the streets. "suits" is how well the ground suits building, and
// decides where towns stand; "many" is how much of it is taken.
float settled(vec3 p, float seed, float suits, float many) {
	if (suits <= 0.0 || many <= 0.0) return 0.0;
	float region = smoothstep(0.38, 0.62, layers(p * 1.7 + seed + 101.0, 0.5));
	float share = many * suits * (0.1 + 0.9 * region);
	vec2 city = nearest(p * 24.0 + seed * 1.7 + 7.0);
	float size = 0.1 + 0.3 * fract(city.y * 5.3) * share;
	float core = step(1.0 - share * 0.9, fract(city.y * 13.7))
		* (1.0 - smoothstep(size * 0.2, size, city.x * (0.8 + 0.4 * grain(p * 90.0 + seed))));
	vec2 town = nearest(p * 66.0 + seed * 2.3 + 40.0);
	float small = step(1.0 - share * 0.85, fract(town.y * 17.1))
		* (1.0 - smoothstep(0.03, 0.1 + 0.12 * fract(town.y * 3.1), town.x));
	float built = max(core, 0.6 * small)
		+ 0.15 * share * smoothstep(0.55, 0.8, grain(p * 45.0 + seed + 3.0));
	built *= 0.55 + 0.6 * grain(p * 260.0 + seed);
	// Nothing is built on the water or the ice beside a town.
	return clamp(built * smoothstep(0.0, 0.2, suits), 0.0, 1.0);
}
void main() {
	float around = (uv.x - 0.5) * 6.2831853;
	float north = (uv.y - 0.5) * 3.1415927;
	vec3 p = vec3(cos(north) * cos(around), sin(north), cos(north) * sin(around));
	float seed = shapeC.y;
	float caps = shapeC.x;
	vec3 q = p * shapeA.x + seed;
	vec3 colour;
	float extra = 0.5;
	// How well the ground suits towns: none on the cloud worlds.
	float suits = 0.0;
	if (kind < 0.5) {
		// Earth. Seas, dark in the deep and paler on the shelf; land that rises from the shore to
		// mountain chains; ice at the poles and on the heights near them.
		vec3 w = pulled(q, shapeA.y);
		float height = layers(w, shapeA.w);
		float shore = shapeA.z;
		float land = smoothstep(shore, shore + 0.012, height);
		float rise = clamp((height - shore) / (1.0 - shore) * 2.4, 0.0, 1.0);
		rise = clamp(rise * (0.5 + 0.9 * crests(w * 2.3 + 5.0)), 0.0, 1.0);
		// The climate goes by latitude: forest at the equator, desert either side of it, forest
		// again, then cold bare ground. The weather of each place shifts the borders.
		float far = abs(p.y);
		float rain = (0.5 + 0.5 * cos(far * 9.5)) * (1.0 - smoothstep(0.7, 0.95, far))
			+ 0.9 * (layers(q * 0.8 + 31.0, 0.5) - 0.5);
		vec3 ground = mix(mix(paintC, vec3(0.5), 0.25), paintB, smoothstep(0.2, 0.7, rain));
		ground = mix(ground, paintC * 0.7 + 0.12, smoothstep(0.4, 0.8, rise));
		ground *= 0.86 + 0.28 * layers(w * 6.0, 0.55);
		vec3 water = mix(paintA * 0.72, paintA * 1.2, smoothstep(shore - 0.06, shore, height));
		colour = mix(water, ground, land);
		float cold = far + 0.2 * (layers(q * 2.0 + 3.0, 0.5) - 0.5) + 0.14 * rise * land;
		float ice = smoothstep(1.0 - caps - 0.06, 1.0 - caps, cold);
		colour = mix(colour, paintD, smoothstep(1.0 - caps, 1.04 - caps, cold));
		extra = 0.5 + 0.5 * rise * land;
		// People build on low land, most of all along the coasts, and not on the ice.
		float coast = 1.0 - smoothstep(shore + 0.01, shore + 0.09, height);
		suits = land * (1.0 - smoothstep(0.25, 0.65, rise)) * (1.0 - ice) * (0.45 + 0.55 * coast);
	} else if (kind < 1.5) {
		// Mars. Bright dust in two shades, wide darker regions of bare rock, craters, white caps
		// with ragged edges, and a canyon or two where a long break crosses one part of the world.
		vec3 w = pulled(q, shapeA.y);
		float height = layers(w, shapeA.w);
		float rock = 1.0 - smoothstep(shapeA.z - 0.04, shapeA.z + 0.04,
			layers(pulled(q * 0.55 + 9.0, 0.6), 0.5) + 0.12 * (height - 0.5));
		colour = mix(paintA, paintC, smoothstep(0.35, 0.7, layers(w * 1.7 + 4.0, 0.5)));
		colour = mix(colour, paintB, rock * 0.8);
		colour *= 0.9 + 0.2 * layers(w * 7.0, 0.55);
		float part = smoothstep(0.6, 0.68, layers(q * 0.5 + 40.0, 0.5));
		float canyon = pow(1.0 - abs(2.0 * layers(w * 0.9 + 17.0, 0.5) - 1.0), 16.0) * part;
		float ray;
		float dent = craters(p, seed, shapeB.w, ray);
		colour = mix(colour, paintD, canyon * 0.7);
		colour = mix(colour, vec3(0.86), smoothstep(1.0 - caps, 1.03 - caps,
			abs(p.y) + 0.14 * (height - 0.5)) * step(0.001, caps));
		extra = 0.5 + 0.22 * (height - 0.5) - 0.2 * canyon + 0.7 * dent;
		// Domes stand on the level plains, away from the caps and out of the canyons.
		suits = (1.0 - smoothstep(0.75, 0.9, abs(p.y))) * (1.0 - canyon) * (1.0 - 0.6 * rock);
	} else if (kind < 2.5) {
		// Io. Sulphur plains in yellow and orange, paler where frost lies; dark vents scattered
		// over them, dark flows running out of some, and round a few the ring of what they threw out.
		vec3 w = pulled(q, shapeA.y);
		colour = mix(paintA, paintB, smoothstep(0.35, 0.65, layers(w, shapeA.w)));
		colour = mix(colour, paintD, smoothstep(0.56, 0.72, layers(q * 0.7 + 21.0, 0.5)) * 0.7);
		colour *= 0.88 + 0.24 * layers(w * 6.0, 0.55);
		vec2 vent = nearest(pulled(p * (3.0 + 3.0 * shapeA.z) + seed, 0.25));
		float open = step(0.65 - shapeB.z, fract(vent.y * 5.3));
		float wide = 0.08 + 0.18 * fract(vent.y * 9.7);
		float pit = (1.0 - smoothstep(wide * 0.7, wide, vent.x)) * open;
		// The ring of fallout is uneven, and stays well inside the vent's own neighbourhood.
		float out_ = (vent.x * (0.8 + 0.4 * layers(w * 3.0 + 60.0, 0.5)) - min(wide * 1.8, 0.26))
			/ (wide * 0.6);
		float fall = exp(-out_ * out_ * 2.0) * step(0.72, fract(vent.y * 3.1)) * open;
		float flow = smoothstep(0.6, 0.68, layers(w * 2.5 + 3.0, 0.55))
			* (1.0 - smoothstep(wide, wide * 3.2, vent.x)) * open;
		colour = mix(colour, paintB * vec3(1.15, 0.75, 0.6), fall * 0.6);
		colour = mix(colour, paintC, max(pit, flow * 0.75));
		// Half the vents are open to the molten rock below: those glow in the dark.
		extra = pit * step(0.5, fract(vent.y * 7.9));
		// Mines keep away from the vents and the fallout round them.
		suits = smoothstep(wide * 2.5, wide * 4.0, vent.x) * (1.0 - fall);
	} else if (kind < 3.5) {
		// Europa, Enceladus, Pluto. Pale mottled ice with regions that something has stained
		// red-brown; faint fractures that wander and cross, more of them in the stained regions;
		// on some worlds smooth bright plains of fresh frost; a few craters. The ground is nearly
		// level: none of it casts shade worth seeing.
		vec3 w = pulled(q, shapeA.y);
		float height = layers(w, shapeA.w);
		colour = mix(paintA, paintB, smoothstep(0.3, 0.7, height));
		float stained = smoothstep(shapeA.z, shapeA.z + 0.14, layers(q * 0.6 + 13.0, 0.55));
		colour = mix(colour, paintC, 0.5 * stained * (0.4 + 0.6 * layers(w * 5.0, 0.6)));
		vec3 run = pulled(p * shapeB.x + seed, 0.6);
		float one = grain(run * vec3(1.0, 0.35, 1.0)) + 0.3 * (grain(run * 2.3 + 5.0) - 0.5);
		float two = grain(run.zxy * vec3(0.4, 1.7, 1.7) + 9.0) + 0.3 * (grain(run * 2.9 + 15.0) - 0.5);
		float cracks = clamp(pow(max(0.0, 1.0 - abs(2.0 * one - 1.0)), 26.0)
			+ 0.6 * pow(max(0.0, 1.0 - abs(2.0 * two - 1.0)), 22.0), 0.0, 1.0)
			* (0.3 + 0.7 * stained) * smoothstep(0.35, 0.6, layers(q * 1.3 + 50.0, 0.5));
		colour = mix(colour, paintC, cracks * shapeB.y);
		float plains = smoothstep(0.78 - shapeB.z, 0.81 - shapeB.z,
			layers(pulled(q * 0.45 + 70.0, 0.4), 0.5)) * step(0.001, shapeB.z);
		colour = mix(colour, paintD, plains * 0.85);
		float ray;
		float dent = craters(p, seed, shapeB.w, ray) * (1.0 - plains);
		colour = mix(colour, paintD, clamp(ray * 2.0, 0.0, 1.0) * (1.0 - plains));
		colour = mix(colour, paintD, smoothstep(1.0 - caps, 1.05 - caps, abs(p.y) + 0.1 * (height - 0.5)));
		extra = 0.5 + 0.12 * (height - 0.5) * (1.0 - plains) + 0.6 * dent;
		suits = (1.0 - smoothstep(0.7, 0.88, abs(p.y))) * (1.0 - cracks);
	} else if (kind < 4.5) {
		// The Moon, Mercury. Bare rock: rough ground, wide dark plains, and craters of every size
		// with pale dust round the fresh ones.
		float height = layers(pulled(q, shapeA.y), shapeA.w);
		float plain = 1.0 - smoothstep(shapeA.z - 0.05, shapeA.z + 0.05, layers(q * 0.45 + 9.0, 0.5));
		float ray;
		float dent = craters(p, seed, shapeB.w, ray);
		colour = mix(paintA, paintB, smoothstep(0.35, 0.7, height));
		colour = mix(colour, paintC, plain * 0.85);
		colour = mix(colour, paintD, clamp(ray * 2.2, 0.0, 1.0));
		extra = 0.5 + 0.25 * (height - 0.5) * (1.0 - 0.7 * plain) + dent;
		// On the dark level plains, as the first bases on the Moon would be.
		suits = 0.35 + 0.65 * plain;
	} else if (kind < 5.5) {
		// Jupiter, Saturn. Pale zones and darker belts of uneven width that the weather bends;
		// along the belts the cloud is torn into streaks and curls; ovals of storm lie in the
		// bands, each with a pale collar; the poles are duller.
		float weather = layers(p * vec3(2.0, 5.0, 2.0) * shapeA.x + seed, 0.5) - 0.5;
		float y = p.y + shapeB.y * 0.1 * weather * (1.0 - p.y * p.y);
		float band = 0.65 * grain(vec3(y * shapeB.x, seed, 3.0))
			+ 0.35 * grain(vec3(y * shapeB.x * 2.7, seed + 9.0, 1.0));
		float shade = smoothstep(0.36, 0.64, band);
		float streaks = layers(vec3(p.x * 4.0, y * 46.0, p.z * 4.0) + seed, 0.55) - 0.5;
		float curls = layers(pulled(vec3(p.x * 5.0, y * 14.0, p.z * 5.0) + seed, 0.7), 0.55) - 0.5;
		shade = clamp(shade + streaks * 0.22 + curls * 0.3 * (1.0 - shade), 0.0, 1.0);
		colour = shade < 0.5
			? mix(paintB, paintA, shade * 2.0) : mix(paintA, paintC, shade * 2.0 - 1.0);
		colour = mix(colour, paintB * 0.9, smoothstep(0.75, 0.98, abs(p.y)) * 0.6);
		vec2 storm = nearest(vec3(p.x, y * 2.6, p.z) * shapeB.w + seed);
		float there = step(1.0 - shapeB.z, storm.y);
		colour = mix(colour, paintC, (1.0 - smoothstep(0.2, 0.3, storm.x)) * there * 0.5);
		colour = mix(colour, paintD, (1.0 - smoothstep(0.12, 0.2, storm.x)) * there * 0.8);
	} else {
		// Uranus, Neptune, Titan, Venus. A world under haze: soft swirls, faint bands, and now and
		// then a spot.
		vec3 w = pulled(q * 0.6, shapeA.y * 1.5);
		float swirl = layers(w, 0.45);
		float band = grain(vec3(p.y * shapeB.x, seed, 0.0));
		colour = mix(paintA, paintB, smoothstep(0.38, 0.62, 0.5 * swirl + 0.5 * band));
		colour = mix(colour, paintC, smoothstep(0.5, 0.75, layers(w * 2.0 + 8.0, 0.5)) * 0.6);
		vec2 spot = nearest(vec3(p.x, p.y * 1.8, p.z) * shapeB.w + seed);
		colour = mix(colour, paintD,
			(1.0 - smoothstep(0.12, 0.34, spot.x)) * step(1.0 - shapeB.z, spot.y) * 0.6);
	}
	float built = settled(p, seed, suits, towns.x);
	if (towns.y > 0.5) {
		gl_FragColor = vec4(vec3(built), 1.0);
		return;
	}
	// Seen from space a city is a grey smudge, its streets and roofs too small to tell apart.
	float grey = dot(colour, vec3(0.3, 0.45, 0.25));
	colour = mix(colour, vec3(grey * 0.62 + 0.07), built * 0.75);
	gl_FragColor = vec4(clamp(colour, 0.0, 1.0), clamp(extra, 0.0, 1.0));
}`;

const worlds = Array.from({ length: WORLD_COUNT }, (_, i) => i);

/**
 * The clouds of gas, the sun and the worlds, drawn over the stars: the clouds and the sun add
 * their light, a world covers what is behind it. Each world's ground comes from its painted
 * picture; this only turns it, lights it and lays cloud and air over it.
 */
export const systemFragment = `${precision}
varying vec2 at;
uniform vec2 frame;
uniform float clock;
uniform float present;
uniform vec3 hazeNear;
uniform vec3 hazeFar;
uniform vec4 hazeSeed;
uniform vec3 sun;
uniform vec4 sunColour;
uniform float sunSize;
uniform vec4 sunExtra;
uniform vec3 sunlight;
uniform vec4 sight;
uniform float sightTurn;
uniform vec3 sightNear;
uniform vec3 sightFar;
${worlds
	.map(
		(i) => `uniform vec4 globe${i};
uniform vec4 form${i};
uniform vec4 ring${i};
uniform vec4 look${i};
uniform vec4 air${i};
uniform vec2 shell${i};
uniform vec3 ember${i};
uniform vec3 dust${i};
uniform vec3 lamp${i};
uniform sampler2D skin${i};
uniform sampler2D lamps${i};`,
	)
	.join("\n")}
${noise}
vec3 turn(vec3 n, float lean, float spin) {
	float c = cos(lean);
	float s = sin(lean);
	n = vec3(c * n.x + s * n.y, c * n.y - s * n.x, n.z);
	c = cos(spin);
	s = sin(spin);
	return vec3(c * n.x + s * n.z, n.y, c * n.z - s * n.x);
}
// How solid the ring is this far from the world's middle: lanes of dust and one or two gaps,
// where they fall for this world alone.
float lanes(float far, vec4 r, float own) {
	float part = (far - r.x) / (r.y - r.x);
	if (part <= 0.0 || part >= 1.0) return 0.0;
	return r.w * (0.4 + 0.6 * noise(vec3(far * 34.0, own, 0.0)))
		* (0.15 + 0.85 * smoothstep(0.0, 0.035, abs(part - fract(own * 0.37)))
			* smoothstep(0.0, 0.02, abs(part - fract(own * 0.71 + 0.3))))
		* smoothstep(0.0, 0.06, part) * (1.0 - smoothstep(0.94, 1.0, part));
}
// How much more air the eye or the light passes through, slanting at this cosine, than straight
// up: for a thin shell round a sphere it stays finite at the horizon (about sqrt(pi / 2H)).
float slant(float cosine, float lowest) {
	return 1.0 / (max(cosine, 0.0) + lowest);
}
// g: centre, radius, how much shows. f: turning, lean, relief, cloud. r: the ring. k: the air's
// depth (0: no air), seed and one step across and up the painted picture. air: the colour the air
// scatters, and how the surface shines (1: its water mirrors the star; less: all of it has a dull
// sheen; 0: not at all). h: how fast the air thins with height, and how the top darkens to the edge.
// lamp: the colour of the towns' lights on the night side, black where nobody lives; lamps: where
// the lights are.
void world(vec4 g, vec4 f, vec4 r, vec4 k, vec4 air, vec2 h, vec3 ember, vec3 dust, vec3 lamp,
	sampler2D skin, sampler2D lamps, inout vec3 colour, inout float cover) {
	if (g.w <= 0.0) return;
	vec2 d = (at - g.xy) / g.z;
	float span = dot(d, d);
	float reach = sqrt(span);
	// The light comes from the system's star, from where it shows.
	vec3 light = normalize(vec3(sun.xy - g.xy, sun.z));
	// The ring lies in a plane through the world's middle and turns with the world: its axis is
	// the world's own, leaned towards the viewer.
	vec3 axis = vec3(-sin(f.y) * cos(r.z), cos(f.y) * cos(r.z), sin(r.z));
	// About a pixel and a half, in this world's own radius.
	float edge = 1.5 / (g.z * frame.y);
	float depth = k.x;
	// The colours the air takes out of light that passes through it: most of its own colour.
	vec3 loses = air.rgb / max(max(air.r, air.g), max(air.b, 0.001));
	// The air at the horizon, and how far past the edge of night its upper part still sees the star.
	float lowest = sqrt(h.x * 0.6366198);
	float twilight = sqrt(2.0 * h.x);
	if (depth > 0.0 && reach > 1.0 - edge && reach < 1.0 + h.x * 6.0) {
		// Above the edge the eye looks along the air, through far more of it than from above: a
		// thin band against space, brightest at the ground and fading over a few scale heights,
		// lit where the star stands over that part of the edge, and in the colour the light has
		// left after its own way through the air.
		float above = max(0.0, reach - 1.0);
		float along = depth * sqrt(6.2831853 / h.x) * exp(-above / h.x);
		vec3 edgeUp = vec3(d / max(reach, 0.0001), 0.0);
		float over = dot(edgeUp, light);
		vec3 through = exp(-depth * loses * slant(over, lowest));
		float band = (1.0 - exp(-along)) * smoothstep(-twilight, twilight + 0.25, over);
		colour += air.rgb * sunlight * through * band * g.w * 0.9;
		cover = max(cover, (1.0 - exp(-along * 0.5)) * g.w * 0.6);
	}
	if (reach < 1.0 + edge) {
		vec3 n = vec3(d, sqrt(max(0.0, 1.0 - span)));
		vec3 p = turn(n, f.y, f.x);
		vec3 sunward = turn(light, f.y, f.x);
		float north = asin(clamp(p.y, -1.0, 1.0));
		vec2 where = vec2(atan(p.z, p.x) * 0.15915494 + 0.5, north * 0.31830989 + 0.5);
		vec4 ground = texture2D(skin, where);
		vec3 up = p;
		if (f.z > 0.0) {
			// The ground's own slope, east and north, tips the light: hills and craters cast shade.
			float across = max(cos(north), 0.05);
			vec3 east = normalize(vec3(-p.z, 0.0, p.x) + vec3(0.0, 0.0, 0.0001));
			// Near a pole the picture is squeezed: the step east is widened to cover the same ground.
			float stride = min(k.z / across, 0.02);
			float byEast = (texture2D(skin, where + vec2(stride, 0.0)).a - ground.a)
				/ (stride * 6.2831853 * across);
			float byNorth = (texture2D(skin, where + vec2(0.0, k.w)).a - ground.a)
				/ (k.w * 3.1415927);
			up = normalize(p - f.z * (byEast * east + byNorth * cross(east, p)));
		}
		vec3 paint = ground.rgb;
		// A large world shows more than its picture holds: fine grain keeps it from looking smooth.
		if (g.z > 0.7 && f.z > 0.0) paint *= 0.94 + 0.12 * noise(p * 70.0 + k.y);
		float veil = 0.0;
		float shaded = 1.0;
		if (f.w > 0.0) {
			// Cloud turns a little faster than the ground and drifts by itself.
			vec3 high = turn(n, f.y, f.x * 1.25 + 1.0) * vec3(3.0, 4.6, 3.0) + k.y
				+ vec3(0.0, clock * 0.003, 0.0);
			float thin = 0.66 - 0.32 * f.w;
			// As on Earth there is most cloud at the equator and in the two belts of storms.
			float belts = 0.07 * cos(p.y * 9.0) - 0.03;
			veil = smoothstep(thin, thin + 0.18, fbm(high) + belts) * 0.85;
			// The cloud that stands between a place and the star throws its shade on the ground.
			vec3 lee = turn(light, f.y, f.x * 1.25 + 1.0) * vec3(3.0, 4.6, 3.0) * 0.035;
			shaded = 1.0 - 0.45 * smoothstep(thin, thin + 0.18, fbm(high + lee) + belts);
		}
		float towards = dot(p, sunward);
		float facing = smoothstep(-0.1, 0.4, towards);
		// Ground that leans to the star is brighter and ground that leans away darker; the lower
		// the star stands over a place, the longer the shade of its hills.
		float hills = clamp(1.0 + (dot(up, sunward) - towards) * 1.3 / (0.45 + max(towards, 0.0)), 0.3, 1.5);
		float view = max(n.z, 0.0);
		float day;
		vec3 reaching = sunlight;
		vec3 seen = vec3(1.0);
		vec3 glow = vec3(0.0);
		if (depth <= 0.0) {
			// Bare rock in empty space, as the Moon: its dust throws the light back towards where it
			// came from, so the disc is almost as bright at its edge as in its middle
			// (Lommel-Seeliger), and night begins at a hard line: no air carries light past it.
			float lit = max(towards, 0.0);
			day = min(1.35, 2.0 * lit / (lit + view + 0.0001)) * smoothstep(0.0, 0.015, towards);
		} else {
			// A world with air: the ground (or the top of the cloud) darkens towards the edge, as it
			// is lit and seen more and more aslant (Minnaert).
			day = pow(max(towards, 0.0), h.y) * pow(max(view, 0.05), h.y - 1.0);
			// The star's light comes down through the air: dimmer and redder the lower it stands.
			reaching = sunlight * exp(-depth * loses * slant(towards, lowest));
			// What leaves the ground passes the air again on its way to the eye, most aslant at the edge.
			float sight = depth * slant(view, lowest);
			seen = exp(-sight * loses);
			// The air itself scatters the light in its colour, the more the more of it the eye looks
			// through. Its upper part still sees the star a little past the edge of night, in the
			// red that is left of the light at the end of its long way through the air.
			float above = smoothstep(-twilight, 0.3, towards);
			vec3 sky = sunlight * exp(-depth * loses * slant(towards + twilight, lowest));
			glow = air.rgb * sky * (1.0 - exp(-sight)) * above * 0.95;
		}
		day *= hills;
		if (r.w > 0.0) {
			// The ring's shadow: follow the light back from this place to the ring's plane.
			float slant_ = dot(light, axis);
			float back = -dot(n, axis) / (abs(slant_) < 0.02 ? 0.02 : slant_);
			if (back > 0.0) day *= 1.0 - 0.8 * lanes(length(n + back * light), r, k.y);
		}
		vec3 body = mix(paint * shaded, vec3(0.9), veil) * reaching * (0.015 + 1.45 * day);
		if (air.w > 0.0) {
			// The star's own image: sharp on open water, a wide dull sheen on ice.
			float wet = air.w > 0.5
				? (1.0 - smoothstep(0.5, 0.515, ground.a)) * (1.0 - veil) : 1.0;
			float mirror = max(dot(n, normalize(light + vec3(0.0, 0.0, 1.0))), 0.0);
			body += reaching * pow(mirror, air.w > 0.5 ? 70.0 : 10.0) * wet * air.w * 0.7 * facing;
		}
		// Molten rock shows in the dark.
		body += ember * ground.a * ground.a * (1.0 - 0.85 * facing);
		// The towns light up as night falls on them, dimmed where cloud lies over them.
		if (lamp.r + lamp.g + lamp.b > 0.0) {
			float night = 1.0 - smoothstep(-0.14, 0.06, towards);
			body += lamp * texture2D(lamps, where).r * night * (1.0 - 0.8 * veil) * 2.2;
		}
		body = body * seen + glow;
		// Bright places roll off softly towards white and never reach it.
		body = 1.0 - exp(-body * 1.35);
		float solid = (1.0 - smoothstep(1.0 - edge, 1.0 + edge, reach)) * g.w;
		colour = mix(colour, body, solid);
		cover = mix(cover, 1.0, solid);
	}
	if (r.w > 0.0 && reach < r.y) {
		// Where this pixel meets the ring's plane.
		float plane = -(axis.x * d.x + axis.y * d.y) / axis.z;
		vec3 q = vec3(d, plane);
		float far = length(q);
		// Behind the world the ring is hidden.
		if (far > r.x && far < r.y && (span > 1.0 || plane > 0.0)) {
			float solid = lanes(far, r, k.y) * g.w;
			// The world's shadow falls across the far side of the ring.
			float along = dot(q, light);
			vec3 off = q - along * light;
			float shadow = along < 0.0 ? smoothstep(0.9, 1.05, length(off)) : 1.0;
			colour = mix(colour, dust * sunlight * (0.08 + 0.72 * shadow), solid);
			cover = mix(cover, 1.0, solid);
		}
	}
}
void main() {
	vec2 from = at - sun.xy;
	float away = length(from);
	// The gas between the stars: two layers of cloud in the system's two colours, brighter and
	// in the star's colour where the star's light reaches it.
	vec3 where = vec3(at * 0.9, 0.0) + hazeSeed.xyz + vec3(clock * 0.002, 0.0, clock * 0.001);
	float thick = smoothstep(0.36, 0.8, fbm(where));
	float thin = smoothstep(0.4, 0.9, fbm(where * 2.3 + 11.0));
	vec3 colour = (hazeNear * thick * 0.3 + hazeFar * thin * (0.12 + 0.3 * thick)) * hazeSeed.w * present
		* (1.0 + sunColour.rgb * 2.2 * exp(-away * 2.2));
	float cover = 0.0;
	// What stands at the system's heart (sunExtra.x): a star, a red dwarf that flares slowly,
	// a white dwarf, a neutron star whose beams turn, or a black hole lit by its disc. Together
	// they roll off and never reach white, and none of them flickers.
	float kind = sunExtra.x;
	if (kind > 3.5) {
		// A black hole: a shadow no light leaves, a thin bright ring where light bends round it,
		// and a tilted disc of gas falling in, brighter on the side that turns towards the
		// viewer and hotter towards the shadow. No whole-sky bending: the disc and the ring
		// alone are worked out, and the worlds are lit by the disc's colour from its place.
		float tc = cos(sunExtra.y);
		float ts = sin(sunExtra.y);
		vec2 q = vec2(tc * from.x + ts * from.y, tc * from.y - ts * from.x);
		vec2 squashed = vec2(q.x, q.y / 0.36);
		float dr = length(squashed) / sunSize;
		float ang = atan(squashed.y, squashed.x);
		float flow = fbm(vec3(vec2(cos(ang), sin(ang)) * (1.2 + dr * 0.25),
			dr * 1.1 - clock * sunExtra.z * 3.0 + hazeSeed.x));
		float band = smoothstep(1.3, 1.6, dr) * (1.0 - smoothstep(2.7, 3.4, dr));
		// The side of the disc that turns towards the viewer is the brighter one, and which
		// side that is follows the way the disc turns.
		float towards = clamp(-q.x / max(length(q), 0.0001), -1.0, 1.0)
			* sign(sunExtra.z);
		float doppler = 1.0 + 0.6 * towards;
		float heat = mix(1.2, 0.5, smoothstep(1.3, 3.4, dr));
		vec3 discLight = sunColour.rgb * (0.55 + 0.7 * flow) * doppler * heat * band;
		float ring = exp(-pow((away / sunSize - 1.12) * 5.0, 2.0))
			* (0.7 + 0.6 * abs(from.y) / max(away, 0.0001));
		// The far side of the disc, bent by the hole's gravity: it shows as an arc over the
		// top of the shadow and a thinner one under it, textured like the disc itself and
		// brighter on the same side. This is the one piece of lensing that is drawn.
		float lensR = length(vec2(from.x, from.y * 0.85)) / sunSize;
		float arcAngle = atan(from.y, from.x);
		float arcFlow = 0.55 + 0.65 * fbm(vec3(
			vec2(cos(arcAngle), sin(arcAngle)) * 2.2,
			clock * sunExtra.z * 2.0 + hazeSeed.x
		));
		float arcSide = 0.72 + 0.28 * (from.y / max(away, 0.0001));
		vec3 arc = sunColour.rgb * arcFlow * arcSide * doppler
			* exp(-pow((lensR - 1.34) * 3.0, 2.0));
		colour += (discLight * 1.5 + sunColour.rgb * ring * 1.3 + arc * 1.5) * present;
		float shadow = 1.0 - smoothstep(sunSize * 0.92, sunSize * 1.02, away);
		colour = mix(colour, vec3(0.0), shadow * present * 0.98);
		cover = max(cover, shadow * present);
	} else {
		// The star: its disc, a little darker towards its edge and nearly white at its middle; the
		// light that swells round it; a wide uneven glow; and four thin spikes, as a telescope
		// shows a bright star, turned differently in every system.
		float flare = kind > 0.5 && kind < 1.5
			? 0.82 + 0.3 * (0.5 + 0.5 * sin(clock * 0.06 + sunExtra.y))
			: 1.0;
		float disc = (1.0 - smoothstep(sunSize * 0.92, sunSize * 1.08, away))
			* (0.6 + 0.4 * sqrt(max(0.0, 1.0 - away * away / (sunSize * sunSize))))
			// Seen large, its face is not even: it seethes slowly.
			* (0.9 + 0.2 * fbm(vec3(from / sunSize * 3.0, clock * 0.05 + hazeSeed.z)));
		float rays = 0.7 + 0.3 * noise(vec3(from / max(away, 0.0001) * 2.5, clock * 0.03 + hazeSeed.x));
		float swell = 0.6 * exp(-away * away / (sunSize * sunSize * 4.0));
		float glow = sunSize * 1.8 / (away + sunSize * 1.2) * exp(-away * 1.1) * rays;
		float c = cos(hazeSeed.y);
		float s = sin(hazeSeed.y);
		vec2 arm = abs(vec2(c * from.x + s * from.y, c * from.y - s * from.x)) / sunSize;
		float spikes = 0.45 * (exp(-arm.x * 9.0 - arm.y * 0.16) + exp(-arm.y * 9.0 - arm.x * 0.16));
		colour += mix(sunColour.rgb, vec3(1.0), 0.55 * disc) * present * flare
			* (1.0 - exp(-(disc * 2.2 + (swell + glow) * sunExtra.w + spikes)));
		if (kind > 2.5) {
			// A neutron star: its radiation shows as a faint wind nebula round it, and its
			// two beams are not solid searchlights but streams of particles hurrying out
			// along its magnetic axis. The beams turn only slowly with the star — its real
			// spin is far too fast to show — and nothing blinks.
			float nebula = exp(-away * away / 0.012)
				* (0.45 + 0.55 * fbm(vec3(from * 9.0, clock * 0.02 + hazeSeed.x)));
			colour += sunColour.rgb * nebula * 0.16 * present;
			float ba = sunExtra.y + clock * sunExtra.z;
			float bc = cos(ba);
			float bs = sin(ba);
			vec2 beamAt = vec2(bc * from.x + bs * from.y, bc * from.y - bs * from.x);
			float along = abs(beamAt.x);
			// The stream widens a little as it leaves, and each grain runs outward.
			float width = 0.01 + along * 0.05;
			float grains = smoothstep(
				0.6,
				0.9,
				noise(vec3(
					beamAt.x * 34.0 - sign(beamAt.x) * clock * 2.0,
					beamAt.y * 34.0,
					hazeSeed.x * 7.0
				))
			);
			float beam = exp(-pow(beamAt.y / width, 2.0))
				* (1.0 - smoothstep(0.2, 0.45, along));
			colour += sunColour.rgb * grains * beam * 1.2 * present;
		}
	}
	// A far sight behind everything, where this system has one. Neither turns in any way
	// that can be seen: a galaxy is too far and too slow, and a nebula only drifts.
	if (sight.w > 0.5 && sight.w < 1.5) {
		// A galaxy: a bright heart, two arms winding out of it, grain and dust between,
		// leaning as it lies to the view. Warm at the heart, blue-grey at the rim.
		vec2 gd = at - sight.xy;
		float gc = cos(sightTurn);
		float gs = sin(sightTurn);
		vec2 gq = vec2(gc * gd.x + gs * gd.y, gc * gd.y - gs * gd.x);
		vec2 ge = vec2(gq.x, gq.y / 0.55);
		float gr = length(ge) / sight.z;
		float gang = atan(ge.y, ge.x);
		float arms = 0.5 + 0.5 * sin(gang * 2.0 - log(gr + 0.06) * 5.0 + hazeSeed.x);
		float body = exp(-gr * 2.0)
			* (0.3 + 0.7 * smoothstep(0.15, 0.9, arms * 0.65
				+ 0.35 * fbm(vec3(ge / sight.z * 3.0, hazeSeed.y))))
			* (0.7 + 0.55 * noise(vec3(at * 130.0, hazeSeed.x)));
		vec3 gcol = mix(sightNear, sightFar, smoothstep(0.08, 0.95, gr));
		float core = exp(-gr * gr * 16.0);
		colour += (gcol * body * 0.85 + vec3(0.85) * core * 0.5) * present;
	} else if (sight.w > 1.5) {
		// A bipolar nebula: two lobes thrown off either way from a small bright star,
		// blue near the star and warm where they end, with filaments in the gas.
		vec2 nd = at - sight.xy;
		float nc = cos(sightTurn);
		float ns = sin(sightTurn);
		vec2 nq = vec2(nc * nd.x + ns * nd.y, nc * nd.y - ns * nd.x);
		vec2 lobeAt = vec2(
			nq.x / (sight.z * 0.55),
			(abs(nq.y) - sight.z * 0.48) / (sight.z * 0.52)
		);
		float lobe = exp(-dot(lobeAt, lobeAt) * 2.0)
			* (0.5 + 0.75 * fbm(vec3(nq / sight.z * 4.0, hazeSeed.x)));
		vec3 ncol = mix(sightFar, sightNear, smoothstep(0.05, 0.85, abs(nq.y) / sight.z));
		float heart = exp(-dot(nd, nd) / (sight.z * sight.z * 0.004));
		colour += (ncol * lobe * 1.1 + vec3(0.85) * heart * 0.55) * present;
	}
${worlds
	.map(
		(i) =>
			`	world(globe${i}, form${i}, ring${i}, look${i}, air${i}, shell${i}, ember${i}, dust${i}, lamp${i}, skin${i}, lamps${i}, colour, cover);`,
	)
	.join("\n")}
	// A grain too fine to see keeps the wide glows from showing as steps.
	colour += (hash(vec3(gl_FragCoord.xy, 1.0)) - 0.5) / 160.0;
	gl_FragColor = vec4(max(colour, 0.0), cover);
}`;

/** The tunnel between two systems: pale blue streaks and cloud rushing out of the middle. */
export const tunnelFragment = `${precision}
varying vec2 at;
uniform float clock;
uniform float tunnel;
${noise}
void main() {
	float reach = length(at) + 0.0001;
	vec2 around = at / reach;
	float depth = 0.45 / reach + clock * 2.6;
	float streaks = noise(vec3(around * 9.0, depth * 0.22));
	streaks *= streaks;
	float cloud = fbm(vec3(around * 2.2, depth * 0.7));
	float body = 0.55 * cloud + 0.75 * streaks;
	vec3 colour = mix(vec3(0.04, 0.09, 0.22), vec3(0.6, 0.72, 0.88), smoothstep(0.15, 0.95, body));
	// The far end is a soft light, never white.
	colour += vec3(0.42, 0.52, 0.68) * exp(-reach * 3.2) * 0.6;
	colour *= 0.55 + 0.45 * smoothstep(0.0, 0.5, reach);
	// Where the streaks meet they would pinch into a knot: the light at the far end covers it.
	colour = mix(colour, vec3(0.5, 0.6, 0.76), 1.0 - smoothstep(0.0, 0.16, reach));
	gl_FragColor = vec4(min(colour, vec3(0.85)) * tunnel, tunnel);
}`;

export const debrisVertex = `
attribute vec2 corner;
uniform float aspect;
uniform vec4 spot;
uniform vec2 along;
varying vec2 q;
void main() {
	// In the piece's own radii: along its way, where it is drawn out, and across.
	q = corner * vec2(1.0 + spot.w, 1.0);
	vec2 offset = (along * q.x + vec2(-along.y, along.x) * q.y) * spot.z;
	gl_Position = vec4(spot.xy + offset / vec2(aspect, 1.0), 0.0, 1.0);
}`;

/**
 * One piece of debris: a rock with an outline and a surface of its own, lit from the system's
 * star and drawn out along its way by its speed.
 */
export const debrisFragment = `${precision}
varying vec2 q;
uniform vec4 body;
uniform float soft;
uniform vec3 tint;
uniform vec3 shine;
${noise}
void main() {
	// Every place along the streak has seen the piece pass.
	vec2 p = vec2(q.x - clamp(q.x, -body.x, body.x), q.y);
	float c = cos(body.y);
	float s = sin(body.y);
	vec2 r = vec2(c * p.x + s * p.y, c * p.y - s * p.x);
	float far = length(r);
	float rim = 0.55 + 0.4 * noise(vec3(r / max(far, 0.0001) * 1.6, body.z));
	float inside = 1.0 - smoothstep(rim - soft, rim, far);
	float rise = sqrt(max(0.0, 1.0 - far * far / (rim * rim)));
	vec3 n = normalize(vec3(r / rim + (noise(vec3(r * 3.0, body.z + 7.0)) - 0.5) * 0.9, rise + 0.25));
	// Back from the piece's own turning to the way it flies, where the light is given.
	n.xy = vec2(c * n.x - s * n.y, s * n.x + c * n.y);
	float day = clamp(dot(n, normalize(shine)), 0.0, 1.0);
	vec3 colour = tint * length(shine) * (0.75 + 0.5 * noise(vec3(r * 5.0, body.z + 3.0)))
		* (0.04 + 0.96 * day);
	float solid = inside * body.w / (1.0 + body.x * 0.7);
	gl_FragColor = vec4(min(colour, vec3(0.9)) * solid, solid);
}`;
