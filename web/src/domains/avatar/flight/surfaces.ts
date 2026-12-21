import type { FlightCountry } from "./environment";
import { clouds, desert, ocean } from "./ground";
import { seaStateGlsl, swellGlsl } from "./heights";
import { cascades, oceanSampleGlsl, slopeBetween } from "./ocean";

/**
 * Each country's surface, worked out per pixel: its colour (albedo, in linear light) and how the
 * sun and the sky light it. `sun` is how much sunlight reaches the point past the ground's own
 * shadows and the clouds'.
 */

const f = (x: number) => (Number.isInteger(x) ? `${x}.0` : String(x));
const v2 = (xy: readonly number[]) =>
	`vec2(${xy[0]!.toFixed(4)}, ${xy[1]!.toFixed(4)})`;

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

/** Where snow lies on the mountains, metres: lower over the sea of clouds, whose peaks stand out white. */
const snowLine: Record<"clouds" | "glacier", number> = {
	clouds: clouds.top - 250,
	glacier: 560,
};

const mountain = (land: "clouds" | "glacier") => /* glsl */ `
${land === "glacier" ? fjordWater : ""}
vec3 shade(vec3 n, vec3 view, float dist, float footprint, float sun) {
	vec2 q = vPos.xz;
	float y = vPos.y;
	float iceDepth = vMark.x;
	float relief = vMark.y;
	${land === "glacier" ? "if (vMark.z > 0.0 && vMark.w < 1.0 && n.y > 0.97) return water(n, view, dist, footprint, sun);" : ""}
	vec4 m1 = sided(vPos, n, 97);
	vec4 m2 = sided(vPos, n, 331);
	// Crags and gullies too small for the grid, sharper near by.
	vec4 r1 = sided(vPos, n, 487);
	vec4 r2 = sided(vPos, n, 1201);
	vec3 rn = bent3(n, -sign(r1.x) * r1.yzw * 0.6 * shows(8.4, footprint) + r2.yzw * 0.22 * shows(3.4, footprint));
	float line = ${f(snowLine[land])} + 220.0 * m1.x + 0.25 * relief;
	float high = smoothstep(line - 160.0, line + 160.0, y);
	// Snow holds on all but the steepest faces, and gathers in the hollows and the gullies.
	float holds = smoothstep(0.5, 0.78, rn.y + 0.2 * m2.x + 0.16 * r1.x + 0.08 * (1.0 - smoothstep(-150.0, 0.0, relief)));
	float snow = high * holds;
	// The rock: grey granite and schist in beds, the gullies darker, the broken ribs paler, with
	// scree at the feet.
	vec3 dark = vec3(0.045, 0.047, 0.05);
	vec3 pale = vec3(0.12, 0.118, 0.115);
	vec3 stone = mix(dark, pale, 0.3 + 0.4 * smoothstep(-0.5, 0.5, m1.x + 0.5 * m2.x));
	float bed = 0.5 + 0.5 * sin((y + 40.0 * m1.x + 9.0 * r1.x) * 0.19);
	stone *= mix(1.0, 0.8 + 0.35 * bed, (1.0 - smoothstep(0.5, 0.85, n.y)) * shows(33.0, footprint));
	stone *= 0.82 + 0.3 * smoothstep(-0.4, 0.4, r1.x + 0.5 * r2.x);
	float scree = smoothstep(0.66, 0.82, n.y) * (1.0 - high) * (1.0 - smoothstep(-220.0, -60.0, relief));
	stone = mix(stone, vec3(0.13, 0.12, 0.11), scree * 0.5);
	// Low down, in the deepest valleys, grass and forest.
	float green = (1.0 - smoothstep(-900.0, -650.0 + 120.0 * m1.x, y)) * smoothstep(0.72, 0.86, rn.y);
	stone = mix(stone, mix(vec3(0.025, 0.04, 0.02), vec3(0.05, 0.065, 0.03), smoothstep(-0.3, 0.3, m2.x)), green);
	vec3 snowColour = vec3(0.8, 0.83, 0.88);
	vec3 albedo = mix(stone, snowColour, snow);
	// The glacier in the hollows: snow-covered firn high up, blue-grey ice lower, rubble along its
	// edges, and crevasses across it where it falls steeply (along the lines of one height).
	// The crevasses' lines of one height, and how many of them one picture element spans (taken
	// here, outside any branch, so neighbouring elements agree).
	float contour = y / 4.0 + 1.5 * m2.x;
	float w = fwidth(contour);
	float ice = smoothstep(-6.0, 4.0, iceDepth);
	${land === "glacier" ? "float berg = smoothstep(0.5, 2.5, vMark.w);\n\tice = max(ice, berg);" : ""}
	if (ice > 0.0) {
		float firn = smoothstep(line - 420.0, line - 60.0, y + 50.0 * m1.x);
		vec3 bare = mix(vec3(0.3, 0.42, 0.5), vec3(0.46, 0.55, 0.6), smoothstep(-0.4, 0.4, m2.x));
		vec3 iceColour = mix(bare, snowColour, firn);
		float edge = 1.0 - smoothstep(3.0, 28.0 + 20.0 * m1.x, iceDepth);
		float rubble = clamp(edge * 0.9 + (1.0 - firn) * smoothstep(0.0, 0.5, m1.x) * 0.5, 0.0, 1.0);
		${land === "glacier" ? "rubble *= 1.0 - berg;" : ""}
		iceColour = mix(iceColour, vec3(0.08, 0.075, 0.07), rubble * 0.85);
		float steep = (1.0 - smoothstep(0.85, 0.96, n.y));
		float gap = 1.0 - smoothstep(0.03, 0.09 + w, abs(fract(contour) - 0.5));
		gap = mix(gap, 0.18, smoothstep(0.25, 0.6, w));
		float crevasse = gap * steep * smoothstep(-0.2, 0.25, noised(q, 151).x) * (1.0 - rubble);
		iceColour = mix(iceColour, vec3(0.03, 0.08, 0.11), crevasse * 0.9);
		${land === "glacier" ? "iceColour = mix(iceColour, mix(vec3(0.55, 0.7, 0.76), snowColour, smoothstep(4.0, 18.0, vMark.w)), berg);" : ""}
		albedo = mix(albedo, iceColour, ice);
	}
	// Hollows get less of the sky than crests.
	float open = clamp(0.55 + 0.45 * smoothstep(-260.0, 120.0, relief), 0.0, 1.0) * (0.75 + 0.25 * n.y);
	float lit = dot(rn, uSunDir);
	float white = max(snow, ice);
	// Snow and ice take light a little round their edges, and the shade on them is blue.
	float ndl = mix(max(lit, 0.0), clamp((lit + 0.2) / 1.2, 0.0, 1.0), white);
	vec3 c = albedo * (sunLight() * ndl * sun + ambientOn(rn) * open * mix(vec3(1.0), vec3(0.85, 0.95, 1.15), white));
	vec3 r = reflect(-view, rn);
	c += sunLight() * sun * ice * 0.05 * pow(max(dot(r, uSunDir), 0.0), 40.0);
	return c;
}
`;

