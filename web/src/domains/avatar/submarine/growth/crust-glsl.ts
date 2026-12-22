/**
 * What covers a surface under the sea, or what a coral or sponge is made of, worked out for each
 * picture element from where it lies on its face: a living film, barnacles, coralline crusts, turf
 * and sponges in the bright water, sponges in the dusk, stains, mud and sparse white tufts in the
 * deep, bacterial mats by the vents; a coral's valleys, its cups or polyps, a sponge's pores
 * (`Skin` in ./kinds.ts). Nothing is placed, so nothing can stand off a curved hull. A pattern too
 * small to be seen goes to its average colour, or it would flicker.
 *
 * Uses `hash2` and `noise2` from the noise.
 */
export const crustGlsl = /* glsl */ `
/** How much of a pattern whose pieces are this many metres across still shows. */
float grownSeen(float size, float footprint) {
	return 1.0 - smoothstep(0.1, 0.27, footprint / size);
}
/** Value noise (x) with its slope (yz). */
vec3 grainAt(vec2 p, uint seed) {
	vec2 i = floor(p);
	vec2 q = p - i;
	ivec2 c = ivec2(i);
	float a = hash2(c, seed);
	float b = hash2(c + ivec2(1, 0), seed);
	float d = hash2(c + ivec2(0, 1), seed);
	float e = hash2(c + ivec2(1, 1), seed);
	vec2 u = q * q * (3.0 - 2.0 * q);
	vec2 du = 6.0 * q * (1.0 - q);
	return vec3(a + (b - a) * u.x + (d - a) * u.y + (a - b - d + e) * u.x * u.y,
		du * vec2(b - a + (a - b - d + e) * u.y, d - a + (a - b - d + e) * u.x));
}
/**
 * One creature at the most in each square of 'wide' metres, as 'often' says: of the four squares
 * about a place, the one nearest in its own measure, so that they differ in size, crowd and leave
 * bare places. x: how far from its middle, 1 at its rim; yz: the way out from it; w: its own number.
 */
vec4 settlerAt(vec2 at, float wide, float often, uint seed) {
	vec2 p = at / wide;
	ivec2 base = ivec2(floor(p - 0.5));
	vec4 found = vec4(9.0, 0.0, 0.0, 0.0);
	for (int k = 0; k < 4; k++) {
		ivec2 cell = base + ivec2(k & 1, k >> 1);
		float own = hash2(cell, seed);
		if (own >= often) continue;
		vec3 r = fract(own * vec3(91.3, 357.7, 723.1));
		float size = mix(0.24, 0.66, r.z * r.z);
		vec2 off = (p - vec2(cell) - 0.5 - (r.xy - 0.5) * 0.7) / size;
		float far = length(off);
		if (far < found.x) found = vec4(far, off / max(far, 1e-4), fract(own * 51.7));
	}
	return found;
}
/**
 * Winding valleys and the walls between them, one valley and its wall to each unit of 'p', as a brain
 * coral has them: of one width throughout, however they turn, part and end. Waves of one length, each
 * about its own place and turned a little from its neighbours', are laid together, and only where in
 * the wave one is counts. x: 0 in the bed of a valley, 1 on the crest of a wall; yz: the way it rises.
 */
vec3 valleysAt(vec2 p, uint seed) {
	const float WAVES = 2.1;
	vec2 q = p / WAVES;
	ivec2 base = ivec2(floor(q));
	vec2 sum = vec2(0.0);
	vec2 turnsX = vec2(0.0);
	vec2 turnsY = vec2(0.0);
	for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
		ivec2 cell = base + ivec2(i, j);
		float own = hash2(cell, seed);
		vec2 c = vec2(cell);
		vec2 off = q - c - vec2(own, fract(own * 57.31));
		float near = max(0.0, 1.0 - dot(off, off));
		if (near <= 0.0) continue;
		near *= near;
		float way = 2.4 * sin(0.83 * c.x + 0.47 * c.y) + 2.1 * sin(0.61 * c.y - 0.38 * c.x + 1.7) + 2.4 * own;
		vec2 along = vec2(cos(way), sin(way));
		float phase = 6.2832 * (WAVES * dot(off, along) + fract(own * 91.7));
		vec2 wave = near * vec2(cos(phase), sin(phase));
		sum += wave;
		turnsX += wave * along.x;
		turnsY += wave * along.y;
	}
	float strong = max(dot(sum, sum), 1e-5);
	// How the phase of the whole runs, from how that of each wave does.
	vec2 rises = vec2(dot(sum, turnsX), dot(sum, turnsY)) / strong;
	float inverse = 1.0 / sqrt(strong);
	return vec3(0.5 + 0.5 * sum.x * inverse, -sum.y * inverse * rises / max(length(rises), 1.0));
}
/**
 * Cells set close as in a honeycomb, no two of a size, one to a unit of 'p' or so. x: 0 on the wall
 * between two, 1 well inside; yz: the way out from its middle, 1 long some way off; w: its own number.
 */
vec4 cellsAt(vec2 p, uint seed) {
	ivec2 base = ivec2(floor(p));
	float first = 9.0;
	float second = 9.0;
	vec3 found = vec3(0.0);
	for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
		ivec2 cell = base + ivec2(i, j);
		float own = hash2(cell, seed);
		vec2 off = p - vec2(cell) - 0.5 - (vec2(own, fract(own * 57.31)) - 0.5) * 0.7;
		float far = dot(off, off);
		if (far < first) { second = first; first = far; found = vec3(off, own); }
		else second = min(second, far);
	}
	return vec4(clamp((sqrt(second) - sqrt(first)) * 2.2, 0.0, 1.0), found.xy * 2.0, found.z);
}
/** Barnacles, crowded as 'clump' says: pale ribbed cones with a small mouth, each in its own shade. */
void barnacled(inout vec3 c, inout vec2 slope, vec2 at, float clump, float footprint) {
	if (clump <= 0.02) return;
	float seen = grownSeen(0.1, footprint);
	// Too small to tell apart: their colour, as much of it as they cover.
	c = mix(c, vec3(0.52, 0.5, 0.44), 0.34 * clump * (1.0 - seen));
	if (seen <= 0.0) return;
	// No shell is a true circle.
	vec2 bent = at + (vec2(noise2(at * 23.0, 61u), noise2(at * 23.0 + 7.0, 61u)) - 0.5) * 0.022;
	vec4 s = settlerAt(bent, 0.1, 0.95 * clump, 62u);
	if (s.x > 1.5) return;
	float soft = clamp(footprint / 0.033, 0.04, 0.4);
	float body = (1.0 - smoothstep(1.0 - soft, 1.0 + soft, s.x)) * seen;
	// The shade about its foot.
	c *= 1.0 - 0.42 * (1.0 - smoothstep(1.0, 1.5, s.x)) * (1.0 - body) * seen;
	// The mouth is a slit a little off the middle, never a round black eye.
	vec2 off = s.yz * s.x + (vec2(s.w, fract(s.w * 7.3)) - 0.5) * 0.3;
	float mouth = 1.0 - smoothstep(0.16, 0.34 + soft, length(off * vec2(1.0 + 0.7 * s.w, 1.7 - 0.7 * s.w)));
	// The plates of its wall, seen as streaks running up to the rim.
	float ribs = noise2(s.yz * 3.6 + s.w * 37.0, 63u);
	vec3 wall = mix(vec3(0.44, 0.4, 0.3), vec3(0.66, 0.63, 0.53), s.w) * (0.55 + 0.85 * ribs) * (0.8 + 0.2 * (1.0 - smoothstep(0.5, 1.0, s.x)));
	c = mix(c, mix(wall, vec3(0.23, 0.18, 0.14), mouth), body);
	slope += s.yz * (s.x > 0.35 ? -1.2 : 0.8) * body;
}
/** The coralline crusts: small ragged sheets of dull mauve, paler where they grow out. */
void crusted(inout vec3 c, inout vec2 slope, vec2 at, float cover, float footprint, vec3 colour) {
	if (cover <= 0.02) return;
	vec3 wave = grainAt(at * 11.0, 64u);
	float n = noise2(at * 4.2 + 0.9 * wave.x, 65u) + 0.2 * (wave.x - 0.5);
	float fine = mix(0.5, noise2(mat2(0.8, 0.6, -0.6, 0.8) * at * 38.0, 66u), grownSeen(0.028, footprint));
	n += 0.14 * (fine - 0.5);
	float sheet = smoothstep(0.55, 0.6, n) * cover;
	if (sheet <= 0.0) return;
	float rim = sheet * (1.0 - smoothstep(0.6, 0.66, n));
	// Some sheets are of an ochre kind.
	vec3 kind = mix(colour, vec3(0.55, 0.43, 0.31), smoothstep(0.5, 0.68, noise2(at * 1.9 + 31.0, 67u)));
	c = mix(c, mix(kind, vec3(0.63, 0.55, 0.48), rim * 0.5) * (0.6 + 0.5 * wave.x + 0.36 * fine), sheet * 0.86);
	slope += wave.yz * 0.3 * sheet * grownSeen(0.09, footprint);
}
/** Sponges crusted over what they stand on: knobbly cushions with the dark holes they pump through. */
void sponged(inout vec3 c, inout vec2 slope, vec2 at, float cover, float footprint, vec3 colour) {
	if (cover <= 0.02) return;
	vec3 knob = grainAt(at * 17.0, 68u);
	float seen = grownSeen(0.06, footprint);
	float knobs = mix(0.5, knob.x, seen);
	c = mix(c, colour * (0.66 + 0.68 * knobs), cover);
	slope += knob.yz * 0.45 * cover * seen;
	if (seen <= 0.0) return;
	vec4 s = settlerAt(at, 0.065, 0.45, 69u);
	float hole = (1.0 - smoothstep(0.18, 0.3, s.x)) * cover * seen;
	float lip = smoothstep(0.26, 0.4, s.x) * (1.0 - smoothstep(0.45, 0.75, s.x)) * cover * seen;
	c = mix(c * (1.0 + 0.3 * lip), c * 0.3, hole);
}
/**
 * A living film over pale stone, or no block would stand anything but clean: olive going brown, the
 * corallines' mauve under it and in places. Dark wood and steel keep their own. 'up': how far the
 * face looks up.
 */
void filmed(inout vec3 c, vec3 base, float up, vec2 turned, float amount, float fine) {
	float pale = smoothstep(0.33, 0.52, dot(base, vec3(0.2126, 0.7152, 0.0722)));
	if (pale <= 0.0) return;
	float under = smoothstep(0.1, 0.5, -up);
	// Bent out of true, or the noise's squares show as camouflage.
	vec3 bend = grainAt(turned * 2.9, 100u);
	vec2 q = turned + 0.45 * vec2(bend.x - 0.5, noise2(turned * 3.3 + 9.0, 101u) - 0.5) + 0.12 * (fine - 0.5);
	float patchy = noise2(q * 1.7 + 4.0, 102u) * 0.55 + noise2(mat2(0.6, 0.8, -0.8, 0.6) * q * 4.7, 103u) * 0.45;
	vec3 film = mix(vec3(0.24, 0.27, 0.13), vec3(0.33, 0.25, 0.14), smoothstep(0.3, 0.7, noise2(q * 1.1 + 23.0, 105u)));
	film = mix(film, vec3(0.35, 0.25, 0.26), max(under, 0.7 * smoothstep(0.6, 0.85, noise2(q * 2.6 + 41.0, 106u))));
	float thick = min(1.4 * amount, 1.0) * (0.55 + 0.2 * smoothstep(-0.1, 0.8, up) + 0.15 * under);
	float lies = thick * (0.45 + 0.95 * smoothstep(0.25, 0.75, patchy)) + 0.8 * max(amount - 0.85, 0.0);
	c = mix(c, film * (0.7 + 0.6 * fine), pale * min(lies, 0.78));
}
/**
 * Long in the dark, no stone is new: iron and manganese stain its sides, running down from above,
 * and mud lies thin on what looks up. Strong on pale stone, weak on what is dark already. A little
 * growth is enough for the whole of it.
 */
void aged(inout vec3 c, vec3 base, float up, vec2 at, vec2 turned, float amount, float mottle, float fine) {
	float pale = smoothstep(0.2, 0.55, dot(base, vec3(0.2126, 0.7152, 0.0722)));
	float laid = min(3.5 * amount, 1.0);
	float top = smoothstep(0.45, 0.85, up);
	vec2 q = turned + 0.4 * (grainAt(turned * 2.6, 107u).x - 0.5);
	c *= 1.0 - 0.36 * pale * laid;
	if (top < 1.0) {
		float run = noise2(vec2(at.x * 4.5 + 0.9 * mottle, at.y * 0.6), 108u);
		float tone = 0.55 * run + 0.45 * noise2(q * 2.1 + 5.0, 109u) + 0.28 * (fine - 0.5);
		vec3 stain = mix(vec3(0.18, 0.12, 0.08), vec3(0.09, 0.075, 0.07), smoothstep(0.35, 0.65, noise2(q * 1.3 + 37.0, 110u)));
		c = mix(c, stain, smoothstep(0.34, 0.72, tone) * (1.0 - top) * laid * (0.2 + 0.56 * pale));
	}
	// The mud of the floor about it.
	if (top > 0.0) {
		float mud = top * laid * smoothstep(0.12, 0.6, noise2(q * 1.6 + 71.0, 111u) + 0.25 * (fine - 0.5));
		c = mix(c, vec3(0.222, 0.208, 0.188) * (0.7 + 0.6 * fine), mud * (0.4 + 0.55 * pale));
	}
}
/**
 * The colour of a surface at 'at' metres along its face, grown over as thickly as 'amount' with
 * 'skin', and 'n' bent as it stands up from the face. 'down':
 * metres under the surface. 'world' and 'along': how the place in the world and 'at' run over the
 * picture (their dFdx and dFdy). The caller reads them before any branch: within one, neighbouring
 * picture elements may take other faces, and the difference between them means nothing.
 */
vec3 skinned(vec3 albedo, inout vec3 n, vec2 at, float amount, float skin, float down, mat2x3 world, mat2 along) {
	if (amount <= 0.0 || skin < 0.5) return albedo;
	// Metres one picture element covers.
	float footprint = max(length(world[0]), length(world[1]));
	vec3 c = albedo;
	vec2 slope = vec2(0.0);
	float mottle = noise2(at * 5.0, 70u);
	// Across the grid of the face's own axes, or the noise's squares show.
	vec2 turned = mat2(0.8, 0.6, -0.6, 0.8) * at;
	float grainy = grownSeen(0.042, footprint);
	float fine = grainy > 0.0 ? mix(0.5, noise2(turned * 24.0, 73u), grainy) : 0.5;
	// How much has taken hold here: what grows holds together in patches, bare places between them.
	float grown = 0.0;
	if (skin < 4.5) {
		float broad = noise2(at * 0.9, 71u) * 0.65 + noise2(at * 2.3 + 17.0, 72u) * 0.35 + 0.12 * (mottle - 0.5);
		grown = smoothstep(0.75 - 0.6 * amount, 0.95 - 0.6 * amount, broad);
		// Thick in some places, thin in others, metres across.
		grown *= 0.35 + 0.65 * smoothstep(0.3, 0.66, noise2(turned * 0.4 + 11.0, 99u));
		// Under all of it a thin film that stains and pits what it lies on.
		c *= 1.0 - amount * (0.34 * (mottle - 0.45) + 0.3 * (fine - 0.5));
	}
	if (skin < 2.5) filmed(c, albedo, n.y, turned, amount, fine);
	if (skin < 1.5) {
		if (grown > 0.02) {
			float up = smoothstep(0.35, 0.75, n.y);
			float under = smoothstep(0.15, 0.55, -n.y);
			crusted(c, slope, at, grown * (1.0 - 0.6 * under), footprint, vec3(0.45, 0.33, 0.34));
			// Turf on what the light falls on: a ragged olive and brown felt.
			float felt = up * grown * smoothstep(0.34, 0.6, noise2(at * 1.7 + 0.5 * mottle, 74u) + 0.3 * (fine - 0.5));
			vec3 turf = mix(vec3(0.3, 0.33, 0.17), vec3(0.42, 0.32, 0.19), smoothstep(0.35, 0.7, noise2(at * 3.3, 75u))) * (0.55 + 0.9 * fine);
			c = mix(c, turf, felt * 0.92);
			sponged(c, slope, at, under * grown * smoothstep(0.35, 0.55, noise2(at * 3.1, 76u)), footprint, vec3(0.58, 0.38, 0.19));
			float clump = grown * smoothstep(0.42, 0.68, noise2(at * 1.7 + 3.0, 77u)) * (1.0 - 0.55 * up);
			barnacled(c, slope, at, clump, footprint);
		}
	} else if (skin < 2.5) {
		if (grown > 0.02) {
			// Muted toward what they grow on, or they look like spilt paint.
			float which = noise2(at * 1.9 + 5.0, 78u);
			vec3 colour = mix(c, which < 0.42 ? vec3(0.56, 0.45, 0.31) : which < 0.6 ? vec3(0.49, 0.35, 0.29) : vec3(0.63, 0.61, 0.56), 0.66);
			crusted(c, slope, at, grown * 0.8, footprint, vec3(0.52, 0.45, 0.45));
			sponged(c, slope, at, grown * smoothstep(0.55, 0.63, noise2(turned * 4.2 + 0.8 * mottle, 79u) + 0.16 * (fine - 0.5)), footprint, colour);
			barnacled(c, slope, at, 0.35 * grown * smoothstep(0.55, 0.75, noise2(at * 1.7 + 3.0, 77u)), footprint);
		}
	} else if (skin < 3.5) {
		aged(c, albedo, n.y, at, turned, amount, mottle, fine);
		if (grown > 0.02) {
			// A thin dark film of the deep; on it flat pale sponges, and small tufts here and there.
			float film = grown * smoothstep(0.42, 0.66, noise2(at * 1.3, 80u) + 0.35 * (mottle - 0.5));
			c = mix(c, vec3(0.19, 0.15, 0.12) * (0.55 + 0.9 * fine), film * 0.55);
			sponged(c, slope, at, 0.8 * grown * smoothstep(0.64, 0.76, noise2(at * 4.6 + 0.8 * mottle, 79u) + 0.3 * (fine - 0.5)), footprint, vec3(0.47, 0.41, 0.34));
			float clump = grown * smoothstep(0.35, 0.7, noise2(at * 1.9 + 9.0, 81u));
			float seen = grownSeen(0.11, footprint);
			c = mix(c, vec3(0.62, 0.6, 0.55), 0.06 * clump * (1.0 - seen));
			if (seen > 0.0 && clump > 0.02) {
				vec4 s = settlerAt(at, 0.12, 0.45 * clump, 82u);
				float ragged = s.x * (1.6 + 1.5 * (noise2(s.yz * 2.6 + s.w * 53.0, 83u) - 0.5) + 0.8 * (fine - 0.5));
				float tuft = (1.0 - smoothstep(0.35, 1.3, ragged)) * seen;
				// Its shade on the face, and a hollow at its middle.
				c *= 1.0 - 0.18 * (1.0 - smoothstep(1.2, 2.0, ragged)) * (1.0 - tuft) * seen;
				vec3 kind = s.w < 0.55 ? vec3(0.66, 0.63, 0.56) : s.w < 0.8 ? vec3(0.6, 0.47, 0.42) : vec3(0.66, 0.42, 0.27);
				c = mix(c, kind * (0.55 + 0.5 * smoothstep(0.0, 0.55, ragged)), tuft * 0.9);
				slope -= s.yz * tuft * 0.8;
			}
		}
	} else if (skin < 4.5) {
		// Soft mottles of black sulphide, yellow ochre and thin white mats of bacteria, run into
		// streaks down the sides and all broken into fine grains.
		float run = noise2(vec2(at.x * 9.0, at.y * 1.6) + mottle, 84u);
		float tone = noise2(turned * 2.2 + 0.8 * mottle, 85u) * 0.62 + noise2(turned * 5.6, 79u) * 0.38
			+ 0.4 * (run - 0.5) + 0.3 * (fine - 0.5) + 0.06 * n.y;
		c = mix(c, vec3(0.21, 0.17, 0.13), grown * (1.0 - smoothstep(0.22, 0.52, tone)) * 0.5);
		c = mix(c, vec3(0.53, 0.42, 0.24), grown * smoothstep(0.42, 0.72, tone) * 0.4);
		c = mix(c, vec3(0.64, 0.64, 0.59), grown * smoothstep(0.58, 0.9, tone) * 0.5);
		c *= 0.86 + 0.28 * fine;
	} else if (skin < 5.5) {
		// A brain coral: rounded walls, and narrower valleys between them, darker and greener.
		float seen = grownSeen(0.055, footprint);
		c *= 0.88 + 0.24 * mottle;
		float valley = 0.33;
		if (seen > 0.0) {
			vec3 wall = valleysAt(turned / 0.046, 87u);
			valley = mix(valley, 1.0 - smoothstep(0.08, 0.55, wall.x), seen);
			slope += wall.yz * 0.75 * amount * seen;
		}
		c *= mix(vec3(1.1), vec3(0.6, 0.66, 0.54), valley * amount);
	} else if (skin < 6.5) {
		// Polyps: small buds all over, close and even, the skin between them a little darker.
		float seen = grownSeen(0.03, footprint);
		c *= 0.88 + 0.24 * mottle;
		if (seen > 0.0) {
			vec4 s = cellsAt(turned / 0.025, 91u);
			c *= 1.0 + amount * seen * (0.24 * smoothstep(0.0, 0.8, s.x) - 0.14);
			slope -= s.yz * 0.22 * amount * seen;
		}
	} else if (skin > 7.5) {
		// A star coral: cups set close as a honeycomb, thin pale walls between them.
		float seen = grownSeen(0.055, footprint);
		c *= 0.88 + 0.24 * mottle;
		float cup = 0.55;
		if (seen > 0.0) {
			vec4 s = cellsAt(turned / 0.046, 90u);
			cup = mix(cup, smoothstep(0.12, 0.6, s.x) * (0.85 + 0.3 * s.w), seen);
			slope += s.yz * smoothstep(0.05, 0.5, s.x) * 0.6 * amount * seen;
		}
		c *= mix(vec3(1.18), vec3(0.68, 0.71, 0.61), cup * amount);
	} else {
		// A sponge's skin: pores with raised lips, set unevenly.
		float seen = grownSeen(0.045, footprint);
		vec3 knob = grainAt(at * 17.0, 92u);
		c *= 0.82 + 0.36 * mix(0.5, knob.x, seen);
		slope += knob.yz * 0.3 * amount * seen;
		if (seen > 0.0) {
			vec4 s = settlerAt(at + 0.016 * knob.x, 0.042, 0.4, 93u);
			float hole = 1.0 - smoothstep(0.18, 0.42, s.x);
			float lip = smoothstep(0.34, 0.55, s.x) * (1.0 - smoothstep(0.65, 1.0, s.x));
			c *= 1.0 + amount * seen * (0.2 * lip - 0.4 * hole);
		}
	}
	// What stands up from the face turns the light on it.
	vec3 r1 = cross(world[1], n);
	vec3 r2 = cross(n, world[0]);
	float det = dot(world[0], r1);
	if (abs(det) > 1e-14) n = normalize(abs(det) * n - sign(det) * (dot(slope, along[0]) * r1 + dot(slope, along[1]) * r2));
	return c;
}
`;
