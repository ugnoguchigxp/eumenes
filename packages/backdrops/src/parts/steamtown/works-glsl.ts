/** What is of iron, brass and arched stone. Needs `streetLight` and `stonework`. */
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
/**
 * Every two and a half minutes all the wheels of the town run fast together for eight seconds, as
 * though one engine drove them all: how many such runs there have been, and how far the last has gone.
 */
float runs() {
	float t = uClock / 150.0;
	return floor(t) + smoothstep(0.0, 8.0 / 150.0, fract(t));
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
		lit *= mix(1.0, 0.3 + 0.08 * i, clamp(0.5 - gearAt(at / size, teeth, (uClock * 3.0 + runs() * 44.0) * (mod(i, 2.0) < 0.5 ? 1.0 : -1.0) / teeth) * size / e, 0.0, 1.0));
	}
	return lit * (1.0 - 0.75 * step(abs(m.y - 1.35), 0.07)) * (1.0 - 0.75 * step(abs(abs(m.x) - 1.0), 0.06));
}
/** A lit clock, p from -1 to 1 across it: marks nobody can read as hours, two hands, and its wheels behind the glass. */
vec3 clockFace(vec2 p, vec3 brass, vec3 light, float e) {
	float r = length(p);
	float a = atan(p.y, p.x);
	vec3 col = vec3(1.0, 0.78, 0.45) * mix(0.35, 1.0, uLamps) * (1.05 - 0.3 * r);
	float wheels = 1.0 - smoothstep(0.0, e * 1.5, gearAt((p + vec2(0.0, 0.3)) * 1.6, 18.0, uClock * 0.3 + runs() * 9.0));
	col *= 1.0 - 0.45 * wheels;
	float mark = step(0.72, r) * step(r, 0.86) * step(abs(fract(a / 0.5236 + 0.5) - 0.5), 0.09);
	// (Once round with the wheels, when they run.)
	float gone = uClock * 0.02 + runs() * 6.28319;
	vec2 long_ = vec2(cos(1.0 - gone), sin(1.0 - gone));
	vec2 short_ = vec2(cos(2.4 - gone / 12.0), sin(2.4 - gone / 12.0));
	float hand = step(abs(p.x * long_.y - p.y * long_.x), 0.02) * step(0.0, dot(p, long_)) * step(r, 0.68);
	hand = max(hand, step(abs(p.x * short_.y - p.y * short_.x), 0.035) * step(0.0, dot(p, short_)) * step(r, 0.45));
	col = mix(col, vec3(0.09, 0.06, 0.04), max(mark, hand));
	return max(step(0.88, r), step(abs(r - 0.66), 0.015)) > 0.5 ? brass * (light + 0.4) : col;
}
/** A great dial, p from -1 to 1 across it: a sun of twenty-four rays and one hand, gilt on dark enamel, and in a round window under its middle a moon that waxes and wanes. */
vec3 dialFace(vec2 p, vec3 gilt, vec3 light, float e) {
	float r = length(p);
	float a = atan(p.y, p.x);
	const float cell = 0.261799;
	float turn = a / cell + 0.5;
	float side = abs(fract(turn) - 0.5) * cell * r;
	float long_ = mod(floor(turn), 2.0) < 0.5 ? 0.64 : 0.52;
	// (Every other ray is a flame, and bends.)
	float bent = mod(floor(turn), 2.0) < 0.5 ? side : abs((fract(turn) - 0.5) * cell * r + 0.012 * sin(r * 30.0));
	float gold = 1.0 - smoothstep(-e, e, max(bent - (long_ - r) * 0.13, 0.2 - r));
	gold = max(gold, 1.0 - smoothstep(-e, e, r - 0.17));
	gold = max(gold, thin(abs(r - 0.69), 0.008, e));
	gold = max(gold, thin(abs(r - 0.9), 0.012, e));
	// Its hours nobody can read: a wedge, a drop or a bar to each.
	float pick = hash(vec3(floor(turn), 5.0, 3.0));
	float t = clamp((r - 0.73) / 0.13, 0.0, 1.0);
	float wide = pick < 0.4 ? 0.026 * t : pick < 0.7 ? 0.026 * (1.0 - t) : 0.011;
	gold = max(gold, (1.0 - smoothstep(-e, e, side - wide)) * step(0.73, r) * step(r, 0.86));
	vec3 enamel = mix(vec3(0.075, 0.1, 0.115), vec3(0.12, 0.13, 0.12), smoothstep(0.69, 0.7, r));
	vec3 shining = gilt * (light * 1.9 + 0.55 * uLamps);
	vec3 col = mix(enamel * light * 1.5, shining, gold);
	// The moon, half in the dark of its window.
	vec2 q = p - vec2(0.0, -0.36);
	float rim = length(q) - 0.15;
	if (rim < 0.02) {
		float lit_ = 1.0 - smoothstep(-e, e, length(q) - 0.115);
		lit_ *= smoothstep(-0.03, 0.03, length(q - vec2(0.24 * sin(uClock * 0.013), 0.0)) - 0.115);
		vec3 night = mix(vec3(0.03, 0.04, 0.055) * (0.4 + light), vec3(0.85, 0.8, 0.66) * (0.25 + light * 0.8 + 0.4 * uLamps), lit_);
		col = mix(night, shining, smoothstep(-e, e, rim));
	}
	float turned = 1.9 - uClock * 0.006 - runs() * 6.28319;
	vec2 hand = vec2(cos(turned), sin(turned));
	float on = dot(p, hand);
	float off = abs(p.x * hand.y - p.y * hand.x);
	float d = max(off - 0.03 * (1.0 - on / 0.9), max(on - 0.8, -0.3 - on));
	d = min(d, abs(length(p - hand * 0.62) - 0.05) - 0.014);
	d = min(d, length(p) - 0.065);
	col = mix(col, vec3(0.05, 0.04, 0.032) * (0.5 + light), 1.0 - smoothstep(-e, e, d));
	return r > 0.95 ? gilt * (light + 0.4) : col;
}
/**
 * The fan of an iron gate, m from its lower left, 'size' wide and high: ribs and hoops under a bow, a
 * ring in every outer field, and here and there a pane of coloured glass. x: how much iron is here;
 * y: that of glass; z: which glass.
 */
