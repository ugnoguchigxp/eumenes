import {
	AMBIENT_AND_SOFT_CLIP_GLSL,
	SHARED_LIGHTING_GLSL,
} from "../avatar-shader-core";

export const clayAccent =
	/^(gold|champ|Buckle • brass|gem|glow_Ruby|milk$|horn$|edge$|patent$|calf$|sole$|welted$|toe$)/;

// Sample in millimetres on the undeformed mesh; many avatar parts have no UVs,
// so fine clay grain and subtle hand-formed undulations stay anchored across poses.
export const claySurface = /* glsl */ `
varying vec3 vBindPos;
varying vec3 vClayAxisX;
varying vec3 vClayAxisY;

float clayHash(vec3 cell) {
	vec3 p = fract(cell * vec3(0.1031, 0.1030, 0.0973));
	p += dot(p, p.yxz + 33.33);
	return fract((p.x + p.y) * p.z);
}

// C2-continuous quintic 3D value noise returning (value in [-0.5, 0.5], analytical grad).
vec4 clayNoiseGrad(vec3 p) {
	vec3 i = floor(p);
	vec3 f = fract(p);
	vec3 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
	vec3 du = 30.0 * f * f * (f * (f - 2.0) + 1.0);

	float v000 = clayHash(i + vec3(0.0, 0.0, 0.0));
	float v100 = clayHash(i + vec3(1.0, 0.0, 0.0));
	float v010 = clayHash(i + vec3(0.0, 1.0, 0.0));
	float v110 = clayHash(i + vec3(1.0, 1.0, 0.0));
	float v001 = clayHash(i + vec3(0.0, 0.0, 1.0));
	float v101 = clayHash(i + vec3(1.0, 0.0, 1.0));
	float v011 = clayHash(i + vec3(0.0, 1.0, 1.0));
	float v111 = clayHash(i + vec3(1.0, 1.0, 1.0));

	float k0 = v000;
	float k1 = v100 - v000;
	float k2 = v010 - v000;
	float k3 = v001 - v000;
	float k4 = v000 - v100 - v010 + v110;
	float k5 = v000 - v010 - v001 + v011;
	float k6 = v000 - v100 - v001 + v101;
	float k7 = -v000 + v100 + v010 - v110 + v001 - v101 - v011 + v111;

	float val = (k0 + k1 * u.x + k2 * u.y + k3 * u.z
		+ k4 * u.x * u.y + k5 * u.y * u.z + k6 * u.z * u.x
		+ k7 * u.x * u.y * u.z) - 0.5;
	vec3 grad = du * vec3(
		k1 + k4 * u.y + k6 * u.z + k7 * u.y * u.z,
		k2 + k5 * u.z + k4 * u.x + k7 * u.z * u.x,
		k3 + k6 * u.x + k5 * u.y + k7 * u.x * u.y
	);
	return vec4(val, grad);
}
`;

