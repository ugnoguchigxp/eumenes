import {
	AMBIENT_AND_SOFT_CLIP_GLSL,
	SHARED_LIGHTING_GLSL,
} from "../avatar-shader-core";

export const hologramSurface = /* glsl */ `
varying vec3 vBindPos;
varying vec3 vBindNormal;
uniform float uHoloTime;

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
`;

export const hologramFragmentBody = /* glsl */ `
	${SHARED_LIGHTING_GLSL}
	vec3 holoCyan = vec3(0.14, 0.78, 1.0);
	vec3 holoIce = vec3(0.62, 0.94, 1.0);
	vec3 holoDeep = vec3(0.025, 0.095, 0.19);
	float fresnel = clamp(1.0 - facing, 0.0, 1.0);
	float rimSoft = pow(fresnel, 1.85);
	float rimSharp = pow(fresnel, 3.6);
	float pulseBoost = 1.0 + 0.24 * uAvatarPulse;
	float scanWave = 0.5 + 0.5 * sin(vBindPos.y * 0.014 - uHoloTime * 2.2);
	float grid = holoGrid(vBindPos, vBindNormal);
	float slope = fwidth(facing);
	float lightAmount = 1.0;
	vec3 paint;

	#ifdef AVATAR_PART_EYE
		// Keep irises and star highlights crisp without grid clutter.
		paint = base * 1.14 + totalEmissiveRadiance * 1.2;
		vec3 eyeHalf = normalize(normalize(vec3(-0.32, 0.50, 0.80)) + viewDir);
		float eyeCatch = smoothstep(0.985, 0.995, max(dot(normal, eyeHalf), 0.0));
		paint += vec3(0.28, 0.34, 0.42) * eyeCatch;
		paint += holoCyan * rimSharp * 0.15 * pulseBoost;
	#elif defined(AVATAR_PART_SKIN_ACCENT)
		float light = smoothstep(-0.15, 0.12, key) * (0.42 + 0.58 * shadow);
		lightAmount = light;
		paint = base * 1.06 * mix(vec3(0.74, 0.78, 0.88), vec3(1.0), light) + totalEmissiveRadiance;
		paint += holoCyan * rimSharp * 0.14 * pulseBoost;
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
		float skinGridWeight = grid * (0.01 + 0.30 * rimSoft) * skinSmooth;
		paint = mix(paint, holoIce, skinGridWeight * 0.38);
		paint += holoCyan * (rimSoft * 0.22 + rimSharp * 0.68) * skinSmooth * pulseBoost;
	#elif defined(AVATAR_PART_HAIR)
		float light = smoothstep(0.18, 0.42, key) * (0.42 + 0.58 * shadow);
		lightAmount = light;
		vec3 lifted = max(base, holoDeep * 0.55) * mix(1.12, 1.0, smoothstep(0.25, 0.95, max3(base)));
		paint = lifted * mix(vec3(0.48, 0.58, 0.78), vec3(1.02, 1.03, 1.05), light);
		paint += holoDeep * 0.22 * (1.0 - light);
		vec3 hairHalf = normalize(keyDir + viewDir + vec3(0.0, 0.42, 0.0));
		float hairSpec = smoothstep(0.86, 0.95, dot(normal, hairHalf)) * light;
		paint += mix(holoIce, vec3(0.88, 0.96, 1.0), 0.5) * hairSpec * 0.20;
		float hairGridWeight = grid * (0.09 + 0.52 * rimSoft);
		paint += holoIce * hairGridWeight * (0.26 + 0.10 * scanWave);
		paint += holoCyan * (rimSoft * 0.32 + rimSharp * 1.0) * pulseBoost;
		paint += totalEmissiveRadiance;
	#else
		float light = smoothstep(0.18, 0.45, key) * (0.40 + 0.60 * shadow);
		lightAmount = light;
		vec3 lifted = max(base, holoDeep * 0.65) * mix(1.12, 1.0, smoothstep(0.25, 0.95, max3(base)));
		paint = lifted * mix(vec3(0.46, 0.60, 0.80), vec3(1.02, 1.04, 1.06), light);
		paint += holoDeep * 0.22 * (1.0 - light);
		float spec = smoothstep(0.88, 0.97, ndh) * light;
		paint += holoIce * spec * 0.16;
		#ifdef AVATAR_PART_DETAIL
			float clothGridWeight = grid * (0.06 + 0.32 * rimSoft);
			paint += holoIce * clothGridWeight * 0.20;
			paint += holoCyan * (rimSoft * 0.24 + rimSharp * 0.72) * pulseBoost;
		#else
			float clothGridWeight = grid * (0.12 + 0.56 * rimSoft);
			paint += holoIce * clothGridWeight * (0.28 + 0.10 * scanWave);
			paint += holoCyan * (rimSoft * 0.34 + rimSharp * 1.05) * pulseBoost;
		#endif
		paint += totalEmissiveRadiance * (1.0 + 0.22 * uAvatarPulse);
	#endif

	${AMBIENT_AND_SOFT_CLIP_GLSL}
	gl_FragColor = vec4(paint, diffuseColor.a);
`;
