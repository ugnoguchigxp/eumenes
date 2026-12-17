import {
	Mesh,
	MeshStandardMaterial,
	type Material,
	type Object3D,
} from "three";
import type { AvatarView } from "../../../domains/avatar";
import { plushBody, plushSurface } from "./plushShading";

const PBR_BLOCK =
	/#include <lights_physical_fragment>[\s\S]*?#include <tonemapping_fragment>/;

const lighting = /* glsl */ `
	#ifdef OPAQUE
		diffuseColor.a = 1.0;
	#endif
	vec3 base = diffuseColor.rgb;
	vec3 viewDir = isOrthographic ? vec3(0.0, 0.0, 1.0) : normalize(vViewPosition);
	#if NUM_DIR_LIGHTS > 0
		vec3 keyDir = directionalLights[0].direction;
	#else
		vec3 keyDir = normalize(vec3(-1.35, 1.85, 3.6));
	#endif
	float key = dot(normal, keyDir);
	float shadow = getShadowMask();
	float facing = abs(dot(normal, viewDir));
	#if NUM_HEMI_LIGHTS > 0
		vec3 ambientTint = getHemisphereLightIrradiance(hemisphereLights[0], normal);
	#else
		vec3 ambientTint = vec3(1.0);
	#endif
`;

const animeBody = /* glsl */ `
	// Follow the silhouette with an inner ink line. Limit widening on fine strands.
	float slope = fwidth(facing);
	float edge = 0.19 + min(1.8 * slope, 0.15);
	#if defined(ANIME_SKIN) || defined(ANIME_MAID_SKIN)
		// More detailed faces have steep normals around the nostrils and lips.
		edge = min(edge, 0.24);
	#elif defined(ANIME_HAIR)
		edge = min(edge, 0.26);
	#endif
	float line = 1.0 - smoothstep(edge - 0.05, edge + 0.10, facing);
	vec3 halfVec = normalize(keyDir + viewDir);
	float ndh = max(dot(normal, halfVec), 0.0);
	#if defined(ANIME_SKIN) || defined(ANIME_MAID_SKIN)
		// Soft blush and drawn features come from the mesh. Keep the bridge
		// of the nose out of the shadow band and warm the shade under the hair.
		float light = smoothstep(-0.13, 0.06, key) * smoothstep(0.23, 0.55, shadow);
		vec3 paint = base * 1.04 + vec3(0.025, 0.025, 0.032);
		paint = mix(paint, vec3(0.98, 0.86, 0.80), 0.38 * smoothstep(0.60, 0.96, base.r));
		paint *= mix(vec3(0.86, 0.58, 0.59), vec3(1.0), light);
		line *= 1.0 - smoothstep(0.22, 0.55, slope);
		#ifdef ANIME_MAID_SKIN
			float noseShade = vNose * (1.0 - smoothstep(0.38, 0.85, key));
			paint *= mix(vec3(1.0), vec3(0.85, 0.72, 0.70), noseShade);
		#endif
	#elif defined(ANIME_SKIN_ACCENT)
		float light = smoothstep(-0.13, 0.06, key) * smoothstep(0.23, 0.55, shadow);
		vec3 paint = base * 1.04 * mix(vec3(0.86, 0.58, 0.59), vec3(1.0), light) + totalEmissiveRadiance;
		line = 0.0;
	#elif defined(ANIME_EYE)
		vec3 paint = base * 1.12 + totalEmissiveRadiance;
		line = 0.0;
	#elif defined(ANIME_HAIR)
		float light = smoothstep(0.35, 0.44, key) * smoothstep(0.4, 0.6, shadow);
		vec3 paint = base * mix(1.42, 1.0, smoothstep(0.25, 0.95, max3(base)));
		paint *= mix(vec3(0.50, 0.48, 0.64), vec3(1.0), light);
		vec3 hairHalf = normalize(keyDir + viewDir + vec3(0.0, 0.85, 0.0));
		float hairSpec = smoothstep(0.90, 0.95, max(dot(normal, hairHalf), 0.0)) * light;
		paint += (base * 0.45 + vec3(0.16, 0.14, 0.13)) * hairSpec * 0.65;
		paint += totalEmissiveRadiance;
		line *= 1.0 - smoothstep(0.28, 0.65, slope);
	#else
		float light = smoothstep(0.39, 0.46, key) * smoothstep(0.4, 0.6, shadow);
		vec3 paint = base * mix(1.48, 1.0, smoothstep(0.25, 0.95, max3(base)));
		paint *= mix(vec3(0.48, 0.50, 0.68), vec3(1.0), light);
		float gloss = smoothstep(0.50, 0.24, roughnessFactor);
		float metal = smoothstep(0.15, 0.55, metalnessFactor);
		float specHard = smoothstep(0.962, 0.990, ndh) * light;
		float specBroad = smoothstep(0.84, 0.93, ndh) * light * metal;
		vec3 specColor = mix(vec3(0.95, 0.96, 1.0), base * 1.25 + vec3(0.10, 0.08, 0.04), metal);
		paint += specColor * (specHard * (0.38 * gloss + 0.24 * metal) + specBroad * 0.12);
		paint += totalEmissiveRadiance;
		#ifdef ANIME_DETAIL
			line *= 0.25 * (1.0 - smoothstep(0.18, 0.45, slope));
		#else
			line *= 1.0 - 0.65 * smoothstep(0.32, 0.72, slope);
		#endif
	#endif
`;

