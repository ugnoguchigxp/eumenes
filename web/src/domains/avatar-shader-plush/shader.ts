import {
	AMBIENT_AND_SOFT_CLIP_GLSL,
	FACE_BLUSH_GLSL,
	SHARED_LIGHTING_GLSL,
} from "../avatar-shader-core";

export const plushHard =
	/^(Gold • |Pin • |Buttons • |Shoes • |gold|champ|Buckle • brass|gem|glow_Ruby|milk$|horn$|edge$|patent$|calf$|sole$|welted$|toe$)/;

// Sample in millimetres on the undeformed mesh. Some parts (including the
// face and bow) have no UVs. The nap must follow the pose across UV seams.
export const plushSurface = /* glsl */ `
varying vec3 vBindPos;

// Four corners of a lattice slice, hashed together.
vec4 plushHash(vec3 cell) {
	vec4 h = vec4(cell.x, cell.x + 1.0, cell.x, cell.x + 1.0);
	h = fract(h * 0.1031 + cell.z * 0.11369);
	vec4 y = fract((cell.y + vec4(0.0, 0.0, 1.0, 1.0)) * 0.13787);
	return fract((h * 31.7 + y * 17.1) * (h + y + 7.3));
}

float plushNoise(vec3 p) {
	vec3 cell = floor(p);
	vec3 t = fract(p);
	t = t * t * (3.0 - 2.0 * t);
	vec4 v = mix(plushHash(cell), plushHash(cell + vec3(0.0, 0.0, 1.0)), t.z);
	vec2 row = mix(v.xz, v.yw, t.x);
	return mix(row.x, row.y, t.y) - 0.5;
}
`;

