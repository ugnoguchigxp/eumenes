import {
	FACE_BLUSH_LINES_GLSL,
	SHARED_LIGHTING_GLSL,
} from "../avatar-shader-core";

export const mangaSurface = /* glsl */ `
varying vec3 vBindPos;
uniform vec2 uMangaViewport;
uniform float uMangaPixelRatio;
uniform float uMangaPixelsPerMm;
uniform vec2 uMangaAnchor;

float mangaHalftone(vec2 fragPx, float coverage, float pitchScale) {
	float cov = clamp(coverage, 0.0, 1.0);
	float pitch = max(2.2, 2.75 * pitchScale * uMangaPixelRatio);
	vec2 rel = (fragPx - uMangaAnchor) / pitch;
	// 45-degree rotated screen grid.
	vec2 rot = vec2(rel.x + rel.y, rel.y - rel.x) * 0.70710678;

	float tone = 1.0 - cov;
	if (cov <= 0.5) {
		vec2 cell = fract(rot) - 0.5;
		float d = length(cell);
		float r = sqrt(cov * 1.15) * 0.68;
		float aa = max(fwidth(d), 0.04);
		float dotMask = 1.0 - smoothstep(r - aa, r + aa, d);
		tone = 1.0 - dotMask * smoothstep(0.02, 0.08, cov);
	} else {
		vec2 cell = fract(rot + 0.5) - 0.5;
		float d = length(cell);
		float r = sqrt((1.0 - cov) * 1.15) * 0.68;
		float aa = max(fwidth(d), 0.04);
		float holeMask = 1.0 - smoothstep(r - aa, r + aa, d);
		tone = holeMask * (1.0 - smoothstep(0.90, 0.97, cov));
	}

	float dotVis = smoothstep(0.24, 0.62, uMangaPixelsPerMm);
	return mix(1.0 - cov * 0.92, tone, dotVis);
}

float mangaHatch(vec3 bindPos, float angleRad, float freqMm, float thickness) {
	float c = cos(angleRad);
	float s = sin(angleRad);
	float coord = (bindPos.x * c + bindPos.y * s + bindPos.z * 0.30) * freqMm;
	float wave = abs(fract(coord) - 0.5) * 2.0;
	float aa = max(fwidth(coord) * 1.6, 0.05);
	float line = 1.0 - smoothstep(thickness - aa, thickness + aa, wave);
	float vis = smoothstep(0.32, 0.78, uMangaPixelsPerMm);
	return line * vis;
}

// A drawn manga iris, whatever colour the model gives it: paper like the eye
// white with a light hatched tone across the top that fades to white toward
// the bottom (screentone when the face is too small for lines). The pupil and
// the dark rim the model paints round the iris stay solid ink, as the pupil and
// border of a drawn eye. Returns 1 for paper and 0 for ink. MANGA_IRIS_TOP_MM
// and MANGA_IRIS_BOTTOM_MM are the iris's bind-pose height range, so the tone
// moves with the eye.
float mangaDrawnIris(vec2 fragPx, vec3 bindPos, float luma) {
	float seen = pow(clamp(luma, 0.0, 1.0), 1.0 / 2.2);
	float ink = 1.0 - smoothstep(0.48, 0.56, seen);
	#if defined(MANGA_IRIS_TOP_MM) && defined(MANGA_IRIS_BOTTOM_MM)
		float bottom = float(MANGA_IRIS_BOTTOM_MM);
		float height = max(float(MANGA_IRIS_TOP_MM) - bottom, 0.1);
		float t = clamp((bindPos.y - bottom) / height, 0.0, 1.0);
		float cov = 0.34 * smoothstep(0.18, 0.70, t);
		// Straight vertical strokes: they depend on the across-the-face position
		// only, so the domed iris does not bend them into arcs.
		float hatchVis = smoothstep(0.32, 0.78, uMangaPixelsPerMm);
		float strokeCoord = bindPos.x * 1.7;
		float strokeWave = abs(fract(strokeCoord) - 0.5) * 2.0;
		float strokeAa = max(fwidth(strokeCoord) * 1.6, 0.05);
		float strokes = 1.0 - smoothstep(cov - strokeAa, cov + strokeAa, strokeWave);
		strokes *= smoothstep(0.02, 0.08, cov);
		float tone = mix(mangaHalftone(fragPx, cov, 0.75), 1.0 - strokes, hatchVis);
		return clamp(tone, 0.0, 1.0) * (1.0 - ink);
	#else
		return 1.0 - ink;
	#endif
}
`;

