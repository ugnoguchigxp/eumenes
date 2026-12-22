import type { CorrosionFeatures } from "./kinds";

/** The layers of corrosion, each a piece of the shader put together in ./glsl.ts. */

/** The patterns everything goes by, where rust has got to, and rust itself. */
export const rustGlsl = ({
	waterline,
	verdigris,
}: CorrosionFeatures) => /* glsl */ `
CorrosionBase corrosionBase(Corrodible place) {
	CorrosionBase b;
	b.p = place.at / uGlobalScale;
	b.p1 = CORROSION_TURN * b.p;
	b.p2 = CORROSION_TURN * b.p1;
	b.normal = place.normal;
	b.up = place.up;
	b.pixel = place.pixel / uGlobalScale;
	b.upward = dot(place.normal, place.up);
	vec3 eye = place.eye / max(length(place.eye), 1e-5);
	float down = dot(eye, place.normal);
	b.leans = (eye - place.normal * down) / max(down, 0.4);
	b.hollow = place.hollow;
	b.age = uWeatheringAmount * place.share;
	float per = 1.0 / uRustScale;
	// Each finer than the last by four, bent by it, down to powder; left out where it is too fine to see.
	vec3 broad1; vec3 broad2; vec3 patchy1; vec3 patchy2; vec3 small1; vec3 small2;
	vec3 grain1 = vec3(0.0); vec3 grain2 = vec3(0.0);
	vec3 fine1 = vec3(0.0); vec3 fine2 = vec3(0.0);
	vec3 dust1 = vec3(0.0); vec3 dust2 = vec3(0.0);
	b.broad = corrosionFields(b.p1 * 0.42 * per, 1u, broad1, broad2);
	vec3 bend = b.broad.yzw - 0.5;
	b.patchy = corrosionFields(b.p2 * 1.7 * per + 1.2 * bend, 2u, patchy1, patchy2);
	b.small = corrosionFields(b.p1 * 6.8 * per + 1.1 * (b.patchy.yzw - 0.5), 3u, small1, small2);
	b.grain = vec4(0.5);
	b.fine = vec4(0.5);
	b.dust = vec4(0.5);
	float grainy = corrosionSeen(0.037 * uRustScale, b.pixel);
	float finely = corrosionSeen(0.0095 * uRustScale, b.pixel);
	float dusty = corrosionSeen(0.0026 * uRustScale, b.pixel);
	if (grainy > 0.0) b.grain = mix(b.grain, corrosionFields(b.p2 * 27.0 * per + 0.9 * (b.small.wyz - 0.5), 4u, grain1, grain2), grainy);
	if (finely > 0.0) b.fine = mix(b.fine, corrosionFields(b.p1 * 105.0 * per + 0.9 * (b.grain.wyz - 0.5), 5u, fine1, fine2), finely);
	if (dusty > 0.0) b.dust = mix(b.dust, corrosionFields(b.p2 * 390.0 * per + 0.6 * (b.fine.wyz - 0.5), 11u, dust1, dust2), dusty);
	// Back to the thing's own frame, those not to be seen taken out.
	broad1 = broad1 * CORROSION_TURN;
	patchy1 = (patchy1 * CORROSION_TURN) * CORROSION_TURN;
	patchy2 = (patchy2 * CORROSION_TURN) * CORROSION_TURN;
	small1 = small1 * CORROSION_TURN;
	small2 = small2 * CORROSION_TURN;
	grain1 = (grain1 * CORROSION_TURN) * CORROSION_TURN * grainy;
	grain2 = (grain2 * CORROSION_TURN) * CORROSION_TURN * grainy;
	fine1 = fine1 * CORROSION_TURN * finely;
	fine2 = fine2 * CORROSION_TURN * finely;
	dust1 = (dust1 * CORROSION_TURN) * CORROSION_TURN * dusty;
	b.climbs = 0.42 * per * dot(broad1, b.up);
	b.lumps = 0.08 * patchy1 + 0.2 * small1 * corrosionSeen(0.15 * uRustScale, b.pixel);
	b.grit = 0.3 * grain1 + 0.36 * fine1 + 0.4 * dust1;
	b.pits = fine1;
	b.field = 0.5 + 1.9 * (0.42 * (b.broad.x - 0.5) + 0.32 * (b.patchy.x - 0.5) + 0.17 * (b.small.x - 0.5) + 0.07 * (b.grain.x - 0.5) + 0.02 * (b.fine.x - 0.5));
	b.opens = 1.9 * per * (0.42 * 0.42 * broad1 + 0.32 * 1.7 * patchy1 + 0.08 * 6.8 * small1);
	b.rises = b.opens + 1.9 * per * (0.09 * 6.8 * small1 + 0.07 * 27.0 * grain1);
	b.sheet = 0.5 * b.patchy.y + 0.3 * b.small.y + 0.15 * b.grain.y + 0.05 * b.fine.y;
	b.sheets = per * (0.5 * 1.7 * patchy2 + 0.3 * 6.8 * small2 + 0.15 * 27.0 * grain2 + 0.05 * 105.0 * fine2);
	b.high = 9.0;
	b.above = 9.0;
	b.wet = 1.0;
	// More of it in hollows, where water stands, and on what faces up.
	float more = 0.5 * b.hollow + 0.2 * max(b.upward, 0.0);
	${
		waterline
			? `// Three belts: dry above, washed about the line, drowned below it.
	b.high = (place.height - uWaterlineHeight) / uGlobalScale;
	b.above = b.high + 0.3 * bend.x + 0.1 * (b.small.y - 0.5);
	b.wet = 1.0 - smoothstep(-0.02, 0.3, b.above);
	more += 0.45 * (1.0 - smoothstep(-0.4, 0.2, b.above));`
			: ""
	}
	float amount = clamp(uRustAmount * smoothstep(0.05, 0.9, b.age) * (1.0 + more), 0.0, 1.0);
	// Past the highest the field ever reaches while there is none: new metal is unmarked.
	float fresh = 1.0 - smoothstep(0.0, 0.1, amount);
	b.edge = 1.05 - 1.1 * amount + 0.6 * fresh;
	b.within = clamp((b.field - b.edge) / max(length(b.rises), 0.3) - 0.2 * fresh, -1.0, 1.0);
	b.deep = uRustColorDeep;
	b.bright = uRustColorBright;
	b.middle = sqrt(b.deep * b.bright);
	b.bare = vec3(0.4, 0.385, 0.37);
	${
		verdigris
			? `// Copper and bronze: a brown skin first, then blue green over it.
	b.deep = mix(b.deep, vec3(0.075, 0.042, 0.026), uVerdigrisAmount);
	b.middle = mix(b.middle, vec3(0.085, 0.195, 0.155), uVerdigrisAmount);
	b.bright = mix(b.bright, vec3(0.17, 0.36, 0.295), uVerdigrisAmount);
	// Bluer here, greener and greyer there.
	vec3 shade = mix(vec3(0.72, 0.86, 0.92), vec3(1.2, 1.02, 0.76), smoothstep(0.3, 0.7, 0.6 * b.patchy.z + 0.4 * b.small.y));
	b.middle *= mix(vec3(1.0), shade, uVerdigrisAmount);
	b.bright *= mix(vec3(1.0), shade * mix(0.7, 1.1, b.grain.z), uVerdigrisAmount);
	b.bare = mix(b.bare, vec3(0.62, 0.33, 0.2), uVerdigrisAmount);`
			: ""
	}
	return b;
}
/**
 * Rust over 'cover' of the place: powder, orange where it is young; brown where it is old, and there
 * it splits into sheets that lift and break off one after another, each a step down to the next.
 */
void corrosionRust(inout Corroded c, CorrosionBase b, float cover) {
	if (cover <= 0.0) return;
	float old = smoothstep(0.06, 0.4, b.field - b.edge);
	float tone = 0.42 + 0.3 * (b.broad.z - 0.5) + 0.42 * (b.patchy.z - 0.5) + 0.42 * (b.small.z - 0.5) + 0.36 * (b.grain.z - 0.5) + 0.34 * (b.fine.z - 0.5) + 0.3 * (b.dust.z - 0.5) + 0.16 * (1.0 - old) + 0.5 * (corrosionSpeck(b.p, b.pixel) - 0.5) * mix(0.35, 1.0, smoothstep(0.35, 0.6, 0.6 * b.patchy.z + 0.4 * b.small.x)) / (1.0 + 0.25 * dot(b.leans, b.leans));
	vec3 slope = b.lumps * (0.6 + 0.6 * old) + b.grit * (0.7 + 0.4 * old) * mix(0.25, 1.5, smoothstep(0.36, 0.64, 0.6 * b.small.y + 0.4 * b.patchy.x));
	float open = 1.0;

	float sheeted = old * smoothstep(0.26, 0.52, b.patchy.w + 0.35 * (b.small.w - 0.5));
	float steep = max(length(b.sheets) * 7.0, 1e-3);
	float level = b.sheet * 7.0;
	float seen = sheeted * (1.0 - smoothstep(0.12, 0.45, b.pixel * steep));
	if (seen > 0.0) {
		// Metres up from the edge of this sheet, and on to the edge of the one above.
		float past = fract(level) / steep;
		float under = (1.0 - fract(level)) / steep;
		float thick = max(0.0016, 0.9 * b.pixel);
		float edge = exp(-pow(min(past, under) / thick, 2.0));
		slope += 1.1 * seen * edge * b.sheets / max(length(b.sheets), 1e-3);
		// Each sheet has weathered for a time of its own: dark scale here, powder there.
		tone += seen * (0.52 * (fract(floor(level) * 0.618034 + 0.3) - 0.5) + 0.16 * exp(-past / 0.004));
		open *= 1.0 - seen * 0.48 * exp(-under / max(0.005, 1.5 * b.pixel));
	}

	vec3 rust = mix(b.deep * 0.7, b.deep, smoothstep(0.1, 0.32, tone));
	rust = mix(rust, b.middle, smoothstep(0.3, 0.56, tone));
	rust = mix(rust, b.bright, 0.9 * smoothstep(0.52, 0.86, tone));
	// Loose powder, paler and yellower, caught in the lee of what stands up.
	float powder = smoothstep(0.52, 0.74, 0.45 * b.dust.w + 0.3 * b.fine.w + 0.25 * b.small.w) * (1.0 - 0.6 * old);
	rust = mix(rust, b.bright * vec3(1.35, 1.3, 1.05), 0.32 * powder);
	// Eaten into by pits, round and dark at the bottom.
	float pit = smoothstep(0.52, 0.86, b.fine.x + 0.3 * (b.grain.x - 0.5)) * smoothstep(0.52, 0.75, b.small.w + 0.4 * (b.patchy.x - 0.5));
	rust *= 1.0 - 0.38 * pit;
	open *= 1.0 - 0.3 * pit;
	slope -= 0.7 * b.pits * pit * (1.0 - pit);

	c.colour = mix(c.colour, rust, cover);
	// An oxide is no metal, and as dull as a surface gets.
	c.metal *= 1.0 - cover;
	c.rough = mix(c.rough, 0.86 + 0.1 * b.grain.w, cover);
	c.slope += cover * slope;
	c.open *= mix(1.0, open, cover);
}
`;