vec3 fanAt(vec2 m, vec2 size, float seed, float e) {
	vec2 q = vec2(m.x / size.x * 2.0 - 1.0, m.y / size.y);
	float r = length(q);
	if (r > 1.0) return vec3(0.0);
	float a = atan(q.y, q.x);
	// (Metres to a unit there: it is wider than it is high.)
	float wide = mix(size.y, size.x * 0.5, abs(cos(a)));
	bool outer = r > 0.44;
	float cell = outer ? 0.261799 : 0.523599;
	float turn = a / cell;
	float iron = max(thin((1.0 - r) * wide - 0.08, 0.08, e), thin(abs(r - 0.44) * wide, 0.045, e));
	iron = max(iron, thin(abs(r - 0.74) * wide, 0.028, e));
	iron = max(iron, thin(abs(r - 0.13) * wide, 0.05, e));
	iron = max(iron, thin(abs(fract(turn + 0.5) - 0.5) * cell * r * wide, 0.026, e) * step(0.13, r));
	vec2 c = vec2((fract(turn) - 0.5) * cell * r, r - 0.86) * wide;
	iron = max(iron, thin(abs(length(c) - 0.34), 0.02, e) * step(0.74, r));
	float band = outer ? (r > 0.74 ? 2.0 : 1.0) : 0.0;
	float pick = hash(vec3(floor(turn), band, seed));
	float often = band == 1.0 ? 0.62 : band == 2.0 ? 0.3 : 1.0;
	return vec3(iron, step(pick, often) * step(0.13, r), fract(pick * 37.0));
}
/** A great ring with cabins hung on it, p metres from its middle, 'wide' across, that nothing holds. x: how much of it is here, and y: how much of a cabin's window. */
vec2 wheelAt(vec2 p, float wide, float turn, float e) {
	float R = wide * 0.5 - 4.0;
	float r = length(p);
	float a = atan(p.y, p.x) + turn;
	float ring = max(thin(abs(r - R), 0.3, e), thin(abs(r - R + 2.6), 0.22, e));
	// Braced between its two rims, cell by cell.
	float cell = 6.28319 / 60.0;
	float f = (fract(a / cell) - 0.5) * 2.0;
	float t = (R - r) / 2.6;
	ring = max(ring, step(0.0, t) * step(t, 1.0) * thin(abs(abs(f) - t) * cell * R * 0.4, 0.09, e));
	// The cabins hang straight down, wherever they are.
	float each = 6.28319 / 30.0;
	float at = (floor((atan(p.y + 2.0, p.x) + turn) / each) + 0.5) * each - turn;
	vec2 q = p - (R + 0.2) * vec2(cos(at), sin(at)) + vec2(0.0, 2.0);
	vec2 box = abs(q) - vec2(1.35, 1.25);
	float cabin = clamp(0.5 - max(box.x, box.y) / e, 0.0, 1.0);
	float window_ = step(abs(q.y - 0.25), 0.6) * step(abs(abs(q.x) - 0.6), 0.45);
	float hung = thin(abs(q.x), 0.08, e) * step(1.2, q.y) * step(q.y, 2.2);
	return vec2(max(max(ring, cabin), hung), window_ * cabin);
}
/** Slates, each row half a slate on: how light each is. */
float slates(vec2 m, float seed, float fine, out float own) {
	vec2 q = m / vec2(0.32, 0.26);
	q.x += 0.5 * mod(floor(q.y), 2.0);
	vec2 at = fract(q);
	own = hash(vec3(floor(q), seed));
	return (0.75 + 0.45 * own) * (1.0 - 0.55 * step(at.y, 0.12) * fine) * (1.0 - 0.3 * step(at.x, 0.06) * fine);
}
/** The lid of a gas holder: riveted plates in courses, streaked with rust, and rollers' tracks up it. */
void holderWall(vec3 paint, vec2 m, vec4 dirt, float seed, float fine) {
	const vec2 plate = vec2(2.36, 1.3);
	vec2 q = m / plate;
	q.x += 0.5 * mod(floor(q.y), 2.0);
	vec2 to = (fract(q) - 0.5) * plate;
	face_ = Face(paint * (0.84 + 0.3 * hash(vec3(floor(q), seed))), vec2(0.0), 1.0, 0.3);
	panel(face_, to, plate * 0.5, 0.03, -1.0);
	// (Rivets along the seams.)
	vec2 edge = plate * 0.5 - abs(to);
	vec2 rivet = edge.x < edge.y ? vec2(edge.x - 0.09, mod(to.y, 0.16) - 0.08) : vec2(mod(to.x, 0.16) - 0.08, edge.y - 0.09);
	face_.slope += rivet / 0.03 * (1.0 - smoothstep(0.02, 0.032, length(rivet))) * fine;
	float rust = smoothstep(0.42, 0.75, texture2D(uGrime, m * vec2(0.4, 0.06) + seed).b * 0.7 + 0.45 * dirt.b);
	face_.colour = mix(face_.colour, vec3(0.25, 0.155, 0.1), 0.55 * rust) * (0.7 + 0.5 * dirt.r);
}
/**
 * Stone with an arch through it, p from the middle of its foot: half as wide as w, springing at
 * 'spring', its stones set round it over 'ring' metres. Returns the metres to the arch.
 */
