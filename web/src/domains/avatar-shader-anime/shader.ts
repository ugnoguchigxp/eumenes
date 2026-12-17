import {
	AMBIENT_AND_SOFT_CLIP_GLSL,
	SHARED_LIGHTING_GLSL,
} from "../avatar-shader-core";

export const animeBody = /* glsl */ `
	// Follow the silhouette with an inner ink line. Limit widening on fine strands.
	float slope = fwidth(facing);
	float edge = 0.19 + min(1.8 * slope, 0.15);
	#if defined(AVATAR_PART_SKIN) || defined(AVATAR_PART_MAID_SKIN)
		// More detailed faces have steep normals around the nostrils and lips.
		edge = min(edge, 0.24);
	#elif defined(AVATAR_PART_HAIR)
		edge = min(edge, 0.26);
	#endif
	float line = 1.0 - smoothstep(edge - 0.05, edge + 0.10, facing);
	float lightAmount = 1.0;
	float animeRim = (1.0 - smoothstep(0.22, 0.36, facing))
		* (0.35 + 0.65 * smoothstep(-0.15, 0.55, key))
		* smoothstep(-0.40, 0.60, normal.y);
	vec3 animeRimColor = mix(vec3(0.88, 0.93, 1.0), ambientTint, 0.38) * (1.0 + 0.26 * uAvatarPulse);
	#if defined(AVATAR_PART_SKIN) || defined(AVATAR_PART_MAID_SKIN)
		// Soft blush and drawn features come from the mesh. Keep the bridge
		// of the nose out of the shadow band and warm the shade under the hair.
		float light = smoothstep(-0.13, 0.06, key) * smoothstep(0.23, 0.55, shadow);
		lightAmount = light;
		vec3 paint = base * 1.04 + vec3(0.025, 0.025, 0.032);
		paint = mix(paint, vec3(0.98, 0.86, 0.80), 0.38 * smoothstep(0.60, 0.96, base.r));
		paint *= mix(vec3(0.86, 0.58, 0.59), vec3(1.0), light);
		float sssBand = smoothstep(-0.22, -0.04, key)
			* (1.0 - smoothstep(-0.04, 0.16, key))
			* smoothstep(0.25, 0.55, shadow);
		paint += vec3(0.055, 0.014, 0.008) * sssBand;
		paint += animeRimColor * animeRim * 0.10;
		paint *= mix(vec3(1.0), vec3(1.04, 0.985, 0.965), uAvatarWarmth);
		line *= 1.0 - smoothstep(0.22, 0.55, slope);
		#ifdef AVATAR_PART_MAID_SKIN
			float noseShade = vNose * (1.0 - smoothstep(0.38, 0.85, key));
			paint *= mix(vec3(1.0), vec3(0.85, 0.72, 0.70), noseShade);
		#endif
	#elif defined(AVATAR_PART_SKIN_ACCENT)
		float light = smoothstep(-0.13, 0.06, key) * smoothstep(0.23, 0.55, shadow);
		lightAmount = light;
		vec3 paint = base * 1.04 * mix(vec3(0.86, 0.58, 0.59), vec3(1.0), light) + totalEmissiveRadiance;
		line = 0.0;
	#elif defined(AVATAR_PART_EYE)
		vec3 paint = base * 1.12 + totalEmissiveRadiance;
		vec3 eyeHalf = normalize(normalize(vec3(-0.32, 0.50, 0.80)) + viewDir);
		float eyeCatch = smoothstep(0.985, 0.995, max(dot(normal, eyeHalf), 0.0));
		paint += vec3(0.26, 0.28, 0.32) * eyeCatch;
		line = 0.0;
		lightAmount = 1.0;
	#elif defined(AVATAR_PART_HAIR)
		float light = smoothstep(0.35, 0.44, key) * smoothstep(0.4, 0.6, shadow);
		lightAmount = light;
		vec3 paint = base * mix(1.42, 1.0, smoothstep(0.25, 0.95, max3(base)));
		paint *= mix(vec3(0.50, 0.48, 0.64), vec3(1.0), light);
		vec3 hairHalf = normalize(keyDir + viewDir + vec3(0.0, 0.45, 0.0));
		float bandPos = dot(normal, hairHalf);
		float strandGrain = sin(vBindPos.x * 0.36 + vBindPos.z * 0.18) * 0.018;
		float band = smoothstep(0.84, 0.90, bandPos + strandGrain)
			* (1.0 - smoothstep(0.955, 0.985, bandPos - strandGrain * 0.5))
			* light;
		float core = smoothstep(0.91, 0.94, bandPos + strandGrain * 0.6)
			* (1.0 - smoothstep(0.95, 0.975, bandPos))
			* light;
		paint += (base * 0.42 + vec3(0.18, 0.16, 0.15)) * (band * 0.48 + core * 0.35);
		paint += animeRimColor * animeRim * 0.22;
		paint += totalEmissiveRadiance;
		line *= 1.0 - smoothstep(0.28, 0.65, slope);
	#else
		float light = smoothstep(0.39, 0.46, key) * smoothstep(0.4, 0.6, shadow);
		lightAmount = light;
		vec3 paint = base * mix(1.48, 1.0, smoothstep(0.25, 0.95, max3(base)));
		paint *= mix(vec3(0.48, 0.50, 0.68), vec3(1.0), light);
		float gloss = smoothstep(0.50, 0.24, roughnessFactor);
		float metal = smoothstep(0.15, 0.55, metalnessFactor);
		float specHard = smoothstep(0.962, 0.990, ndh) * light;
		float specBroad = smoothstep(0.84, 0.93, ndh) * light * metal;
		vec3 specColor = mix(vec3(0.95, 0.96, 1.0), base * 1.25 + vec3(0.10, 0.08, 0.04), metal);
		paint += specColor * (specHard * (0.38 * gloss + 0.24 * metal) + specBroad * 0.12);
		paint += totalEmissiveRadiance * (1.0 + 0.25 * uAvatarPulse);
		#ifdef AVATAR_PART_DETAIL
			paint += animeRimColor * animeRim * 0.12;
			line *= 0.25 * (1.0 - smoothstep(0.18, 0.45, slope));
		#else
			paint += animeRimColor * animeRim * 0.26;
			line *= 1.0 - 0.65 * smoothstep(0.32, 0.72, slope);
		#endif
	#endif
`;

const animeOutput = /* glsl */ `
	line *= mix(1.0, 0.72, smoothstep(0.35, 0.85, key));
	#if defined(AVATAR_PART_SKIN) || defined(AVATAR_PART_MAID_SKIN)
		vec3 ink = paint * vec3(0.32, 0.16, 0.14) + vec3(0.035, 0.014, 0.014);
	#elif defined(AVATAR_PART_HAIR)
		vec3 ink = paint * 0.14 + vec3(0.020, 0.012, 0.022);
	#else
		vec3 ink = paint * 0.10 + vec3(0.018, 0.010, 0.022);
	#endif
	paint = mix(paint, ink, line);
	gl_FragColor = vec4(paint, diffuseColor.a);
`;

export const animeFragmentBody =
	SHARED_LIGHTING_GLSL + animeBody + AMBIENT_AND_SOFT_CLIP_GLSL + animeOutput;