/** Paint that cracks, lifts and falls off in flakes, bright metal along the newest breaks. */
export const paintGlsl = /* glsl */ `
void corrosionPaint(inout Corroded c, CorrosionBase b) {
	float over = b.within + 0.05 * (b.small.z - 0.5) + 0.026 * (b.grain.y - 0.5) + 0.014 * (b.fine.y - 0.5) + 0.004 * (b.dust.y - 0.5);
	vec3 way = b.rises / max(length(b.rises), 1e-3);
	float ages = smoothstep(0.02, 0.2, b.age);
	// Near the rust it has cracked into chips, and each has stayed or gone as a whole.
	float loose = 0.075 * uPeelContrast * ages;
	float crack = 9.0;
	vec3 aside = vec3(0.0);
	float chips = 26.0;
	float cracked = corrosionSeen(1.0 / chips, b.pixel);
	if (cracked > 0.0 && over > -0.22 && over < loose) {
		vec3 n = CORROSION_TURN * (CORROSION_TURN * b.normal);
		CorrosionChip chip = corrosionChip(b.p2 * chips + 0.35 * (b.grain.xyz - 0.5) + 0.1 * (b.fine.xyz - 0.5), n, 7u);
		crack = chip.edge / chips;
		aside = (chip.way * CORROSION_TURN) * CORROSION_TURN;
		float here = over + loose * cracked * (2.0 * chip.own - 1.0);
		float there = over + loose * cracked * (2.0 * chip.next - 1.0);
		over = here;
		if (here * there < 0.0 && crack < abs(here)) {
			over = sign(here) * crack;
			way = -sign(here) * aside;
			crack = 9.0;
		}
	}
	float soft = max(0.0008 + 0.05 * pow(1.0 - uPeelContrast, 3.0), 0.7 * b.pixel);
	float off = smoothstep(-soft, soft, over);
	// The paint itself: chalky and paler with age, dirt run down it, and no metal.
	float worn = b.age * (0.5 + 0.5 * b.patchy.y);
	vec3 paint = mix(c.colour * (1.0 - b.age * (0.3 * smoothstep(0.35, 0.75, b.small.y) + 0.2 * smoothstep(0.4, 0.75, b.grain.y) + 0.24 * smoothstep(0.36, 0.7, 0.6 * b.fine.y + 0.4 * b.dust.z))), vec3(1.2 * dot(c.colour, vec3(0.333)) + 0.03), 0.2 * worn);
	float shine = mix(0.38, 0.78, worn);
	vec3 slope = b.age * (0.04 * b.lumps + 0.05 * b.grit);
	float open = 1.0;
	float nears = smoothstep(-0.2, -0.01, over) * (1.0 - off) * ages;
	if (nears > 0.0) {
		vec3 stain = mix(b.middle, b.bright, 0.5) * 1.5;
		// Rust creeps under it: a stain at the edge and along the cracks.
		float bleeds = 0.55 * exp(min(over, 0.0) / 0.012) * smoothstep(0.3, 0.6, b.small.w) + 0.55 * nears * nears * exp(-crack / 0.007) * cracked;
		paint = mix(paint, paint * 0.35 + stain * 0.4, min(bleeds, 0.85) * (0.6 + 0.8 * (b.fine.w - 0.5)));
		float line = cracked * smoothstep(0.35, 0.8, nears) * smoothstep(0.42, 0.62, b.patchy.z + 0.5 * (b.small.x - 0.5));
		float wide = max(0.0009 * mix(0.35, 1.9, smoothstep(0.3, 0.7, b.grain.w)), 0.7 * b.pixel);
		float split = line * min(1.0, 0.0022 * mix(0.5, 1.3, b.grain.w) / wide) * (1.0 - smoothstep(0.6 * wide, 1.6 * wide, crack));
		paint = mix(paint, b.deep * 0.4, 0.75 * split);
		shine = mix(shine, 0.95, split);
		open *= 1.0 - 0.5 * split;
		// Its edges curl up from what they have let go of.
		slope += aside * 0.5 * line * exp(-crack / 0.0035) + way * 0.45 * uPeelContrast * exp(min(over, 0.0) / 0.0022) * cracked;
		float seen = corrosionSeen(0.05, b.pixel);
		if (seen > 0.0) {
			// Here and there a blister, not yet broken.
			CorrosionCell blister = corrosionCell(b.p2 * 17.0 + 0.2 * (b.grain.xyz - 0.5), CORROSION_TURN * (CORROSION_TURN * b.normal), 0.5 * nears * smoothstep(0.5, 0.72, b.patchy.z), vec3(0.0), 6u);
			float dome = seen * smoothstep(1.0, 0.8, blister.far);
			slope -= (blister.way * CORROSION_TURN) * CORROSION_TURN * dome * blister.far * 0.3;
			paint = mix(paint, paint * 0.6 + stain * 0.2, 0.5 * dome * smoothstep(0.55, 0.95, blister.far));
		}
	}
	Corroded under = c;
	under.colour = b.bare * (0.45 + 0.45 * b.fine.y + 0.35 * b.dust.y);
	under.metal = 1.0;
	under.rough = 0.55 + 0.25 * b.fine.z;
	// Bare metal only where a flake has just come away.
	float fresh = smoothstep(0.58, 0.68, b.patchy.w + 0.25 * (b.small.y - 0.5)) * (1.0 - smoothstep(0.004, 0.016 + 0.02 * b.small.w, over + 0.012 * (b.fine.w - 0.5)));
	fresh *= smoothstep(0.3, 0.7, uPeelContrast);
	corrosionRust(under, b, 1.0 - 0.75 * fresh);
	// The step down from the paint, and the shade under its edge.
	float lip = max(0.0022, 1.1 * b.pixel);
	float step1 = exp(-over * over / (lip * lip)) * uPeelContrast * corrosionSeen(0.02, b.pixel);
	under.open *= 1.0 - 0.6 * uPeelContrast * corrosionSeen(0.05, b.pixel) * (1.0 - smoothstep(0.0, 0.016, over));
	c.colour = mix(paint, under.colour, off);
	c.metal = under.metal * off;
	c.rough = mix(shine, under.rough, off);
	c.slope = mix(slope, under.slope, off) - way * 1.2 * step1 * (1.0 - 0.8 * fresh);
	c.open = mix(open, under.open, off);
}
`;

