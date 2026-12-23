/** What the ring's walls and tanks are covered with: `m` metres along and up the face, `fw` those of a picture element, `fine` how far small things still show. */
export const surfacesGlsl = /* glsl */ `
/** Sheets of pale stuff set edge to edge, each a little its own; here and there one has slots, a hatch or its number's plate. */
vec3 hullWall(vec3 colour, vec2 m, vec2 fw, float fine, float seed, vec4 dirt) {
	vec2 cell = vec2(3.0, 1.65);
	vec2 q = m / cell;
	vec2 id = floor(q);
	vec2 at = fract(q) * cell;
	vec2 to = min(at, cell - at);
	float pick = hash(vec3(id, seed));
	float whole = 1.0 - smoothstep(0.2, 0.7, max(fw.x / cell.x, fw.y / cell.y));
	colour *= 1.0 + 0.07 * (hash(vec3(id, seed + 2.0)) - 0.5) * whole;
	vec2 cut = 1.0 - smoothstep(vec2(0.006), vec2(0.012) + fw, to);
	float seam = max(cut.x, cut.y) * min(1.0, 0.02 / max(max(fw.x, fw.y), 1e-3) + 0.25);
	// (The edge below a seam catches the light.)
	float rim = smoothstep(0.03, 0.012, abs(cell.y - at.y - 0.03));
	colour *= 1.0 - 0.36 * seam * whole + 0.1 * rim * fine;
	// Rounded corners, and a bolt in each.
	vec2 bolt = to - 0.11;
	colour *= 1.0 - 0.35 * smoothstep(0.028, 0.02, length(bolt)) * fine + 0.2 * smoothstep(0.02, 0.012, length(bolt + vec2(0.0, 0.01))) * fine;
	vec2 in_ = abs(at - cell * 0.5);
	if (pick > 0.94) {
		float slots = step(in_.x, 0.8) * step(in_.y, 0.34);
		colour *= mix(1.0, 0.45 + 0.6 * smoothstep(0.3, 0.55, abs(fract(at.y / 0.085) - 0.5) * 2.0), slots * fine) * mix(1.0, 0.82, slots * (1.0 - fine));
	} else if (pick > 0.87) {
		float edge = length(max(in_ - vec2(0.72, 0.32), 0.0)) - 0.1;
		colour *= 1.0 - 0.45 * smoothstep(0.016 + fw.x, 0.006, abs(edge)) * whole;
		colour *= 1.0 - 0.6 * step(abs(at.y - 0.65), 0.018) * step(abs(at.x - 1.75), 0.09) * fine;
	}
	// Hands and carts have worn it as high as they reach; dust lies along the seams.
	float low = smoothstep(1.7, 0.2, m.y);
	return colour * (0.975 + 0.04 * dirt.r + 0.03 * (dirt.a - 0.5) * fine) * (1.0 - 0.05 * low * smoothstep(0.45, 0.75, dirt.b));
}
/** A home's front: by its number in battens, in small tiles or in plaster, on a darker foot. */
vec3 clad(vec3 colour, vec2 m, vec2 fw, float fine, float seed, vec4 dirt) {
	float sort = hash(vec3(seed, 1.0, 8.0));
	float px = max(fw.x, fw.y);
	if (sort < 0.4) {
		float at = abs(fract(m.x / 0.19) - 0.5);
		float seen = 1.0 - smoothstep(0.02, 0.07, fw.x);
		colour *= 1.0 + (0.1 * smoothstep(0.3, 0.24, at) - 0.34 * smoothstep(0.4, 0.46, at) + 0.03) * seen;
		colour *= 0.95 + 0.1 * hash(vec3(floor(m.x / 0.19), seed, 2.0)) * seen;
	} else if (sort < 0.7) {
		vec2 cell = vec2(0.3, 0.1);
		vec2 q = m / cell;
		q.x += 0.5 * mod(floor(q.y), 2.0);
		vec2 to = min(fract(q), 1.0 - fract(q)) * cell;
		float seen = 1.0 - smoothstep(0.012, 0.04, px);
		colour *= mix(0.95, (0.9 + 0.2 * hash(vec3(floor(q), seed))) * (1.0 - 0.28 * (1.0 - smoothstep(0.004, 0.008 + px, min(to.x, to.y)))), seen);
	} else {
		float grain = noise2(m * 31.0) * 0.6 + noise2(m * 67.0) * 0.4;
		colour *= 0.97 + 0.08 * (grain - 0.5) * fine;
	}
	colour *= m.y < 0.32 ? 0.7 : 1.0;
	return colour * (0.97 + 0.05 * dirt.r);
}
/** Sheets of steel bent round a tank, course over course: a bead of weld between them, rivets beside it. */
vec3 vesselSkin(vec3 colour, vec2 m, float round_, vec2 fw, float fine, float seed) {
	float wide = round_ / max(floor(round_ / 3.2 + 0.5), 1.0);
	vec2 cell = vec2(wide, 1.76);
	vec2 q = m / cell;
	q.x += 0.5 * mod(floor(q.y), 2.0);
	vec2 id = vec2(mod(floor(q.x), floor(round_ / wide + 0.5)), floor(q.y));
	vec2 at = fract(q) * cell;
	vec2 to = min(at, cell - at);
	float px = max(fw.x, fw.y);
	float seam = min(to.x, to.y);
	float line = 1.0 - smoothstep(0.012, 0.018 + px, seam);
	colour *= 0.97 + 0.06 * hash(vec3(id, seed));
	colour *= 1.0 - 0.42 * line * min(1.0, 0.03 / max(px, 0.03)) + 0.16 * smoothstep(0.012, 0.0, abs(seam - 0.03)) * fine;
	// (To each side of a seam a row of them.)
	vec2 r = vec2(to.x < to.y ? to.x : to.y, to.x < to.y ? at.y : at.x);
	vec2 bolt = vec2(r.x - 0.085, (fract(r.y / 0.17) - 0.5) * 0.17);
	float head = length(bolt);
	colour *= 1.0 + (0.24 * smoothstep(0.016, 0.008, length(bolt - vec2(0.0, 0.006))) - 0.3 * smoothstep(0.026, 0.016, head) * step(0.014, head)) * fine;
	// What has run down from the seams, faint.
	float run = noise2(vec2(m.x * 7.0, seed)) * noise2(vec2(m.x * 23.0, 4.0 + 0.2 * m.y));
	return colour * (1.0 - 0.16 * run * smoothstep(0.0, 1.4, at.y) * step(at.y, cell.y));
}
/** A thing let on to a wall, q from its middle and b half its size: light along its upper edge, dark below it and round it. */
float raised(vec2 q, vec2 b, float px) {
	vec2 off = abs(q) - b;
	float out_ = length(max(off, 0.0));
	float within = step(max(off.x, off.y), 0.0);
	float below = smoothstep(0.16, 0.0, out_) * step(q.y, -b.y + 0.02) * 0.4;
	float rim = 1.0 - smoothstep(0.012, 0.02 + px, abs(max(off.x, off.y)));
	return 1.0 - (1.0 - within) * (0.12 * smoothstep(0.1, 0.0, out_) + below) + rim * (q.y > b.y - 0.03 ? 0.16 : -0.3);
}
/** What runs over the walls of the rooms where the ring is kept going: paint as high as one reaches, a tray of cables, conduits up from it, boxes, slots and hatches, ribs above. */
vec3 fitted(vec3 colour, float s, float up, float px, float fine, vec3 own, float seed) {
	const float BAY = 6.0;
	float bay = floor(s / BAY);
	float x = s - (bay + 0.5) * BAY;
	float pick = hash(vec3(bay, seed, 6.0));
	float see = 1.0 - smoothstep(0.05, 0.22, px);
	vec3 base = colour;
	// The paint, and its line.
	colour *= up < 1.24 ? vec3(0.6, 0.63, 0.64) : vec3(1.0);
	colour = mix(colour, own * 0.8, 1.0 - smoothstep(0.045, 0.05 + px, abs(up - 1.28)));
	// Ribs from over the tray to the ceiling, and a girt across them.
	if (up > 3.5) {
		float rib = abs(abs(x) - 1.5) - 0.13;
		colour *= mix(1.0, rib < 0.0 ? 0.9 + 0.12 * smoothstep(-0.13, 0.0, abs(x) - 1.5) : 1.0 - 0.3 * smoothstep(0.2, 0.0, rib), 1.0 - smoothstep(0.1, 0.4, px));
		float girt = abs(mod(up, 4.0) - 2.0) - 0.1;
		colour *= mix(1.0, girt < 0.0 ? 0.92 : 1.0 - 0.22 * smoothstep(0.16, 0.0, girt), 1.0 - smoothstep(0.1, 0.4, px));
	}
	// Two conduits up from the tray, and one down to the box below it.
	for (int i = 0; i < 3; i++) {
		float r = i == 0 ? 0.075 : 0.05;
		float off = x - (i == 0 ? 2.35 : i == 1 ? 2.56 : -0.55);
		if (i == 2 ? up > 3.1 || up < 1.9 || pick > 0.62 : up < 3.1) continue;
		float across = off / r;
		float there = 1.0 - smoothstep(1.0, 1.0 + px / r, abs(across));
		float shaded = 0.56 + 0.5 * sqrt(max(1.0 - across * across, 0.0)) - 0.16 * across;
		vec3 tint = i == 1 ? vec3(0.5, 0.36, 0.22) : vec3(0.52, 0.54, 0.56);
		float clamp_ = step(abs(fract(up / 1.6) - 0.5) * 1.6, 0.045);
		colour *= 1.0 - 0.3 * smoothstep(r * 2.6, r, abs(off + 0.03)) * see;
		colour = mix(colour, tint * mix(shaded, 0.6, clamp_), there * see);
	}
	// The tray: five cables in it.
	float tray = up - 3.18;
	colour *= 1.0 - 0.34 * smoothstep(-0.62, -0.17, tray) * step(tray, -0.17);
	if (abs(tray) < 0.17) {
		float at = (tray + 0.17) / 0.34 * 5.0;
		float line = fract(at) * 2.0 - 1.0;
		float which = floor(at);
		vec3 tint = which == 1.0 ? vec3(0.5, 0.34, 0.16) : which == 3.0 ? vec3(0.2, 0.32, 0.4) : vec3(0.15, 0.155, 0.165);
		vec3 cable = tint * (0.55 + 0.75 * sqrt(max(1.0 - line * line, 0.0)));
		float bar = step(abs(fract(s / 1.5) - 0.5) * 1.5, 0.05);
		colour = mix(mix(vec3(0.2, 0.2, 0.2), cable, 1.0 - smoothstep(0.02, 0.07, px)), vec3(0.5, 0.52, 0.54), bar);
	}
	// By its number: a box of switches, slots, a hatch, or bottles behind glass.
	if (up < 3.0 && up > 0.2) {
		if (pick < 0.62) {
			vec2 q = vec2(x + 0.55, up - 1.45);
			vec2 b = vec2(0.5, 0.62);
			colour = max(abs(q.x) - b.x, abs(q.y) - b.y) < 0.0 ? mix(vec3(0.44, 0.47, 0.49), own * 0.62, step(0.42, pick)) : colour;
			colour *= mix(1.0, raised(q, b, px), see);
			colour *= 1.0 - 0.45 * (1.0 - smoothstep(0.006, 0.01 + px, abs(q.x))) * step(abs(q.y), b.y) * fine;
			colour *= 1.0 - 0.5 * step(length((q - vec2(0.09, -0.05)) / vec2(0.02, 0.09)), 1.0) * fine;
			vec2 lamp = (q - vec2(-0.26, 0.42)) / 0.05;
			lamp.x = abs(lamp.x) > 3.0 ? 9.0 : mod(lamp.x + 1.5, 3.0) - 1.5;
			colour = mix(colour, vec3(0.5, 1.1, 0.7), (1.0 - smoothstep(0.5, 0.7, length(lamp))) * fine);
		}
		if (pick > 0.3) {
			vec2 q = vec2(x - 1.35, up - 2.2);
			vec2 b = vec2(0.72, 0.36);
			float in_ = step(max(abs(q.x) - b.x, abs(q.y) - b.y), 0.0);
			float slot = smoothstep(0.2, 0.5, abs(fract(q.y / 0.09) - 0.5) * 2.0);
			colour *= mix(1.0, mix(0.5, 0.35 + 0.65 * slot, fine), in_ * step(abs(q.x), b.x - 0.05) * step(abs(q.y), b.y - 0.05));
			colour *= mix(1.0, raised(q, b, px), see);
		}
		if (pick > 0.62) {
			vec2 q = vec2(x + 1.0, up - 1.05);
			vec2 b = vec2(0.62, 0.72);
			float edge = max(abs(q.x) - b.x, abs(q.y) - b.y);
			float hatch = step(0.5, fract((q.x + q.y) / 0.24));
			colour = edge < 0.0 ? base * 0.82 : colour;
			colour = mix(colour, mix(vec3(0.12), own * 0.85, mix(0.5, hatch, fine)), step(edge, 0.0) * step(-0.09, edge) * 0.9);
			colour *= mix(1.0, raised(q, b, px), see);
			float ring = abs(length(q) - 0.2);
			colour = mix(colour, vec3(0.3, 0.31, 0.32), (1.0 - smoothstep(0.022, 0.03 + px, min(ring, max(min(abs(q.x), abs(q.y)), length(q) - 0.2)))) * see);
		}
	}
	return colour;
}
/** The wards' walls: a soft band of colour as high as a bed, and over it the rail with what a bed is hung to. */
vec3 nursed(vec3 colour, float s, float up, float px, float fine, vec3 own) {
	colour *= up < 0.94 ? mix(vec3(0.86), own * 0.95, 0.42) : vec3(1.0);
	float x = mod(s, 4.0) - 2.0;
	vec2 q = vec2(x, up - 1.86);
	vec2 b = vec2(1.6, 0.09);
	colour *= mix(1.0, raised(q, b, px), 1.0 - smoothstep(0.03, 0.12, px));
	float each_ = fract(q.x / 0.4 + 0.5) - 0.5;
	float which = floor(q.x / 0.4 + 0.5);
	float dot_ = length(vec2(each_ * 0.4, q.y));
	vec3 tint = which == 0.0 ? vec3(0.3, 0.42, 0.5) : mod(which, 2.0) == 0.0 ? vec3(0.62, 0.5, 0.3) : vec3(0.32, 0.5, 0.44);
	return mix(colour, tint * (0.7 + 0.5 * smoothstep(0.02, 0.05, dot_)), (1.0 - smoothstep(0.05, 0.055 + px, dot_)) * step(abs(q.x), 1.5) * fine);
}
`;
