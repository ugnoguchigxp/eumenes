import {
	AMBIENT_AND_SOFT_CLIP_GLSL,
	SHARED_LIGHTING_GLSL,
} from "../avatar-shader-core";

export const clayAccent =
	/^(gold|champ|Buckle • brass|gem|glow_Ruby|milk$|horn$|edge$|patent$|calf$|sole$|welted$|toe$)/;

// Sample in millimetres on the undeformed mesh; many avatar parts have no UVs,
// so hand-kneaded undulations and fine clay grain stay anchored across poses.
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
	float midFade = 1.0 - smoothstep(1.5, 4.0, footprint);

	// 1. Hand-kneaded broad undulations & thumb-press hollows (perturbs normals & highlights only, never mottles colour).
	vec4 knead = clayNoiseGrad(vBindPos * 0.042);
	knead.yzw *= 0.042;
	vec4 press = clayNoiseGrad(vBindPos * 0.105 + vec3(7.3, -4.1, 2.9));
	press.yzw *= 0.105 * (0.45 + 0.55 * midFade);

	// 2. Fine stone/polymer clay matte grain (skipped on hair and eyes for smooth wax polish).
	vec4 grainA = clayNoiseGrad(vBindPos * 1.15 + vec3(2.1, -9.3, 6.4));
	grainA.yzw *= 1.15 * grainFade;
	vec4 grainB = clayNoiseGrad(vBindPos * 2.45 + vec3(-5.7, 3.8, -1.9));
	grainB.yzw *= 2.45 * fineFade;

	// 3. Smooth directional sculpted hair flow vs. subtle localized fingerprint ridges on cloth.
	#ifdef AVATAR_PART_HAIR
		vec3 hairFreq = vec3(0.32, 0.055, 0.32);
		vec4 sculpt = clayNoiseGrad(vBindPos * hairFreq + vec3(1.9, 5.4, -3.2));
		sculpt.yzw *= hairFreq * (0.40 + 0.60 * midFade);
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
		clayGradBind = knead.yzw * 0.35 + grainA.yzw * 0.015;
	#elif defined(AVATAR_PART_SKIN_ACCENT)
		bumpScale = 1.0;
		clayGradBind = knead.yzw * 0.25 + grainA.yzw * 0.012;
	#elif defined(AVATAR_PART_HAIR)
		// Smooth chocolate-clay sculpt with gentle flow, free of dry sandpaper grain.
		bumpScale = 1.0;
		clayGradBind = knead.yzw * 0.85 + sculpt.yzw * 0.45;
	#elif defined(CLAY_ACCENT)
		bumpScale = 1.0;
		clayGradBind = knead.yzw * 1.15 + press.yzw * 0.65 + grainA.yzw * 0.05;
	#else
		// Hand-shaped undulations that ripple highlights + fine polymer-clay surface grain.
		bumpScale = 1.0;
		clayGradBind = knead.yzw * 1.65 + press.yzw * 1.05 + grainA.yzw * 0.13 + grainB.yzw * 0.07 + fpGrad * 0.06;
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

	// Overhead-tilted studio softbox light (depth contact shadows are added cleanly in post.ts).
	vec3 studioKey = normalize(mix(keyDir, normalize(vec3(-0.20, 0.74, 0.64)), 0.68));
	vec3 studioHalf = normalize(studioKey + viewDir);
	float studioNdl = dot(clayNormal, studioKey);
	float studioNdh = max(dot(clayNormal, studioHalf), 0.0);
	float clayFacing = abs(dot(clayNormal, viewDir));
	float clayRim = (1.0 - clayFacing) * (1.0 - clayFacing);

	float clayDiff = smoothstep(-0.24, 0.92, studioNdl);
	float hemiOcc = mix(0.56, 1.0, smoothstep(-0.68, 0.58, clayNormal.y));
	float lightAmount = clayDiff * hemiOcc * mix(0.45, 1.0, shadow);
	vec3 paint;

	#ifdef AVATAR_PART_EYE
		// Clear glossy resin/glass eyes with subtle upper-eyelid shading.
		vec3 eyeBase = base * 0.96;
		float lidShadow = mix(0.68, 1.0, smoothstep(0.45, -0.20, normal.y));
		float eyeShadow = mix(0.76, 1.0, shadow);
		paint = eyeBase * lidShadow * eyeShadow + totalEmissiveRadiance * 0.90;
		vec3 eyeHalf = normalize(normalize(vec3(-0.26, 0.58, 0.77)) + viewDir);
		float eyeCatch = smoothstep(0.985, 0.996, max(dot(normal, eyeHalf), 0.0));
		float eyeDome = pow(max(dot(normal, eyeHalf), 0.0), 40.0);
		paint += vec3(0.30, 0.32, 0.36) * eyeCatch + vec3(0.075, 0.080, 0.090) * eyeDome * lidShadow;
		lightAmount = 1.0;
	#elif defined(AVATAR_PART_MAID_SKIN) || defined(AVATAR_PART_SKIN)
		// Bright, creamy peach polymer-clay skin; contact shadows under fringe/chin come from FBO SSAO.
		vec3 skinKey = normalize(mix(keyDir, normalize(vec3(-0.12, 0.62, 0.77)), 0.70));
		float skinNdl = dot(clayNormal, skinKey);
		float skinNdh = max(dot(clayNormal, normalize(skinKey + viewDir)), 0.0);
		float skinDiff = smoothstep(-0.36, 0.90, skinNdl);
		float skinHemi = mix(0.76, 1.0, smoothstep(-0.65, 0.55, clayNormal.y));
		float skinShadow = mix(0.62, 1.0, shadow);
		lightAmount = skinDiff * skinHemi * skinShadow;

		#ifdef AVATAR_PART_MAID_SKIN
			vec3 claySkin = base * vec3(1.03, 1.00, 0.97) + vec3(0.014, 0.008, 0.006);
			claySkin = mix(claySkin, vec3(1.00, 0.87, 0.77), 0.24 * smoothstep(0.65, 0.96, base.r));
		#else
			vec3 claySkin = base * vec3(1.01, 0.99, 0.97) + vec3(0.010, 0.006, 0.004);
		#endif
		vec3 skinShade = mix(vec3(0.72, 0.56, 0.52), vec3(1.03, 1.00, 0.97), skinDiff);
		skinShade *= mix(vec3(0.84, 0.74, 0.71), vec3(1.0), skinHemi);
		skinShade *= mix(vec3(0.68, 0.54, 0.51), vec3(1.0), skinShadow);
		paint = claySkin * skinShade;

		// Soft peachy subsurface scatter at terminator.
		float skinSss = smoothstep(-0.40, -0.05, skinNdl)
			* (1.0 - smoothstep(0.06, 0.42, skinNdl))
			* (0.40 + 0.60 * shadow);
		paint += vec3(0.085, 0.028, 0.016) * skinSss;

		// Gentle satin wax sheen across nose bridge and cheeks.
		float skinWax = pow(skinNdh, 14.0) * skinDiff * skinShadow * skinHemi;
		paint += vec3(0.075, 0.065, 0.060) * skinWax;
		paint += clayRim * (0.35 + 0.65 * skinHemi) * mix(vec3(0.050, 0.036, 0.032), ambientTint * 0.05, 0.30);
		paint *= mix(vec3(1.0), vec3(1.04, 0.985, 0.965), uAvatarWarmth);
		#ifdef AVATAR_PART_MAID_SKIN
			float noseShade = vNose * (1.0 - 0.80 * smoothstep(0.30, 0.90, skinNdl));
			paint *= mix(vec3(1.0), vec3(0.82, 0.66, 0.61), noseShade);
		#endif
	#elif defined(AVATAR_PART_SKIN_ACCENT)
		float accDiff = smoothstep(-0.30, 0.90, studioNdl);
		float accHemi = mix(0.72, 1.0, smoothstep(-0.65, 0.55, clayNormal.y));
		float accShadow = mix(0.60, 1.0, shadow);
		lightAmount = accDiff * accHemi * accShadow;
		vec3 accShade = mix(vec3(0.64, 0.49, 0.46), vec3(1.02, 0.99, 0.96), accDiff);
		accShade *= accHemi * accShadow;
		paint = base * accShade + totalEmissiveRadiance * 0.90;
	#elif defined(AVATAR_PART_HAIR)
		// Smooth chocolate-clay sculpt with dual-lobe studio wax sheen.
		float hairLuma = dot(base, vec3(0.2126, 0.7152, 0.0722));
		vec3 hairBase = mix(base, base * (0.34 / max(hairLuma, 0.34)), smoothstep(0.28, 0.75, hairLuma) * 0.42);
		vec3 hairShade = mix(vec3(0.28, 0.21, 0.20), vec3(1.04, 0.99, 0.94), clayDiff);
		hairShade *= mix(vec3(0.62, 0.55, 0.55), vec3(1.0), hemiOcc);
		hairShade *= mix(vec3(0.46, 0.38, 0.39), vec3(1.0), shadow);
		paint = hairBase * hairShade + totalEmissiveRadiance * 0.90;

		float hairSss = smoothstep(-0.32, 0.06, studioNdl) * (1.0 - smoothstep(0.10, 0.46, studioNdl));
		paint += (hairBase * 0.24 + vec3(0.025, 0.010, 0.006)) * hairSss * (0.38 + 0.62 * shadow);

		// Two-lobe polymer-clay wax sheen across the crown and bangs.
		float hairSatin = pow(studioNdh, 12.0) * clayDiff * hemiOcc * shadow;
		float hairCore = pow(studioNdh, 42.0) * clayDiff * hemiOcc * shadow;
		paint += (hairBase * 0.42 + vec3(0.11, 0.095, 0.088)) * (hairSatin * 0.24)
			+ vec3(1.0, 0.94, 0.88) * (hairCore * 0.16);
		paint += clayRim * hemiOcc * mix(hairBase * 0.40 + vec3(0.032, 0.026, 0.026), ambientTint * 0.04, 0.30);
	#elif defined(CLAY_ACCENT)
		// Warm matte-satin coloured polymer clay pins, buttons and shoes.
		vec3 accBase = base * 0.98;
		vec3 accShade = mix(vec3(0.30, 0.24, 0.24), vec3(1.04, 1.00, 0.95), clayDiff);
		accShade *= mix(vec3(0.64, 0.58, 0.58), vec3(1.0), hemiOcc);
		accShade *= mix(vec3(0.46, 0.39, 0.41), vec3(1.0), shadow);
		paint = accBase * accShade + totalEmissiveRadiance * (0.92 + 0.25 * uAvatarPulse);
		float varnishSpec = pow(studioNdh, 18.0) * clayDiff * hemiOcc * shadow;
		paint += mix(vec3(0.95, 0.91, 0.86), accBase + vec3(0.14), 0.45) * varnishSpec * 0.22;
		paint += clayRim * hemiOcc * mix(accBase * 0.35 + vec3(0.025, 0.022, 0.022), ambientTint * 0.04, 0.30);
	#else
		// Uniform polymer-clay dress, suit, apron, ruffles and bows with rippling hand-formed wax sheen.
		float pale = smoothstep(0.45, 0.95, max3(base));
		float deep = 1.0 - smoothstep(0.03, 0.18, max3(base));
		vec3 clayColor = base + base * (0.28 * deep) + vec3(0.005, 0.007, 0.012) * deep;
		clayColor *= mix(vec3(1.0), vec3(0.96, 0.92, 0.86), pale);

		vec3 clothShade = mix(vec3(0.30, 0.25, 0.27), vec3(1.04, 1.00, 0.96), clayDiff);
		clothShade *= mix(vec3(0.62, 0.56, 0.58), vec3(1.0), hemiOcc);
		clothShade *= mix(vec3(0.44, 0.38, 0.41), vec3(1.0), shadow);
		paint = clayColor * clothShade + totalEmissiveRadiance * 0.90;

		float clothSss = smoothstep(-0.32, 0.04, studioNdl) * (1.0 - smoothstep(0.08, 0.44, studioNdl));
		paint += (clayColor * 0.20 + vec3(0.010, 0.006, 0.004)) * clothSss * (0.35 + 0.65 * shadow);

		// Two-lobe soft wax sheen catching hand-kneaded undulations and matte surface grain.
		float clothSatin = pow(studioNdh, 14.0) * clayDiff * hemiOcc * shadow;
		float clothBroad = pow(studioNdh, 5.5) * clayDiff * hemiOcc * shadow;
		paint += (clayColor * 0.32 + vec3(0.034, 0.032, 0.030)) * (clothSatin * 0.16 + clothBroad * 0.07);

		// Tinted velvet edge rim so deep slate-navy sleeves separate cleanly without grey washout.
		vec3 rimTint = mix(clayColor * 0.65 + vec3(0.022, 0.022, 0.028), ambientTint * 0.05, 0.30);
		paint += clayRim * hemiOcc * rimTint * (0.38 + 0.62 * shadow) * (1.0 + 0.20 * uAvatarPulse);
	#endif
`;

const clayOutput = /* glsl */ `
	gl_FragColor = vec4(paint, diffuseColor.a);
`;

export const clayFragmentBody =
	SHARED_LIGHTING_GLSL + clayBody + AMBIENT_AND_SOFT_CLIP_GLSL + clayOutput;