/** Runs of rust down the sides, from the rust above them. */
export const streaksGlsl = /* glsl */ `
/** Whether there is rust 'rise' metres up from here. */
float corrosionAbove(CorrosionBase b, float rise) {
	float patchy = corrosionFields(CORROSION_TURN * (CORROSION_TURN * (b.p + b.up * rise)) * 1.7 / uRustScale + 1.2 * (b.broad.yzw - 0.5), 2u).x;
	return smoothstep(b.edge - 0.11, b.edge + 0.08, 0.5 + 1.9 * (0.42 * (b.broad.x + b.climbs * rise - 0.5) + 0.42 * (patchy - 0.5)));
}
/**
 * How strongly a run shows here, 0 to 1. Each hangs on a line of its own straight down, some 'wide'
 * metres from the next, and is as long, broad and dark as it happens to be; it spreads as it
 * fades: narrowing too, it would be a wedge. 'rise': metres up to where it starts. 'e1', 'e2': two level ways, 'face' the one the face looks.
 */
float corrosionRun(CorrosionBase b, vec3 e1, vec3 e2, vec2 face, float wide, float high, uint seed, out float rise) {
	vec2 at = vec2(dot(b.p, e1), dot(b.p, e2)) / wide + 0.16 * (b.small.yz - 0.5) + 0.1 * (b.grain.yz - 0.5);
	float height = dot(b.p, b.up) / high;
	float soft = clamp(b.pixel / (0.25 * wide), 0.0, 0.6);
	ivec2 base = ivec2(floor(at - 0.5));
	float most = 0.0;
	rise = 0.0;
	for (int k = 0; k < 4; k++) {
		ivec2 line = base + ivec2(k & 1, k >> 1);
		vec4 r = corrosionBytes(corrosionHash(ivec3(line, 0), seed));
		float level = height + 7.0 * r.w;
		vec4 own = corrosionBytes(corrosionHash(ivec3(line, int(floor(level)) + 1), seed + 1u));
		float reach = mix(0.26, 0.64, own.y);
		float down = (0.64 + 0.36 * own.x - fract(level)) / reach;
		if (down <= 0.0 || down >= 1.0) continue;
		vec2 off = at - vec2(line) - 0.5 - (r.xy - 0.5) * 0.56;
		float over = dot(off, face);
		float size = mix(0.12, 0.44, own.z * sqrt(own.z)) * smoothstep(0.55, 0.4, abs(over)) * (0.75 + 0.5 * down);
		// Too thin to be one, it would be a hairline.
		if (size < 0.06) continue;
		float far = length(off - face * over) / size + 0.3 * (b.fine.z - 0.5) + 0.25 * (b.dust.z - 0.5);
		float here = (1.0 - smoothstep(0.1 - 0.1 * soft, 1.0 + soft, far)) * smoothstep(0.0, 0.07, down) * pow(1.0 - down, 0.75) * mix(0.42, 1.0, own.w);
		if (here > most) {
			most = here;
			rise = down * reach * high;
		}
	}
	return most;
}
void corrosionStreaks(inout Corroded c, CorrosionBase b) {
	float side = smoothstep(0.3, 0.85, sqrt(max(0.0, 1.0 - b.upward * b.upward)));
	float amount = side * uStreakIntensity * smoothstep(0.15, 0.75, b.age);
	if (amount <= 0.0) return;
	// Drawn out along the way down: across it a run is a finger wide, along it a metre long.
	vec3 q = b.p - b.up * dot(b.p, b.up) * 0.975;
	vec4 wide = corrosionFields(CORROSION_TURN * q * 17.0 + 0.2 * (b.small.yzw - 0.5), 7u);
	float show = corrosionSeen(0.018, b.pixel);
	vec4 thin = show > 0.0 ? corrosionFields(CORROSION_TURN * q * 58.0 + 0.25 * (b.grain.zwy - 0.5), 8u) : vec4(0.5);
	thin = mix(vec4(0.5), thin, show);
	float rusty = 1.0 - smoothstep(-0.01, 0.02, b.within);
	if (rusty > 0.0) {
		vec3 e1 = normalize(cross(b.up, abs(b.up.x) < 0.8 ? vec3(1.0, 0.0, 0.0) : vec3(0.0, 0.0, 1.0)));
		vec3 e2 = cross(b.up, e1);
		vec2 face = normalize(vec2(dot(b.normal, e1), dot(b.normal, e2)));
		// Broad ones from the large patches, narrow ones between them, and right under the rust a wash.
		float rise1;
		float rise2 = 0.0;
		float broad1 = corrosionRun(b, e1, e2, face, 0.09, 1.6, 31u, rise1);
		// Fed by the rust where it starts, or by what it passes on its way.
		if (broad1 > 0.0) broad1 *= max(corrosionAbove(b, rise1), corrosionAbove(b, 0.5 * rise1));
		float slim = show > 0.0 ? show * corrosionRun(b, e1, e2, face, 0.034, 0.9, 33u, rise2) : 0.0;
		if (slim > 0.0) slim *= max(corrosionAbove(b, rise2), corrosionAbove(b, 0.5 * rise2));
		float from = corrosionAbove(b, 0.1);
		float wash = 0.62 * corrosionAbove(b, mix(0.03, 0.75, smoothstep(0.25, 0.75, wide.y))) * smoothstep(0.42, 0.68, 0.6 * wide.x + 0.4 * thin.x);
		// From close by it is made of threads, each a drop's way down.
		float near1 = corrosionSeen(0.005, b.pixel);
		float strands = near1 > 0.0 ? mix(0.5, corrosionFields(CORROSION_TURN * q * 210.0 + 0.5 * (b.fine.zwy - 0.5), 12u).x, near1) : 0.5;
		// A broad one is a thin stain with dark threads in it, that part and give out one after another.
		float threads = smoothstep(0.4, 0.62, 0.55 * thin.x + 0.45 * wide.z + 0.22 * (broad1 - 0.5));
		float streak = amount * (broad1 * (1.1 + 2.6 * threads) + 2.8 * slim * (1.0 - 0.6 * broad1) + wash) * mix(0.2, 1.35, smoothstep(0.32, 0.66, 0.35 * thin.y + 0.2 * b.fine.y + 0.45 * strands));
		// Nor does it dry evenly.
		streak *= mix(0.65, 1.3, smoothstep(0.3, 0.7, 0.6 * b.small.z + 0.4 * b.patchy.z));
		// Thin it tints what it runs over, thick it covers it, darkest where it starts.
		streak = (1.0 - exp(-1.8 * streak * (0.6 + 0.8 * thin.w))) * rusty;
		// Dark where it leaves the rust, and yellower the farther down it has run.
		float ran = max(broad1 * smoothstep(0.0, 0.6, rise1), slim * smoothstep(0.0, 0.35, rise2));
		vec3 stain = mix(b.deep * 0.85, b.bright * 0.8, clamp(0.3 + 0.8 * (thin.z - 0.5) + 0.7 * ran, 0.0, 1.0));
		vec3 tint = mix(vec3(0.9), b.bright / max(max(b.bright.r, max(b.bright.g, b.bright.b)), 1e-3), 0.62);
		c.colour = mix(c.colour * mix(vec3(1.0), tint, min(1.0, 1.6 * streak)), stain, 0.92 * streak);
		// Dirt washed down beside it.
		c.colour *= 1.0 - 0.6 * amount * from * rusty * smoothstep(0.5, 0.8, 0.5 * wide.z + 0.5 * thin.y) * smoothstep(0.4, 0.65, 0.7 * b.patchy.y + 0.3 * b.broad.y);
		c.metal *= 1.0 - 0.8 * streak;
		c.rough = mix(c.rough, 0.85, 0.8 * streak);
	}
	// Over the rust itself, darker and lighter runs, here and there: all over it they would be the grain of wood.
	c.colour *= max(0.25, 1.0 + 1.25 * amount * smoothstep(0.35, 0.65, 0.7 * b.patchy.y + 0.3 * b.small.y) * (1.0 - rusty) * (0.65 * (wide.w - 0.5) + 0.45 * (thin.y - 0.5)));
}
`;

