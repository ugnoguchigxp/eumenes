import {
	AMBIENT_AND_SOFT_CLIP_GLSL,
	FACE_BLUSH_GLSL,
	SHARED_LIGHTING_GLSL,
} from "../avatar-shader-core";

/**
 * Shared between the surface pass and the composite pass so raster lines and
 * the density packed into alpha stay in register across both.
 */
export const HOLO_SIGNAL_GLSL = /* glsl */ `
// Screen-space raster: 1.0 on a lit line, 0.0 in the dark gap. Rolls slowly upward.
float holoRaster(float fragY, float pixel, float time) {
	float y = fragY / (3.0 * pixel) - time * 1.25;
	return 0.5 + 0.5 * cos(y * 6.2831853);
}

// Alpha carries coverage and light density together: 0 = empty, 0.5..1 = covered with density 0..1.
float holoPackDensity(float density) {
	return 0.5 + 0.5 * clamp(density, 0.0, 1.0);
}
float holoCoverage(float a) {
	return clamp(a * 2.0, 0.0, 1.0);
}
float holoDensity(float a) {
	return clamp(a * 2.0 - 1.0, 0.0, 1.0);
}
`;

export const hologramSurface = /* glsl */ `
varying vec3 vBindPos;
varying vec3 vBindNormal;
uniform float uHoloTime;
uniform float uHoloPixel;
${HOLO_SIGNAL_GLSL}

float holoGrid(vec3 pMm, vec3 nBind) {
	vec3 p = pMm / 13.5;
	vec3 fw = max(fwidth(p), vec3(0.0002));
	vec3 distToLine = abs(fract(p - 0.5) - 0.5) / fw;
	vec3 lineAxis = 1.0 - smoothstep(0.28, 0.98, distToLine);
	vec3 nw = pow(max(abs(normalize(nBind)), vec3(0.001)), vec3(4.0));
	nw /= max(nw.x + nw.y + nw.z, 0.0001);
	// Suppress each axis along its own normal so grid lines follow curved surfaces cleanly.
	float gridX = max(lineAxis.y, lineAxis.z);
	float gridY = max(lineAxis.x, lineAxis.z);
	float gridZ = max(lineAxis.x, lineAxis.y);
	float grid = gridX * nw.x + gridY * nw.y + gridZ * nw.z;
	float maxFw = max(fw.x, max(fw.y, fw.z));
	float antiMoire = 1.0 - smoothstep(0.18, 0.44, maxFw);
	return clamp(grid, 0.0, 1.0) * antiMoire;
}

// Scan wave climbing the bind-space body: a soft band with no drawn line, fading out below its front.
// The front starts under the soles, so time 0 leaves the body untouched.
float holoSweep(float yMm) {
	float front = fract(uHoloTime / 5.5) * 2700.0 - 420.0;
	float d = front - yMm;
	return smoothstep(0.0, 110.0, d) * exp(-d / 260.0);
}

// Pulls a lit colour toward the cyan projection ramp. Warm accents keep more of their hue.
vec3 holoGrade(vec3 c, float amount) {
	float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
	vec3 ramp = mix(vec3(0.015, 0.11, 0.26), vec3(0.12, 0.66, 0.96), smoothstep(0.0, 0.40, l));
	ramp = mix(ramp, vec3(0.66, 0.93, 1.0), smoothstep(0.36, 0.95, l));
	float warm = clamp((c.r - c.b) / max(max(c.r, max(c.g, c.b)), 0.001), 0.0, 1.0);
	return mix(c, ramp, amount * (1.0 - 0.65 * warm));
}
`;

