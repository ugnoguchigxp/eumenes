import * as T from "three";

const avatarEyeMaterial = /^(deep_Iris|Eyes  \||36  \|  Slate iris)/;

type Grade = { darkContrast: number; shadowLift: number; avatarRim: number };

/** How the studio's materials take its light: the shadows, the rim and the final contrast, in their shader. */
export function createStudioGrade(
	renderer: T.WebGLRenderer,
	settings: Grade,
	avatar: boolean,
) {
	const baseShadowTint = new T.Color(0.4, 0.33, 0.325);
	const uniforms = {
		uAvatarTint: { value: new T.Color(0x9ab8e8) },
		uShadowTint: { value: baseShadowTint.clone() },
		uBackdropDarkness: { value: 0 },
		uAvatarPulse: { value: 0 },
		uAvatarWarmth: { value: 0 },
	};
	// Area lights don't cast shadows in WebGL. Attenuate their fill with the
	// directional light's filtered visibility, then grade the AgX result.
	const grade: T.Material["onBeforeCompile"] = (shader) => {
		Object.assign(shader.uniforms, uniforms);
		shader.fragmentShader = shader.fragmentShader
			.replace(
				"#include <shadowmap_pars_fragment>",
				`#include <shadowmap_pars_fragment>
#include <shadowmask_pars_fragment>
uniform vec3 uAvatarTint;
uniform vec3 uShadowTint;
uniform float uBackdropDarkness;
uniform float uAvatarPulse;
uniform float uAvatarWarmth;`,
			)
			.replace(
				"#include <tonemapping_fragment>",
				`
#ifdef TONE_MAPPING
 float shadowMask = getShadowMask();
#if STUDIO_AVATAR_RIM
 vec3 shadowScale = mix(uShadowTint, vec3(1.0), shadowMask);
 gl_FragColor.rgb = max(vec3(0.0), gl_FragColor.rgb - totalEmissiveRadiance) * shadowScale + totalEmissiveRadiance;
 vec3 refl = reflect(-geometryViewDir, normal);
 float envUp = smoothstep(-0.35, 0.75, refl.y);
 vec3 studioEnv = mix(vec3(0.08, 0.09, 0.13), mix(vec3(0.32, 0.36, 0.46), uAvatarTint * 0.42, 0.35), envUp);
 float keyCard = smoothstep(0.55, 0.92, dot(refl, normalize(vec3(-0.45, 0.58, 0.68))));
 float fillCard = smoothstep(0.60, 0.94, dot(refl, normalize(vec3(0.62, 0.38, 0.68))));
 studioEnv += vec3(0.55, 0.50, 0.45) * keyCard + mix(vec3(0.30, 0.38, 0.52), uAvatarTint * 0.45, 0.4) * fillCard;
 float envSpec = smoothstep(0.58, 0.14, roughnessFactor) * (0.18 + 0.82 * metalnessFactor);
 float envFresnel = 0.04 + 0.96 * pow(clamp(1.0 - abs(dot(normal, geometryViewDir)), 0.0, 1.0), 4.0);
 vec3 envF0 = mix(vec3(envFresnel), diffuseColor.rgb, metalnessFactor);
 gl_FragColor.rgb += studioEnv * envF0 * envSpec * (0.35 + 0.65 * shadowMask);
#if STUDIO_AVATAR_EYE
 vec3 catchHalf = normalize(normalize(vec3(-0.35, 0.52, 0.78)) + geometryViewDir);
 float catchLight = smoothstep(0.985, 0.996, max(dot(normal, catchHalf), 0.0));
 gl_FragColor.rgb += vec3(0.32, 0.34, 0.38) * catchLight;
#endif
#else
 vec3 shadowScale = mix(vec3(0.40,0.33,0.325),vec3(1.0),shadowMask);
 gl_FragColor.rgb *= shadowScale;
#endif
 #include <tonemapping_fragment>
 float darkRegion = 1.0 - smoothstep(0.02, 0.22, max3(gl_FragColor.rgb));
 vec3 contrast = vec3(1.45,1.495,1.49)
  + vec3(STUDIO_DARK_CONTRAST)*(1.0-smoothstep(0.07,0.58,gl_FragColor.r))
  - vec3(STUDIO_SHADOW_LIFT)*darkRegion;
 gl_FragColor.rgb = pow(max(vec3(0.0),gl_FragColor.rgb),contrast);
#if STUDIO_AVATAR_RIM
 float rimFacing = clamp(1.0 - abs(dot(normal, geometryViewDir)), 0.0, 1.0);
 float rimDir = 0.55 + 0.45 * clamp(normal.y * 0.65 + 0.35, 0.0, 1.0);
 vec3 rimBase = mix(vec3(0.064,0.078,0.114), uAvatarTint * 0.12, 0.45);
 gl_FragColor.rgb += rimBase * float(STUDIO_SHADOW_LIFT) * pow(rimFacing, 2.8) * rimDir * (0.35 + 0.65 * darkRegion) * (1.0 + 0.28 * uAvatarPulse);
 gl_FragColor.rgb *= mix(vec3(1.0), vec3(1.035, 0.995, 0.97), uAvatarWarmth);
#endif
#endif`,
			);
	};
	function prepare(root: T.Object3D) {
		const limit = Math.min(8, renderer.capabilities.getMaxAnisotropy());
		root.traverse((mesh) => {
			if (!(mesh instanceof T.Mesh)) return;
			mesh.castShadow = mesh.receiveShadow = true;
			for (const m of [mesh.material].flat()) {
				if (!(m instanceof T.MeshStandardMaterial)) continue;
				if (m.map && m.map.anisotropy !== limit) {
					m.map.anisotropy = limit;
					m.map.needsUpdate = true;
				}
				const eye = avatar && avatarEyeMaterial.test(m.name) ? 1 : 0;
				if (
					m.onBeforeCompile !== grade ||
					m.defines?.STUDIO_DARK_CONTRAST !== settings.darkContrast ||
					m.defines?.STUDIO_SHADOW_LIFT !== settings.shadowLift ||
					m.defines?.STUDIO_AVATAR_RIM !== settings.avatarRim ||
					(avatar && m.defines?.STUDIO_AVATAR_EYE !== eye)
				) {
					m.defines = {
						...m.defines,
						STUDIO_DARK_CONTRAST: settings.darkContrast,
						STUDIO_SHADOW_LIFT: settings.shadowLift,
						STUDIO_AVATAR_RIM: settings.avatarRim,
						...(avatar ? { STUDIO_AVATAR_EYE: eye } : {}),
					};
					m.onBeforeCompile = grade;
					m.needsUpdate = true;
				}
			}
		});
	}
	return { uniforms, baseShadowTint, prepare };
}