const mangaBody = /* glsl */ `
	const vec3 PAPER = vec3(0.90, 0.885, 0.845);
	const vec3 INK = vec3(0.006, 0.006, 0.009);
	float baseLuma = dot(base, vec3(0.2126, 0.7152, 0.0722));
	float ao = 1.0;
	#if defined(USE_COLOR) || defined(USE_COLOR_ALPHA)
		ao = clamp(vColor.r, 0.25, 1.0);
	#endif

	float slope = fwidth(facing);
	float curv = length(dFdx(normal)) + length(dFdy(normal));
	float creaseLine = smoothstep(0.42, 0.78, curv) * (1.0 - smoothstep(0.55, 1.10, slope));
	float fresnelEdge = 1.0 - smoothstep(0.11, 0.24, facing);
	float inkLine = 0.0;
	float lightAmount = 1.0;
	vec3 paint = PAPER;

	#ifdef MANGA_IRIS
		float maxC = max3(base);
		float minC = min(base.r, min(base.g, base.b));
		float sat = maxC - minC;
		if (sat < 0.08 && baseLuma > 0.42) {
			// Combined sclera vertices (e.g. Midnight eyes): keep clean paper white.
			float lidShadow = smoothstep(0.24, 0.58, shadow);
			paint = mix(PAPER * 0.78, PAPER, lidShadow);
		} else {
			// A drawn manga iris (see mangaDrawnIris) with a white catchlight.
			float irisToneVal = mangaDrawnIris(gl_FragCoord.xy, vBindPos, baseLuma);
			paint = mix(INK, PAPER, irisToneVal);
			vec3 eyeHalf = normalize(normalize(vec3(-0.32, 0.50, 0.80)) + viewDir);
			float eyeCatch = smoothstep(0.982, 0.995, max(dot(normal, eyeHalf), 0.0));
			paint = mix(paint, vec3(0.97, 0.97, 0.96), eyeCatch);
		}
		lightAmount = 1.0;
	#elif defined(MANGA_PROP)
		// The ship and the projector: flat faces of one colour each, and so of one sheet of tone each.
		float propCov = 1.0 - 0.72 * pow(clamp(baseLuma, 0.0, 1.0), 0.4545) - 0.34 * smoothstep(-0.10, 0.60, key);
		propCov = floor(clamp(propCov, 0.0, 0.84) * 6.0 + 0.5) / 6.0;
		paint = mix(INK, PAPER, mangaHalftone(gl_FragCoord.xy, propCov, 1.0));
	#elif defined(MANGA_SPARK)
		paint = vec3(0.97, 0.98, 1.0) + totalEmissiveRadiance;
		lightAmount = 1.0;
	#elif defined(MANGA_WHITE_EYE)
		float lidTone = smoothstep(0.22, 0.62, shadow);
		paint = mix(PAPER * 0.76, PAPER, lidTone);
		lightAmount = 1.0;
	#elif defined(MANGA_MOUTH_LINE)
		paint = INK;
		lightAmount = 0.4;
	#elif defined(MANGA_INK_ACCENT)
		float darkMask = 1.0 - smoothstep(0.14, 0.32, baseLuma);
		float toneVal = mix(mangaHalftone(gl_FragCoord.xy, 0.34, 0.90), 0.0, darkMask);
		paint = mix(INK, PAPER, toneVal);
		lightAmount = 0.4;
	#elif defined(AVATAR_PART_SKIN_ACCENT)
		if (baseLuma < 0.18) {
			paint = INK;
		} else {
			float accentTone = smoothstep(-0.18, 0.18, key) * smoothstep(0.25, 0.58, shadow);
			paint = mix(PAPER * 0.80, PAPER, accentTone);
		}
		lightAmount = 0.8;
	#elif defined(AVATAR_PART_MAID_SKIN) || defined(AVATAR_PART_SKIN)
		float skinLit = smoothstep(-0.22, -0.02, key) * smoothstep(0.26, 0.52, shadow);
		lightAmount = skinLit;
		float hardInkShadow = 1.0 - smoothstep(0.18, 0.28, shadow);
		float midShadow = (1.0 - skinLit) * (1.0 - hardInkShadow);

		#ifdef AVATAR_PART_MAID_SKIN
			// Crisp paper face with delicate nose shade and fine pencil lines across the blush.
			float noseShade = vNose * (1.0 - smoothstep(0.36, 0.82, key));
			float toneCov = midShadow * 0.16 + noseShade * 0.26;
			float toneVal = mix(
				mangaHalftone(gl_FragCoord.xy, clamp(toneCov, 0.0, 0.48), 0.90),
				0.0,
				hardInkShadow
			);
			paint = mix(INK, PAPER, toneVal);
			paint = mix(paint, mix(PAPER, INK, 0.72), blushLines * 0.85);
		#else
			// Midnight: paper lit planes + subtle feature tone and diagonal shadow hatching.
			float featureTone = 1.0 - smoothstep(0.06, 0.22, baseLuma);
			float faceHatch = mangaHatch(vBindPos, 0.78, 0.36, 0.22) * midShadow;
			float toneCov = midShadow * 0.20 + faceHatch * 0.32 + featureTone * 0.24;
			float toneVal = mix(
				mangaHalftone(gl_FragCoord.xy, clamp(toneCov, 0.0, 0.75), 0.90),
				0.0,
				hardInkShadow
			);
			paint = mix(INK, PAPER, toneVal);
			// Lips painted into the skin's vertex colours (redder and darker than
			// the skin) are drawn as a solid ink mouth; the seam mesh alone is
			// thinner than a pixel and left only a faint dotted line.
			float lipRed = 1.0 - smoothstep(0.36, 0.46, base.g / max(base.r, 1e-3));
			float lipDark = 1.0 - smoothstep(0.16, 0.28, baseLuma);
			paint = mix(paint, INK, lipRed * lipDark);
		#endif
		inkLine = fresnelEdge * 0.78 * (1.0 - smoothstep(0.20, 0.50, slope));
	#elif defined(AVATAR_BLUSH_STROKE)
		// The cheeks carry their own blush lines (FACE_BLUSH_LINES_GLSL).
		discard;
	#elif defined(AVATAR_PART_HAIR)
		float hairLit = smoothstep(0.26, 0.40, key) * smoothstep(0.32, 0.58, shadow);
		lightAmount = hairLit;
		float strandGrain = sin(vBindPos.x * 0.38 + vBindPos.z * 0.18) * 0.022;
		vec3 hairHalf = normalize(keyDir + viewDir + vec3(0.0, 0.45, 0.0));
		float bandPos = dot(normal, hairHalf);
		float angelRing = smoothstep(0.86, 0.90, bandPos + strandGrain)
			* (1.0 - smoothstep(0.955, 0.980, bandPos - strandGrain * 0.5))
			* hairLit;

		// Map hair base luminance cleanly: light/chestnut hair -> ~0.44 halftone, dark hair -> ~0.82.
		float baseCov = mix(0.82, 0.36, smoothstep(0.04, 0.38, baseLuma));
		float cov = mix(min(0.94, baseCov + 0.34), baseCov, hairLit);
		cov = mix(cov, 0.0, smoothstep(0.35, 0.75, angelRing));
		float toneVal = mangaHalftone(gl_FragCoord.xy, cov, 0.96);
		paint = mix(INK, PAPER, toneVal);

		// Subtle bright rim on dark hair to separate from dark backgrounds.
		float hairRim = (1.0 - smoothstep(0.18, 0.34, facing))
			* smoothstep(0.10, 0.55, key)
			* (1.0 - smoothstep(0.05, 0.25, baseLuma));
		paint = mix(paint, PAPER, hairRim * 0.55);
		inkLine = max(fresnelEdge * 0.85, creaseLine * 0.72) * (1.0 - smoothstep(0.26, 0.62, slope));
	#else
		float clothLit = smoothstep(0.24, 0.42, key) * smoothstep(0.30, 0.58, shadow);
		lightAmount = clothLit;
		float isWhite = smoothstep(0.32, 0.54, baseLuma);
		float isDark = 1.0 - smoothstep(0.08, 0.20, baseLuma);
		float shade = (1.0 - clothLit) * 0.75 + (1.0 - ao) * 0.55;

		// Directional hatching for white frills, apron folds and crisp shadow creases.
		float hatchA = mangaHatch(vBindPos, 0.72, 0.28, 0.26);
		float hatchB = mangaHatch(vBindPos, -0.68, 0.26, 0.22);
		float whiteHatch = hatchA * smoothstep(0.22, 0.65, shade)
			+ hatchB * smoothstep(0.58, 0.95, shade) * 0.65;
		float whiteCov = clamp(smoothstep(0.28, 0.85, shade) * 0.28 + whiteHatch * 0.48, 0.0, 0.82);

		float midCov = mix(0.78, 0.56, clothLit);
		float darkCov = mix(0.95, 0.80, clothLit);
		float clothCov = mix(midCov, darkCov, isDark);
		clothCov = mix(clothCov, whiteCov, isWhite);

		// Crisp white specular streak only on glossy leather / ribbon highlights (not matte wool).
		float gloss = smoothstep(0.55, 0.20, roughnessFactor);
		float ridgeSpec = smoothstep(0.92, 0.97, ndh) * clothLit * gloss;
		clothCov = mix(clothCov, 0.06, ridgeSpec * 0.75);

		float toneVal = mangaHalftone(gl_FragCoord.xy, clothCov, 1.0);
		paint = mix(INK, PAPER, toneVal);

		// Inner bright rim on dark sleeves/coat to separate cleanly from dark backgrounds.
		float darkRim = (1.0 - smoothstep(0.16, 0.34, facing))
			* isDark
			* (0.45 + 0.55 * smoothstep(-0.20, 0.65, key));
		paint = mix(paint, PAPER, darkRim * 0.78);

		#ifdef AVATAR_PART_DETAIL
			inkLine = max(fresnelEdge * 0.45, creaseLine * 0.38) * (1.0 - smoothstep(0.20, 0.50, slope));
		#else
			inkLine = max(fresnelEdge * 0.82, creaseLine * 0.85) * (1.0 - smoothstep(0.28, 0.68, slope));
		#endif
	#endif
`;

