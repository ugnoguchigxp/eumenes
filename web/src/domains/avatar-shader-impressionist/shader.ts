import {
	AMBIENT_AND_SOFT_CLIP_GLSL,
	SHARED_LIGHTING_GLSL,
} from "../avatar-shader-core";

export const impressionistSurface = /* glsl */ `
varying vec3 vBindPos;

vec3 impHash3(vec3 p) {
	p = vec3(
		dot(p, vec3(127.1, 311.7, 74.7)),
		dot(p, vec3(269.5, 183.3, 246.1)),
		dot(p, vec3(113.5, 271.9, 124.6))
	);
	return fract(sin(p) * 43758.5453123);
}

// Seamless 8-tap Voronoi in bind space (jitter kept in [0.22, 0.78] so the
// nearest dab center is always within the 2x2x2 neighbourhood around floor(p - 0.5)).
// Returns vec4(cellHash.xyz, dabDome).
vec4 impDab(vec3 p) {
	vec3 base = floor(p - 0.5);
	vec3 f = p - base;
	float d1 = 8.0;
	vec3 bestH = vec3(0.5);
	for (int z = 0; z <= 1; z++) {
		for (int y = 0; y <= 1; y++) {
			for (int x = 0; x <= 1; x++) {
				vec3 g = vec3(float(x), float(y), float(z));
				vec3 h = impHash3(base + g);
				vec3 r = g + mix(vec3(0.22), vec3(0.78), h) - f;
				float d = dot(r, r);
				if (d < d1) {
					d1 = d;
					bestH = h;
				}
			}
		}
	}
	float dome = 1.0 - smoothstep(0.06, 0.34, d1);
	return vec4(bestH, dome);
}

vec2 impUvShift(vec3 pos) {
	vec3 h = impDab(pos * 0.12).xyz;
	#if defined(AVATAR_PART_SKIN) || defined(AVATAR_PART_MAID_SKIN)
		float amp = 0.0014;
	#elif defined(AVATAR_PART_HAIR)
		float amp = 0.0042;
	#else
		float amp = 0.0048;
	#endif
	return (h.xy - 0.5) * amp;
}
`;

export const impressionistMapFragment = /* glsl */ `
#ifdef USE_MAP
	#if defined(AVATAR_PART_EYE) || defined(AVATAR_PART_SKIN_ACCENT)
		vec2 impUv = vMapUv;
	#else
		vec2 impUv = vMapUv + impUvShift(vBindPos);
	#endif
	vec4 sampledDiffuseColor = texture2D( map, impUv );
	#ifdef DECODE_VIDEO_TEXTURE
		sampledDiffuseColor = sRGBTransferEOTF( sampledDiffuseColor );
	#endif
	diffuseColor *= sampledDiffuseColor;
#endif
`;