float archStone(inout Face at, vec2 p, float w, float spring, float ring, float seed) {
	float d = opening(p, w, -9.0, spring, true);
	if (d < ring && p.y > spring) {
		// (The stones of the arch are laid out along it: their lean is turned back into the wall.)
		vec2 out_ = normalize(vec2(p.x, p.y - spring) + 1e-4);
		Face stone = Face(at.colour * 1.14, vec2(0.0), 1.0, 0.0);
		vec2 q = vec2(atan(p.y - spring, p.x) * (w + ring * 0.5) / 0.6, d / ring);
		vec2 to = (fract(q) - 0.5) * vec2(0.6, ring);
		panel(stone, to, vec2(0.3, ring * 0.5), 0.045, -1.0);
		stone.hollow *= 1.0 - 0.7 * thin(min(0.3 - abs(to.x), ring * 0.5 - abs(to.y)), 0.008, px);
		stone.colour *= 0.82 + 0.36 * hash(vec3(floor(q), seed));
		at = Face(stone.colour, stone.slope.y * out_ + stone.slope.x * vec2(-out_.y, out_.x), stone.hollow, 0.0);
	} else {
		laidIn(at, p, vec2(0.95, 0.5), seed, 0.85);
		if (p.y > spring) at.hollow *= 1.0 - 0.45 * exp(-max(d - ring, 0.0) / 0.08);
	}
	return d;
}
/** The tube the mail goes through: round, of brass, with glass let in between its flanges, and now and then a capsule. */
vec3 tubeAt(vec3 at, float wide, float s, vec3 brass, vec3 light, vec3 face, vec3 ray) {
	float lens = mod(at.x + 0.75, 1.5) - 0.75;
	float round_ = atan(at.y - wide * 0.5, abs(at.z)) * wide * 0.5;
	float pane = length(vec2(max(abs(lens) - 0.36, 0.0), round_)) - 0.1;
	float gone = mod(s - uClock * 7.0, 37.0) - 1.0;
	float body = exp(-gone * gone / 1.2);
	// (When the wheels run, three more, one after another, from behind the eye and away.)
	float since = fract(uClock / 150.0) * 150.0;
	if (since < 9.0) {
		float run = aheadOf(s) + 40.0 - 27.0 * since;
		float next = run - 11.0 * clamp(floor(run / 11.0 + 0.5), -2.0, 0.0);
		body = max(body, exp(-next * next / 2.4));
	}
	vec3 r = reflect(ray, face);
	vec3 metal = brass * light + brass * 1.5 * (skyAt(r) * 0.4 + uHaze * 0.2) * pow(1.0 - abs(dot(face, ray)) * 0.6, 2.0);
	metal *= 1.0 - 0.6 * strip(pane - 0.02, 0.03);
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
