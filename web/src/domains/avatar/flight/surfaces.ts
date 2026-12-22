import type { FlightCountry } from "./environment";
import { clouds } from "./ground";
import { RIPPLES } from "./dunes";
import { desertLandGlsl, landGlsl, seaStateGlsl, swellGlsl } from "./heights";
import { iceSurfaceGlsl } from "./ice";
import { isleGlsl } from "./isles";
import { foamGlsl, foamReach, foamShows } from "./foam";
import { cascades, oceanSampleGlsl, slopeBetween } from "./ocean";
import { SHADE_SPAN } from "./oasis";

/**
 * Each country's surface, worked out per pixel: its colour (albedo, in linear light) and how the
 * sun and the sky light it. `sun` is how much sunlight reaches the point past the ground's own
 * shadows and the clouds'.
 */

const f = (x: number) => (Number.isInteger(x) ? `${x}.0` : String(x));

/** Turns n by a height pattern whose slope is `slope` (per metre, in x and z). */
export const bendGlsl = /* glsl */ `
vec3 bent(vec3 n, vec2 slope) {
	return normalize(n + vec3(-slope.x, 0.0, -slope.y));
}
/** Turns n by a height pattern laid on the surface, whose slope in 3D is \`slope\`. */
vec3 bent3(vec3 n, vec3 slope) {
	return normalize(n - (slope - dot(slope, n) * n));
}
/** How much of a pattern of this wavelength (metres) still shows, given the pixel's footprint. */
float shows(float wavelength, float footprint) {
	return 1.0 - smoothstep(0.15, 0.35, footprint / wavelength);
}
`;

/**
 * Where snow lies on the mountains, metres: lower over the sea of clouds, whose peaks stand out
 * white, and nearly down to the water among the glaciers; and up to where moss and grass grow on the
 * gentle ground under the clouds (among the glaciers nothing does).
 */
const snowLine: Record<"clouds" | "glacier", number> = {
	clouds: clouds.top - 60,
	glacier: 110,
};
const greenLine = -120;

/**
 * The mountains, coloured by their own shape: rock on what is too steep to hold anything, scree
 * under it and down the gullies, snow where it can lie, ice in the high valleys, green low down.
 * The shape is read again for each picture element, finer than the grid: that carries the ridges
 * and gullies far off.
 */