/**
 * The fjord's still water: the mountains and the sky mirrored in it (drawn upside down beforehand
 * into uReflection), broken a little by small ripples, dark green-blue where one looks down into it.
 */
const fjordWater = /* glsl */ `
uniform sampler2D uReflection;
uniform vec2 uScreen;
vec3 water(vec3 n, vec3 view, float dist, float footprint, float sun) {
	// Ripples drawn out across the view, as on still water a breath of wind wrinkles.
	vec2 q = vPos.xz * vec2(0.87, 3.3);
	vec3 a = noised(q + vec2(uTime * 0.48, -uTime * 0.34), 613);
	vec3 b = noised(q * 4.0 - vec2(uTime * 0.48, -uTime * 0.34), 613);
	vec3 g = noised(vPos.xz, 47);
	float calm = 0.35 + 0.65 * smoothstep(-0.35, 0.35, g.x);
	vec2 wave = (a.yz * 2.0 * shows(6.7, footprint) + b.yz * 0.6 * shows(1.7, footprint)) * calm;
	vec3 wn = normalize(vec3(wave.x * 0.6, 1.0, wave.y * 0.5));
	vec2 uv = gl_FragCoord.xy / uScreen + wave * vec2(0.006, 0.016) * 4.0;
	vec4 back = texture(uReflection, clamp(uv, 0.001, 0.999));
	vec3 mirrored = back.rgb;
	// Where the sky shows in the water (its distance is the sky's), so do the clouds' grey
	// undersides, read from how much cloud stands there only (the full shape costs too much here).
	vec3 r = reflect(-view, wn);
	if (back.a > 30000.0 && r.y > 0.02) {
		vec3 at = vPos + r * ((uLayer.x + 120.0 - vPos.y) / r.y);
		float cloud = smoothstep(0.3, 0.6, coverAt(at.xz).x) * smoothstep(0.02, 0.12, r.y);
		mirrored = mix(mirrored, sunLight() * 0.09 + uSkyAmbient * 0.9, cloud);
	}
	float fresnel = 0.02 + 0.98 * pow(1.0 - max(dot(view, wn), 0.0), 5.0);
	float shore = (1.0 - smoothstep(0.0, 18.0, vMark.z));
	vec3 body = mix(vec3(0.002, 0.008, 0.014), vec3(0.02, 0.045, 0.045), shore * 0.6);
	body *= sunLight() * 0.4 * sun + uSkyAmbient * 1.4;
	vec3 c = mix(body, mirrored, 0.1 + 0.75 * fresnel);
	vec3 hv = normalize(uSunDir + view);
	c += sunLight() * sun * pow(max(dot(wn, hv), 0.0), 1800.0) * 4.0;
	return c;
}`;