const plushBody = /* glsl */ `
	// Fade individual fibres before they become smaller than a pixel.
	float footprint = max(length(dFdx(vBindPos)), length(dFdy(vBindPos)));
	float detail = 1.0 - smoothstep(0.42, 1.15, footprint);
	float nap = 1.0 - smoothstep(1.0, 2.7, footprint);
	#ifdef PLUSH_PILE_SHELL
		// One shell of the pile. Strands are columns of noise rooted on the undeformed surface,
		// so every shell above a root agrees on where its strand stands. Clumps lean together
		// and comb slightly downward; more of each clump drops out toward the tips.
		float clump = plushNoise(vBindPos * 0.11 + 4.7);
		vec3 lean = vec3(plushNoise(vBindPos * 0.13 + 9.1), -0.30, plushNoise(vBindPos * 0.13 + 2.3));
		vec3 strandPos = vBindPos + vPileShell * lean * 2.2;
		float strands = 0.5 + 0.85 * plushNoise(strandPos * 0.78) + 0.40 * plushNoise(strandPos * 1.7 + 13.0);
		float pileLevel = vPileShell / (0.80 + 0.40 * (clump + 0.5));
		float threshold = mix(0.22, 0.98, pileLevel);
		float strandEdge = max(fwidth(strands), 0.05);
		float pileCover = smoothstep(threshold - strandEdge, threshold + strandEdge, strands);
		// Strands thinner than a pixel merge into a soft haze instead of flickering.
		float haze = clamp(1.0 - pileLevel, 0.0, 1.0);
		pileCover = mix(0.85 * haze * haze, pileCover, 1.0 - smoothstep(0.45, 1.1, footprint));
		// Every shell is opaque where it is drawn, so the canvas stays solid behind the pile.
		// An unstructured per-pixel dither, different on every shell, turns partial cover into
		// soft strand edges without drawing a pattern of its own.
		vec3 ditherAt = fract(vec3(gl_FragCoord.xy, vPileShell * 9.0) * vec3(0.1031, 0.1030, 0.0973));
		ditherAt += dot(ditherAt, ditherAt.yzx + 33.33);
		float dither = fract((ditherAt.x + ditherAt.y) * ditherAt.z);
		if (pileCover <= dither) discard;
	#endif
	vec3 p = vBindPos;
	float tuft = plushNoise(p * 0.36);
	p.x += 0.31 * p.y + 1.45 * tuft;
	#ifdef AVATAR_PART_HAIR
		p.y *= 0.55;
	#endif
	float brush = plushNoise(p * vec3(1.07, 0.47, 0.96)) * nap;
	float fibres = plushNoise(p * vec3(2.08, 0.72, 1.87)) * detail;
	float pile = 0.10 * tuft + 0.34 * brush + 0.77 * fibres;

	float microBump = clamp((dFdx(pile) * keyDir.x + dFdy(pile) * keyDir.y) * 1.4, -0.35, 0.35);
	float keyBumped = key + microBump * (0.45 + 0.55 * detail);
	float wrap = smoothstep(-0.28, 1.0, keyBumped);
	float backGlow = 0.45 + 0.55 * smoothstep(-0.35, 0.85, keyBumped);
	float rim = (1.0 - facing) * (1.0 - facing);
	float lightAmount = wrap * shadow;
	vec3 paint;

	#ifdef AVATAR_PART_EYE
		paint = base * 1.08 + totalEmissiveRadiance;
		#if defined(PLUSH_IRIS) && defined(USE_MAP)
			// Satin stitches follow the radial pattern of the iris. The star
			// highlights are separate meshes and stay crisp.
			vec2 iris = vMapUv - 0.5;
			float thread = cos(atan(iris.y, iris.x + 0.00001) * 48.0);
			float visible = smoothstep(0.09, 0.30, length(iris)) * detail;
			paint *= 1.0 + visible * (0.30 * thread + 0.40 * fibres);
		#endif
		vec3 eyeHalf = normalize(normalize(vec3(-0.32, 0.50, 0.80)) + viewDir);
		float eyeCatch = smoothstep(0.984, 0.995, max(dot(normal, eyeHalf), 0.0));
		paint += vec3(0.24, 0.26, 0.30) * eyeCatch;
		lightAmount = 1.0;
	#elif defined(AVATAR_PART_SKIN) || defined(AVATAR_PART_MAID_SKIN) || defined(AVATAR_PART_SKIN_ACCENT)
		// Short peach velour, with gentle contact shadows under the fringe.
		paint = base * vec3(1.03, 1.00, 0.97) + vec3(0.012, 0.008, 0.006);
		#ifdef AVATAR_PART_MAID_SKIN
			paint = mix(paint, vec3(1.0, 0.85, 0.72), 0.30 * smoothstep(0.65, 0.96, base.r));
		#endif
		paint *= mix(vec3(0.52, 0.37, 0.32), vec3(1.0), 0.42 * wrap + 0.58 * shadow);
		paint += rim * backGlow * mix(vec3(0.09, 0.06, 0.05), ambientTint * 0.09, 0.35);
		paint *= mix(vec3(1.0), vec3(1.04, 0.985, 0.965), uAvatarWarmth);
		#ifdef AVATAR_PART_MAID_SKIN
			float noseShade = vNose * (1.0 - 0.82 * smoothstep(0.38, 0.92, key));
			paint *= mix(vec3(1.0), vec3(0.75, 0.58, 0.54), noseShade);
		#endif
		paint *= 1.0 + 0.42 * pile;
	#elif defined(PLUSH_HARD)
		float gloss = smoothstep(0.65, 0.20, roughnessFactor);
		float metal = smoothstep(0.15, 0.55, metalnessFactor);
		vec3 light = mix(vec3(0.32, 0.24, 0.24), vec3(1.02, 0.96, 0.92), wrap);
		light *= mix(vec3(0.40, 0.33, 0.35), vec3(1.0), shadow);
		paint = pow(base, vec3(1.08)) * light + totalEmissiveRadiance * (1.0 + 0.25 * uAvatarPulse);
		float softSpec = smoothstep(0.78, 0.95, ndh) * wrap * shadow;
		vec3 specColor = mix(vec3(0.95, 0.95, 1.0), base * 1.2 + vec3(0.08, 0.06, 0.04), metal);
		paint += specColor * softSpec * (0.28 * gloss + 0.26 * metal + 0.08);
		paint += rim * backGlow * mix(vec3(0.05, 0.05, 0.07), ambientTint * 0.08, 0.4) * (0.35 + 0.65 * shadow);
		paint *= 1.0 + 0.08 * pile;
	#else
		// Brushed fabric picks up a broad highlight along grazing angles.
		float pale = smoothstep(0.35, 0.95, max3(base));
		vec3 light = mix(vec3(0.30, 0.22, 0.21), vec3(1.02, 0.94, 0.90), wrap);
		light *= mix(vec3(0.37, 0.29, 0.30), vec3(1.0), shadow);
		paint = pow(base, vec3(1.13)) * light + totalEmissiveRadiance;
		vec3 sheenTint = mix(vec3(0.05, 0.045, 0.05), ambientTint * 0.08, 0.45);
		vec3 sheen = sqrt(base) * 0.52 + sheenTint;
		paint += sheen * (0.02 + rim * 1.05 * backGlow) * (0.32 + 0.68 * shadow) * (1.0 + 0.22 * uAvatarPulse);
		paint *= 1.0 + pile * mix(0.78, 0.44, pale);
		#ifdef PLUSH_FABRIC
			paint += sheen * smoothstep(0.05, 0.43, pile) * (0.15 + 0.32 * rim) * backGlow;
		#endif
		#ifdef PLUSH_PILE_SHELL
			// Roots sit in each other's shade; tips catch the light and the soft sheen.
			paint *= mix(0.70, 1.14, vPileShell);
			paint += sheen * vPileShell * vPileShell * (0.10 + 0.30 * rim) * backGlow * (0.4 + 0.6 * shadow);
		#elif defined(PLUSH_FABRIC)
			// The backing cloth seen between the strands.
			paint *= 0.84;
		#endif
	#endif
`;

const plushOutput = /* glsl */ `
	gl_FragColor = vec4(paint, diffuseColor.a);
`;

export const plushFragmentBody =
	SHARED_LIGHTING_GLSL +
	FACE_BLUSH_GLSL +
	plushBody +
	AMBIENT_AND_SOFT_CLIP_GLSL +
	plushOutput;