const mountain = (land: "clouds" | "glacier") => /* glsl */ `
${landGlsl(land)}
${stillWater(land)}
${land === "glacier" ? iceSurfaceGlsl : ""}
vec3 shade(vec3 grid, vec3 view, float dist, float footprint, float sun) {
	vec2 q = vPos.xz;
	float y = vPos.y;
	vec4 m = landAt(q, dFdx(q), dFdy(q));
	float relief = m.w;
	vec3 n = normalize(vec3(-m.y, 1.0, -m.z));
	vec3 m1 = noised(q, 9);
	vec3 m2 = noised(q, 61);
	vec4 m3 = sided(vPos, n, 199);
	// How fast things change from one picture element to the next is taken before any branch, where
	// every element works it out.
	vec3 facet = normalize(cross(dFdx(vPos), dFdy(vPos)));
	facet *= facet.y < 0.0 ? -1.0 : 1.0;
	float contour = y / 4.0 + 1.5 * m2.x + 0.6 * m3.x;
	float w = fwidth(contour);
	${
		land === "glacier"
			? `vec2 body = iceAt(q);
	if (m.x < WATER && vMark.w > 0.0 && y > WATER + 0.6)
		return glacierIce(q, body.x, facet, view, footprint, sun);`
			: ""
	}
	if (m.x < WATER) {
		// Where the grid still slopes over the water's edge, it is shore; in the fjords, whose long
		// shores show the grid's steps, it is water all the same.
		if (${land === "glacier" ? "true" : "y < WATER + 0.6"}) {
			vec3 c = water(view, dist, footprint, sun, WATER - m.x);
			${
				land === "glacier"
					? `// Broken ice drifting before the glacier's front.
			// (The white ice all round pales the sky's blue on it.)
			vec3 paled = mix(uSkyAmbient, vec3(dot(uSkyAmbient, vec3(0.3, 0.45, 0.25))), 0.75) * 1.3;
			float bits = noised(q, 331).x + 0.6 * noised(q, 907).x * shows(4.5, footprint);
			float drift = smoothstep(-0.16, 0.0, body.x) * 0.55;
			float bit = smoothstep(0.62 - drift, 0.7 - drift, bits + 0.25 * m2.x);
			// Farther out thin sea ice, broken into plates, in wide fields with open water between.
			float field = smoothstep(-0.12, 0.22, noised(q, 13).x + 0.35 * m1.x + 0.5 * smoothstep(60.0, 0.0, WATER - m.x));
			float crack = min(abs(m2.x + 0.3 * bits), abs(noised(q + 700.0, 97).x + 0.2 * bits));
			float plate = smoothstep(0.015, 0.05 + footprint * 0.012, crack) * smoothstep(0.42, 0.47 + footprint * 0.01, field + 0.55 * noised(q, 151).x + 0.12 * bits);
			c = mix(c, vec3(0.5, 0.58, 0.65) * (0.85 + 0.3 * bits) * (sunLight() * max(uSunDir.y, 0.0) * sun + paled), plate * 0.8);
			c = mix(c, vec3(0.62, 0.72, 0.77) * (sunLight() * max(uSunDir.y, 0.0) * sun + paled), bit * 0.9);`
					: ""
			}
			return c;
		}
	}
	// Crags too small for the mountain's own shape, sharper near by.
	// Each is worked out only where it still shows.
	vec4 r1 = footprint < 5.0 ? sided(vPos, n, 487) : vec4(0.0);
	vec4 r2 = footprint < 2.0 ? sided(vPos, n, 1201) : vec4(0.0);
	// Their grain in the rock's colour carries a little farther than their shape in its light.
	vec3 grain = 1.0 - smoothstep(vec3(2.9, 1.2, 0.35), vec3(5.0, 2.0, 0.6), vec3(footprint));
	float steep = 1.0 - smoothstep(0.7, 0.84, n.y + 0.05 * m3.x);
	vec4 r3 = footprint < 0.6 ? sided(vPos, n, 3907) : vec4(0.0);
	vec3 crags = -sign(m3.x) * m3.yzw * 0.9 * shows(20.6, footprint)
		- sign(r1.x) * r1.yzw * 0.8 * shows(8.4, footprint)
		+ r2.yzw * 0.4 * shows(3.4, footprint) + r3.yzw * 0.2 * shows(1.0, footprint);
	vec3 rn = bent3(n, crags * (0.4 + 0.6 * steep));
	// Snow: down to a lower line in the hollows than on the ribs, and off the steep rock.
	float line = ${f(snowLine[land])} + 260.0 * m1.x + 90.0 * m2.x + ${land === "glacier" ? 0.7 : 1.1} * clamp(relief, -140.0, 140.0);
	float high = smoothstep(line - 110.0, line + 110.0, y + 40.0 * m3.x);
	float holds = smoothstep(${land === "glacier" ? "0.5, 0.66" : "0.66, 0.79"}, rn.y + 0.07 * m3.x - 0.0016 * clamp(relief, -140.0, 140.0)${
		// High up the snow clings to steeper rock, most on the side the wind leaves it on.
		land === "glacier"
			? " + 0.14 * smoothstep(700.0, 1700.0, y) + 0.16 * dot(n.xz, vec2(0.8, 0.6))"
			: ""
	});
	float snow = high * holds;
	// The rock: each part of the country its own, from slate to a warm brown; the ribs weathered
	// pale, the gullies dark and wet.
	vec3 stone = mix(vec3(0.062, 0.066, 0.074), vec3(0.112, 0.103, 0.093), smoothstep(-0.35, 0.35, m1.y * 220.0 + 0.4 * m2.x));
	stone *= 0.85 + 0.3 * smoothstep(-0.5, 0.5, m2.x + 0.6 * m3.x);
	stone *= 0.72 + 0.5 * smoothstep(-90.0, 90.0, relief);
	// Beds, faint, tilted, and coming and going.
	float bed = footprint < 3.8 ? noised(vec2(y * 1.7 + 0.32 * q.x + 0.18 * q.y + 26.0 * m3.x, 40.0 * m2.x), 211).x : 0.0;
	stone *= 1.0 + 0.45 * bed * steep * shows(11.0, footprint) * smoothstep(-0.3, 0.3, m2.x);
	stone *= 0.68 + 0.6 * smoothstep(-0.5, 0.5, 0.6 * r1.x * grain.x + 0.6 * r2.x * grain.y + 0.5 * r3.x * grain.z);
	float loose = (1.0 - steep) * (1.0 - smoothstep(-50.0, 20.0, relief));
	stone = mix(stone, vec3(0.15, 0.142, 0.132) * (0.85 + 0.3 * r2.x * grain.y), loose * 0.7);
	${
		land === "glacier"
			? `// Nothing grows here: frost and blown snow lie on the bare ground, thicker where it is gentle.
	float frost = smoothstep(0.62, 0.9, rn.y + 0.12 * m2.x + 0.1 * m3.x) * (0.45 + 0.4 * smoothstep(-0.35, 0.3, m3.x + 0.5 * m2.x + 0.4 * r1.x * grain.x));
	stone = mix(stone * vec3(0.72, 0.84, 1.0), vec3(0.62, 0.68, 0.75), frost);`
			: `// Moss, heath and grass on the gentle ground low down, thinning upwards.
	float green = (1.0 - smoothstep(${f(greenLine - 230)}, ${f(greenLine)}, y - 130.0 * m1.x - 60.0 * m3.x + 0.6 * relief)) * smoothstep(0.7, 0.83, rn.y + 0.05 * m3.x);
	stone = mix(stone, mix(vec3(0.036, 0.047, 0.022), vec3(0.075, 0.078, 0.036), smoothstep(-0.5, 0.5, m2.x + 0.5 * r1.x * grain.x + 0.5 * r2.x * grain.y)) * (0.8 + 0.4 * smoothstep(-0.4, 0.4, r3.x * grain.z)), green * 0.9);`
	}
	vec3 snowColour = vec3(0.8, 0.83, 0.88);
	vec3 albedo = mix(stone, snowColour, snow);
	// Glaciers on the smooth floors of the high valleys: snow-covered at the top, bare blue-grey
	// ice with rubble along it lower down, crevasses across it where it steepens. The crevasses run
	// along the lines of one height; how many of them a picture element spans is taken outside any
	// branch, so neighbouring elements agree.
	float ice = smoothstep(0.86, 0.93, n.y) * (1.0 - smoothstep(-60.0, -28.0, relief)) * smoothstep(line - 420.0, line - 330.0, y);
	if (ice > 0.0) {
		float firn = smoothstep(line - 260.0, line - 40.0, y);
		vec3 bare = mix(vec3(0.27, 0.38, 0.45), vec3(0.44, 0.52, 0.56), smoothstep(-0.4, 0.4, m3.x));
		vec3 iceColour = mix(bare, snowColour, firn);
		float rubble = smoothstep(-62.0, -40.0, relief + 14.0 * m3.x) * 0.8;
		iceColour = mix(iceColour, vec3(0.1, 0.095, 0.09), rubble * (1.0 - 0.7 * firn));
		float falls = 1.0 - smoothstep(0.93, 0.985, n.y);
		float gap = 1.0 - smoothstep(0.03, 0.09 + w, abs(fract(contour) - 0.5));
		gap = mix(gap, 0.18, smoothstep(0.25, 0.6, w));
		iceColour = mix(iceColour, vec3(0.03, 0.08, 0.11), gap * falls * smoothstep(-0.2, 0.25, noised(q, 151).x) * (1.0 - rubble) * 0.8);
		albedo = mix(albedo, iceColour, ice);
	}
	// Valleys and gullies see less of the sky than crests.
	float open = clamp(0.5 + 0.5 * smoothstep(-170.0, 60.0, relief), 0.0, 1.0) * (0.75 + 0.25 * n.y);
	float white = max(snow, ice);
	vec3 ln = normalize(mix(rn, n, 0.6 * white));
	float lit = dot(ln, uSunDir);
	// Snow and ice take light a little round their edges, and the shade on them is blue.
	float ndl = mix(max(lit, 0.0), clamp((lit + 0.12) / 1.12, 0.0, 1.0), white);
	// (Light scattered within the snow and off the slopes round it pales the blue of the sky.)
	vec3 sky = ambientOn(ln);
	sky = mix(sky, vec3(dot(sky, vec3(0.3, 0.45, 0.25))), 0.6 * white);
	vec3 c = albedo * (sunLight() * ndl * sun + sky * open);
	vec3 r = reflect(-view, ln);
	c += sunLight() * sun * ice * 0.05 * pow(max(dot(r, uSunDir), 0.0), 40.0);
	return c;
}
`;