const impressionistBody = /* glsl */ `
	float footprint = max(length(dFdx(vBindPos)), length(dFdy(vBindPos)));
	float strokeVis = 1.0 - smoothstep(1.8, 5.5, footprint);
	float fineVis = 1.0 - smoothstep(0.65, 2.1, footprint);

	#if defined(AVATAR_PART_HAIR)
		vec3 dabScaleA = vec3(0.145, 0.040, 0.145);
		vec3 dabScaleB = vec3(0.240, 0.070, 0.240);
	#elif defined(AVATAR_PART_SKIN) || defined(AVATAR_PART_MAID_SKIN)
		vec3 dabScaleA = vec3(0.165);
		vec3 dabScaleB = vec3(0.270);
	#else
		vec3 dabScaleA = vec3(0.078, 0.064, 0.078);
		vec3 dabScaleB = vec3(0.145, 0.115, 0.145);
	#endif

	vec4 dabA = impDab(vBindPos * dabScaleA);
	vec4 dabB = impDab(vBindPos * dabScaleB + vec3(7.3, 13.1, 5.7));
	float angle = dabA.x * 6.283185;
	vec3 streakPos = vBindPos * 0.42;
	float dirWave = sin((streakPos.x * cos(angle) + streakPos.z * sin(angle)) * 3.4 + dabA.y * 6.283185);
	float bristle = (0.65 * dirWave + 0.35 * sin(streakPos.y * 3.1 + dabB.z * 6.283185)) * fineVis;
	float impasto = (0.62 * dabA.w + 0.38 * dabB.w + 0.18 * bristle) * strokeVis;
	float impBump = clamp((dFdx(impasto) * keyDir.x + dFdy(impasto) * keyDir.y) * 1.5, -0.28, 0.28);

	float dabJitter = ((dabA.x - 0.5) * 0.65 + (dabB.y - 0.5) * 0.35) * strokeVis;
	float keyPainterly = key + impBump + 0.16 * dabJitter;
	float shadowPainterly = smoothstep(0.18, 0.68, shadow + 0.10 * dabJitter);
	float lightAmount = smoothstep(-0.22, 0.85, keyPainterly) * shadowPainterly;
	vec3 paint;

	#ifdef AVATAR_PART_EYE
		paint = base * 1.09 + totalEmissiveRadiance;
		vec3 eyeHalf = normalize(normalize(vec3(-0.32, 0.50, 0.80)) + viewDir);
		float eyeCatch = smoothstep(0.984, 0.995, max(dot(normal, eyeHalf), 0.0));
		paint += vec3(0.24, 0.26, 0.30) * eyeCatch;
		lightAmount = 1.0;
	#elif defined(AVATAR_PART_SKIN_ACCENT)
		float tone = smoothstep(-0.18, 0.20, key) * smoothstep(0.20, 0.60, shadow);
		vec3 accentShadow = mix(vec3(0.68, 0.44, 0.52), vec3(1.0), tone);
		paint = base * 1.03 * accentShadow + totalEmissiveRadiance;
		lightAmount = tone;
	#elif defined(AVATAR_PART_SKIN) || defined(AVATAR_PART_MAID_SKIN)
		float softKey = smoothstep(-0.24, 0.72, keyPainterly) * (0.42 + 0.58 * shadowPainterly);
		float plane = mix(
			smoothstep(0.08, 0.45, softKey),
			smoothstep(0.42, 0.88, softKey),
			0.55
		);
		paint = base * 1.03 + vec3(0.018, 0.014, 0.016);
		#ifdef AVATAR_PART_MAID_SKIN
			paint = mix(paint, vec3(0.99, 0.85, 0.78), 0.34 * smoothstep(0.60, 0.96, base.r));
		#endif
		vec3 skinShade = vec3(0.76, 0.60, 0.74);
		vec3 skinWarm = vec3(1.04, 0.99, 0.94);
		paint *= mix(skinShade, skinWarm, plane);
		// Subtle warm/cool broken-color dabs on cheeks and forehead without hurting readability.
		vec3 skinDabWarm = vec3(0.045, 0.022, 0.006);
		vec3 skinDabCool = vec3(-0.015, 0.008, 0.036);
		paint += mix(skinDabCool, skinDabWarm, dabA.y) * (0.48 + 0.52 * plane) * strokeVis;
		paint += vec3(0.022, 0.018, 0.014) * (dabA.w - 0.5) * strokeVis;
		paint *= mix(vec3(1.0), vec3(1.04, 0.985, 0.965), uAvatarWarmth);
		#ifdef AVATAR_PART_MAID_SKIN
			float noseShade = vNose * (1.0 - smoothstep(0.38, 0.85, key));
			paint *= mix(vec3(1.0), vec3(0.84, 0.70, 0.74), noseShade);
		#endif
	#elif defined(AVATAR_PART_HAIR)
		float step1 = smoothstep(-0.05, 0.14, keyPainterly);
		float step2 = smoothstep(0.42, 0.62, keyPainterly);
		float hairLight = (0.58 * step1 + 0.42 * step2) * (0.35 + 0.65 * shadowPainterly);
		lightAmount = hairLight;
		vec3 hairShadow = vec3(0.48, 0.42, 0.68);
		vec3 hairMid = vec3(1.06, 0.96, 0.88);
		vec3 hairLit = vec3(1.22, 1.09, 0.93);
		vec3 toneTint = mix(hairShadow, mix(hairMid, hairLit, step2), step1);
		paint = base * mix(1.26, 1.0, smoothstep(0.25, 0.95, max3(base))) * toneTint;
		// Directional broken color dabs along the strands.
		vec3 hairBroken = mix(
			vec3(-0.035, -0.005, 0.055),
			vec3(0.075, 0.038, -0.010),
			dabA.y
		);
		paint += (base * 0.45 + vec3(0.04)) * hairBroken * strokeVis * 2.2;
		vec3 hairHalf = normalize(keyDir + viewDir + vec3(0.0, 0.50, 0.0));
		float hairSpec = smoothstep(0.83, 0.92, dot(normal, hairHalf) + 0.06 * (dabA.w - 0.5)) * hairLight;
		paint += (base * 0.38 + vec3(0.24, 0.20, 0.15)) * hairSpec * (0.45 + 0.45 * dabB.w);
		paint += vec3(0.04, 0.03, 0.02) * impasto;
		paint += totalEmissiveRadiance;
	#else
		// Bold 3-plane oil block-in with broken color & impasto relief.
		float block1 = smoothstep(-0.08, 0.12, keyPainterly);
		float block2 = smoothstep(0.36, 0.56, keyPainterly);
		float clothLight = (0.52 * block1 + 0.48 * block2) * (0.30 + 0.70 * shadowPainterly);
		lightAmount = clothLight;

		float baseLum = max3(base);
		float pale = smoothstep(0.45, 0.92, baseLum);
		float dark = 1.0 - smoothstep(0.08, 0.42, baseLum);
		vec3 shadowHue = mix(vec3(0.40, 0.36, 0.64), vec3(0.72, 0.74, 0.94), pale);
		vec3 warmHue = mix(vec3(1.16, 1.06, 0.94), vec3(1.06, 1.00, 0.89), pale);
		vec3 blockTint = mix(shadowHue, warmHue, clothLight);
		paint = base * mix(1.28, 1.0, pale) * blockTint;

		// Broken color dabs: violet/teal/cobalt in darks, cream/periwinkle in lights.
		vec3 darkDab = mix(
			mix(vec3(0.22, 0.14, 0.36), vec3(0.10, 0.28, 0.36), dabA.y),
			vec3(0.16, 0.22, 0.44),
			dabB.x
		);
		vec3 lightDab = mix(vec3(0.76, 0.78, 0.96), vec3(1.06, 0.99, 0.87), dabA.y);
		vec3 midDab = base * mix(vec3(0.78, 0.96, 1.14), vec3(1.14, 0.98, 0.80), dabA.y);
		vec3 targetDab = mix(midDab, lightDab, pale);
		targetDab = mix(targetDab, darkDab, dark * 0.75);
		float brokenStrength = mix(0.28, 0.42, dark) * (0.55 + 0.45 * dabA.w) * strokeVis;
		paint = mix(paint, targetDab, brokenStrength);

		// Thick paint ridge catchlight along dab edges.
		float oilGloss = smoothstep(0.58, 0.22, roughnessFactor);
		float oilSpec = smoothstep(0.86, 0.96, ndh + 0.08 * (dabA.w - 0.5)) * clothLight;
		paint += mix(vec3(0.05, 0.045, 0.04), base * 0.18 + vec3(0.06), oilGloss) * (oilSpec * 0.55 + impasto * 0.35);
		paint += totalEmissiveRadiance * (1.0 + 0.22 * uAvatarPulse);
	#endif
`;

const impressionistOutput = /* glsl */ `
	#ifndef AVATAR_PART_EYE
		// Soft painterly grazing rim instead of anime black ink outlines.
		float softEdge = 1.0 - smoothstep(0.06, 0.30, facing);
		vec3 edgeTint = mix(paint * vec3(0.76, 0.72, 0.92), paint * 1.10 + vec3(0.04, 0.035, 0.03), smoothstep(0.15, 0.75, key));
		paint = mix(paint, edgeTint, softEdge * 0.38);
	#endif
	gl_FragColor = vec4(paint, diffuseColor.a);
`;

export const impressionistFragmentBody =
	SHARED_LIGHTING_GLSL +
	impressionistBody +
	AMBIENT_AND_SOFT_CLIP_GLSL +
	impressionistOutput;
