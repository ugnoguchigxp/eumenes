import type { WebGLProgramParametersWithUniforms } from "three";

export const PBR_BLOCK =
	/#include <lights_physical_fragment>[\s\S]*?#include <tonemapping_fragment>/;

export const SHARED_LIGHTING_GLSL = /* glsl */ `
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
	vec3 halfVec = normalize(keyDir + viewDir);
	float ndh = max(dot(normal, halfVec), 0.0);
	#if NUM_HEMI_LIGHTS > 0
		vec3 ambientTint = getHemisphereLightIrradiance(hemisphereLights[0], normal);
	#else
		vec3 ambientTint = vec3(1.0);
	#endif
`;

export const AMBIENT_AND_SOFT_CLIP_GLSL = /* glsl */ `
	#ifdef AVATAR_PART_EYE
		float tintWeight = 0.05;
	#else
		float tintWeight = mix(0.30, 0.10, clamp(lightAmount, 0.0, 1.0));
	#endif
	paint *= mix(vec3(1.0), ambientTint, tintWeight);
	float peak = max3(paint);
	if (peak > 0.82) {
		float over = peak - 0.82;
		paint *= (0.82 + (over * 0.18) / (over + 0.18)) / peak;
	}
`;

export type AvatarShaderMoodUniforms = {
	uAvatarPulse: { value: number };
	uAvatarWarmth: { value: number };
};

/** Injects undeformed bind-space position in millimetres (`vBindPos`) before skinning. */
export function injectBindPosition(
	shader: WebGLProgramParametersWithUniforms,
	fragmentHeader = "varying vec3 vBindPos;\n",
): void {
	shader.vertexShader =
		"varying vec3 vBindPos;\n" +
		shader.vertexShader.replace(
			"#include <begin_vertex>",
			`#include <begin_vertex>
			vBindPos = position * 1000.0;`,
		);
	shader.fragmentShader = fragmentHeader + shader.fragmentShader;
}

/** Injects bind-space nose projection depth for the maid face material. */
export function injectMaidNose(
	shader: WebGLProgramParametersWithUniforms,
): void {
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

/** Prevent the lower eyelid from self-shadowing the cheek as the head turns. */
export function injectMaidCheekBias(
	shader: WebGLProgramParametersWithUniforms,
) {
	shader.vertexShader = shader.vertexShader.replace(
		"#include <shadowmap_vertex>",
		`#include <shadowmap_vertex>
		#if defined(USE_SHADOWMAP) && defined(SHADOWMAP_TYPE_VSM) && NUM_DIR_LIGHT_SHADOWS > 0
			// Bind-space metres. Follow the inner corners on both sides without
			// moving the mesh or changing the shadow cast by the fringe.
			vec3 cheek = vec3(abs(position.x), position.yz) - vec3(0.0205, 1.404, 0.082);
			float bias = 0.00063 * (1.0 - smoothstep(0.008, 0.016, length(cheek)));
			#ifdef USE_REVERSED_DEPTH_BUFFER
				vDirectionalShadowCoord[0].z += bias;
			#else
				vDirectionalShadowCoord[0].z -= bias;
			#endif
		#endif`,
	);
}

/** Binds shadow mask and mood uniforms into the physical fragment shader. */
export function injectShadowAndMood(
	shader: WebGLProgramParametersWithUniforms,
	moodUniforms: AvatarShaderMoodUniforms,
): string {
	Object.assign(shader.uniforms, moodUniforms);
	return shader.fragmentShader.replace(
		"#include <shadowmap_pars_fragment>",
		`#include <shadowmap_pars_fragment>
#include <shadowmask_pars_fragment>
uniform float uAvatarPulse;
uniform float uAvatarWarmth;`,
	);
}

/** Replaces Three.js physical lighting + tone mapping with a custom stylized pass. */
export function replacePbrFragment(
	fragmentShader: string,
	body: string,
): string {
	return PBR_BLOCK.test(fragmentShader)
		? fragmentShader.replace(PBR_BLOCK, body)
		: fragmentShader.replace("#include <tonemapping_fragment>", body);
}