/**
 * Still water, the fjord's and the lakes' under the clouds: the mountains and the sky mirrored in it (drawn upside down beforehand
 * into uReflection), broken a little by small ripples, dark green-blue where one looks down into it.
 */
const stillWater = (land: "clouds" | "glacier") => /* glsl */ `
${land === "glacier" ? "uniform sampler2D uReflection;\nuniform vec2 uScreen;" : ""}
vec3 water(vec3 view, float dist, float footprint, float sun, float depth) {
	// Ripples drawn out across the view, as on still water a breath of wind wrinkles.
	vec2 q = vPos.xz * vec2(0.87, 3.3);
	vec3 a = noised(q + vec2(uTime * 0.48, -uTime * 0.34), 613);
	vec3 b = noised(q * 4.0 - vec2(uTime * 0.48, -uTime * 0.34), 613);
	vec3 g = noised(vPos.xz, 47);
	float calm = 0.35 + 0.65 * smoothstep(-0.35, 0.35, g.x);
	vec2 wave = (a.yz * 2.0 * shows(6.7, footprint) + b.yz * 0.6 * shows(1.7, footprint)) * calm;
	vec3 wn = normalize(vec3(wave.x * 0.6, 1.0, wave.y * 0.5));
	vec3 r = reflect(-view, wn);
	vec3 mirrored;
${
	land === "glacier"
		? `	vec2 uv = gl_FragCoord.xy / uScreen + wave * vec2(0.006, 0.016) * 4.0;
	vec4 back = texture(uReflection, clamp(uv, 0.001, 0.999));
	mirrored = back.rgb;
	// Where the sky shows in the water (its distance is the sky's), so do the clouds' grey
	// undersides, read from how much cloud stands there only (the full shape costs too much here).
	if (back.a > 30000.0 && r.y > 0.02) {
		vec3 at = vPos + r * ((uLayer.x + 120.0 - vPos.y) / r.y);
		float cloud = smoothstep(0.3, 0.6, coverAt(at.xz).x) * smoothstep(0.02, 0.12, r.y);
		mirrored = mix(mirrored, sunLight() * 0.09 + uSkyAmbient * 0.9, cloud);
	}
`
		: `	r.y = max(r.y, 0.02);
	mirrored = skyColour(r);
	vec3 at = vPos + r * ((uLayer.x + 120.0 - vPos.y) / r.y);
	mirrored = mix(mirrored, sunLight() * 0.12 + uSkyAmbient * 0.9, 0.35 + 0.5 * smoothstep(0.0, 0.9, coverAt(at.xz).x));
`
}	float fresnel = 0.02 + 0.98 * pow(1.0 - max(dot(view, wn), 0.0), 5.0);
	float shore = (1.0 - smoothstep(0.0, 18.0, depth));
	vec3 body = ${
		// A glacier's meltwater is clouded with the rock it has ground to flour.
		land === "glacier"
			? "mix(vec3(0.05, 0.095, 0.115), vec3(0.11, 0.16, 0.175), shore * 0.6)"
			: "mix(vec3(0.002, 0.008, 0.014), vec3(0.02, 0.045, 0.045), shore * 0.6)"
	};
	body *= sunLight() * 0.4 * sun + uSkyAmbient * 1.4;
	vec3 c = mix(body, mirrored, 0.1 + 0.75 * fresnel);
	vec3 hv = normalize(uSunDir + view);
	c += sunLight() * sun * pow(max(dot(wn, hv), 0.0), 1800.0) * 4.0;
	return c;
}`;

/**
 * An island (./isles.ts), from its own shape: a beach of pale sand where it comes gently out of the
 * water and dark, wet rock where it does not; scrub behind the beach, forest above it, thicker and
 * darker down the gullies; rock where it is too steep for either.
 */