const output = /* glsl */ `
	paint *= mix(vec3(1.0), ambientTint, 0.20);
	float peak = max3(paint);
	if (peak > 0.82) {
		float over = peak - 0.82;
		paint *= (0.82 + (over * 0.18) / (over + 0.18)) / peak;
	}
	#ifndef AVATAR_PLUSH
		paint = mix(paint, paint * 0.027 + vec3(0.019, 0.008, 0.020), line);
	#endif
	gl_FragColor = vec4(paint, diffuseColor.a);
`;

// Retain the GLB's texture, vertex colours, alpha and animated normals. Work
// in linear colour before Three's output conversion, without the studio AgX
// curve or the broad highlights from its area lights.
const stylize: Material["onBeforeCompile"] = (shader) => {
	const plush = shader.defines?.AVATAR_PLUSH;
	if (plush) {
		shader.vertexShader =
			"varying vec3 vFabric;\n" +
			shader.vertexShader.replace(
				"#include <begin_vertex>",
				`#include <begin_vertex>
			vFabric = position * 1000.0;`,
			);
		shader.fragmentShader = plushSurface + shader.fragmentShader;
	}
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
	const withShadowMask = shader.fragmentShader.replace(
		"#include <shadowmap_pars_fragment>",
		`#include <shadowmap_pars_fragment>
#include <shadowmask_pars_fragment>`,
	);
	const body = lighting + (plush ? plushBody : animeBody) + output;
	shader.fragmentShader = PBR_BLOCK.test(withShadowMask)
		? withShadowMask.replace(PBR_BLOCK, body)
		: withShadowMask.replace("#include <tonemapping_fragment>", body);
};

// Material names belong to the two bundled exports, just as in bake-avatar.py.
// Defines give each variant a separate Three program cache key.
export function animePart(name: string) {
	if (name === "skin") return "ANIME_MAID_SKIN";
	if (
		/^(skin|肌|Midnight  \|  continuous complexion|Auricle  \|  soft cartilage)/.test(
			name,
		)
	)
		return "ANIME_SKIN";
	if (/^(rimskin|Dew • soft rose|Rosé • Smile|nail$)/.test(name))
		return "ANIME_SKIN_ACCENT";
	if (
		/^(deep_Iris|snow_Sclera|Eyes  \||snow$|ice$|Enamel  \|  internal arch)/.test(
			name,
		)
	)
		return "ANIME_EYE";
	if (
		/^(hair|tea|brown|Brushed hair|Groom|Underlayer  \|  espresso)|(_Lustre| • strand)$/.test(
			name,
		)
	)
		return "ANIME_HAIR";
	if (
		/^(Seam • |seam$|Pressed seam|ink$|lace$)| • (rolled edge|woven edge|welt)$/.test(
			name,
		)
	)
		return "ANIME_DETAIL";
}

export function createAvatarShading(model: Object3D) {
	const standard = new Map<
		MeshStandardMaterial,
		Pick<Material, "defines" | "onBeforeCompile">
	>();
	model.traverse((mesh) => {
		if (!(mesh instanceof Mesh)) return;
		for (const material of [mesh.material].flat())
			if (material instanceof MeshStandardMaterial)
				standard.set(material, {
					defines: material.defines,
					onBeforeCompile: material.onBeforeCompile,
				});
	});
	let current: AvatarView["shading"] = "standard";
	return (shading: AvatarView["shading"] = "standard") => {
		if (current === shading) return;
		current = shading;
		for (const [material, original] of standard) {
			if (shading === "standard") {
				material.defines = original.defines;
				material.onBeforeCompile = original.onBeforeCompile;
			} else {
				const part = animePart(material.name);
				const defines = { ...original.defines };
				if (part) defines[part] = 1;
				if (shading === "plush") {
					defines.AVATAR_PLUSH = 1;
					if (material.name === "deep_Iris") defines.PLUSH_IRIS = 1;
				}
				material.defines = defines;
				material.onBeforeCompile = stylize;
			}
			material.needsUpdate = true;
		}
	};
}