export const hologramFragmentBody = /* glsl */ `
	${SHARED_LIGHTING_GLSL}
	${FACE_BLUSH_GLSL}
	vec3 holoCyan = vec3(0.14, 0.78, 1.0);
	vec3 holoIce = vec3(0.62, 0.94, 1.0);
	vec3 holoDeep = vec3(0.025, 0.095, 0.19);
	float fresnel = clamp(1.0 - facing, 0.0, 1.0);
	float rimSoft = pow(fresnel, 1.85);
	float rimSharp = pow(fresnel, 3.6);
	float pulseBoost = 1.0 + 0.24 * uAvatarPulse;
	float grid = holoGrid(vBindPos, vBindNormal);
	float raster = holoRaster(gl_FragCoord.y, uHoloPixel, uHoloTime);
	float sweep = holoSweep(vBindPos.y);
	float slope = fwidth(facing);
	float lightAmount = 1.0;
	vec3 paint;
	// Per-part projection response: x = cyan grade, y = raster depth, z = density floor, w = sweep gain.
	vec4 holo;
	float gridGlow = 0.0;
	float rimGlow = 0.0;

	#ifdef AVATAR_PART_EYE
		// Keep irises and star highlights crisp and solid without grid clutter.
		paint = base * 1.14 + totalEmissiveRadiance * 1.2;
		vec3 eyeHalf = normalize(normalize(vec3(-0.32, 0.50, 0.80)) + viewDir);
		float eyeCatch = smoothstep(0.985, 0.995, max(dot(normal, eyeHalf), 0.0));
		paint += vec3(0.28, 0.34, 0.42) * eyeCatch;
		rimGlow = rimSharp * 0.15;
		holo = vec4(0.07, 0.09, 1.0, 0.10);
	#elif defined(AVATAR_PART_SKIN_ACCENT)
		float light = smoothstep(-0.15, 0.12, key) * (0.42 + 0.58 * shadow);
		lightAmount = light;
		paint = base * 1.06 * mix(vec3(0.74, 0.78, 0.88), vec3(1.0), light) + totalEmissiveRadiance;
		rimGlow = rimSharp * 0.14;
		holo = vec4(0.12, 0.13, 0.94, 0.22);
	#elif defined(AVATAR_PART_MAID_SKIN) || defined(AVATAR_PART_SKIN)
		float light = smoothstep(-0.16, 0.12, key) * (0.45 + 0.55 * shadow);
		lightAmount = light;
		paint = base * 1.03 + vec3(0.015, 0.022, 0.036);
		#ifdef AVATAR_PART_MAID_SKIN
			paint = mix(paint, vec3(0.98, 0.86, 0.80), 0.32 * smoothstep(0.60, 0.96, base.r));
			float noseShade = vNose * (1.0 - smoothstep(0.38, 0.85, key));
			paint *= mix(vec3(1.0), vec3(0.86, 0.76, 0.78), noseShade);
		#endif
		paint *= mix(vec3(0.74, 0.76, 0.88), vec3(1.0), light);
		paint *= mix(vec3(1.0), vec3(1.03, 0.985, 0.97), uAvatarWarmth);
		// Suppress wireframe and steep normal rims around nostrils/lips while glowing on the outer jaw/neck.
		float skinSmooth = 1.0 - smoothstep(0.14, 0.42, slope);
		gridGlow = grid * (0.01 + 0.30 * rimSoft) * skinSmooth * 0.38;
		rimGlow = (rimSoft * 0.22 + rimSharp * 0.68) * skinSmooth;
		holo = vec4(0.20, 0.15, 0.84, 0.32);
	#elif defined(AVATAR_PART_HAIR)
		float light = smoothstep(0.18, 0.42, key) * (0.42 + 0.58 * shadow);
		lightAmount = light;
		vec3 lifted = max(base, holoDeep * 0.55) * mix(1.12, 1.0, smoothstep(0.25, 0.95, max3(base)));
		paint = lifted * mix(vec3(0.48, 0.58, 0.78), vec3(1.02, 1.03, 1.05), light);
		paint += holoDeep * 0.22 * (1.0 - light);
		vec3 hairHalf = normalize(keyDir + viewDir + vec3(0.0, 0.42, 0.0));
		float hairSpec = smoothstep(0.86, 0.95, dot(normal, hairHalf)) * light;
		paint += mix(holoIce, vec3(0.88, 0.96, 1.0), 0.5) * hairSpec * 0.20;
		paint += totalEmissiveRadiance;
		gridGlow = grid * (0.12 + 0.52 * rimSoft) * 0.36;
		rimGlow = rimSoft * 0.32 + rimSharp * 1.0;
		holo = vec4(0.30, 0.26, 0.48, 0.80);
	#else
		float light = smoothstep(0.18, 0.45, key) * (0.40 + 0.60 * shadow);
		lightAmount = light;
		vec3 lifted = max(base, holoDeep * 0.65) * mix(1.12, 1.0, smoothstep(0.25, 0.95, max3(base)));
		paint = lifted * mix(vec3(0.46, 0.60, 0.80), vec3(1.02, 1.04, 1.06), light);
		paint += holoDeep * 0.22 * (1.0 - light);
		float spec = smoothstep(0.88, 0.97, ndh) * light;
		paint += holoIce * spec * 0.16;
		paint += totalEmissiveRadiance * (1.0 + 0.22 * uAvatarPulse);
		#ifdef AVATAR_PART_DETAIL
			gridGlow = grid * (0.06 + 0.32 * rimSoft) * 0.22;
			rimGlow = rimSoft * 0.24 + rimSharp * 0.72;
			holo = vec4(0.40, 0.26, 0.30, 0.80);
		#else
			gridGlow = grid * (0.24 + 0.56 * rimSoft) * 0.44;
			rimGlow = rimSoft * 0.34 + rimSharp * 1.05;
			holo = vec4(0.52, 0.30, 0.14, 1.0);
		#endif
	#endif

	// Grade first so the line work, rims and scan light stay pure projected light on top.
	paint = holoGrade(paint, holo.x);
	float paintLuma = dot(paint, vec3(0.2126, 0.7152, 0.0722));
	vec3 lineColor = mix(holoIce, holoCyan, smoothstep(0.30, 0.80, paintLuma));
	paint = mix(paint, lineColor, clamp(gridGlow, 0.0, 1.0));

	// Thin-film shift: the grazing rim drifts from cyan toward violet with view angle and height.
	float irid = 0.5 + 0.5 * sin(fresnel * 7.0 + vBindPos.y * 0.004 - uHoloTime * 0.6);
	vec3 rimColor = mix(holoCyan, vec3(0.50, 0.52, 1.0), 0.45 * irid * rimSoft);
	paint += rimColor * rimGlow * pulseBoost;

	// Scan wave: the grid lights up as the wave climbs the body, without a drawn line.
	float sweepLight = sweep * (0.08 + 0.80 * grid) * holo.w;
	paint += holoIce * sweepLight;

	// Raster gaps carry no light, so they are both darker and more see-through.
	float gap = holo.y * (1.0 - raster);
	paint *= (1.0 - gap) * (1.0 + 0.42 * holo.y);

	// Density is how much light a point emits: dark cloth turns to glass, lit lines stay solid.
	float emitted = max(
		smoothstep(0.03, 0.46, dot(paint, vec3(0.2126, 0.7152, 0.0722))),
		clamp(rimGlow + gridGlow * 1.5 + sweepLight, 0.0, 1.0)
	);
	float density = (holo.z + (1.0 - holo.z) * emitted) * (1.0 - 0.55 * gap);

	${AMBIENT_AND_SOFT_CLIP_GLSL}
	gl_FragColor = vec4(paint, holoPackDensity(density));
`;
