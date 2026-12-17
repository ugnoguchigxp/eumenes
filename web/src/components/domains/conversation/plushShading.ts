// Sample in millimetres on the undeformed mesh. Some parts (including the
// face and bow) have no UVs. The nap must follow the pose across UV seams.
export const plushSurface = /* glsl */ `
varying vec3 vFabric;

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

export const plushBody = /* glsl */ `
	float wrap = smoothstep(-0.28, 1.0, key);
	float rim = (1.0 - facing) * (1.0 - facing);

	// Fade individual fibres before they become smaller than a pixel.
	float footprint = max(length(dFdx(vFabric)), length(dFdy(vFabric)));
	float detail = 1.0 - smoothstep(0.42, 1.15, footprint);
	float nap = 1.0 - smoothstep(1.0, 2.7, footprint);
	vec3 p = vFabric;
	float tuft = plushNoise(p * 0.36);
	p.x += 0.31 * p.y + 1.45 * tuft;
	#ifdef ANIME_HAIR
		p.y *= 0.55;
	#endif
	float brush = plushNoise(p * vec3(1.07, 0.47, 0.96)) * nap;
	float fibres = plushNoise(p * vec3(2.08, 0.72, 1.87)) * detail;
	float pile = 0.10 * tuft + 0.34 * brush + 0.77 * fibres;
	vec3 paint;

	#ifdef ANIME_EYE
		paint = base * 1.08 + totalEmissiveRadiance;
		#if defined(PLUSH_IRIS) && defined(USE_MAP)
			// Satin stitches follow the radial pattern of the iris. The star
			// highlights are separate meshes and stay crisp.
			vec2 iris = vMapUv - 0.5;
			float thread = cos(atan(iris.y, iris.x + 0.00001) * 48.0);
			float visible = smoothstep(0.09, 0.30, length(iris)) * detail;
			paint *= 1.0 + visible * (0.30 * thread + 0.40 * fibres);
		#endif
	#elif defined(ANIME_SKIN) || defined(ANIME_MAID_SKIN) || defined(ANIME_SKIN_ACCENT)
		// Short peach velour, with gentle contact shadows under the fringe.
		paint = base * vec3(1.03, 1.00, 0.97) + vec3(0.012, 0.008, 0.006);
		#ifdef ANIME_MAID_SKIN
			paint = mix(paint, vec3(1.0, 0.85, 0.72), 0.30 * smoothstep(0.65, 0.96, base.r));
		#endif
		paint *= mix(vec3(0.52, 0.37, 0.32), vec3(1.0), 0.42 * wrap + 0.58 * shadow);
		paint += rim * vec3(0.09, 0.06, 0.05);
		#ifdef ANIME_MAID_SKIN
			float noseShade = vNose * (1.0 - 0.82 * smoothstep(0.38, 0.92, key));
			paint *= mix(vec3(1.0), vec3(0.75, 0.58, 0.54), noseShade);
		#endif
		paint *= 1.0 + 0.54 * pile;
	#else
		// Brushed fabric picks up a broad highlight along grazing angles.
		float pale = smoothstep(0.35, 0.95, max3(base));
		vec3 light = mix(vec3(0.30, 0.22, 0.21), vec3(1.02, 0.94, 0.90), wrap);
		light *= mix(vec3(0.37, 0.29, 0.30), vec3(1.0), shadow);
		paint = pow(base, vec3(1.13)) * light + totalEmissiveRadiance;
		vec3 sheen = sqrt(base) * 0.54 + vec3(0.03, 0.04, 0.09);
		paint += sheen * (0.02 + rim * 1.05) * (0.32 + 0.68 * shadow);
		paint *= 1.0 + pile * mix(1.0, 0.54, pale);
	#endif
`;