const islandGlsl = /* glsl */ `
${isleGlsl}
vec3 island(vec4 isle, float footprint, float sun) {
	vec2 p = vPos.xz;
	float height = isle.x;
	vec3 n = normalize(vec3(-isle.y, 1.0, -isle.z));
	vec3 m1 = noised(p, 89);
	vec3 m2 = noised(p, 331);
	vec3 r1 = footprint < 2.6 ? noised(p, 709) : vec3(0.0);
	vec3 r2 = footprint < 1.1 ? noised(p, 1777) : vec3(0.0);
	vec4 g1 = footprint < 4.0 ? sided(vPos, n, 487) : vec4(0.0);
	// How far a place lies below the ribs beside it, for the size of the island there.
	float hollow = clamp(-isle.w / (6.0 + 0.16 * height), -1.0, 1.0);
	float steep = 1.0 - smoothstep(0.74, 0.86, n.y + 0.07 * m2.x + 0.05 * g1.x);
	// The sea wears the soil off the lowest slopes: sand lies on the gentle ones only.
	float bluff = smoothstep(0.24, 0.42, length(isle.yz) + 0.08 * m2.x) * (1.0 - smoothstep(5.0, 11.0, height + 3.0 * m2.x));
	float rock = max(steep, bluff);
	float beach = (1.0 - smoothstep(2.0, 3.4, height + 1.1 * m1.x + 0.8 * m2.x)) * (1.0 - bluff);
	float woods = smoothstep(3.2, 7.5, height + 2.4 * m1.x + 1.5 * m2.x + 3.0 * hollow);
	vec3 sand = mix(vec3(0.6, 0.54, 0.42), vec3(0.5, 0.44, 0.33), smoothstep(-0.4, 0.4, m2.x));
	sand *= mix(0.72, 1.0, smoothstep(0.1, 0.9, height));
	vec3 scrub = mix(vec3(0.085, 0.105, 0.042), vec3(0.14, 0.135, 0.065), smoothstep(-0.4, 0.4, m2.x + 0.4 * r1.x));
	vec3 forest = mix(vec3(0.05, 0.072, 0.028), vec3(0.018, 0.038, 0.016), smoothstep(-0.7, 0.7, hollow + 0.5 * m1.x));
	// Crowns side by side: lit tops, and dark between.
	float crowns = 0.55 * m2.x * shows(12.4, footprint) + 0.6 * r1.x * shows(5.8, footprint) + 0.7 * r2.x * shows(2.3, footprint);
	forest *= 1.0 + 0.9 * crowns;
	// On the ribs of high ground, wind-cut grass between the woods.
	float grass = smoothstep(0.1, 0.75, m1.x + 0.5 * m2.x - 0.9 * hollow) * smoothstep(14.0, 45.0, height);
	forest = mix(forest, scrub * 0.85, grass * 0.8);
	vec3 stone = mix(vec3(0.075, 0.07, 0.066), vec3(0.15, 0.135, 0.115), smoothstep(-0.5, 0.5, m2.x + 0.8 * g1.x));
	stone *= mix(0.7, 1.0, smoothstep(0.3, 2.2, height));
	vec3 albedo = mix(mix(scrub, forest, woods), sand, beach);
	albedo = mix(albedo, stone, rock);
	float green = (1.0 - rock) * (1.0 - beach);
	vec3 ln = bent(n, (m2.yz * 3.0 * shows(12.4, footprint) + r1.yz * 2.2 * shows(5.8, footprint) + r2.yz * 0.9 * shows(2.3, footprint)) * green * (0.35 + 0.65 * woods));
	ln = bent3(ln, g1.yzw * 1.3 * shows(8.4, footprint) * rock);
	float ndl = max(dot(ln, uSunDir), 0.0);
	float open = 1.0 - 0.45 * max(hollow, 0.0);
	return albedo * (sunLight() * ndl * sun + ambientOn(ln) * 0.9 * open);
}
`;

