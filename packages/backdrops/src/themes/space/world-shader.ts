import { grainChunk } from "./passes";

/** At most this many other worlds throw their shadow on one. */
export const CASTERS = 2;

/**
 * One world, pixel by pixel: the eye's ray meets the ball, its painted ground is turned, lit by
 * the star from where the star stands, and shaded by the other worlds and by its ring; air and
 * cloud lie over it. Everything is worked out in the world's own axes (right, up, towards the
 * eye) and in its own radius.
 *
 * GROUND: solid ground under air or none. GAS: a banded giant. Neither: a world under haze.
 */
export const worldFragment = `
uniform vec4 disc;
uniform float away;
uniform float pixel;
uniform mat3 turned;
uniform vec3 axis;
uniform vec3 light;
uniform vec3 sunlight;
uniform vec4 others[${CASTERS}];
uniform vec4 look;
uniform vec4 air;
uniform vec4 shell;
uniform vec4 ring;
uniform vec3 dust;
uniform vec3 ember;
// What the whole sky sheds on the side turned from the star, and how many small pits and cracks
// the ground has that its picture is too coarse for.
uniform vec3 gloom;
uniform vec2 marks;
uniform vec3 lamp;
// The light round its poles; and in a giant's clouds up to two thunderstorms, in the eye's axes.
uniform vec3 aurora;
uniform vec4 bolts[2];
uniform float clock;
uniform float age;
uniform sampler2D skin;
uniform sampler2D lamps;
${grainChunk}
// look: seed, relief, cloud, gloss. air: colour and depth. shell: scale height, darkening to the
// edge, the width of the picture of the ground, how far the ring opens.

// What of the star's light the other worlds leave at this place.
float unshaded(vec3 p) {
	float left = 1.0;
	for (int i = 0; i < ${CASTERS}; i++) {
		vec4 o = others[i];
		if (o.w <= 0.0) continue;
		vec3 to = o.xyz - p;
		float on = dot(to, light);
		if (on <= 0.0) continue;
		// The star is no point: the shadow's core shrinks with the distance and its edge is soft.
		float soft = 0.03 * on + 0.16 * o.w;
		left *= smoothstep(o.w * 0.92 - soft, o.w * 0.92 + soft, length(to - on * light));
	}
	return 0.04 + 0.96 * left;
}
#ifdef GROUND
// Small craters: how their walls stand to the light, and in how dark a hollow a place lies.
vec2 pits(vec3 x, vec3 towards) {
	vec3 home = floor(x - 0.5);
	vec2 sum = vec2(0.0);
	for (int i = 0; i < 8; i++) {
		vec3 cell = home + vec3(float(i & 1), float((i >> 1) & 1), float(i >> 2));
		vec4 chance = textureLod(grain, (cell + 0.5) / 64.0, 0.0);
		if (chance.a > marks.x) continue;
		vec3 off = x - cell - 0.25 - 0.5 * chance.rgb;
		float far = length(off) / (0.14 + 0.34 * chance.a * chance.a / max(marks.x * marks.x, 0.01));
		if (far > 1.5) continue;
		float wall = far < 1.0 ? -far * far : 1.6 * (1.5 - far) * smoothstep(1.0, 1.08, far);
		sum.x += dot(normalize(off), towards) * wall;
		sum.y += 1.0 - smoothstep(0.5, 1.0, far);
	}
	return sum;
}
float townLights(vec3 p) {
	return smoothstep(0.5, 1.0, noise(askew * p));
}
float crest(vec3 p) {
	return 1.0 - abs(2.0 * noise(p) - 1.0);
}
#endif
// How solid the ring is this far out: lanes of every width, and gaps where they fall for this world.
float lanes(float far, float step_) {
	float part = (far - ring.x) / (ring.y - ring.x);
	if (part <= 0.0 || part >= 1.0) return 0.0;
	float own = look.x;
	float wide = noise(vec3(far * 7.0, own, 0.5));
	float mid = noise(vec3(far * 31.0, own, 5.5));
	float thin = mix(noise(vec3(far * 97.0, own, 9.5)), 0.5, smoothstep(0.004, 0.012, step_));
	float solid = 0.12 + 0.95 * smoothstep(0.2, 0.8, 0.5 * wide + 0.3 * mid + 0.2 * thin);
	float gaps = smoothstep(0.0, 0.03, abs(part - 0.25 - 0.5 * fract(own * 0.37)))
		* smoothstep(0.0, 0.016, abs(part - 0.62 - 0.3 * fract(own * 0.71)));
	return ring.w * solid * (0.1 + 0.9 * gaps)
		* smoothstep(0.0, 0.07, part) * (1.0 - smoothstep(0.95, 1.0, part));
}
// How much more air a slanting ray passes than one straight up; finite at the horizon.
float slant(float cosine, float lowest) {
	return 1.0 / (max(cosine, 0.0) + lowest);
}
// Curtains of light round the poles, seen in the night: folds that wander and rays that come and go.
vec3 curtains(vec3 p, float towards, float mu) {
	if (aurora.r + aurora.g + aurora.b <= 0.0) return vec3(0.0);
	float night = 1.0 - smoothstep(-0.16, 0.06, towards);
	float pole_ = abs(p.y);
	if (night <= 0.0 || pole_ < 0.86) return vec3(0.0);
	float round_ = atan(p.z, p.x);
	float fold = 0.011 * sin(round_ * 3.0 + clock * 0.12) + 0.03 * (noise(vec3(p.xz * 7.0, clock * 0.035)) - 0.5);
	float off = pole_ - 0.948 + fold;
	// Sharp along the side towards the equator, drawn out towards the pole.
	float sheet = off < 0.0 ? exp(-square(off / 0.008)) : exp(-off / 0.016);
	float rays = 0.3 + 0.95 * noise(vec3(p.xz * 46.0, clock * 0.09))
		* (0.35 + 1.1 * noise(vec3(p.xz * 5.0 + 9.0, clock * 0.05)));
	// Looked at along the ground there is more of it before the eye.
	float glow = sheet * rays * night * min(1.9, 0.8 + 0.4 / max(mu, 0.25));
	// Where the folds lie over one another it comes near its brightest, and never over it.
	return aurora * (1.0 - exp(-glow));
}
vec4 over(vec4 top, vec4 under) {
	return top + under * (1.0 - top.a);
}
void main() {
	vec2 d = (at - disc.xy) / disc.z;
	// The ray from the eye, which stands \`away\` from the middle on the third axis.
	vec3 u = normalize(vec3(d / sqrt(away * away - 1.0), -1.0));
	float flat_ = length(u.xy);
	// How near the ray comes to the middle: 1 at the edge.
	float reach = away * flat_;
	float root = sqrt(max(0.0, 1.0 - reach * reach));
	float hit = away * -u.z - root;
	vec3 n = vec3(u.xy * hit, away * flat_ * flat_ - u.z * root);
	float mu = root;
	float edge = pixel / disc.z;
	float H = shell.x;
	float depth = air.a;
	vec3 loses = air.rgb / max(max(air.r, air.g), max(air.b, 0.001));
	float lowest = sqrt(H * 0.6366198);
	float twilight = sqrt(2.0 * H);
	// The way up where the ray grazes the world: a near world's edge leans towards the eye.
	vec3 rim = vec3(u.xy / max(flat_, 0.00001) * -u.z, flat_);
	// Air and dust throw light mostly the way it was going: with the star behind them they shine.
	float behind = max(0.0, dot(u, light));
	float ahead = 0.6 + 0.7 * pow(behind, 5.0) + 1.9 * pow(behind, 30.0);
	vec4 whole = vec4(0.0);

	#ifdef RINGED
	// The ring's plane goes through the middle; the world stands between its two halves.
	vec4 near_ = vec4(0.0);
	float tilt = dot(u, axis);
	float cross_ = -away * axis.z / (abs(tilt) < 0.0001 ? 0.0001 : tilt);
	vec3 q = vec3(u.xy * cross_, away + u.z * cross_);
	float far = length(q);
	if (cross_ > 0.0 && far > ring.x && far < ring.y) {
		float solid = lanes(far, edge / max(0.08, abs(axis.z)));
		float on = dot(q, light);
		float open_ = on < 0.0 ? smoothstep(0.96, 1.03, length(q - on * light)) : 1.0;
		open_ *= unshaded(q);
		// The side the star shines on throws its light back; through the other it comes thinned,
		// so that there the thin lanes are bright and the dense ones dark.
		float same = step(0.0, dot(light, axis) * axis.z);
		float lifted = mix(1.5 * (1.0 - solid * 0.85), 0.9, same);
		float shine = lifted * (0.5 + 0.5 * smoothstep(0.0, 0.25, abs(dot(light, axis))))
			* (1.0 + 1.5 * pow(behind, 5.0));
		vec4 part = vec4(dust * (sunlight * shine * open_ + gloom), 1.0) * solid;
		if (cross_ < hit || reach > 1.0) near_ = part;
		if (reach > 1.0 && cross_ > away) { whole = part; near_ = vec4(0.0); }
	}
	#endif

	#ifdef GROUND
	if (depth > 0.0 && reach > 1.0 - edge && reach < 1.0 + H * 9.0) {
		// Above the edge the eye looks along the air: a thin band, brightest at the ground, lit where
		// the star stands over that part of the edge and all round where it stands behind.
		float above = max(0.0, reach - 1.0);
		float along = depth * sqrt(6.2831853 / H) * exp(-above / H);
		float up = dot(rim, light);
		vec3 through = exp(-depth * loses * slant(up + twilight * 0.6, lowest));
		float band = (1.0 - exp(-along)) * smoothstep(-twilight * 1.5, twilight + 0.2, up);
		vec4 glow = vec4(air.rgb * sunlight * through * band * ahead, (1.0 - exp(-along * 0.5)) * 0.6);
		whole = over(glow, whole);
	}
	if (reach < 1.0 + edge) {
	#else
	// A world of cloud has no hard edge: the cloud thins out, and thin haze stands over it.
	float above = max(0.0, reach - 1.0);
	if (reach < 1.0 + H * 9.0) {
	#endif
		if (reach >= 1.0) n = rim;
		vec3 p = turned * n;
		float towards = dot(n, light);
		float north = asin(clamp(p.y, -1.0, 1.0));
		float across = max(cos(north), 0.05);
		float round_ = atan(p.z, p.x) * 0.15915494 + 0.5;
		float seen = unshaded(n);
		#ifdef RINGED
		// The ring's shadow: from this place back along the light to the ring's plane.
		float rise = dot(light, axis);
		float back = -dot(n, axis) / (abs(rise) < 0.02 ? 0.02 : rise);
		if (back > 0.0) seen *= 1.0 - 0.85 * lanes(length(n + back * light), edge * 2.0);
		#endif
		// The size of a pixel on the ball here: detail finer than two of them is left out.
		float grainSize = edge / max(mu, 0.12);
		#ifdef GAS
		// Each latitude drifts at its own pace.
		round_ += (noise(vec3(p.y * 9.0 + look.x, 2.0, 7.0)) - 0.5) * 0.008 * age * 0.15915494 * 2.0;
		#endif
		vec2 where = vec2(round_, north * 0.31830989 + 0.5);
		// Where the picture meets itself the step across would span all of it.
		vec2 sx = dFdx(where);
		vec2 sy = dFdy(where);
		float half_ = fract(where.x + 0.5);
		float ax = dFdx(half_);
		float ay = dFdy(half_);
		if (abs(ax) < abs(sx.x)) sx.x = ax;
		if (abs(ay) < abs(sy.x)) sy.x = ay;
		if (reach >= 1.0) { sx = vec2(0.0); sy = vec2(0.0); }
		vec4 ground = textureGrad(skin, where, sx, sy);
		vec3 paint = ground.rgb;
		vec3 body;
	#ifdef GROUND
		vec3 up = p;
		vec3 sunward = turned * light;
		if (look.y > 0.0) {
			// The ground's own slope, east and north, tips the light: hills and craters cast shade.
			vec3 east = normalize(vec3(-p.z, 0.0, p.x) + vec3(0.0, 0.0, 0.0001));
			float stepUp = 3.0 / shell.z;
			float stride = min(1.5 / shell.z / across, 0.02);
			float byEast = (textureGrad(skin, where + vec2(stride, 0.0), sx, sy).a
				- textureGrad(skin, where - vec2(stride, 0.0), sx, sy).a) / (stride * 12.566371 * across);
			float byNorth = (textureGrad(skin, where + vec2(0.0, stepUp), sx, sy).a
				- textureGrad(skin, where - vec2(0.0, stepUp), sx, sy).a) / (stepUp * 6.2831853);
			vec3 slope = byEast * east + byNorth * cross(east, p);
			up = normalize(p - look.y * slope);
		}
		// Seen near, the picture is too coarse: ridges, cracks and small craters down to the size of
		// a pixel are added to it, each lit along the way the light falls. Not where night hides them.
		vec3 fall = sunward - p * dot(sunward, p);
		fall /= max(length(fall), 0.05);
		float relit = 0.0;
		float wetness = look.w > 0.5 ? smoothstep(0.5, 0.515, ground.a) : 1.0;
		float often = 34.0;
		float share = 0.5;
		bool lightOn = towards > -0.02 && seen > 0.02 && wetness > 0.0;
		vec3 bend = lightOn ? (grains(p * 9.0 + look.x).gba - 0.5) * 1.6 : vec3(0.0);
		for (int i = 0; i < 3 && lightOn; i++) {
			float shows = (1.0 - smoothstep(0.14, 0.4, often * grainSize)) * wetness;
			if (shows <= 0.0) break;
			vec3 q_ = p * often + bend * (1.0 + float(i)) + look.x;
			vec4 four = grains(q_);
			float here = 1.0 - abs(2.0 * four.r - 1.0);
			relit += share * shows * (here - crest(q_ + fall * 0.3)) * 2.1;
			paint *= 1.0 + share * shows * 0.6 * (four.g - 0.5);
			often *= 3.1;
			share *= 0.7;
		}
		// Cracks of an ice crust, as Europa's: long nearly straight lines that cross each other, with
		// a pale ridge on both sides. Each family runs its own way and fades out here and there.
		if (marks.y > 0.0 && lightOn) {
			float sway = 0.9 * (noise(p * 2.3 + look.x) - 0.5) + 0.16 * (noise(p * 9.0 + look.x) - 0.5)
				+ 0.03 * (noise(p * 41.0) - 0.5);
			for (int i = 0; i < 4; i++) {
				float n_ = float(i);
				vec3 course = normalize(sin(vec3(1.7, 4.1, 2.9) * (n_ + 1.0) + look.x));
				float often_ = 3.0 + n_ * 2.3;
				float off_ = abs(fract(dot(p, course) * often_ + sway + n_ * 0.37) - 0.5) / often_;
				float here_ = smoothstep(0.42, 0.62, noise(p * 3.1 + n_ * 7.0 + look.x));
				float thick = max(0.0028 - n_ * 0.0004, grainSize * 1.1);
				float strong = here_ * marks.y * min(1.0, 0.0026 / thick);
				paint *= 1.0 - 0.42 * strong * (1.0 - smoothstep(0.35 * thick, thick, off_));
				paint *= 1.0 + 0.1 * strong * smoothstep(thick, 1.6 * thick, off_) * (1.0 - smoothstep(1.8 * thick, 3.2 * thick, off_));
			}
		}
		if (marks.x > 0.0 && lightOn) {
			float close = 1.0 - smoothstep(0.004, 0.011, grainSize);
			vec2 hollow = close > 0.0 ? pits(p * 38.0 + look.x * 1.7, fall) * close : vec2(0.0);
			relit += hollow.x * 1.5;
			paint *= 1.0 - 0.1 * min(hollow.y, 1.0);
		}
		float veil = 0.0;
		float veilLit = 1.0;
		float shaded = 1.0;
		if (look.z > 0.0) {
			// Cloud: large systems that curl, torn finer and finer; it drifts over the ground.
			float slow = clock * 0.0016;
			vec3 high = vec3(p.x * cos(slow) + p.z * sin(slow), p.y, p.z * cos(slow) - p.x * sin(slow));
			vec3 pull = grains(high * 2.4 + look.x).gba - 0.5;
			vec3 curl = grains(high * 7.0 + pull * 1.7 + look.x).gba - 0.5;
			vec3 c = high * vec3(4.2, 5.8, 4.2) + pull * 0.95 + curl * 0.5 + look.x;
			vec3 lee = (sunward - p * dot(sunward, p)) * 0.05;
			float fine = 1.0 - smoothstep(0.003, 0.01, grainSize);
			float finest = 1.0 - smoothstep(0.0008, 0.0025, grainSize);
			// Large banks say where there is cloud; billows of every size break them up. The billows
			// are hardly drawn out: bent as much as the banks they would run into streaks.
			vec3 torn = askew * high * vec3(19.0, 24.0, 19.0) + pull * 1.6 + curl * 0.5 + look.x;
			vec3 puffs = askew * high * 131.0 + curl * 0.8 + look.x;
			float banks = fbm(c);
			float raw = 0.64 * banks + 0.36 * fbm(torn)
				+ 0.085 * (noise(puffs) - 0.5) * fine + 0.05 * (noise(askew * puffs * 2.6) - 0.5) * finest;
			float toSun = 0.64 * banks + 0.36 * fbm(torn + lee * 9.0)
				+ 0.085 * (noise(puffs + lee * 14.0) - 0.5) * fine;
			// As on Earth there is most cloud at the equator and in the two belts of storms.
			float belts = 0.07 * cos(p.y * 9.0) - 0.03;
			float thin = 0.57 - 0.27 * look.z;
			veil = smoothstep(thin, thin + 0.17, raw + belts);
			veil *= 0.96 * (0.5 + 0.5 * veil);
			shaded = 1.0 - 0.5 * smoothstep(thin, thin + 0.2, toSun + belts);
			veilLit = clamp(0.96 + (raw - toSun) * 3.4, 0.6, 1.16);
		}
		// The lower the star stands over a place, the longer the shade of its hills.
		float hills = clamp(1.0 + ((dot(up, sunward) - towards) * 1.2 + relit * 0.1 * (1.0 - veil) * step(0.001, look.y))
			/ (0.3 + max(towards, 0.0)), 0.1, 1.6);
		float day;
		vec3 reaching = sunlight;
		vec3 kept = vec3(1.0);
		vec3 glow = vec3(0.0);
		if (depth <= 0.0) {
			// Bare rock, as the Moon: almost as bright at its edge as in its middle
			// (Lommel-Seeliger), and night begins at a hard line.
			float lit = max(towards, 0.0);
			day = min(1.35, 2.0 * lit / (lit + mu + 0.0001)) * smoothstep(0.0, 0.03, towards);
		} else {
			// The ground darkens towards the edge as it is lit and seen more aslant (Minnaert), and
			// the light comes down through the air and goes back through it to the eye.
			day = pow(max(towards, 0.0), shell.y) * pow(max(mu, 0.05), shell.y - 1.0);
			reaching = sunlight * exp(-depth * loses * slant(towards, lowest));
			float sight = depth * slant(mu, lowest);
			kept = exp(-sight * loses);
			vec3 sky = sunlight * exp(-depth * loses * slant(towards + twilight, lowest));
			glow = air.rgb * sky * (1.0 - exp(-sight)) * smoothstep(-twilight, 0.3, towards) * ahead * seen;
		}
		day *= hills * seen;
		// Cloud tops stand above most of the air that reddens the light.
		vec3 lofty = mix(reaching, sunlight * smoothstep(-0.05, 0.3, towards), 0.6);
		body = paint * shaded * (1.0 - veil) * (reaching * 1.62 * day + gloom)
			+ vec3(0.86) * veilLit * veil * (lofty * 1.5 * day + gloom);
		float facing = smoothstep(-0.1, 0.4, towards);
		if (look.w > 0.0) {
			// The star's own image: sharp on open water, a wide dull sheen on ice.
			float wet = look.w > 0.5 ? (1.0 - smoothstep(0.5, 0.515, ground.a)) * (1.0 - veil) : 1.0;
			float mirror = max(dot(n, normalize(light - u)), 0.0);
			body += reaching * seen * pow(mirror, look.w > 0.5 ? 260.0 : 12.0) * wet * look.w * 0.34 * facing;
		}
		// Molten rock shows in the dark, and the towns light up as night falls on them.
		body += ember * ground.a * ground.a * (1.0 - 0.85 * facing);
		if (lamp.r + lamp.g + lamp.b > 0.0) {
			float night = 1.0 - smoothstep(-0.14, 0.06, towards);
			// Seen near, a town is many small lights and not one patch.
			float town = textureGrad(lamps, where, sx, sy).r;
			float near = 1.0 - smoothstep(0.003, 0.008, grainSize);
			// However large the world shows, each is a few pixels wide and soft: finer or harder ones
			// would come and go from pixel to pixel as it turns.
			float coarse = max(0.0, log2(grainSize * 460.0 * 5.5));
			float pitch = 460.0 * exp2(-floor(coarse));
			float lights = mix(townLights(p * pitch), townLights(p * pitch * 0.5), fract(coarse));
			town *= mix(1.0, (0.12 + 0.8 * lights) * smoothstep(0.04, 0.3, town), near);
			body += lamp * town * night * (1.0 - 0.7 * veil) * 3.4;
		}
		body = body * kept + glow + curtains(p, towards, mu);
		float solid = 1.0 - smoothstep(1.0 - edge, 1.0 + edge, reach);
		whole = over(vec4(body, 1.0) * solid, whole);
	}
	#else
		#ifdef GAS
		// What the picture is too coarse for: streaks drawn out along the bands and curls between
		// them, down to the size of a pixel.
		float turn_ = round_ * 6.2831853;
		vec3 s = vec3(cos(turn_) * across, p.y * 5.0, sin(turn_) * across);
		vec3 pull = grains(s * 5.0 + look.x).gba - 0.5;
		float detail = 0.0;
		float often = 9.0;
		float share = 0.5;
		for (int i = 0; i < 4; i++) {
			float shows = 1.0 - smoothstep(0.15, 0.4, often * 5.0 * grainSize);
			if (shows > 0.0)
				detail += share * shows * (noise(s * often + pull * (2.6 + float(i)) + look.x) - 0.5);
			often *= 2.3;
			share *= 0.72;
		}
		paint *= 1.0 + detail * 0.95;
		paint = mix(paint, paint.brg * 0.5 + paint * 0.5, clamp(-detail * 0.35, 0.0, 0.2));
		#else
		// Smooth, with faint streaks and a hood over each pole.
		vec3 s = vec3(p.x, p.y * 6.0, p.z);
		float streaks = 0.6 * noise(s * 4.0 + look.x) + 0.4 * noise(s * 11.0 + look.x + 7.0);
		float hood = smoothstep(0.72, 0.9, abs(p.y) + 0.05 * (streaks - 0.5));
		paint *= 1.0 + 0.11 * (streaks - 0.5) - 0.07 * hood;
		float grit = 1.0 - smoothstep(0.004, 0.012, grainSize);
		paint *= 1.0 + 0.05 * (noise(s * 37.0 + look.x) - 0.5) * grit;
		#endif
		// The cloud tops darken towards the edge; past the edge of night the high haze still glows.
		float day = pow(max(towards, 0.0), shell.y) * pow(max(mu, 0.09), shell.y - 0.72);
		vec3 reaching = sunlight * exp(-depth * 0.55 * loses * slant(towards, lowest * 1.6));
		float dusk = smoothstep(-twilight * 1.3, 0.25, towards);
		float sight = 1.0 - exp(-depth * slant(mu, lowest * 1.6));
		body = paint * (reaching * 1.5 * day * seen + gloom);
		body = mix(body, air.rgb * reaching * dusk * seen * ahead * 0.62, sight * 0.62);
		body += curtains(p, towards, mu) * exp(-above / (0.5 * H));
		#ifdef GAS
		// Lightning deep in the clouds: they swell with light from within, and nothing is seen to strike.
		for (int i = 0; i < 2; i++) {
			vec3 off = n - bolts[i].xyz;
			float far_ = dot(off, off);
			if (bolts[i].w <= 0.0 || far_ > 0.06) continue;
			body += vec3(0.62, 0.68, 0.86) * bolts[i].w * exp(-far_ / 0.0055)
				* (0.3 + 0.7 * noise(s * 11.0 + pull * 3.0 + look.x));
		}
		#endif
		// The same air on both sides of the edge: no step where the cloud ends.
		float h = above / H;
		#ifdef GAS
		float cloud = 1.0 - exp(-3.6 * exp(-h / 0.45));
		#else
		// Haze thins out more slowly than cloud tops do.
		float cloud = 1.0 - exp(-3.6 * exp(-h / 0.8));
		#endif
		float veils = 0.34 * exp(-square((h - 1.6) / 0.7)) + 0.2 * exp(-square(h - 3.3))
			+ 0.1 * exp(-square((h - 5.4) / 1.3));
		vec4 skinned = vec4(body, 1.0) * cloud;
		vec3 hazy = air.rgb * sunlight * dusk * seen * ahead * 0.5;
		whole = over(vec4(hazy * veils * step(0.0, h), veils * 0.5) * (1.0 - cloud) + skinned, whole);
	}
	#endif
	#ifdef RINGED
	whole = over(near_, whole);
	#endif
	result = whole * disc.w;
}`;
