/** What is of iron, brass and arched stone. Needs `streetLight` and `openings` (./house-glsl.ts). */
export const works = /* glsl */ `
/** A cast railing 'high' metres high: bars, and scrolls between them. How much of it is here. */
float ironwork(vec2 m, float high, float e) {
	vec2 q = vec2(mod(m.x, 0.56) - 0.28, m.y);
	float a = thin(min(abs(q.y - high + 0.025), abs(q.y - 0.05)), 0.022, e);
	a = max(a, thin(abs(q.y - high + 0.17), 0.009, e));
	a = max(a, thin(0.07 - abs(mod(m.x, 0.14) - 0.07), 0.008, e) * step(high * 0.62, q.y));
	a = max(a, thin(0.28 - abs(q.x), 0.013, e));
	vec2 c = vec2(abs(q.x) - 0.125, q.y - high * 0.42);
	a = max(a, thin(abs(length(c) - 0.115), 0.01, e));
	a = max(a, thin(abs(length(c - vec2(0.035, 0.0)) - 0.055), 0.008, e));
	a = max(a, thin(abs(length(vec2(q.x, q.y - high * 0.19)) - 0.085), 0.009, e));
	return max(a, thin(abs(length(vec2(q.x, q.y - high * 0.66)) - 0.05), 0.009, e));
}
/** A bridge's side: a bow under a girder, posts and rings between them. */
float trussAt(vec2 m, vec2 size, float e) {
	const float cell = 0.8;
	float t = m.x / size.x * 2.0 - 1.0;
	float bow = m.y - size.y * (1.0 - t * t) * 0.92;
	vec2 c = vec2(mod(m.x, cell) - cell * 0.5, mod(m.y, cell) - cell * 0.5);
	float a = max(thin(abs(bow), 0.09, e), thin(size.y - m.y, 0.12, e));
	a = max(a, thin(abs(c.x), 0.03, e) * step(0.0, bow));
	return max(a, thin(abs(length(c) - 0.3), 0.025, e) * step(0.35, bow));
}
/** A toothed wheel a metre across, with six spokes. Inside it is negative. */
float gearAt(vec2 p, float teeth, float turn) {
	float r = length(p);
	float a = atan(p.y, p.x) + turn;
	float rim = max(r - (0.45 + 0.035 * clamp(cos(a * teeth) * 2.4, -1.0, 1.0)), 0.33 - r);
	float spoke = max(abs(sin(a * 3.0)) * r / 3.0 - 0.028, r - 0.36);
	return min(rim, min(max(spoke, 0.05 - r), abs(r - 0.085) - 0.035));
}
/** A great fan of four blades, a metre across, ribbed as a mill's sails are. Inside it is negative. */
float vanesAt(vec2 p, float turn) {
	float r = length(p);
	float a = mod(atan(p.y, p.x) + turn, 1.5708) - 0.7854;
	vec2 q = r * vec2(cos(a), sin(a));
	float blade = max(abs(q.y - 0.02) - 0.02 - 0.11 * q.x, max(q.x - 0.49, 0.1 - q.x));
	return min(min(blade, max(abs(q.y) - 0.008, q.x - 0.49)), r - 0.04);
}
/** Wheels behind wheels before a furnace's light, m from the foot of the opening's middle: how bright it is. */
float engineAt(vec2 m, float seed, float e) {
	float lit = 0.16 + 0.95 * exp(-dot(m - vec2(0.7, 0.5), (m - vec2(0.7, 0.5)) * vec2(0.35, 0.6))) * (0.93 + 0.07 * sin(uClock * 2.3 + seed));
	for (float i = 0.0; i < 5.0; i++) {
		float size = 1.0 + 1.1 * hash(vec3(i, seed, 2.0));
		vec2 at = m - vec2(-1.75 + 0.88 * i, 0.5 + 2.0 * hash(vec3(i, seed, 5.0)));
		float teeth = floor(size * 11.0);
		lit *= mix(1.0, 0.3 + 0.08 * i, clamp(0.5 - gearAt(at / size, teeth, uClock * (mod(i, 2.0) < 0.5 ? 3.0 : -3.0) / teeth) * size / e, 0.0, 1.0));
	}
	return lit * (1.0 - 0.75 * step(abs(m.y - 1.35), 0.07)) * (1.0 - 0.75 * step(abs(abs(m.x) - 1.0), 0.06));
}
/** A lit clock, p from -1 to 1 across it: marks nobody can read as hours, two hands, and its wheels behind the glass. */
vec3 clockFace(vec2 p, vec3 brass, vec3 light, float e) {
	float r = length(p);
	float a = atan(p.y, p.x);
	vec3 col = vec3(1.0, 0.78, 0.45) * mix(0.35, 1.0, uLamps) * (1.05 - 0.3 * r);
	float wheels = 1.0 - smoothstep(0.0, e * 1.5, gearAt((p + vec2(0.0, 0.3)) * 1.6, 18.0, uClock * 0.3));
	col *= 1.0 - 0.45 * wheels;
	float mark = step(0.72, r) * step(r, 0.86) * step(abs(fract(a / 0.5236 + 0.5) - 0.5), 0.09);
	vec2 long_ = vec2(cos(1.0 - uClock * 0.02), sin(1.0 - uClock * 0.02));
	vec2 short_ = vec2(cos(2.4 - uClock * 0.0017), sin(2.4 - uClock * 0.0017));
	float hand = step(abs(p.x * long_.y - p.y * long_.x), 0.02) * step(0.0, dot(p, long_)) * step(r, 0.68);
	hand = max(hand, step(abs(p.x * short_.y - p.y * short_.x), 0.035) * step(0.0, dot(p, short_)) * step(r, 0.45));
	col = mix(col, vec3(0.09, 0.06, 0.04), max(mark, hand));
	return max(step(0.88, r), step(abs(r - 0.66), 0.015)) > 0.5 ? brass * (light + 0.4) : col;
}
/**
 * Stone with an arch through it, p from the middle of its foot: half as wide as w, springing at
 * 'spring', its stones set round it over 'ring' metres. x: how bright the stone is; y: metres to the arch.
 */
vec2 archStone(vec2 p, float w, float spring, float ring, float seed, float fine) {
	float d = opening(p, w, -9.0, spring, true);
	vec2 q = d < ring && p.y > spring
		? vec2(atan(p.y - spring, p.x) * w / 0.55, d / ring)
		: p / vec2(0.95, 0.5) + vec2(0.5 * mod(floor(p.y / 0.5), 2.0), 0.0);
	vec2 f = abs(fract(q) - 0.5);
	float bright = (0.73 + 0.4 * hash(vec3(floor(q), seed))) * (1.0 - 0.55 * step(0.46, max(f.x, f.y)) * fine);
	return vec2(bright * (d < ring * 0.5 ? 1.25 : 1.0), d);
}
/** The tube the mail goes through: round, of brass, with glass let in between its flanges, and now and then a capsule. */
vec3 tubeAt(vec3 at, float wide, float s, vec3 brass, vec3 light, vec3 face, vec3 ray) {
	float lens = mod(at.x + 0.75, 1.5) - 0.75;
	float round_ = atan(at.y - wide * 0.5, abs(at.z)) * wide * 0.5;
	float pane = length(vec2(max(abs(lens) - 0.36, 0.0), round_)) - 0.1;
	float gone = mod(s - uClock * 7.0, 37.0) - 1.0;
	float body = exp(-gone * gone / 1.2);
	vec3 r = reflect(ray, face);
	vec3 metal = brass * light + brass * 1.5 * (skyAt(r) * 0.4 + uHaze * 0.2) * pow(1.0 - abs(dot(face, ray)) * 0.6, 2.0);
	metal *= 1.0 - 0.7 * line(pane - 0.03, 0.5);
	vec3 within = mix(vec3(0.03, 0.035, 0.03) + uHaze * 0.12, vec3(1.0, 0.72, 0.38), (0.16 + 1.5 * body) * mix(0.35, 1.0, uLamps));
	vec3 col = mix(metal, within, 1.0 - smoothstep(-px, px, pane));
	return col + vec3(1.0, 0.66, 0.32) * body * 0.22 * uLamps;
}
/** Marks nobody can read, in a row on a board: wedges that hang from a line, stand on it or cross it, and drops between them. How much of them is here. */
float marksAt(vec2 m, vec2 size, float seed) {
	const float cell = 0.17;
	float id = floor(m.x / cell);
	if (m.x < 0.4 || m.x > size.x - 0.4) return 0.0;
	float pick = hash(vec3(id, seed, 2.0));
	vec2 q = vec2(mod(m.x, cell) - cell * 0.5, m.y - size.y * 0.5);
	// (Now and then a gap, as between words.)
	if (pick < 0.16) return 0.0;
	float d;
	if (pick < 0.32) d = (abs(q.x) + abs(q.y) * 0.8 - 0.035) * 0.8;
	else {
		float up = pick < 0.55 ? 1.0 : pick < 0.78 ? -1.0 : 0.0;
		float along = up == 0.0 ? abs(q.y) : q.y * up;
		float far = up == 0.0 ? 0.13 : 0.15;
		// Wide at its end, thin at the line.
		d = max(abs(q.x) - 0.008 - 0.03 * smoothstep(0.02, far, along), max(along - far, up == 0.0 ? -1.0 : -along));
	}
	return 1.0 - smoothstep(0.0, px, d);
}
`;