const shade: Record<FlightCountry, () => string> = {
	clouds: () => mountain("clouds"),
	glacier: () => mountain("glacier"),
	ocean: () => /* glsl */ `
uniform float uTime;
${swellGlsl("swellAt", (l) => `shows(${l}, size)`)}
${seaStateGlsl}
${oceanSampleGlsl}
${foamGlsl}
${islandGlsl}
vec3 shade(vec3 n, vec3 view, float dist, float footprint, float sun) {
	vec2 p = vPos.xz;
	/** Metres over the sea; below 0 the water's depth. */
	float e = vMark.x;
	vec3 m1 = noised(p, 233);
	// Where this point of the water was before the waves shifted it: the sea's patterns are laid
	// there. Each patch's place, and how fast it changes across the picture (for how finely the
	// patch is read), found before any branch, where every picture element still has them.
	vec2 q = p - vMark.zw;
	// Read coarser the farther off (three times as coarse by the middle distance): what a picture
	// element there would catch of the small waves flickers from one to the next, so it goes into
	// the roughness instead, which keeps the light the same without the speckle.
	float blur = 1.0 + 2.0 * smoothstep(40.0, 500.0, dist);
	${cascades
		.map(
			(_, i) => `vec2 uv${i} = seaAt${i}(q);
	vec2 ux${i} = dFdx(uv${i}) * blur;
	vec2 uy${i} = dFdy(uv${i}) * blur;`,
		)
		.join("\n\t")}
	vec2 qx = dFdx(q);
	vec2 qy = dFdy(q);
	// Near a shore and on land the island is read again for each picture element, finer than the
	// grid: that draws the shore's line and the gullies.
	vec2 px = dFdx(p);
	vec2 py = dFdy(p);
	float dry = 0.0;
	vec3 shore = vec3(0.0);
	if (e > -24.0) {
		vec4 isle = isleAt(p, px, py, footprint, true);
		e = mix(e, isle.x, smoothstep(-24.0, -12.0, e));
		// Within the picture element the shore runs through, the two mix: a line without steps.
		float blend = max(0.02, 0.6 * (abs(dot(isle.yz, px)) + abs(dot(isle.yz, py))));
		dry = clamp(0.5 + 0.5 * e / blend, 0.0, 1.0);
		if (dry > 0.0) shore = island(vec4(max(e, 0.0), isle.yzw), footprint, sun);
		if (dry >= 1.0) return shore;
		e = min(e, 0.0);
	}
	float state = seaState(q);
	float amount = seaAmount(state, -e);
	// Where the wind blows harder, in patches, the shortest waves are rougher (far off, paler
	// and darker reaches of the sea).
	float gust = smoothstep(-0.45, 0.55, 0.7 * noised(q, 23).x + 0.5 * noised(q, 61).x);
	// The swell, worked out again here for each picture element, so its light is not the grid's;
	// then the wind's sea from the patches, each read as finely as the picture element allows.
	// What a coarser level of a patch averages away it still gives as roughness: the mean square
	// of the slopes, less the square of their mean. Past a patch's reach it is not read at all,
	// and all its waves are roughness.
	// Near by the waves whole, in the middle distance lower, far off none: there all of them are
	// roughness.
	float nearby = seaShown(length(q - uCam.xz));
	vec3 sw = swellAt(q, footprint) * nearby;
	vec2 slope = sw.yz;
	float variance = 0.0;
	float foamed = 0.0;
	float lift = 0.0;
	${cascades
		.map(
			({ from, to, reach, lit }, i) => `{
		float shown = (1.0 - smoothstep(${f(Math.round(reach * 0.67))}, ${f(reach)}, dist)) * nearby;
		float whole = ${f(slopeBetween(from, to) * lit * lit)} * amount * amount;
		variance += whole * (1.0 - shown);
		if (shown > 0.0) {
		vec4 s = textureGrad(uSlope${i}, uv${i}, ux${i}, uy${i});
		slope += seaBack${i}(s.xy) * amount * ${f(lit)} * shown;
		variance += ((max(s.z - s.x * s.x, 0.0) + max(s.w - s.y * s.y, 0.0)) * amount * amount * ${f(lit * lit)}
			+ dot(s.xy, s.xy) * amount * amount * ${f(lit * lit)} * (1.0 - shown)) * shown;
		${
			i < 2
				? `if (dist < ${f(foamReach.far)}) {
			vec4 d = textureGrad(uShift${i}, uv${i}, ux${i} / blur, uy${i} / blur);
			foamed += d.w * ${i === 0 ? "1.0" : "0.5"};
			lift += d.y * amount;
		}`
				: ""
		}
		}
	}`,
		)
		.join("\n\t")}
	vec3 nw = normalize(vec3(-slope.x, 1.0, -slope.y));
	// The foam the waves left where they broke (gathered in the patches, ./ocean.ts). They are
	// worked out for a sea of one height: the higher it runs here, and in the gusts, the less must
	// have gathered before the water shows white, so a quiet sea has a white crest here and there
	// and a rough one is streaked all over.
	float least = mix(${f(foamShows.quiet)}, ${f(foamShows.rough)}, smoothstep(0.35, 1.5, amount)) - 0.06 * gust;
	float reached = 1.0 - smoothstep(${f(foamReach.fade)}, ${f(foamReach.far)}, dist);
	float left = clamp((foamed - least) / ${f(foamShows.whole)}, 0.0, 1.0) * reached;
	vec2 caps = left > 0.0 ? frothed(q, qx, qy, left) : vec2(0.0);
	// Below the shortest wave the patches hold, the spectrum's shorter waves and then the
	// ripples down to the smallest, as roughness: rougher in the gusts and the rougher the sea.
	// All told, about what Cox and Munk measured off the sun's glitter for this wind
	// (0.003 + 0.00512 U, about 0.08 for 15 m/s), so the sea far off is no pond.
	float s2 = ${f(slopeBetween(cascades[cascades.length - 1]!.to, 0.28))} * amount * amount
		+ (0.014 + 0.022 * gust) * (0.45 + 0.55 * state) + variance;
	float crestN = clamp(lift / (0.9 * amount + 0.1), 0.0, 1.0) * (1.0 - smoothstep(${CRESTS_NEAR * 0.6}.0, ${CRESTS_NEAR}.0, dist));

	// The light off the surface: the sky and the clouds, and the sun's glitter. A rough sea's
	// facets tilt toward the eye, so far off it mirrors less than a calm one would, and higher sky.
	float cv = max(dot(view, nw), 0.0);
	float fresnel = 0.02 + 0.98 * pow(1.0 - max(cv, sqrt(s2) * 0.9), 5.0);
	vec3 r = reflect(-view, nw);
	r.y = max(abs(r.y), sqrt(s2) * 0.6);
	r = normalize(r);
	vec3 seen = skyColour(r);
	${cloudReflection()}
	vec3 hv = normalize(uSunDir + view);
	float ch = max(dot(hv, nw), 1e-3);
	float ch2 = ch * ch;
	float glints = exp(-(1.0 - ch2) / (ch2 * s2)) / (3.14159 * s2 * ch2 * ch2);
	float fh = 0.02 + 0.98 * pow(1.0 - max(dot(view, hv), 0.0), 5.0);
	float spec = fh * glints / (4.0 * max(view.y, 0.06)) * smoothstep(-0.02, 0.03, uSunDir.y);

	// The light from under the surface: the deep's own blue, and over the banks the bottom,
	// seen bent through the waves, its red taken first by the water.
	vec3 ext = vec3(0.33, 0.058, 0.028);
	vec3 deep = vec3(0.0016, 0.011, 0.034);
	float sy = max(uSunDir.y, 0.05);
	vec3 scatter = deep * (sunLight() * sun * (0.25 + 0.75 * sy) + uSkyAmbient * 1.6);
	vec3 body = scatter;
	float depth = -e;
	if (depth < 60.0) {
		depth = max(0.4, depth + 2.4 * noised(p, 467).x + 0.9 * noised(p, 1229).x);
		vec3 tr = refract(-view, nw, 0.75);
		float path = min(depth / max(-tr.y, 0.15), 90.0);
		vec2 b = p + tr.xz * path;
		vec3 b1 = noised(b, 467);
		vec3 b2 = noised(b, 1777);
		vec3 b3 = noised(b, 89);
		// Pale sand in ripples; dark beds of weed in patches; coral heads and rock in the shallows.
		vec3 bed = mix(vec3(0.58, 0.53, 0.41), vec3(0.45, 0.41, 0.31), smoothstep(-0.4, 0.4, b2.x));
		bed *= 1.0 + 0.12 * sin(dot(b, vec2(0.33, 0.944)) * 7.0 + b1.x * 6.0) * shows(0.9, footprint);
		float weed = smoothstep(0.12, 0.42, b3.x + 0.35 * b1.x) * smoothstep(3.0, 9.0, depth);
		bed = mix(bed, vec3(0.045, 0.06, 0.03), weed * 0.85);
		float coral = smoothstep(0.32, 0.6, b1.x + 0.4 * b2.x) * (1.0 - smoothstep(6.0, 20.0, depth));
		bed = mix(bed, mix(vec3(0.2, 0.15, 0.11), vec3(0.06, 0.05, 0.045), smoothstep(-0.2, 0.3, b2.x)), coral);
		// The light the waves gather into bright, moving lines on the bottom.
		float c1 = noised(b + uTime * vec2(0.45, 0.2), 1531).x;
		float c2 = noised(b - uTime * vec2(0.25, -0.4), 1201).x;
		float caustic = pow(max(0.0, 1.0 - abs(c1 + c2) * 2.4), 5.0) * shows(2.6, footprint) * exp(-depth / 12.0);
		vec3 inSun = sunLight() * sun * sy * (0.6 + 2.4 * caustic) * exp(-ext * depth / max(sy * 1.15, 0.35));
		vec3 inSky = uSkyAmbient * 0.9 * exp(-ext * depth);
		vec3 through = exp(-ext * path);
		body = scatter * (1.0 - through) + bed * (inSun + inSky) * through;
	}
	// The bubbles driven under where a wave broke turn the water round the foam a milky green-blue.
	float milky = smoothstep(-0.24, 0.48, foamed - least) * reached;
	body += vec3(0.006, 0.05, 0.056) * (sunLight() * sun * (0.2 + 0.8 * sy) * 0.7 + uSkyAmbient) * milky;
	vec3 c = mix(body, seen, fresnel);
	c += sunLight() * sun * spec * (1.0 - uNight * 0.6);
	// Sunlight through the thin top of a wave, green-blue, brightest looking toward the sun.
	float back = 0.25 + 0.75 * pow(max(-dot(view, uSunDir), 0.0), 3.0);
	c += vec3(0.0, 0.05, 0.045) * sunLight() * sun * sy * back * smoothstep(0.55, 0.95, crestN) * shows(6.0, footprint);
	// Surf where the bottom shoals.
	float surf = (1.0 - smoothstep(0.5, 2.0, depth)) * (0.5 + 0.5 * sin(depth * 2.1 - uTime * 1.3 + m1.x * 4.0));
	surf *= smoothstep(-0.1, 0.3, m1.x + 0.3);
	// Foam is lit as the wave it lies on is, the light going some way round in it; whitest where it
	// lies thick, on a crest just broken, and greyer as a thin, wet film.
	float foam = clamp(max(caps.x * 0.96, surf * 0.68), 0.0, 1.0);
	vec3 up = normalize(vec3(-slope.x, 1.0, -slope.y) * vec3(1.3, 1.0, 1.3));
	vec3 white = mix(vec3(0.27, 0.33, 0.36), vec3(0.8, 0.81, 0.82), max(caps.y, surf * 0.8))
		* (sunLight() * 0.7 * sun * max(dot(up, uSunDir) + 0.2, 0.0) / 1.2 + ambientOn(up));
	return mix(mix(c, white, foam), shore, dry);
}
`,
	desert: () => /* glsl */ `
${desertLandGlsl}
uniform float uTime;
/** The palms' shade over the nearest oasis (./palms.ts), and where that lies (z: 0 when there is none). */
uniform sampler2D uShade;
uniform vec3 uShadeAt;
uniform highp sampler2DArray uRipples;
/**
 * Soft streaks along \`way\` (in the field's frame), \`wide\` metres across and \`far\` long: how much
 * there (-1 to 1), then the same as a slope across them. The way is one of sixteen, two blended, so
 * a streak keeps its place while the slope it runs down turns.
 */
vec3 streaks(vec2 way, float wide, float far, vec2 dx, vec2 dy) {
	float turn = atan(way.y, way.x) * ${(8 / Math.PI).toFixed(5)};
	float k = floor(turn);
	float w = smoothstep(0.25, 0.75, turn - k);
	vec3 sum = vec3(0.0);
	for (int i = 0; i < 2; i++) {
		float share = i == 0 ? 1.0 - w : w;
		if (share <= 0.0) continue;
		float a = (k + float(i)) * ${(Math.PI / 8).toFixed(6)};
		vec2 d = vec2(cos(a), sin(a));
		mat2 on = mat2(-d.y / wide, d.x / far, d.x / wide, d.y / far);
		float s = textureGrad(uRipples, vec3(on * inField * 0.01, 0.0), on * dx * 0.01, on * dy * 0.01).w;
		sum += share * s * vec3(1.0, -d.y, d.x);
	}
	return sum;
}
/** Sand of one colour, a shade paler or redder from place to place. */
vec3 sandColour(vec2 q, float dunes, float slope) {
	float patches = noised(q, 23).x;
	vec3 c = mix(vec3(0.44, 0.255, 0.13), vec3(0.475, 0.3, 0.17), smoothstep(-0.45, 0.45, patches));
	// Between the dunes it is coarser and greyer; on the slip faces loose and pale.
	c = mix(c, vec3(0.385, 0.275, 0.19), 0.55 * (1.0 - smoothstep(0.5, 11.0, dunes + 3.0 * patches)));
	return c * (1.0 + 0.06 * smoothstep(0.45, 0.6, slope));
}
/** Still water with the sky in it, palms along the far shore, and the lake's bed near this one. */
vec3 lake(vec2 q, vec3 view, float footprint, float sun, float shore) {
	vec3 w1 = noised(q + uTime * vec2(0.35, 0.2), 1777);
	vec3 w2 = noised(q - uTime * vec2(0.2, 0.3), 3571);
	vec3 n = normalize(vec3(0.0, 1.0, 0.0) - vec3(w1.y, 0.0, w1.z) * 0.02 * shows(2.3, footprint) - vec3(w2.y, 0.0, w2.z) * 0.008 * shows(1.1, footprint));
	float fresnel = 0.02 + 0.98 * pow(1.0 - max(dot(n, view), 0.0), 5.0);
	vec3 r = reflect(-view, n);
	r.y = abs(r.y);
	vec3 seen = skyColour(r);
	seen = mix(seen, vec3(dot(seen, vec3(0.2126, 0.7152, 0.0722))), 0.35);
	// What stands on the shore the ray comes to, as high up as it is there.
	float up = r.y / max(length(r.xz), 1e-3) * (18.0 - shore * 1.6);
	float grove = 1.0 - smoothstep(6.0, 15.0, up + 5.0 * noised(q + r.xz * 40.0, 331).x);
	seen = mix(seen, vec3(0.05, 0.062, 0.03) * (sunLight() * 0.5 + ambientOn(vec3(0.0, 1.0, 0.0))), grove * 0.75);
	vec3 deep = mix(vec3(0.012, 0.045, 0.045), vec3(0.17, 0.15, 0.09), exp(shore * 0.28));
	vec3 body = deep * (sunLight() * 0.55 * sun * max(uSunDir.y, 0.0) + ambientOn(vec3(0.0, 1.0, 0.0)));
	vec3 c = mix(body, seen, fresnel);
	return c + sunLight() * sun * 0.5 * pow(max(dot(reflect(-uSunDir, n), view), 0.0), 400.0);
}
vec3 shade(vec3 grid, vec3 view, float dist, float footprint, float sun) {
	vec2 q = vPos.xz;
	float bare;
	float shore;
	float dunes;
	vec3 land = desertAt(q, dFdx(q), dFdy(q), bare, shore, dunes);
	float grove = 0.0;
	float under = 0.0;
	vec2 g = (q - uShadeAt.xy) / ${SHADE_SPAN}.0 + 0.5;
	if (uShadeAt.z > 0.0 && min(g.x, g.y) > 0.0 && max(g.x, g.y) < 1.0) {
		grove = max(textureLod(uShade, g, max(0.6, log2(footprint))).r, 0.0) * uShadeAt.z;
		under = textureLod(uShade, g, 3.5).r * uShadeAt.z;
	}
	sun *= 1.0 - 0.8 * grove;
	if (shore < 0.0) return lake(q, view, footprint, sun, shore);
	float slope = length(land.yz);
	float rock = smoothstep(-1.8, 0.4, bare + 1.5 * noised(q, 331).x);
	// The sand banked up against a rock lies gently, however steep the rock goes on under it.
	float most = mix(1.0, min(1.0, 0.15 / max(slope, 1e-3)), smoothstep(-5.0, -3.0, bare) * (1.0 - rock));
	land.yz *= most;
	slope *= most;
	vec3 n = normalize(vec3(-land.y, 1.0, -land.z));
	vec3 albedo = sandColour(q, dunes, slope);
	float loose = (1.0 - rock) * smoothstep(6.0, 30.0, shore);
	vec2 dx = dFdx(q);
	vec2 dy = dFdy(q);
	if (loose > 0.0 && footprint < 3.0) {
		dx = fieldTurn * dx;
		dy = fieldTurn * dy;
		float sliding = smoothstep(0.46, 0.56, slope);
		// (Where two fields of dunes run into each other there are none: each has its own.)
		float within = smoothstep(0.55, 0.8, ofField);
		vec2 on = vec2(0.0);
		// The wind draws long, faint streaks over the open sand.
		vec3 drawn = streaks(vec2(1.0, 0.0), 2.4, 34.0, dx, dy) + 1.4 * streaks(vec2(1.0, 0.2), 9.0, 120.0, dx, dy);
		on += drawn.yz * 0.011 * (1.0 - sliding) * within;
		albedo *= 1.0 + 0.02 * drawn.x * (1.0 - sliding) * within;
		// Down the slip faces it has run in tongues.
		if (sliding > 0.0) {
			vec3 run = streaks(fieldTurn * land.yz, 0.55, 16.0, dx, dy) + 0.8 * streaks(fieldTurn * land.yz, 2.2, 40.0, dx, dy);
			on += run.yz * 0.025 * sliding * within;
			albedo *= 1.0 + 0.02 * run.x * sliding * within;
		}
		// Ripples across the wind, bending a little: in some reaches the sand is covered with them, in
		// others there is hardly a trace.
		float reach = smoothstep(-0.12, 0.4, noised(q, 9).x + 0.35 * noised(q, 37).x);
		float rippled = (0.06 + 0.94 * reach) * (1.0 - smoothstep(0.38, 0.5, slope)) * within;
		if (rippled > 0.0 && footprint < 0.9) {
			vec2 bend = 5.0 * vec2(noised(q, 41).x, noised(q, 29).x);
			vec4 r = textureGrad(uRipples, vec3((inField + bend) / ${RIPPLES}.0, 0.0), dx / ${RIPPLES}.0, dy / ${RIPPLES}.0);
			on += r.yz * rippled;
			albedo *= 1.0 + (3.0 * r.x + 0.04 * r.w) * rippled;
		}
		n = bent(n, (on * loose) * fieldTurn);
	}
	if (rock > 0.0) {
		// Bare rock: dark beds with paler ones between, cracks taken across the face they are on, and
		// sand on every ledge that holds it.
		vec4 r1 = sided(vPos, n, 199);
		vec4 r2 = sided(vPos, n, 683);
		vec4 r3 = sided(vPos, n, 1777);
		vec3 face = bent3(n, (-sign(r1.x) * r1.yzw * 3.0 * shows(20.0, footprint) - sign(r2.x) * r2.yzw * 1.3 * shows(6.0, footprint) + r3.yzw * 0.45 * shows(2.3, footprint)) * rock);
		float beds = sin((vPos.y + 4.0 * r1.x) * 0.62) * 0.5 + 0.5;
		vec3 stone = mix(vec3(0.105, 0.07, 0.05), vec3(0.2, 0.135, 0.09), 0.55 * beds + 0.45 * smoothstep(-0.4, 0.5, r1.x + 0.5 * r2.x));
		stone *= 0.8 + 0.4 * smoothstep(-0.5, 0.5, r2.x);
		float held = smoothstep(0.72, 0.9, n.y + 0.12 * r1.x) * (1.0 - smoothstep(20.0, 60.0, bare) * 0.6);
		albedo = mix(albedo, mix(stone, albedo * 0.94, held * 0.85), rock);
		n = normalize(mix(n, face, 1.0 - 0.7 * held));
	}
	if (shore < 130.0) {
		// Round the water: damp sand, reeds at its edge, then grass in tufts, thinning out.
		float b1 = noised(q, 331).x;
		float b2 = noised(q, 1201).x * shows(3.4, footprint);
		float damp = 1.0 - smoothstep(2.0, 26.0, shore + 10.0 * b1);
		albedo *= 1.0 - 0.45 * damp;
		float grass = (1.0 - smoothstep(22.0, 105.0, shore + 60.0 * b1)) * smoothstep(-0.3, 0.2, b2 + 0.6 * b1 + 0.36 - shore * 0.007);
		float reeds = (1.0 - smoothstep(2.0, 8.0, shore + 3.0 * b2)) * smoothstep(-0.35, 0.05, b1 + 0.4 * b2);
		albedo = mix(albedo, mix(vec3(0.1, 0.115, 0.045), vec3(0.17, 0.165, 0.075), 0.5 + 0.7 * b2), grass * 0.85);
		albedo = mix(albedo, vec3(0.06, 0.08, 0.03), reeds * 0.9);
	}
	float ndl = max(dot(n, uSunDir), 0.0);
	// A slip face that falls away from the sun lies in the shade of its own crest, which is sharper
	// than the map the shadows are cast by.
	float away = smoothstep(0.44, 0.52, slope) * (1.0 - rock) * smoothstep(0.1, 0.5, dot(land.yz, uSunDir.xz) / max(slope * length(uSunDir.xz), 1e-3));
	sun *= mix(1.0, smoothstep(0.02, 0.3, ndl), away);
	// The sky's light, and the sun's thrown back up off sand all round: warm in the shade.
	vec3 c = albedo * (sunLight() * ndl * sun
		+ ambientOn(n) * 0.62 * (1.0 - 0.5 * under) * (1.0 + 0.7 * dot(n.xz, uSunDir.xz))
		+ sunLight() * smoothstep(0.0, 0.45, uSunDir.y) * vec3(0.44, 0.29, 0.16) * (0.62 - 0.4 * n.y) * 0.62);
	// Grazing light picks out the crests.
	float rim = pow(1.0 - max(dot(n, view), 0.0), 4.0) * 0.08 * (1.0 - rock);
	return c + sunLight() * sun * rim * albedo * max(ndl + 0.3, 0.0);
}
`,
};

/** The underside of the clouds over the sea, mirrored on the water. */
/**
 * Metres from the eye that the light through the sea's crests is drawn to, fading out over its
 * last two fifths.
 */
const CRESTS_NEAR = 300;

function cloudReflection() {
	return /* glsl */ `
	// Mirrored in the moving facets of the waves the clouds are blurred: their amount alone, no
	// fine edges (which, swept across by the facets, would draw lines on the water).
	vec4 high = cirrusAt(vPos, r, 1.0);
	seen = mix(seen, high.rgb, high.a);
	if (r.y > 0.02) {
		vec3 at = vPos + r * ((uLayer.x + 120.0 - vPos.y) / r.y);
		float cloud = smoothstep(0.1, 0.7, coverAt(at.xz).x);
		vec3 belly = sunLight() * 0.09 + uSkyAmbient * 0.9;
		seen = mix(seen, belly, cloud * smoothstep(0.02, 0.12, r.y));
	}`;
}

export function surfaceGlsl(land: FlightCountry) {
	return shade[land]();
}