/** Plate so far gone that there is none left, thin and dark round the edge. */
export const holesGlsl = /* glsl */ `
/** How much of the plate rust has eaten, 0 to 1. */
float corrosionEaten(CorrosionBase b) {
	return smoothstep(0.35, 1.0, b.age) * smoothstep(0.0, 0.25, b.field - b.edge);
}
/** Metres into the hole, below 0 outside it. */
float corrosionGone(CorrosionBase b) {
	// The coarse of it alone opens the plate. The fine breaks its rim in points and notches and pricks
	// holes beside it, but leaves next to nothing standing within: a scrap would have nothing to hold it.
	float fine = 0.133 * (b.grain.x - 0.5) + 0.038 * (b.fine.x - 0.5);
	float thin = b.field - fine - 0.28 * (b.small.x - 0.5) + 0.04 * (b.small.w - 0.5) + 0.15 * b.hollow;
	// (Too fine to see, each counts as what it comes to on the whole, or a hole would be wider from afar.)
	fine += 0.13 * (0.1 + corrosionSeen(0.037 * uRustScale, b.pixel) * 0.15 - abs(b.grain.w - 0.5)) + 0.07 * (0.1 + corrosionSeen(0.0095 * uRustScale, b.pixel) * 0.15 - abs(b.fine.w - 0.5)) + 0.3 * (0.16 - abs(b.small.z - 0.5));
	thin += max(0.38 * fine, -0.003) + 0.009;
	thin *= corrosionEaten(b);
	return uHoleThreshold >= 1.0 ? -1.0 : (thin - uHoleThreshold) / max(length(b.opens), 0.8);
}
void corrosionHoles(inout Corroded c, CorrosionBase b) {
	float into = corrosionGone(b);
	// Looked into aslant, a hole shows the thickness of the plate at its far side.
	float cut = into - 0.017 * (0.4 + 1.2 * smoothstep(0.35, 0.65, b.grain.y)) * clamp(dot(b.leans, b.opens) / max(length(b.opens), 0.8), 0.3, 1.2);
	c.solid = -min(into, cut);
	if (into > 0.0) {
		// That face looks into the hole, so that light tells its lower side from its upper.
		c.colour = mix(b.deep * 0.6, b.bright, clamp(1.3 * (0.4 * b.fine.y + 0.35 * b.dust.y + 0.35 * b.grain.z - 0.25), 0.0, 1.0)) * 0.85;
		c.metal = 0.0;
		c.rough = 0.95;
		c.slope = 0.6 * b.grit - 1.4 * b.opens / max(length(b.opens), 1e-3);
		// Dark where it hangs over, so that the hole parts from the plate all round.
		c.open = mix(0.42, 1.0, smoothstep(-0.7, 0.5, dot(b.opens, b.up) / max(length(b.opens), 1e-3)));
		return;
	}
	// Where the patterns are steep a hole seems near that never comes: only thinned plate has a rim.
	float rim = smoothstep(-0.09, 0.0, into) * smoothstep(0.3, 0.8, corrosionEaten(b));
	if (rim <= 0.0) return;
	// Bare of scale and thin as it is, it is paler than what is about it: dark, it would pass for a burn.
	c.colour = mix(c.colour, mix(b.middle, b.bright, 0.5 * b.grain.y + 0.6 * b.fine.y - 0.05) * (0.7 + 0.6 * b.dust.y), 0.42 * smoothstep(-0.03, -0.006, into + 0.06 * (b.grain.z - 0.5)) * rim);
	c.colour = mix(c.colour, b.middle, 0.5 * smoothstep(-0.02, -0.002, into) * smoothstep(0.42, 0.62, 0.6 * b.small.y + 0.4 * b.grain.y));
	c.metal *= 1.0 - rim;
	c.rough = mix(c.rough, 0.95, rim);
	// The plate bends in toward it, and its broken edge is a face of its own: lit below, in shade above.
	vec3 inward = b.opens / max(length(b.opens), 1e-3);
	float broken = smoothstep(-0.016 - b.pixel, -0.004, into) * corrosionSeen(0.03, b.pixel);
	c.slope -= inward * rim * (0.5 * corrosionSeen(0.09, b.pixel) + 1.6 * broken);
}
/** Whether there is plate at a place, for the depths that shadows are read from. */
float corrosionSolid(Corrodible place) {
	// The finest patterns move no shadow that could be seen.
	place.pixel = 1e3;
	return step(corrosionGone(corrosionBase(place)), 0.0);
}
`;

