import { SHARED_LIGHTING_GLSL } from "../avatar-shader-core";

export const clayAccent =
	/^(Gold • |Pin • |Buttons • |Shoes • |gold|champ|Buckle • brass|gem|glow_Ruby|milk$|horn$|edge$|patent$|calf$|sole$|welted$|toe$)/;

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
	float fineFade = 1.0 - smoothstep(0.28, 0.98, footprint);
	float grainFade = 1.0 - smoothstep(0.45, 1.65, footprint);
	float midFade = 1.0 - smoothstep(1.5, 4.0, footprint);

	// 1. Broad gentle hand-formed plane undulation (smooth scale avoids spotty blotches).
	vec4 knead = clayNoiseGrad(vBindPos * 0.032);
	knead.yzw *= 0.032;

	// 2. Crisp polymer/stone clay matte micro-grain (primary tactile signature).
	vec4 grainA = clayNoiseGrad(vBindPos * 1.05 + vec3(2.1, -9.3, 6.4));
	grainA.yzw *= 1.05 * grainFade;
	vec4 grainB = clayNoiseGrad(vBindPos * 2.15 + vec3(-5.7, 3.8, -1.9));
	grainB.yzw *= 2.15 * fineFade;

	// 3. Smooth parallel spatula grooves on hair vs. sparse local fingerprint whisper on cloth.
	#ifdef AVATAR_PART_HAIR
		vec3 hairFreq = vec3(0.72, 0.08, 0.72);
		vec4 sculpt = clayNoiseGrad(vBindPos * hairFreq + vec3(1.9, 5.4, -3.2));
		sculpt.yzw *= hairFreq * (0.45 + 0.55 * midFade);
	#else
		vec4 sculpt = vec4(0.0);
	#endif

	float fpPatch = smoothstep(0.20, 0.42, clayNoiseGrad(vBindPos * 0.038 + vec3(-6.4, 11.2, 4.7)).x);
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
		clayGradBind = knead.yzw * 0.42 + grainA.yzw * 0.022;
	#elif defined(AVATAR_PART_SKIN_ACCENT)
		bumpScale = 1.0;
		clayGradBind = knead.yzw * 0.25 + grainA.yzw * 0.015;
	#elif defined(AVATAR_PART_HAIR)
		// Smooth sculpted chocolate-clay grooves without dry sandpaper noise or sharp glare.
		bumpScale = 1.0;
		clayGradBind = knead.yzw * 0.95 + sculpt.yzw * 0.36;
	#elif defined(CLAY_ACCENT)
		bumpScale = 1.0;
		clayGradBind = knead.yzw * 1.25 + grainA.yzw * 0.095;
	#else
		// Smooth hand-formed flow + clear tactile polymer-clay surface grain.
		bumpScale = 1.0;
		clayGradBind = knead.yzw * 1.85 + grainA.yzw * 0.26 + grainB.yzw * 0.14 + fpGrad * 0.06;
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
		if (sgLen > 0.42) surfGrad *= 0.42 / sgLen;
		clayNormal = normalize(normal - surfGrad);
	}

	// Overhead-tilted studio softbox light (post.ts handles step-filtered contact SSAO and studio grading).
	vec3 studioKey = normalize(mix(keyDir, normalize(vec3(-0.18, 0.78, 0.60)), 0.72));
	vec3 studioHalf = normalize(studioKey + viewDir);
	float studioNdl = dot(clayNormal, studioKey);
	float studioNdh = max(dot(clayNormal, studioHalf), 0.0);
	float clayFacing = abs(dot(clayNormal, viewDir));
	float clayRim = (1.0 - clayFacing) * (1.0 - clayFacing);

	float clayDiff = smoothstep(-0.14, 0.92, studioNdl);
	float hemiOcc = mix(0.28, 1.0, smoothstep(-0.65, 0.55, clayNormal.y));
	float lightAmount = clayDiff * hemiOcc * mix(0.28, 1.0, shadow);
	vec3 paint;

	#ifdef AVATAR_PART_EYE
		// Clear glossy sapphire resin/glass eyes with delicate upper-eyelid shadow.
		vec3 eyeBase = base * 0.95;
		float lidShadow = mix(0.52, 1.0, smoothstep(0.46, -0.18, normal.y));
		float eyeShadow = mix(0.74, 1.0, shadow);
		paint = eyeBase * lidShadow * eyeShadow + totalEmissiveRadiance * 1.02;
		vec3 eyeHalf = normalize(normalize(vec3(-0.26, 0.58, 0.77)) + viewDir);
		float eyeCatch = smoothstep(0.985, 0.996, max(dot(normal, eyeHalf), 0.0));
		float eyeDome = pow(max(dot(normal, eyeHalf), 0.0), 42.0);
		paint += vec3(0.34, 0.36, 0.40) * eyeCatch + vec3(0.09, 0.095, 0.105) * eyeDome * lidShadow;
		lightAmount = 1.0;
	#elif defined(AVATAR_PART_MAID_SKIN) || defined(AVATAR_PART_SKIN)
		// Bright creamy polymer-clay skin with soft spherical doll-head contour modeling.
		vec3 skinKey = normalize(mix(keyDir, normalize(vec3(-0.14, 0.65, 0.74)), 0.70));
		float skinNdl = dot(clayNormal, skinKey);
		float skinNdh = max(dot(clayNormal, normalize(skinKey + viewDir)), 0.0);
		float skinContour = smoothstep(0.04, 0.78, clayFacing);
		float skinDiff = pow(clamp(skinNdl * 0.68 + 0.32, 0.0, 1.0), 1.15) * mix(0.82, 1.0, skinContour);
		float skinHemi = mix(0.68, 1.0, smoothstep(-0.62, 0.48, clayNormal.y));
		float skinShadow = mix(0.56, 1.0, shadow);
		lightAmount = skinDiff * skinHemi * skinShadow;

		#ifdef AVATAR_PART_MAID_SKIN
			vec3 claySkin = base * vec3(1.01, 1.00, 1.01) + vec3(0.018, 0.016, 0.016);
			claySkin = mix(claySkin, vec3(1.00, 0.90, 0.84), 0.06 * smoothstep(0.65, 0.96, base.r));
		#else
			vec3 claySkin = base * vec3(1.02, 1.02, 1.03) + vec3(0.016, 0.015, 0.015);
		#endif
		vec3 skinShade = mix(vec3(0.74, 0.62, 0.60), vec3(1.10, 1.08, 1.06), skinDiff);
		skinShade *= mix(vec3(0.84, 0.76, 0.75), vec3(1.0), skinHemi);
		skinShade *= mix(vec3(0.70, 0.60, 0.59), vec3(1.0), skinShadow);
		paint = claySkin * skinShade;

		// Subtle warm peachy subsurface scatter along terminator.
		float skinSss = smoothstep(-0.36, -0.02, skinNdl)
			* (1.0 - smoothstep(0.06, 0.42, skinNdl))
			* (0.40 + 0.60 * shadow);
		paint += vec3(0.040, 0.016, 0.010) * skinSss;

		// Soft matte-satin wax glow on the nose bridge and cheeks.
		float skinWax = pow(skinNdh, 18.0) * skinDiff * skinShadow * skinHemi;
		paint += vec3(0.11, 0.095, 0.090) * skinWax;
		paint += clayRim * (0.30 + 0.70 * skinHemi) * mix(vec3(0.045, 0.032, 0.028), ambientTint * 0.04, 0.30);
		paint *= mix(vec3(1.0), vec3(1.04, 0.985, 0.965), uAvatarWarmth);
		#ifdef AVATAR_PART_MAID_SKIN
			float noseShade = vNose * (1.0 - 0.80 * smoothstep(0.30, 0.90, skinNdl));
			paint *= mix(vec3(1.0), vec3(0.82, 0.66, 0.61), noseShade);
		#endif
	#elif defined(AVATAR_PART_SKIN_ACCENT)
		float accDiff = smoothstep(-0.26, 0.90, studioNdl);
		float accHemi = mix(0.64, 1.0, smoothstep(-0.65, 0.55, clayNormal.y));
		float accShadow = mix(0.50, 1.0, shadow);
		lightAmount = accDiff * accHemi * accShadow;
		vec3 accShade = mix(vec3(0.58, 0.42, 0.39), vec3(1.04, 1.00, 0.96), accDiff);
		accShade *= accHemi * accShadow;
		paint = base * accShade + totalEmissiveRadiance * 0.90;
	#elif defined(AVATAR_PART_HAIR)
		// Soft matte-satin cocoa-clay hair without wet plastic glare.
		float hairLuma = dot(base, vec3(0.2126, 0.7152, 0.0722));
		vec3 hairBase = base * mix(1.0, 0.28 / max(hairLuma, 0.28), smoothstep(0.18, 0.55, hairLuma) * 0.58);
		vec3 hairShade = mix(vec3(0.24, 0.18, 0.18), vec3(1.06, 1.01, 0.96), clayDiff);
		hairShade *= mix(vec3(0.52, 0.45, 0.46), vec3(1.0), hemiOcc);
		hairShade *= mix(vec3(0.38, 0.30, 0.32), vec3(1.0), shadow);
		paint = hairBase * hairShade + totalEmissiveRadiance * 0.90;

		float hairSss = smoothstep(-0.30, 0.06, studioNdl) * (1.0 - smoothstep(0.10, 0.46, studioNdl));
		paint += (hairBase * 0.24 + vec3(0.025, 0.010, 0.006)) * hairSss * (0.38 + 0.62 * shadow);

		// Broad soft semi-matte polymer-clay sheen across crown and fringe curves.
		float hairSatin = pow(studioNdh, 7.0) * clayDiff * hemiOcc * shadow;
		float hairCore = pow(studioNdh, 20.0) * clayDiff * hemiOcc * shadow;
		paint += (hairBase * 0.45 + vec3(0.11, 0.095, 0.088)) * (hairSatin * 0.24)
			+ (hairBase * 0.35 + vec3(0.24, 0.21, 0.19)) * (hairCore * 0.16);
		paint += clayRim * hemiOcc * mix(hairBase * 0.40 + vec3(0.032, 0.026, 0.026), ambientTint * 0.04, 0.30);
	#elif defined(CLAY_ACCENT)
		// Richly saturated opaque polymer-clay pins, buttons and shoes with soft satin sheen.
		vec3 accBase = base * 1.02;
		vec3 accShade = mix(vec3(0.26, 0.20, 0.20), vec3(1.06, 1.01, 0.95), clayDiff);
		accShade *= mix(vec3(0.48, 0.41, 0.42), vec3(1.0), hemiOcc);
		accShade *= mix(vec3(0.36, 0.29, 0.31), vec3(1.0), shadow);
		paint = accBase * accShade + totalEmissiveRadiance * (0.95 + 0.25 * uAvatarPulse);
		float varnishSpec = pow(studioNdh, 22.0) * clayDiff * hemiOcc * shadow;
		paint += mix(vec3(0.96, 0.92, 0.87), accBase + vec3(0.16), 0.45) * varnishSpec * 0.32;
		paint += clayRim * hemiOcc * mix(accBase * 0.38 + vec3(0.025, 0.022, 0.022), ambientTint * 0.04, 0.30);
	#else
		// Deeply modeled polymer-clay dress, suit, apron, ruffles and bows with micro-roughness wax sheen.
		float pale = smoothstep(0.45, 0.95, max3(base));
		float deep = 1.0 - smoothstep(0.03, 0.18, max3(base));
		vec3 clayColor = base + base * (0.34 * deep) + vec3(0.005, 0.008, 0.014) * deep;
		clayColor *= mix(vec3(1.0), vec3(0.98, 0.93, 0.85), pale);

		vec3 clothShade = mix(vec3(0.22, 0.18, 0.20), vec3(1.08, 1.03, 0.97), clayDiff);
		clothShade *= mix(vec3(0.42, 0.35, 0.38), vec3(1.0), hemiOcc);
		clothShade *= mix(vec3(0.28, 0.22, 0.25), vec3(1.0), shadow);
		paint = clayColor * clothShade + totalEmissiveRadiance * 0.90;

		float clothSss = smoothstep(-0.30, 0.04, studioNdl) * (1.0 - smoothstep(0.08, 0.44, studioNdl));
		paint += (clayColor * 0.22 + vec3(0.010, 0.006, 0.004)) * clothSss * (0.35 + 0.65 * shadow);

		// Micro-roughness modulation: smooth grain crests catch soft wax sheen, micro-pits stay matte.
		float microRough = smoothstep(-0.15, 0.25, grainA.x);
		float grainSheen = 0.65 + 0.55 * microRough;
		float clothSatin = pow(studioNdh, 18.0) * clayDiff * hemiOcc * shadow * grainSheen;
		float clothBroad = pow(studioNdh, 6.0) * clayDiff * hemiOcc * shadow * grainSheen;
		paint += (clayColor * 0.42 + vec3(0.050, 0.046, 0.042)) * (clothSatin * 0.28 + clothBroad * 0.10);

		// Tinted velvet edge rim so deep slate-indigo sleeves separate cleanly without grey washout.
		vec3 rimTint = mix(clayColor * 0.68 + vec3(0.024, 0.024, 0.030), ambientTint * 0.05, 0.30);
		paint += clayRim * hemiOcc * rimTint * (0.38 + 0.62 * shadow) * (1.0 + 0.20 * uAvatarPulse);
	#endif
`;

// Ambient / backdrop ribbon tint without premature 0.82 soft-clipping (clayStudioGrade in post.ts tone-maps cleanly).
const clayAmbient = /* glsl */ `
	#ifdef AVATAR_PART_EYE
		float tintWeight = 0.05;
	#else
		float tintWeight = mix(0.30, 0.10, clamp(lightAmount, 0.0, 1.0));
	#endif
	paint *= mix(vec3(1.0), ambientTint, tintWeight);
`;

const clayOutput = /* glsl */ `
	gl_FragColor = vec4(paint, diffuseColor.a);
`;

export const clayFragmentBody =
	SHARED_LIGHTING_GLSL + clayBody + clayAmbient + clayOutput;
