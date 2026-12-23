const precision = `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif`;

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
		float canyon = pow(max(0.0, 1.0 - abs(2.0 * layers(w * 0.9 + 17.0, 0.5) - 1.0)), 16.0) * part;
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
		// Streaks of thinner haze along the winds, broken and of every width.
		float streak = layers(vec3(w.x * 1.1, p.y * 9.0 + 0.6 * swirl, w.z * 1.1) + 21.0, 0.55);
		colour *= 0.74 + 0.5 * smoothstep(0.28, 0.72, streak);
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
	// The picture holds heights in 256 steps: strewn a little, they never show as contour lines.
	vec3 lot = fract(gl_FragCoord.xyx * 0.1031);
	lot += dot(lot, lot.yzx + 33.33);
	float strewn = fract((lot.x + lot.y) * lot.z) - 0.5;
	gl_FragColor = vec4(clamp(colour, 0.0, 1.0), clamp(extra + strewn / 255.0, 0.0, 1.0));
}`;