/** Slime and weed where it is wet, white salt where it dries. */
export const marineGlsl = ({ waterline }: CorrosionFeatures) => /* glsl */ `
void corrosionMarine(inout Corroded c, inout CorrosionBase b) {
	float grows = smoothstep(0.1, 0.6, b.age);
	float dries = ${waterline ? "smoothstep(0.08, 0.3, b.above) * (1.0 - smoothstep(0.45, 1.5, b.above))" : "1.0 - 0.8 * uWetness"};
	float crust = 0.16 * b.patchy.w + 0.24 * b.small.w + 0.26 * b.grain.w + 0.2 * b.fine.w + 0.14 * b.dust.y;
	// Dried on as a thin powder, thick only in grains.
	float salt = uSaltCrustAmount * dries * grows * min(1.0, smoothstep(0.51, 0.66, crust) * smoothstep(0.25, 0.7, 0.55 * b.dust.w + 0.45 * b.fine.x) * 1.3 + 0.35 * smoothstep(0.56, 0.72, 0.2 * b.grain.w + 0.4 * b.fine.w + 0.4 * b.dust.w));
	c.colour = mix(c.colour, vec3(0.5, 0.495, 0.47) * (0.7 + 0.6 * b.dust.x), 0.55 * salt);
	c.rough = mix(c.rough, 0.92, salt);
	c.metal *= 1.0 - salt;
	${
		waterline
			? `// A belt of it about the line, thinning downward.
	float climbs = b.above + 0.4 * (b.patchy.y - 0.5) + 0.16 * (b.small.y - 0.5);
	float belt = (1.0 - smoothstep(-0.02, 0.2, climbs)) * mix(0.5, 1.45, smoothstep(-0.75, -0.1, climbs));`
			: "float belt = 0.7 + 0.3 * b.upward;"
	}
	float amount = uAlgaeAmount * grows * belt * (1.0 + 0.3 * b.hollow);
	float film = 0.5 + 1.9 * (0.4 * (b.patchy.w - 0.5) + 0.28 * (b.small.x - 0.5) + 0.26 * (b.grain.x - 0.5) + 0.22 * (b.fine.y - 0.5) + 0.12 * (b.dust.z - 0.5));
	// Out of its reach where there is to be none.
	float edge = 1.05 - 1.15 * min(amount, 1.0) + 0.7 * smoothstep(0.12, 0.0, amount);
	float algae = 0.45 * smoothstep(edge - 0.05, edge + 0.35, film) + 0.55 * smoothstep(edge + 0.08, edge + 0.2, film);
	// It does not begin all at once: before the weed comes a thin dark slime.
	float slime = smoothstep(edge - 0.32, edge + 0.02, film) * smoothstep(0.0, 0.12, amount);
	if (slime <= 0.0) return;
	c.colour = mix(c.colour, c.colour * vec3(0.42, 0.5, 0.36) + vec3(0.008, 0.011, 0.004), 0.8 * slime);
	c.rough = mix(c.rough, 0.45, 0.5 * slime);
	if (algae <= 0.0) return;
	vec3 green = mix(vec3(0.022, 0.032, 0.014), vec3(0.085, 0.1, 0.036), 0.3 * b.small.y + 0.3 * b.grain.y + 0.2 * b.fine.z + 0.2 * b.dust.z);
	// In tufts that hang: pale at the tips, dark between them.
	vec3 tips1; vec3 tips2;
	float hairy = corrosionSeen(0.0125, b.pixel);
	vec4 hair = hairy > 0.0 ? corrosionFields(CORROSION_TURN * (b.p - 0.72 * b.up * dot(b.p, b.up)) * 78.0 + 1.6 * (b.small.yzw - 0.5) + 1.1 * (b.grain.yzw - 0.5) + 0.5 * (b.fine.yzw - 0.5), 13u, tips1, tips2) : vec4(0.5);
	hair = mix(vec4(0.5), hair, hairy);
	float tuft = 0.24 * b.small.y + 0.14 * b.grain.x + 0.62 * hair.x;
	// From close by each is made of threads that hang and part, not of the grains of rust.
	vec3 thread1 = vec3(0.0); vec3 thread2;
	float stringy = corrosionSeen(0.0045, b.pixel);
	float thread = 0.5;
	if (stringy > 0.0) {
		vec3 hangs = b.p - 0.9 * b.up * dot(b.p, b.up) + 0.016 * (b.grain.yzw - 0.5) + 0.05 * (b.small.yzw - 0.5) + 0.006 * (hair.yzw - 0.5);
		thread = mix(0.5, corrosionFields(CORROSION_TURN * hangs * 230.0, 14u, thread1, thread2).x, stringy);
		thread1 = thread1 * CORROSION_TURN;
		thread1 -= 0.9 * b.up * dot(thread1, b.up);
	}
	green *= mix(0.3, 1.9, smoothstep(0.3, 0.72, thread));
	green *= mix(0.62, 1.4, smoothstep(0.32, 0.68, tuft)) * (0.45 + 1.1 * mix(corrosionSpeck(b.p, b.pixel), 0.5, 0.7 * hairy));
	// The tufts stand in clumps, some thick and dark, some worn thin.
	float clump = smoothstep(0.32, 0.68, 0.6 * b.small.w + 0.25 * b.patchy.y + 0.15 * b.grain.y);
	green *= mix(0.6, 1.25, clump);
	green = mix(green, green * vec3(1.25, 1.05, 0.65), smoothstep(0.4, 0.7, b.small.z));
	green = mix(green, 0.35 * green + vec3(0.04, 0.03, 0.012), smoothstep(0.5, 0.75, b.patchy.z));
	c.colour = mix(c.colour, green, 0.95 * algae);
	c.metal *= 1.0 - algae;
	c.rough = mix(c.rough, 0.74, algae);
	// It holds the water in it, and hardly shines.
	b.wet *= 1.0 - 0.4 * algae;
	c.slope = mix(c.slope, 0.9 * b.lumps + 0.8 * (1.0 - 0.8 * stringy) * b.grit + 0.5 * stringy * thread1 + (hairy > 0.0 ? 0.38 * hairy * (tips1 * CORROSION_TURN) : vec3(0.0)), 0.93 * algae);
	// Thick enough to fill the cracks it grows over.
	c.open = mix(c.open, 1.0, 0.85 * algae);
	c.open *= 1.0 - 0.45 * algae * smoothstep(0.55, 0.36, tuft) - 0.8 * algae * (1.0 - algae);
}
`;