const shade: Record<FlightCountry, () => string> = {
	clouds: () => mountain("clouds"),
	glacier: () => mountain("glacier"),
	ocean: () => /* glsl */ `
uniform float uTime;
${swellGlsl("swellAt", (l) => `shows(${l}, size)`)}
${seaStateGlsl}
${oceanSampleGlsl}
vec3 shade(vec3 n, vec3 view, float dist, float footprint, float sun) {
	vec2 p = vPos.xz;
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
	if (e > 0.0) {
		// An island: a beach at the water, forest on the gentle ground, rock on the steep.
		float height = e * ${f(ocean.rise)};
		vec3 r1 = noised(p, 1229);
		vec3 rn = bent(normalize(n), r1.yz * 1.2 * shows(3.3, footprint));
		float beach = 1.0 - smoothstep(1.5, 4.0 + 2.0 * m1.x, height);
		float steep = 1.0 - smoothstep(0.6, 0.78, rn.y);
		vec3 forest = mix(vec3(0.022, 0.045, 0.02), vec3(0.045, 0.07, 0.03), smoothstep(-0.3, 0.4, m1.x + 0.5 * r1.x));
		vec3 cliff = vec3(0.14, 0.125, 0.11);
		vec3 albedo = mix(mix(forest, cliff, steep), vec3(0.6, 0.54, 0.42), beach);
		float ndl = max(dot(rn, uSunDir), 0.0);
		return albedo * (sunLight() * ndl * sun + ambientOn(rn) * 0.9);
	}
	float state = seaState(q);
	float amount = seaAmount(state, -e * ${f(ocean.fall)});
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
				? `if (dist < ${FOAM_NEAR}.0) {
			vec4 d = textureGrad(uShift${i}, uv${i}, ux${i}, uy${i});
			foamed += d.w * ${i === 0 ? "1.0" : "0.25"};
			lift += d.y * amount;
		}`
				: ""
		}
		}
	}`,
		)
		.join("\n\t")}
	vec3 nw = normalize(vec3(-slope.x, 1.0, -slope.y));
	// Below the shortest wave the patches hold, the spectrum's shorter waves and then the
	// ripples down to the smallest, as roughness: rougher in the gusts and the rougher the sea.
	// All told, about what Cox and Munk measured off the sun's glitter for this wind
	// (0.003 + 0.00512 U, about 0.08 for 15 m/s), so the sea far off is no pond.
	float s2 = ${f(slopeBetween(cascades[cascades.length - 1]!.to, 0.28))} * amount * amount
		+ (0.014 + 0.022 * gust) * (0.45 + 0.55 * state) + variance;
	float crestN = clamp(lift / (0.9 * amount + 0.1), 0.0, 1.0) * (1.0 - smoothstep(${FOAM_NEAR * 0.6}.0, ${FOAM_NEAR}.0, dist));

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
	float depth = -e * ${f(ocean.fall)};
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
	vec3 c = mix(body, seen, fresnel);
	c += sunLight() * sun * spec * (1.0 - uNight * 0.6);
	// Sunlight through the thin top of a wave, green-blue, brightest looking toward the sun.
	float back = 0.25 + 0.75 * pow(max(-dot(view, uSunDir), 0.0), 3.0);
	c += vec3(0.0, 0.05, 0.045) * sunLight() * sun * sy * back * smoothstep(0.55, 0.95, crestN) * shows(6.0, footprint);
	// Foam where the crests broke (gathered in the patches, ./ocean.ts), the more the rougher the
	// sea and in the gusts, lingering behind them and thinning; near by, broken into a lace of
	// bubbles. Only within FOAM_NEAR of the eye: farther, it would be specks. Surf where the
	// bottom shoals.
	float strength = mix(0.12, 1.5, state * state) * (0.7 + 0.3 * gust);
	float caps = smoothstep(0.08, 0.6, foamed * strength) * (1.0 - smoothstep(${FOAM_NEAR * 0.6}.0, ${FOAM_NEAR}.0, dist));
	if (caps > 0.0) {
		float froth = 0.6 * noised(q, 1777).x + 0.4 * noised(q + vec2(0.0, uTime * 0.3), 3571).x;
		float lace = 1.0 - abs(noised(q, 1201).x + 0.5 * noised(q, 2909).x) * 2.2;
		float near = shows(3.0, footprint);
		caps *= mix(1.0, smoothstep(0.2, 0.6, 0.3 + 0.6 * froth + 0.25 * lace + 0.5 * caps), near);
	}
	float surf = (1.0 - smoothstep(0.5, 2.0, depth)) * (0.5 + 0.5 * sin(depth * 2.1 - uTime * 1.3 + m1.x * 4.0));
	surf *= smoothstep(-0.1, 0.3, m1.x + 0.3);
	float foam = clamp(caps * 0.9 + surf * 0.85, 0.0, 1.0);
	vec3 white = vec3(0.8, 0.82, 0.84) * (sunLight() * 0.7 * sun * sy + ambientOn(vec3(0, 1, 0)));
	return mix(c, white, foam * 0.8);
}
`,
	desert: () => /* glsl */ `