const clayBody = /* glsl */ `
	float footprint = max(length(dFdx(vBindPos)), length(dFdy(vBindPos)));
	float fineFade = 1.0 - smoothstep(0.28, 0.95, footprint);
	float grainFade = 1.0 - smoothstep(0.45, 1.55, footprint);
	float midFade = 1.0 - smoothstep(1.4, 3.8, footprint);

	// 1. Gentle hand-formed macro plane undulation (only perturbs normals slightly, never mottles albedo).
	vec4 knead = clayNoiseGrad(vBindPos * 0.042);
	knead.yzw *= 0.042;

	// 2. Fine stone/polymer clay matte grain (primary tactile signature).
	vec4 grainA = clayNoiseGrad(vBindPos * 1.15 + vec3(2.1, -9.3, 6.4));
	grainA.yzw *= 1.15 * grainFade;
	vec4 grainB = clayNoiseGrad(vBindPos * 2.45 + vec3(-5.7, 3.8, -1.9));
	grainB.yzw *= 2.45 * fineFade;

	// 3. Very subtle directional hair tool grooves or sparse local fingerprint whisper.
	#ifdef AVATAR_PART_HAIR
		vec3 hairFreq = vec3(0.55, 0.10, 0.55);
		vec4 sculpt = clayNoiseGrad(vBindPos * hairFreq + vec3(1.9, 5.4, -3.2));
		sculpt.yzw *= hairFreq * (0.35 + 0.65 * midFade);
	#else
		vec4 sculpt = vec4(0.0);
	#endif

	float fpPatch = smoothstep(0.18, 0.40, clayNoiseGrad(vBindPos * 0.038 + vec3(-6.4, 11.2, 4.7)).x);
	vec4 fpWarp = clayNoiseGrad(vBindPos * 0.12 + vec3(-4.1, 6.3, -2.5));
	float fpPhase = dot(vBindPos, vec3(1.30, 1.75, 0.90)) + fpWarp.x * 4.2;
	vec3 fpPhaseGrad = vec3(1.30, 1.75, 0.90) + fpWarp.yzw * (0.12 * 4.2);
	vec3 fpGrad = cos(fpPhase) * 0.5 * fpPhaseGrad * (fpPatch * fineFade);

	float bumpScale = 0.0;
	vec3 clayGradBind = vec3(0.0);

	#ifdef AVATAR_PART_EYE
		bumpScale = 0.0;
	#elif defined(AVATAR_PART_MAID_SKIN) || defined(AVATAR_PART_SKIN)
		bumpScale = 1.0;
		clayGradBind = knead.yzw * 0.35 + grainA.yzw * 0.032 + grainB.yzw * 0.018;
	#elif defined(AVATAR_PART_SKIN_ACCENT)
		bumpScale = 1.0;
		clayGradBind = knead.yzw * 0.25 + grainA.yzw * 0.022;
	#elif defined(AVATAR_PART_HAIR)
		bumpScale = 1.0;
		clayGradBind = knead.yzw * 0.85 + sculpt.yzw * 0.45 + grainA.yzw * 0.085 + grainB.yzw * 0.048;
	#elif defined(CLAY_ACCENT)
		bumpScale = 1.0;
		clayGradBind = knead.yzw * 0.72 + grainA.yzw * 0.068 + grainB.yzw * 0.038;
	#else
		bumpScale = 1.0;
		clayGradBind = knead.yzw * 1.15 + grainA.yzw * 0.155 + grainB.yzw * 0.088 + fpGrad * 0.075;
	#endif

	// Transform bind-space gradient to view space and perturb surface normal cleanly.
	vec3 clayNormal = normal;
	if (bumpScale > 0.0) {
		float lx = length(vClayAxisX);
		vec3 ax = lx > 1e-6 ? vClayAxisX / lx : vec3(1.0, 0.0, 0.0);
		vec3 orthoY = vClayAxisY - ax * dot(vClayAxisY, ax);
		float ly = length(orthoY);
		vec3 fallbackY = abs(ax.y) < 0.9 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0);
		vec3 ay = ly > 1e-6 ? orthoY / ly : normalize(cross(fallbackY, ax));
		vec3 az = cross(ax, ay);
		vec3 gradView = clayGradBind.x * ax + clayGradBind.y * ay + clayGradBind.z * az;
		vec3 surfGrad = gradView - normal * dot(gradView, normal);
		float sgLen = length(surfGrad);
		if (sgLen > 0.28) surfGrad *= 0.28 / sgLen;
		clayNormal = normalize(normal - surfGrad);
	}

	// Overhead-tilted studio softbox light for deep sculpted figurine modeling.
	vec3 studioKey = normalize(mix(keyDir, normalize(vec3(-0.22, 0.78, 0.58)), 0.75));
	vec3 studioHalf = normalize(studioKey + viewDir);
	float studioNdl = dot(clayNormal, studioKey);
	float studioNdh = max(dot(clayNormal, studioHalf), 0.0);
	float clayFacing = abs(dot(clayNormal, viewDir));
	float clayRim = (1.0 - clayFacing) * (1.0 - clayFacing);

	// Gentle crease darkening restricted to true sculpted folds without exposing mesh edges.
	vec3 dPx = -dFdx(vViewPosition);
	vec3 dPy = -dFdy(vViewPosition);
	float curv = dot(dFdx(normal), dPx) / max(dot(dPx, dPx), 1e-8)
		+ dot(dFdy(normal), dPy) / max(dot(dPy, dPy), 1e-8);
	float smoothPoly = 1.0 - smoothstep(0.10, 0.35, length(fwidth(normal)));
	float concave = smoothstep(10.0, 65.0, -curv) * smoothPoly;

	float clayDiff = smoothstep(-0.14, 0.94, studioNdl);
	float hemiOcc = mix(0.42, 1.0, smoothstep(-0.68, 0.58, clayNormal.y));
	float lightAmount = clayDiff * hemiOcc * mix(0.32, 1.0, shadow);
	vec3 paint;

	#ifdef AVATAR_PART_EYE
		// Calm glass-eye / UV-resin finish with upper-eyelid shadow gradient so eyes sit naturally in the sculpt.
		vec3 eyeBase = pow(max(base, vec3(0.0)), vec3(1.10)) * 0.84;
		float lidShadow = mix(0.44, 1.0, smoothstep(0.50, -0.22, normal.y));
		float eyeShadow = mix(0.68, 1.0, shadow);
		paint = eyeBase * lidShadow * eyeShadow + totalEmissiveRadiance * 0.70;
		vec3 eyeHalf = normalize(normalize(vec3(-0.26, 0.58, 0.77)) + viewDir);
		float eyeCatch = smoothstep(0.986, 0.996, max(dot(normal, eyeHalf), 0.0));
		float eyeDome = pow(max(dot(normal, eyeHalf), 0.0), 42.0);
		paint += vec3(0.26, 0.28, 0.32) * eyeCatch + vec3(0.06, 0.065, 0.075) * eyeDome * lidShadow;
		lightAmount = 1.0;
	#elif defined(AVATAR_PART_MAID_SKIN) || defined(AVATAR_PART_SKIN)
		// Smooth buffed resin-clay skin with clear studio contour modeling and warm wax SSS.
		float skinDiff = smoothstep(-0.20, 0.92, studioNdl);
		float skinHemi = mix(0.52, 1.0, smoothstep(-0.65, 0.55, clayNormal.y));
		float skinShadow = mix(0.38, 1.0, shadow);
		float skinCrease = 1.0 - 0.05 * concave;
		lightAmount = skinDiff * skinHemi * skinShadow;

		#ifdef AVATAR_PART_MAID_SKIN
			vec3 claySkin = base * vec3(1.00, 0.97, 0.94) + vec3(0.008, 0.003, 0.001);
			claySkin = mix(claySkin, vec3(0.98, 0.83, 0.71), 0.26 * smoothstep(0.65, 0.96, base.r));
		#else
			vec3 claySkin = base * vec3(0.99, 0.98, 0.97) + vec3(0.005, 0.003, 0.002);
		#endif
		vec3 skinShade = mix(vec3(0.46, 0.31, 0.27), vec3(1.00, 0.97, 0.93), skinDiff);
		skinShade *= mix(vec3(0.68, 0.53, 0.49), vec3(1.0), skinHemi);
		skinShade *= mix(vec3(0.48, 0.35, 0.32), vec3(1.0), skinShadow);
		paint = claySkin * skinShade * skinCrease;

		// Soft peachy-coral subsurface scatter concentrated along the terminator.
		float skinSss = smoothstep(-0.34, -0.04, studioNdl)
			* (1.0 - smoothstep(0.04, 0.38, studioNdl))
			* (0.35 + 0.65 * shadow);
		paint += vec3(0.10, 0.032, 0.018) * skinSss;

		// Soft broad satin wax sheen on cheekbones, nose bridge and forehead.
		float skinWax = pow(studioNdh, 13.0) * skinDiff * skinShadow * skinHemi;
		paint += vec3(0.068, 0.056, 0.050) * skinWax;
		paint += clayRim * (0.28 + 0.72 * skinHemi) * mix(vec3(0.042, 0.028, 0.024), ambientTint * 0.05, 0.30);
		paint *= mix(vec3(1.0), vec3(1.045, 0.985, 0.965), uAvatarWarmth);
		#ifdef AVATAR_PART_MAID_SKIN
			float noseShade = vNose * (1.0 - 0.82 * smoothstep(0.32, 0.90, studioNdl));
			paint *= mix(vec3(1.0), vec3(0.74, 0.55, 0.50), noseShade);
		#endif
	#elif defined(AVATAR_PART_SKIN_ACCENT)
		float accDiff = smoothstep(-0.20, 0.92, studioNdl);
		float accHemi = mix(0.56, 1.0, smoothstep(-0.65, 0.55, clayNormal.y));
		float accShadow = mix(0.45, 1.0, shadow);
		lightAmount = accDiff * accHemi * accShadow;
		vec3 accShade = mix(vec3(0.46, 0.30, 0.27), vec3(1.00, 0.97, 0.93), accDiff);
		accShade *= accHemi * accShadow;
		paint = base * accShade + totalEmissiveRadiance * 0.85;
	#elif defined(AVATAR_PART_HAIR)
		// Sculpted matte clay hair: compress baked anime texture highlights so lighting drives the form.
		float hairCrease = 1.0 - 0.14 * concave;
		float hairLuma = dot(base, vec3(0.2126, 0.7152, 0.0722));
		vec3 hairMatte = mix(base, base * (0.24 / max(hairLuma, 0.24)), smoothstep(0.18, 0.55, hairLuma) * 0.72);
		vec3 hairBase = pow(max(hairMatte, vec3(0.0)), vec3(1.12)) * 0.96;
		vec3 hairShade = mix(vec3(0.20, 0.14, 0.14), vec3(1.03, 0.98, 0.92), clayDiff);
		hairShade *= mix(vec3(0.54, 0.46, 0.47), vec3(1.0), hemiOcc);
		hairShade *= mix(vec3(0.36, 0.28, 0.29), vec3(1.0), shadow);
		paint = hairBase * hairShade * hairCrease + totalEmissiveRadiance * 0.85;

		float hairSss = smoothstep(-0.26, 0.06, studioNdl) * (1.0 - smoothstep(0.10, 0.44, studioNdl));
		paint += (hairBase * 0.24 + vec3(0.025, 0.010, 0.005)) * hairSss * (0.35 + 0.65 * shadow);

		// Soft sculpted clay sheen across the crown and fringe curve.
		float hairWax = pow(studioNdh, 14.0) * clayDiff * hemiOcc * shadow;
		paint += (hairBase * 0.36 + vec3(0.075, 0.062, 0.056)) * hairWax;
		paint += clayRim * hemiOcc * mix(hairBase * 0.35 + vec3(0.028, 0.022, 0.022), ambientTint * 0.04, 0.30);
	#elif defined(CLAY_ACCENT)
		// Matte-to-satin painted polymer clay pins, buttons and footwear instead of mirror metal.
		float accCrease = 1.0 - 0.12 * concave;
		vec3 accBase = pow(max(base, vec3(0.0)), vec3(1.08)) * 0.95;
		vec3 accShade = mix(vec3(0.22, 0.17, 0.17), vec3(1.02, 0.98, 0.92), clayDiff);
		accShade *= mix(vec3(0.56, 0.49, 0.50), vec3(1.0), hemiOcc);
		accShade *= mix(vec3(0.36, 0.30, 0.32), vec3(1.0), shadow);
		paint = accBase * accShade * accCrease + totalEmissiveRadiance * (0.90 + 0.25 * uAvatarPulse);
		float varnishSpec = pow(studioNdh, 18.0) * clayDiff * hemiOcc * shadow;
		paint += mix(vec3(0.94, 0.90, 0.84), accBase + vec3(0.14), 0.45) * varnishSpec * 0.24;
		paint += clayRim * hemiOcc * mix(accBase * 0.35 + vec3(0.022, 0.020, 0.020), ambientTint * 0.04, 0.30);
	#else
		// Clean, uniform polymer-clay dress, suit, apron, ruffles and bows with tactile matte grain.
		float clothCrease = 1.0 - 0.14 * concave;
		float pale = smoothstep(0.45, 0.95, max3(base));
		vec3 clayColor = pow(max(base, vec3(0.0)), vec3(1.08));
		clayColor *= mix(vec3(1.0), vec3(0.95, 0.90, 0.83), pale);

		vec3 clothShade = mix(vec3(0.21, 0.17, 0.19), vec3(1.03, 0.99, 0.94), clayDiff);
		clothShade *= mix(vec3(0.54, 0.47, 0.50), vec3(1.0), hemiOcc);
		clothShade *= mix(vec3(0.34, 0.28, 0.31), vec3(1.0), shadow);
		paint = clayColor * clothShade * clothCrease + totalEmissiveRadiance * 0.85;

		// Subtle warm wax scatter along lit fold edges.
		float clothSss = smoothstep(-0.28, 0.04, studioNdl) * (1.0 - smoothstep(0.08, 0.42, studioNdl));
		paint += (clayColor * 0.20 + vec3(0.010, 0.006, 0.004)) * clothSss * (0.35 + 0.65 * shadow);

		// Soft broad softbox sheen catching the fine matte clay grain.
		float clothWax = pow(studioNdh, 10.0) * clayDiff * hemiOcc * shadow;
		paint += (clayColor * 0.30 + vec3(0.028, 0.026, 0.024)) * clothWax;

		// Tinted velvet edge rim so deep navy sleeves separate cleanly without grey washout.
		vec3 rimTint = mix(clayColor * 0.62 + vec3(0.020, 0.020, 0.025), ambientTint * 0.05, 0.30);
		paint += clayRim * hemiOcc * rimTint * (0.35 + 0.65 * shadow) * (1.0 + 0.20 * uAvatarPulse);
	#endif
`;

const clayOutput = /* glsl */ `
	// Photographic studio figurine contrast curve.
	#ifdef AVATAR_PART_EYE
		paint = pow(max(paint, vec3(0.0)), vec3(1.04));
	#else
		paint = pow(max(paint, vec3(0.0)), vec3(1.18, 1.20, 1.21));
	#endif
	gl_FragColor = vec4(paint, diffuseColor.a);
`;

export const clayFragmentBody =
	SHARED_LIGHTING_GLSL + clayBody + AMBIENT_AND_SOFT_CLIP_GLSL + clayOutput;
