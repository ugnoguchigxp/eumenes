import {
	Mesh,
	MeshStandardMaterial,
	type Material,
	type Object3D,
} from "three";

// Retain the GLB's texture, vertex colours, alpha and animated normals. Work
// in linear colour before Three's output conversion, without the studio AgX
// curve or the broad highlights from its area lights.
const anime: Material["onBeforeCompile"] = (shader) => {
	// Only the maid's nose projects past z=0.101 m on the skin material.
	// Use bind-space depth so the soft shadow follows the animated face.
	if (shader.defines?.ANIME_MAID_SKIN) {
		const nose = "varying float vNose;\n";
		shader.vertexShader =
			nose +
			shader.vertexShader.replace(
				"#include <begin_vertex>",
				`#include <begin_vertex>
			vNose = smoothstep(0.101, 0.107, position.z);`,
			);
		shader.fragmentShader = nose + shader.fragmentShader;
	}
	shader.fragmentShader = shader.fragmentShader
		.replace(
			"#include <shadowmap_pars_fragment>",
			`#include <shadowmap_pars_fragment>
#include <shadowmask_pars_fragment>`,
		)
		.replace(
			"#include <tonemapping_fragment>",
			`
	vec3 base = diffuseColor.rgb;
	float key = dot(normal, directionalLights[0].direction);
	float shadow = getShadowMask();
	float facing = abs(normal.z);
	// Keep the inner line narrow on skin so it follows the jaw without
	// cutting into the cheeks. Hair and fabric can take a stronger stroke.
	float slope = fwidth(facing);
	#if defined(ANIME_SKIN) || defined(ANIME_MAID_SKIN)
		float edge = 0.12 + min(1.6 * slope, 0.11);
	#else
		float edge = 0.14 + min(1.8 * slope, 0.19);
	#endif
	float line = 1.0 - smoothstep(edge - 0.06, edge + 0.12, facing);
	vec3 ambientTint = getHemisphereLightIrradiance(hemisphereLights[0], normal);
	#if defined(ANIME_SKIN) || defined(ANIME_MAID_SKIN)
		// Soft blush and drawn features come from the mesh. Keep the bridge
		// of the nose out of the shadow band and warm the shade under the hair.
		float light = smoothstep(-0.13, 0.06, key) * smoothstep(0.23, 0.55, shadow);
		vec3 paint = base * 1.12 + vec3(0.04, 0.04, 0.05);
		paint = mix(paint, vec3(1.0, 0.88, 0.82), 0.5 * smoothstep(0.60, 0.96, base.r));
		paint *= mix(vec3(0.86, 0.58, 0.59), vec3(1.0), light);
		line *= 1.0 - smoothstep(0.24, 0.65, slope);
		#ifdef ANIME_MAID_SKIN
			float noseShade = vNose * (1.0 - smoothstep(0.38, 0.85, key));
			paint *= mix(vec3(1.0), vec3(0.85, 0.72, 0.70), noseShade);
		#endif
	#elif defined(ANIME_EYE)
		vec3 paint = base * 1.32 + totalEmissiveRadiance;
		line = 0.0;
	#else
		float light = smoothstep(0.39, 0.46, key) * smoothstep(0.4, 0.6, shadow);
		vec3 paint = base * mix(1.48, 1.0, smoothstep(0.25, 0.95, max3(base)));
		paint *= mix(vec3(0.48, 0.50, 0.68), vec3(1.0), light);
		paint += totalEmissiveRadiance;
	#endif
	paint *= mix(vec3(1.0), ambientTint, 0.20);
	gl_FragColor.rgb = mix(paint, paint * 0.027 + vec3(0.019, 0.008, 0.020), line);
`,
		);
};

// Material names belong to the two bundled exports, just as in bake-avatar.py.
// Defines give each variant a separate Three program cache key.
function animePart(name: string) {
	if (name === "skin") return "ANIME_MAID_SKIN";
	if (/^(skin|肌|Midnight  \|  continuous complexion)/.test(name))
		return "ANIME_SKIN";
	if (/^(deep_Iris|snow_Sclera|Eyes  \|)/.test(name)) return "ANIME_EYE";
}

export function createAvatarShading(model: Object3D) {
	const standard = new Map<MeshStandardMaterial, Material["onBeforeCompile"]>();
	model.traverse((mesh) => {
		if (!(mesh instanceof Mesh)) return;
		for (const material of [mesh.material].flat())
			if (material instanceof MeshStandardMaterial)
				standard.set(material, material.onBeforeCompile);
	});
	let enabled = false;
	return (useAnime: boolean) => {
		if (enabled === useAnime) return;
		enabled = useAnime;
		for (const [material, original] of standard) {
			const part = animePart(material.name);
			if (part) {
				if (enabled) material.defines = { ...material.defines, [part]: 1 };
				else if (material.defines) delete material.defines[part];
			}
			material.onBeforeCompile = enabled ? anime : original;
			material.needsUpdate = true;
		}
	};
}