vec3 shade(vec3 n, vec3 view, float dist, float footprint, float sun) {
	vec2 q = vPos.xz;
	vec2 wind = ${v2(desert.wind)};
	float rock = smoothstep(-2.0, 5.0, vMark.x);
	float profile = vMark.y;
	float field = vMark.z;
	vec3 m1 = noised(q, 157);
	vec3 m2 = noised(q, 613);
	vec3 rn = n;
	// Ripples across the wind on the sand, bending with it; they show only close by.
	float rippled = shows(0.9, footprint) * (1.0 - rock);
	if (rippled > 0.0) {
		vec3 w = noised(q, 911);
		float u = (uPhase.z + dot(q, wind)) * (6.2831853 / 0.9) + w.x * 9.0;
		vec2 du = wind * (6.2831853 / 0.9) + w.yz * 9.0;
		rn = bent(rn, cos(u) * du * 0.012 * rippled);
	}
	// Rock: joints and gullies too small for the grid, taken across the face they are on.
	vec4 r1 = vec4(0.0);
	if (rock > 0.0) {
		r1 = sided(vPos, n, 683);
		vec4 r2 = sided(vPos, n, 1777);
		rn = bent3(rn, (-sign(r1.x) * r1.yzw * 1.4 * shows(6.0, footprint) + r2.yzw * 0.5 * shows(2.3, footprint)) * rock);
	}
	rn = normalize(rn);
	// Sand: ochre to rust, paler on the crests where the wind sorts it; on the gravel plains between
	// the dune fields it darkens to a stony brown, in patches.
	vec3 sand = mix(vec3(0.39, 0.2, 0.095), vec3(0.48, 0.27, 0.14), smoothstep(-0.4, 0.4, m1.x));
	sand = mix(sand, vec3(0.55, 0.34, 0.19), smoothstep(0.86, 1.0, profile) * field * 0.6);
	vec3 gravel = mix(vec3(0.2, 0.115, 0.07), vec3(0.34, 0.2, 0.11), smoothstep(-0.3, 0.5, m1.x + 0.6 * m2.x));
	float stones = smoothstep(0.35, 0.55, noised(q, 2711).x) * shows(1.5, footprint);
	gravel = mix(gravel, vec3(0.08, 0.05, 0.035), stones * 0.6);
	vec3 ground = mix(gravel, sand, smoothstep(0.15, 0.7, field + 0.25 * m2.x));
	// The mesas: sandstone in beds, red with paler bands, the cliffs streaked dark with varnish
	// from their rims down, the caprock flat and paler, and their own broken stone in the scree.
	float steep = (1.0 - smoothstep(0.4, 0.8, rn.y));
	float y = vPos.y + 5.0 * m1.x;
	float beds = 0.5 + 0.5 * sin(y * 0.55) * sin(y * 0.137 + 1.3);
	vec3 bed = mix(vec3(0.32, 0.13, 0.06), vec3(0.42, 0.2, 0.1), smoothstep(0.1, 0.9, beds));
	bed = mix(bed, vec3(0.5, 0.36, 0.25), smoothstep(0.93, 0.99, sin(y * 0.047 + 0.4)) * 0.45);
	if (rock > 0.0) {
		vec4 streak = sided(vec3(vPos.x, vPos.y * 0.12, vPos.z), n, 389);
		bed *= 1.0 - steep * 0.5 * smoothstep(-0.1, 0.5, streak.x);
	}
	bed *= 0.85 + 0.3 * smoothstep(-0.4, 0.4, r1.x);
	float cap = smoothstep(0.9, 0.99, vMark.w) * smoothstep(0.85, 0.95, n.y);
	bed = mix(bed, vec3(0.4, 0.28, 0.18), cap * 0.6);
	float scree = (1.0 - smoothstep(0.22, 0.3, vMark.w)) * (1.0 - steep);
	bed = mix(bed, mix(ground, bed * 0.8, 0.5 + 0.5 * m2.x), scree);
	vec3 albedo = mix(ground, bed, rock);
	float ndl = max(dot(rn, uSunDir), 0.0);
	// The sky is pale and the light hard: little fill in the shade.
	vec3 c = albedo * (sunLight() * ndl * sun + ambientOn(rn) * 0.45);
	// Grazing light picks out the crests.
	float rim = pow(1.0 - max(dot(rn, view), 0.0), 4.0) * 0.08 * (1.0 - rock);
	return c + sunLight() * sun * rim * albedo * max(ndl + 0.3, 0.0);
}
`,
};

/** The underside of the clouds over the sea, mirrored on the water. */
/**
 * Metres from the eye that the sea's foam (and the light through its crests) is drawn to,
 * fading out over its last two fifths; past it, the foam is too small to tell.
 */
const FOAM_NEAR = 300;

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