/** Barnacles: grown ones and, thicker about them, their young; see ./settle.ts for the largest. */
export const barnaclesGlsl = ({
	marineSurface,
}: CorrosionFeatures) => /* glsl */ `
/** One size of them, 'wide' metres across at the most, over 'often' of the place; 'rises': how fast that rises, a metre. */
void corrosionShells(inout Corroded c, CorrosionBase b, float often, vec3 rises, float wide, uint seed) {
	float cover = clamp(often, 0.0, 1.0);
	// Nor seen along the face: with no height of their own they would be discs stuck to it.
	float seen = corrosionSeen(wide, b.pixel) * (1.0 - smoothstep(2.4, 3.2, length(b.leans)));
	// Too small to tell apart: their colour, as much of it as they cover.
	float blur = 0.62 * cover * (1.0 - seen) * smoothstep(0.5, 0.62, 0.2 * b.small.y + 0.5 * b.grain.w + 0.3 * b.fine.w);
	c.colour = mix(c.colour, vec3(0.2, 0.17, 0.12) * (0.35 + 1.1 * b.fine.y), blur);
	c.metal *= 1.0 - blur;
	c.rough = mix(c.rough, 0.82, blur);
	if (seen <= 0.0) return;
	vec3 n = CORROSION_TURN * b.normal;
	// No shell is a true circle.
	CorrosionCell shell = corrosionCell(b.p1 / wide + 0.1 * (b.grain.xyz - 0.5), n, often, CORROSION_TURN * rises * wide, seed);
	if (shell.far > 1.25) return;
	float mouth = 0.3 + 0.1 * shell.own.y;
	if (shell.far < 1.0) {
		// It stands up: where sight meets the cone, not the plate beneath, is what is seen.
		vec3 leans = CORROSION_TURN * b.leans * 0.8 * uBarnacleHeight * (0.7 + 0.6 * shell.own.x);
		float narrows = 1.0 - mouth;
		leans *= min(1.0, 0.94 * narrows / max(length(leans), 1e-4));
		vec3 off = shell.way * shell.far;
		float a = dot(leans, leans) - narrows * narrows;
		float half1 = dot(off, leans) + narrows;
		float c1 = shell.far * shell.far - 1.0;
		off += leans * clamp(-c1 / (half1 + sqrt(max(half1 * half1 - a * c1, 0.0))), 0.0, 1.0);
		shell.far = length(off);
		shell.way = off / max(shell.far, 1e-4);
	}
	float soft = clamp(b.pixel / (0.4 * wide), 0.02, 0.3);
	vec3 one = normalize(cross(n, abs(n.y) < 0.8 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0)));
	vec3 round1 = cross(n, shell.way);
	float turn = atan(dot(shell.way, cross(n, one)), dot(shell.way, one)) + 6.2832 * shell.own.y;
	// Six plates with grooves between them, ribs down each that run out as toes at the foot.
	float ribs = cos(turn * 18.0 + 2.0 * sin(turn * 5.0));
	float far = shell.far * (1.0 - 0.022 * shell.own.x * ribs - 0.05 * sin(turn * 3.0 + 9.0 * shell.own.y));
	float body = seen * (1.0 - smoothstep(1.0 - soft, 1.0 + soft, far));
	// Dirt and shade about its foot hold it to what it stands on.
	// Most of it below, away from the sky.
	float under = 0.75 - 0.5 * dot(shell.way, CORROSION_TURN * b.up);
	c.open *= 1.0 - min(0.95 * under, 0.9) * seen * (1.0 - smoothstep(0.95, 1.25, shell.far)) * (1.0 - body);
	float groove = 1.0 - smoothstep(0.0, 0.2, abs(fract(turn * 0.95493) - 0.5));
	// The mouth is a kite, not a ring, and not always the same way about.
	float gape = mouth * (1.0 + 0.2 * cos(2.0 * turn) + 0.1 * cos(turn + 6.2832 * shell.own.x));
	float hole = 1.0 - smoothstep(gape - 0.05 - soft, gape + 0.5 * soft, shell.far);
	// Some gape empty; in the rest two pairs of plates meet in a bent line, sunk in the dark.
	float empty = step(0.6, fract(shell.own.x * 7.0));
	float beak = abs(sin(turn) * shell.far + 0.05 * sin(9.0 * cos(turn) * shell.far + 6.2832 * shell.own.y));
	float slit = max(empty, 1.0 - smoothstep(0.01, 0.045 + soft, beak));
	vec3 chalk = mix(vec3(0.24, 0.2, 0.14), vec3(0.5, 0.47, 0.405), fract(shell.own.y * 5.0));
	chalk *= mix(0.62, 1.08, fract(shell.own.x * 13.0));
	chalk = mix(chalk, vec3(0.1, 0.095, 0.055), 0.7 * smoothstep(0.5, 0.75, b.small.w + 0.35 * (b.fine.w - 0.5)));
	${marineSurface ? "chalk = mix(chalk, vec3(0.13, 0.145, 0.07), 0.6 * uAlgaeAmount * shell.own.x);" : ""}
	float grown = 0.5 + 0.5 * sin(shell.far * 46.0 + 5.0 * b.fine.x);
	chalk *= (1.0 - 0.4 * groove) * (0.88 + 0.12 * ribs) * (0.85 + 0.15 * grown) * (0.6 + 0.75 * b.fine.y);
	// Bleached at the lip, stained and dark at the foot.
	chalk *= 1.0 + 0.35 * smoothstep(0.62, mouth, shell.far);
	chalk *= mix(vec3(1.0), vec3(0.36, 0.31, 0.25), smoothstep(0.6, 1.0, shell.far + 0.2 * (b.fine.z - 0.5)));
	vec3 lid = mix(vec3(0.17, 0.145, 0.115) * (0.7 + 0.6 * b.dust.z), vec3(0.03, 0.025, 0.02), slit);
	// The shade its rim throws on them.
	lid *= mix(0.2, 0.9, smoothstep(gape, gape - 0.2, shell.far));
	c.colour = mix(c.colour, mix(chalk, lid, hole), body);
	c.metal *= 1.0 - body;
	c.rough = mix(c.rough, 0.88, body);
	c.open = mix(c.open, 1.0 - 0.45 * hole - 0.25 * groove, body);
	float steep = uBarnacleHeight * mix(-mix(1.35, 0.55, shell.far), 1.2, smoothstep(mouth + 0.02, mouth - 0.05, shell.far)) * (1.0 - smoothstep(mouth - 0.08, mouth - 0.2, shell.far));
	vec3 wall = shell.way * steep - round1 * (1.0 - hole) * 0.4 * uBarnacleHeight * sin(turn * 18.0 + 2.0 * sin(turn * 5.0));
	c.slope = mix(c.slope, wall * CORROSION_TURN + 0.25 * b.grit, body);
}
void corrosionBarnacles(inout Corroded c, CorrosionBase b) {
	vec3 rises;
	float colony = corrosionColony(b.p, b.up, b.high, b.upward, b.hollow, b.age, rises);
	// One rooted in the colony may still reach out here.
	if (colony + length(rises) * uBarnacleScale <= 0.0) return;
	corrosionShells(c, b, 1.5 * colony, 1.5 * rises, 0.55 * uBarnacleScale, 9u);
	corrosionShells(c, b, 1.2 * colony - 0.2, 1.2 * rises, uBarnacleScale, 10u);
}
`;