const mangaOutput = /* glsl */ `
	#if defined(MANGA_IRIS) || defined(MANGA_SPARK)
		float tintWeight = 0.04;
	#elif defined(MANGA_PROP)
		float tintWeight = 0.0;
	#else
		float tintWeight = mix(0.12, 0.06, clamp(lightAmount, 0.0, 1.0));
	#endif
	paint *= mix(vec3(1.0), ambientTint, tintWeight);

	#if !defined(MANGA_IRIS) && !defined(MANGA_SPARK) && !defined(MANGA_WHITE_EYE)
		paint = mix(paint, INK, clamp(inkLine, 0.0, 1.0));
	#endif

	float peak = max3(paint);
	if (peak > 0.94) {
		float over = peak - 0.94;
		paint *= (0.94 + (over * 0.06) / (over + 0.06)) / peak;
	}
	gl_FragColor = vec4(paint, diffuseColor.a);
`;

export const mangaFragmentBody =
	SHARED_LIGHTING_GLSL + FACE_BLUSH_LINES_GLSL + mangaBody + mangaOutput;

// Unlit face paint (eyes, lashes, brows, mouth) is drawn in ink and screentone
// like everything else in the manga look, so no colour is left on the page.
export const mangaPaintFragment = /* glsl */ `
	float paintLuma = dot(outgoingLight, vec3(0.2126, 0.7152, 0.0722));
	float paintMax = max(outgoingLight.r, max(outgoingLight.g, outgoingLight.b));
	float paintMin = min(outgoingLight.r, min(outgoingLight.g, outgoingLight.b));
	#ifdef MANGA_IRIS
		// Near-white eye parts stay paper; the iris is drawn, not toned by its colour.
		float paintTone = paintMax - paintMin < 0.08 && paintLuma > 0.42
			? 1.0
			: mangaDrawnIris(gl_FragCoord.xy, vBindPos, paintLuma);
	#elif defined(MANGA_WHITE_EYE)
		// The rest of the eye is paper, whatever its colour; only dark lines stay ink.
		float paintTone = mangaHalftone(gl_FragCoord.xy, 1.0 - smoothstep(0.02, 0.10, paintLuma), 0.75);
	#else
		float paintTone = mangaHalftone(gl_FragCoord.xy, 1.0 - smoothstep(0.08, 0.72, paintLuma), 0.75);
	#endif
	outgoingLight = mix(vec3(0.006, 0.006, 0.009), vec3(0.90, 0.885, 0.845), paintTone);
	#include <opaque_fragment>
`;
