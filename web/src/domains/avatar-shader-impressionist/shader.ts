import {
	AMBIENT_AND_SOFT_CLIP_GLSL,
	SHARED_LIGHTING_GLSL,
} from "../avatar-shader-core";

export const impressionistSurface = /* glsl */ `
varying vec3 vBindPos;
varying vec3 vBindNormal;

vec3 impHash23(vec2 p) {
	vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
	p3 += dot(p3, p3.yzx + 33.33);
	return fract((p3.xxy + p3.yzz) * p3.zyx);
}

// Evaluate overlapping elongated flat-brush strokes on a 2D plane without
// discontinuous Voronoi boundaries or screen-space derivatives.
// Returns vec4(colorSeed, toneSeed, bristlePattern, strokeRidge).
vec4 impStroke2D(vec2 p, vec2 cellSize, float flowAngle) {
	float ca = cos(flowAngle);
	float sa = sin(flowAngle);
	vec2 rp = vec2(ca * p.x + sa * p.y, -sa * p.x + ca * p.y);
	vec2 q = rp / cellSize;
	vec2 base = floor(q);

	float wSum = 0.0;
	float cSum = 0.0;
	float tSum = 0.0;
	float bSum = 0.0;
	float rSum = 0.0;

	for (int y = -1; y <= 1; y++) {
		for (int x = -1; x <= 1; x++) {
			vec2 cell = base + vec2(float(x), float(y));
			vec3 h = impHash23(cell);
			vec2 center = cell + mix(vec2(0.18), vec2(0.82), h.xy);
			vec2 d = q - center;
			float da = (h.z - 0.5) * 0.42;
			float c = cos(da);
			float s = sin(da);
			float u = c * d.x + s * d.y;
			float v = -s * d.x + c * d.y;
			vec2 e = abs(vec2(u / 0.86, v / 0.68));
			float dist = mix(length(e), max(e.x, e.y), 0.48);
			float mask = 1.0 - smoothstep(0.60, 0.98, dist);
			if (mask > 0.001) {
				float bristle = 0.5 + 0.5 * sin(v * 14.0 + h.x * 6.283185 + 0.35 * sin(u * 3.5));
				float ridge = smoothstep(0.50, 0.72, dist) * (1.0 - smoothstep(0.72, 0.96, dist));
				float layer = 0.25 + 1.5 * h.z * h.z;
				float w = mask * layer;
				wSum += w;
				cSum += w * h.x;
				tSum += w * h.y;
				bSum += w * bristle;
				rSum += w * ridge;
			}
		}
	}

	float inv = 1.0 / max(wSum, 1e-4);
	return vec4(cSum * inv, tSum * inv, bSum * inv, rSum * inv);
}

// Triplanar blend in bind space so flat-brush strokes follow form across UV seams
// and stay locked to the pose during animation.
vec4 impDab(vec3 pos, vec3 bn, vec2 cellSize, float baseAngle) {
	float flow = baseAngle
		+ 0.12 * sin(pos.y * 0.011 + pos.x * 0.009)
		+ 0.07 * cos(pos.z * 0.013);
	vec3 tw = pow(abs(bn), vec3(4.0));
	tw /= max(tw.x + tw.y + tw.z, 1e-4);

	vec4 acc = vec4(0.0);
	if (tw.z > 0.04) acc += impStroke2D(pos.xy, cellSize, flow) * tw.z;
	if (tw.x > 0.04) acc += impStroke2D(pos.zy, cellSize, flow) * tw.x;
	if (tw.y > 0.04) acc += impStroke2D(pos.xz, cellSize, flow + 0.35) * tw.y;
	return acc;
}

vec2 impUvShift(vec3 pos) {
	#if defined(AVATAR_PART_SKIN) || defined(AVATAR_PART_MAID_SKIN) || defined(AVATAR_PART_HAIR)
		float amp = 0.0004;
	#else
		float amp = 0.0014;
	#endif
	return vec2(
		sin(pos.x * 0.075 + pos.y * 0.045),
		cos(pos.y * 0.070 - pos.z * 0.055)
	) * amp;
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
	float fineVis = 1.0 - smoothstep(0.65, 2.2, footprint);
	vec3 bn = length(vBindNormal) > 0.001 ? normalize(vBindNormal) : vec3(0.0, 0.0, 1.0);

	#if defined(AVATAR_PART_HAIR)
		vec4 dabA = impDab(vBindPos, bn, vec2(24.0, 5.5), 1.52);
		vec4 dabB = impDab(vBindPos + vec3(11.3, 5.7, 7.1), bn, vec2(15.0, 3.6), 1.48);
	#elif defined(AVATAR_PART_SKIN) || defined(AVATAR_PART_MAID_SKIN)
		vec4 dabA = impDab(vBindPos, bn, vec2(28.0, 9.5), 0.42);
		vec4 dabB = impDab(vBindPos + vec3(7.3, 13.1, 5.7), bn, vec2(18.0, 6.5), 0.25);
	#else
		vec4 dabA = impDab(vBindPos, bn, vec2(32.0, 9.0), 0.52);
		vec4 dabB = impDab(vBindPos + vec3(7.3, 13.1, 5.7), bn, vec2(19.0, 5.2), 0.36);
	#endif

	float bristle = mix(dabA.z, dabB.z, 0.45) - 0.5;
	float ridge = (0.65 * dabA.w + 0.35 * dabB.w) * strokeVis;
	float dabShift = ((dabA.y - 0.5) * 0.65 + (dabB.y - 0.5) * 0.35) * strokeVis;
	float lightAmount = smoothstep(-0.22, 0.85, key) * smoothstep(0.20, 0.65, shadow);
	vec3 paint;

	#ifdef AVATAR_PART_EYE
		paint = base * 1.09 + totalEmissiveRadiance;
		vec3 eyeHalf = normalize(normalize(vec3(-0.32, 0.50, 0.80)) + viewDir);
		float eyeCatch = smoothstep(0.984, 0.995, max(dot(normal, eyeHalf), 0.0));
		paint += vec3(0.24, 0.26, 0.30) * eyeCatch;
		lightAmount = 1.0;
	#elif defined(AVATAR_PART_SKIN_ACCENT)
		float tone = smoothstep(-0.18, 0.20, key) * smoothstep(0.20, 0.60, shadow);
		vec3 accentShadow = mix(vec3(0.68, 0.46, 0.54), vec3(1.0), tone);
		paint = base * 1.03 * accentShadow + totalEmissiveRadiance;
		lightAmount = tone;
	#elif defined(AVATAR_PART_SKIN) || defined(AVATAR_PART_MAID_SKIN)
		// Luminous portrait skin: smooth peach-cream lights and lavender-rose shadows.
		float skinKey = key + 0.04 * dabShift;
		float softKey = smoothstep(-0.26, 0.68, skinKey) * (0.45 + 0.55 * smoothstep(0.22, 0.60, shadow));
		float plane = mix(smoothstep(0.06, 0.48, softKey), smoothstep(0.38, 0.88, softKey), 0.55);
		lightAmount = plane;
		paint = base * 1.03 + vec3(0.018, 0.014, 0.016);
		#ifdef AVATAR_PART_MAID_SKIN
			paint = mix(paint, vec3(0.99, 0.86, 0.79), 0.34 * smoothstep(0.60, 0.96, base.r));
		#endif
		vec3 skinShade = vec3(0.81, 0.66, 0.77);
		vec3 skinWarm = vec3(1.03, 0.99, 0.95);
		paint *= mix(skinShade, skinWarm, plane);
		// Warm peach glow along the shadow terminator (oil subsurface warmth).
		float terminator = smoothstep(-0.24, -0.02, skinKey) * (1.0 - smoothstep(-0.02, 0.26, skinKey)) * smoothstep(0.24, 0.58, shadow);
		paint += vec3(0.032, 0.011, 0.005) * terminator;
		// Very gentle warm/cool painterly modulation without blotches or sand noise.
		vec3 skinTint = mix(vec3(-0.008, 0.002, 0.014), vec3(0.015, 0.007, -0.002), dabA.x);
		paint += skinTint * (0.35 + 0.65 * terminator) * strokeVis;
		paint *= 1.0 + 0.016 * bristle * fineVis;
		paint *= mix(vec3(1.0), vec3(1.04, 0.985, 0.965), uAvatarWarmth);
		#ifdef AVATAR_PART_MAID_SKIN
			float noseShade = vNose * (1.0 - smoothstep(0.38, 0.85, key));
			paint *= mix(vec3(1.0), vec3(0.85, 0.72, 0.75), noseShade);
		#endif
	#elif defined(AVATAR_PART_HAIR)
		float hairKey = key + 0.11 * dabShift;
		float step1 = smoothstep(-0.06, 0.16, hairKey);
		float step2 = smoothstep(0.40, 0.62, hairKey);
		float hairLight = (0.56 * step1 + 0.44 * step2) * (0.38 + 0.62 * smoothstep(0.22, 0.62, shadow));
		lightAmount = hairLight;
		vec3 hairShadow = vec3(0.52, 0.44, 0.68);
		vec3 hairMid = vec3(1.06, 0.97, 0.89);
		vec3 hairLit = vec3(1.20, 1.08, 0.93);
		vec3 toneTint = mix(hairShadow, mix(hairMid, hairLit, step2), step1);
		paint = base * mix(1.24, 1.0, smoothstep(0.25, 0.95, max3(base))) * toneTint;
		// Directional warm/cool colour shifts along elongated hair strokes.
		vec3 hairBroken = mix(vec3(0.88, 0.91, 1.12), vec3(1.13, 1.04, 0.90), dabA.x);
		paint *= mix(vec3(1.0), hairBroken, 0.62 * strokeVis);
		paint *= 1.0 + 0.07 * bristle * fineVis;
		vec3 hairHalf = normalize(keyDir + viewDir + vec3(0.0, 0.46, 0.0));
		float hairBand = smoothstep(0.83, 0.91, dot(normal, hairHalf) + 0.05 * (dabB.y - 0.5)) * hairLight;
		paint += (base * 0.42 + vec3(0.25, 0.21, 0.15)) * hairBand * (0.62 + 0.35 * dabA.z);
		paint += vec3(0.030, 0.022, 0.014) * ridge * hairLight;
		paint += totalEmissiveRadiance;
	#elif defined(IMPRESSIONIST_ACCENT_HARD)
		float gloss = smoothstep(0.60, 0.18, roughnessFactor);
		float metal = smoothstep(0.15, 0.55, metalnessFactor);
		float hardLight = smoothstep(-0.12, 0.45, key) * smoothstep(0.24, 0.60, shadow);
		lightAmount = hardLight;
		vec3 hardTone = mix(vec3(0.46, 0.42, 0.64), vec3(1.08, 1.02, 0.93), hardLight);
		paint = base * hardTone + totalEmissiveRadiance * (1.0 + 0.25 * uAvatarPulse);
		float paintTouch = smoothstep(0.82, 0.95, ndh + 0.05 * (dabB.y - 0.5)) * hardLight;
		vec3 specTint = mix(vec3(0.98, 0.96, 0.90), base * 1.25 + vec3(0.14, 0.10, 0.04), metal);
		paint += specTint * paintTouch * (0.35 * gloss + 0.35 * metal + 0.14);
	#else
		// Painterly value planes with directional flat-brush strokes.
		float clothKey = key + 0.18 * dabShift;
		float block1 = smoothstep(-0.08, 0.16, clothKey);
		float block2 = smoothstep(0.36, 0.60, clothKey);
		float clothLight = (0.54 * block1 + 0.46 * block2) * (0.34 + 0.66 * smoothstep(0.20, 0.62, shadow));
		lightAmount = clothLight;

		float baseLum = max3(base);
		float pale = smoothstep(0.45, 0.92, baseLum);
		vec3 shadowHue = mix(vec3(0.45, 0.46, 0.74), vec3(0.68, 0.73, 0.94), pale);
		vec3 warmHue = mix(vec3(1.18, 1.08, 0.95), vec3(1.05, 0.99, 0.89), pale);
		paint = base * mix(1.24, 1.0, pale) * mix(shadowHue, warmHue, clothLight);

		// Tasteful broken color along elongated flat strokes, strongest near midtones/terminator.
		float terminatorMask = 0.32 + 0.68 * (1.0 - abs(clothLight * 2.0 - 1.0));
		vec3 darkShift = mix(vec3(0.88, 0.90, 1.14), vec3(1.09, 1.03, 0.92), dabA.x);
		vec3 lightShift = mix(vec3(0.89, 0.93, 1.08), vec3(1.07, 1.01, 0.89), dabA.x);
		vec3 strokeShift = mix(darkShift, lightShift, pale);
		paint *= mix(vec3(1.0), strokeShift, (0.52 + 0.14 * (1.0 - pale)) * terminatorMask * strokeVis);

		// Subtle bristle striations and canvas weave.
		paint *= 1.0 + 0.075 * bristle * fineVis;
		float weave = sin(vBindPos.x * 2.6) * sin(vBindPos.y * 2.6 + vBindPos.z * 2.1);
		paint *= 1.0 + 0.020 * weave * fineVis * (1.0 - 0.5 * clothLight);

		// Thick paint ridge catchlight along flat-brush edges.
		float oilGloss = smoothstep(0.58, 0.22, roughnessFactor);
		float oilSpec = smoothstep(0.86, 0.96, ndh + 0.06 * (dabB.y - 0.5)) * clothLight;
		paint += mix(vec3(0.038, 0.036, 0.032), base * 0.16 + vec3(0.055), oilGloss)
			* (oilSpec * 0.50 + ridge * 0.55 * (0.42 + 0.58 * clothLight));
		paint += totalEmissiveRadiance * (1.0 + 0.22 * uAvatarPulse);
	#endif
`;

const impressionistOutput = /* glsl */ `
	#ifndef AVATAR_PART_EYE
		// Soft painterly grazing rim instead of anime black ink outlines.
		float softEdge = 1.0 - smoothstep(0.06, 0.30, facing);
		vec3 edgeTint = mix(
			paint * vec3(0.78, 0.74, 0.92),
			paint * 1.08 + vec3(0.03, 0.028, 0.024),
			smoothstep(0.15, 0.75, key)
		);
		paint = mix(paint, edgeTint, softEdge * 0.34);
	#endif
	gl_FragColor = vec4(paint, diffuseColor.a);
`;

export const impressionistFragmentBody =
	SHARED_LIGHTING_GLSL +
	impressionistBody +
	AMBIENT_AND_SOFT_CLIP_GLSL +
	impressionistOutput;
