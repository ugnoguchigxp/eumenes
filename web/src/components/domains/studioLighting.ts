import * as T from "three";
import { RectAreaLightUniformsLib } from "three/examples/jsm/lights/RectAreaLightUniformsLib.js";

export const studioBackground = 0x4b5f82;

// The editor uses Z-up millimetres, GLB viewers use Y-up. The panel width,
// position and target height are all relative to the model radius.
const panels = {
	main: [1.78, -1.81, 2.16, 2.15, 0.36],
	fill: [1.64, 1.86, 1.02, 1.85, 0.47],
	right: [0.96, 1.07, 1.37, -0.86, 0.44],
	left: [1.07, -1.04, 1.32, -0.76, 0.48],
	front: [0.81, -0.07, 0.72, 1.24, 0.72],
} as const;

const lighting = {
	studio: {
		exposure: 1.335,
		darkContrast: 0.3,
		shadowLift: 0,
		avatarRim: 0,
		ambient: 0.65,
		key: [-1.2, 1.8, 3.6],
		shadow: { radius: 4.6, normalBias: 3.4, intensity: 1 },
		panels: [
			["main", 0xffede5, 17],
			["fill", 0xe5edff, 9],
			["right", 0xffdcbf, 24],
			["left", 0xcedcff, 24],
			["front", 0xfff5f2, 6.1],
		],
	},
	avatar: {
		exposure: 0.91,
		darkContrast: 0,
		shadowLift: 0.28,
		avatarRim: 1,
		ambient: 1.2,
		key: [-1.35, 1.85, 3.6],
		shadow: { radius: 2.7, normalBias: 3.4 * 0.72, intensity: 0.91 },
		panels: [
			["main", 0xffede0, 18.5],
			["fill", 0xc4dbff, 5.6],
			["right", 0xd1e4ff, 17],
		],
	},
} as const;

const avatarEyeMaterial = /^(deep_Iris|Eyes  \||36  \|  Slate iris)/;

let initialized = false;

export function hasColorMap(root: T.Object3D) {
	let textured = false;
	root.traverse((mesh) => {
		if (!textured && mesh instanceof T.Mesh)
			textured = [mesh.material]
				.flat()
				.some((m) => m instanceof T.MeshStandardMaterial && !!m.map);
	});
	return textured;
}

export function createStudioLighting(
	renderer: T.WebGLRenderer,
	scene: T.Scene,
	up: "y" | "z" = "y",
	resolution = 2048,
	preset: keyof typeof lighting = "studio",
) {
	const settings = lighting[preset];
	const baseShadowTint = new T.Color(0.4, 0.33, 0.325);
	const avatarUniforms = {
		uAvatarTint: { value: new T.Color(0x9ab8e8) },
		uShadowTint: { value: baseShadowTint.clone() },
		uBackdropDarkness: { value: 0 },
		uAvatarPulse: { value: 0 },
		uAvatarWarmth: { value: 0 },
	};
	// Area lights don't cast shadows in WebGL. Attenuate their fill with the
	// directional light's filtered visibility, then grade the AgX result.
	const grade: T.Material["onBeforeCompile"] = (shader) => {
		Object.assign(shader.uniforms, avatarUniforms);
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
	const original = {
		lights: scene.children.filter((o) => o instanceof T.Light && o.visible),
		environment: scene.environment,
		mapping: renderer.toneMapping,
		exposure: renderer.toneMappingExposure,
		shadows: renderer.shadowMap.enabled,
		type: renderer.shadowMap.type,
		autoUpdate: renderer.shadowMap.autoUpdate,
	};
	const rig = new T.Group();
	rig.visible = false;
	if (up === "z") rig.rotation.x = Math.PI / 2;
	const key = new T.DirectionalLight(0xffefe9, 1.5);
	const ambient = new T.HemisphereLight(0xfff7f4, 0xffdbcd, settings.ambient);
	rig.add(key, key.target, ambient);
	const boxes = settings.panels.map(([role, color, power]) => {
		const [width, x, y, z, aim] = panels[role];
		const lamp = new T.RectAreaLight(color, power);
		rig.add(lamp);
		return {
			role,
			baseColor: color,
			basePower: power,
			lamp,
			width,
			offset: new T.Vector3(x, y, z),
			aim,
		};
	});
	scene.add(rig);
	const shadow = key.shadow;
	key.castShadow = true;
	const size = Math.min(resolution, renderer.capabilities.maxTextureSize);
	shadow.mapSize.setScalar(size);
	shadow.bias = -0.00023;
	shadow.radius = settings.shadow.radius;
	shadow.intensity = settings.shadow.intensity;
	shadow.blurSamples = 12;
	const baseCenter = new T.Vector3();
	let baseRadius = 1;
	const shadowCenter = new T.Vector3();
	let shadowHalfRadius = 1;
	let hasFit = false;
	const keyDirection = new T.Vector3(...settings.key).normalize();
	if (up === "z")
		keyDirection.applyAxisAngle(new T.Vector3(1, 0, 0), Math.PI / 2);
	const ambientSky = new T.Color();
	const ambientGround = new T.Color();
	const syncAmbientState = () => {
		ambientSky.copy(ambient.color).multiplyScalar(ambient.intensity);
		ambientGround.copy(ambient.groundColor).multiplyScalar(ambient.intensity);
	};
	syncAmbientState();
	let backgroundColor: string | null = null;
	// Optional 8-element backdrop light: r, g, b, amount, dirX, dirY, darkness, floorShadow.
	const glow = new T.Color();
	const glowNow = [0, 0, 0, 0, 0, 0, 0, 1];
	const reflected = new T.Color();
	const shadowTarget = new T.Color();
	const updateKeyDirection = () => {
		keyDirection.set(
			settings.key[0] + (preset === "avatar" ? glowNow[4]! * 0.9 : 0),
			settings.key[1] + (preset === "avatar" ? glowNow[5]! * 0.35 : 0),
			settings.key[2],
		);
		keyDirection.normalize();
		if (up === "z")
			keyDirection.applyAxisAngle(new T.Vector3(1, 0, 0), Math.PI / 2);
	};
	/** Mix from the authored colours every time so dragging and easing never accumulate tint. */
	function applyReflections(moveKey = false) {
		ambient.color.setHex(0xfff7f4);
		ambient.groundColor.setHex(0xffdbcd);
		key.color.setHex(0xffefe9);
		key.intensity = 1.5;
		avatarUniforms.uAvatarTint.value.setHex(0x9ab8e8);
		avatarUniforms.uShadowTint.value.copy(baseShadowTint);
		avatarUniforms.uBackdropDarkness.value = 0;
		for (const box of boxes) {
			box.lamp.color.setHex(box.baseColor);
			box.lamp.intensity = box.basePower;
		}
		if (backgroundColor) {
			reflected.set(backgroundColor);
			ambient.color.lerp(reflected, 0.14);
			ambient.groundColor.lerp(reflected, 0.32);
			if (preset === "avatar") {
				avatarUniforms.uAvatarTint.value.lerp(reflected, 0.35);
				shadowTarget.copy(reflected).multiplyScalar(0.58);
				avatarUniforms.uShadowTint.value.lerp(shadowTarget, 0.28);
				for (const box of boxes) {
					if (box.role === "fill") box.lamp.color.lerp(reflected, 0.18);
					else if (box.role === "right") box.lamp.color.lerp(reflected, 0.22);
				}
			}
		}
		const amount = glowNow[3]!;
		const darkness = glowNow[6]!;
		if (preset === "avatar" && (amount > 0 || darkness > 0)) {
			// Blend the backdrop light gently into rim, ambient and shadow tint so dark/cool scenes feel unified.
			if (amount > 0) {
				avatarUniforms.uAvatarTint.value.lerp(glow, 0.42 * amount);
				key.color.lerp(glow, 0.28 * amount);
				ambient.groundColor.lerp(glow, 0.22 * amount);
				ambient.color.lerp(glow, 0.22 * amount);
				shadowTarget.copy(glow).multiplyScalar(0.62);
				avatarUniforms.uShadowTint.value.lerp(shadowTarget, 0.38 * amount);
				for (const box of boxes) {
					if (box.role === "main") box.lamp.color.lerp(glow, 0.26 * amount);
					else if (box.role === "fill")
						box.lamp.color.lerp(glow, 0.18 * amount);
					else if (box.role === "right")
						box.lamp.color.lerp(glow, 0.2 * amount);
				}
			}
			// Keep the figure clearly readable: cap key attenuation at 22% while keeping rim lights strong.
			const keyAtten = 1 - 0.22 * darkness;
			key.intensity = 1.5 * keyAtten;
			avatarUniforms.uBackdropDarkness.value = darkness;
			for (const box of boxes) {
				if (box.role === "main") box.lamp.intensity = box.basePower * keyAtten;
				else if (box.role === "fill")
					box.lamp.intensity = box.basePower * (1 - 0.1 * darkness);
			}
		}
		updateKeyDirection();
		if (moveKey && hasFit && preset === "avatar") {
			applyShadowFrustum(shadowCenter, shadowHalfRadius);
		}
		syncAmbientState();
	}
	function applyShadowFrustum(targetCenter: T.Vector3, halfRadius: number) {
		shadowCenter.copy(targetCenter);
		shadowHalfRadius = halfRadius;
		const ox = preset === "avatar" ? glowNow[4]! * 0.9 : 0;
		const oy = preset === "avatar" ? glowNow[5]! * 0.35 : 0;
		key.position
			.set(settings.key[0] + ox, settings.key[1] + oy, settings.key[2])
			.multiplyScalar(baseRadius)
			.add(targetCenter);
		key.target.position.copy(targetCenter);
		const c = shadow.camera;
		c.top = c.right = halfRadius * 1.12;
		c.bottom = c.left = -c.top;
		c.near = baseRadius;
		c.far = 7 * baseRadius;
		c.updateProjectionMatrix();
		shadow.normalBias = (settings.shadow.normalBias * baseRadius) / size;
		renderer.shadowMap.needsUpdate = true;
	}
	function fit(bounds: T.Box3) {
		const r = Math.max(bounds.getSize(new T.Vector3()).length() / 2, 1e-6);
		const center = bounds.getCenter(new T.Vector3());
		if (up === "z") center.set(center.x, center.z, -center.y);
		baseCenter.copy(center);
		baseRadius = r;
		hasFit = true;
		for (const { lamp, width, offset, aim } of boxes) {
			lamp.width = lamp.height = width * r;
			lamp.position.copy(center).addScaledVector(offset, r);
			// Set the orientation in rig space, independent of the parent's up axis.
			lamp.quaternion.setFromRotationMatrix(
				new T.Matrix4().lookAt(
					lamp.position,
					center.clone().add(new T.Vector3(0, aim * r, 0)),
					lamp.up,
				),
			);
		}
		applyShadowFrustum(baseCenter, baseRadius);
	}
	function focusShadow(target: T.Vector3 | null, radius?: number) {
		if (!target) {
			applyShadowFrustum(baseCenter, baseRadius);
			return;
		}
		applyShadowFrustum(
			target,
			Math.max(radius ?? baseRadius, baseRadius * 0.2),
		);
	}
	function enable(active: boolean) {
		if (active === rig.visible) return;
		if (active && !initialized) {
			RectAreaLightUniformsLib.init();
			initialized = true;
		}
		rig.visible = active;
		for (const light of original.lights) light.visible = !active;
		scene.environment = active ? null : original.environment;
		renderer.toneMapping = active ? T.AgXToneMapping : original.mapping;
		renderer.toneMappingExposure = active
			? settings.exposure
			: original.exposure;
		renderer.shadowMap.enabled = active || original.shadows;
		renderer.shadowMap.autoUpdate = active ? false : original.autoUpdate;
		renderer.shadowMap.type = active ? T.VSMShadowMap : original.type;
		renderer.shadowMap.needsUpdate = true;
	}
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
				const eye =
					preset === "avatar" && avatarEyeMaterial.test(m.name) ? 1 : 0;
				if (
					m.onBeforeCompile !== grade ||
					m.defines?.STUDIO_DARK_CONTRAST !== settings.darkContrast ||
					m.defines?.STUDIO_SHADOW_LIFT !== settings.shadowLift ||
					m.defines?.STUDIO_AVATAR_RIM !== settings.avatarRim ||
					(preset === "avatar" && m.defines?.STUDIO_AVATAR_EYE !== eye)
				) {
					m.defines = {
						...m.defines,
						STUDIO_DARK_CONTRAST: settings.darkContrast,
						STUDIO_SHADOW_LIFT: settings.shadowLift,
						STUDIO_AVATAR_RIM: settings.avatarRim,
						...(preset === "avatar" ? { STUDIO_AVATAR_EYE: eye } : {}),
					};
					m.onBeforeCompile = grade;
					m.needsUpdate = true;
				}
			}
		});
	}
	return {
		fit,
		focusShadow,
		enable,
		prepare,
		setMood(pulse: number, warmth: number) {
			avatarUniforms.uAvatarPulse.value = pulse;
			avatarUniforms.uAvatarWarmth.value = warmth;
		},
		getLightingState() {
			return {
				keyDirection,
				ambientSky,
				ambientGround,
				pulse: avatarUniforms.uAvatarPulse.value,
			};
		},
		setBackgroundColor(color: string | null) {
			backgroundColor = color;
			applyReflections();
		},
		/**
		 * Backdrop light as `[r, g, b, amount]` (sRGB 0..1) or extended
		 * `[r, g, b, amount, dirX, dirY, darkness, floorShadow]`; null resets cleanly.
		 * Returns whether the lights changed, so a still picture knows to draw again.
		 */
		setBackdropGlow(light: ArrayLike<number> | null) {
			let changed = false;
			let moveKey = false;
			const hasExt = Boolean(light && light.length >= 8);
			for (let i = 0; i < 8; i++) {
				const fallback = i === 7 ? 1 : 0;
				let next = fallback;
				if (light && (i < 4 || hasExt)) {
					const raw = light[i] ?? fallback;
					next =
						i === 4 || i === 5
							? Math.min(1, Math.max(-1, raw))
							: Math.min(1, Math.max(0, raw));
				}
				const eps = next === fallback ? 1e-6 : i === 4 || i === 5 ? 0.04 : 0.004;
				if (Math.abs(next - glowNow[i]!) < eps) continue;
				glowNow[i] = next;
				changed = true;
				if (i === 4 || i === 5) moveKey = true;
			}
			if (!changed) return false;
			glow.setRGB(glowNow[0]!, glowNow[1]!, glowNow[2]!, T.SRGBColorSpace);
			applyReflections(moveKey);
			return true;
		},
		getBackdropShadow() {
			const dirX = preset === "avatar" ? glowNow[4]! : 0;
			return {
				strength: preset === "avatar" ? glowNow[7]! : 1,
				shiftX: dirX === 0 ? 0 : -dirX,
				tint: `#${avatarUniforms.uShadowTint.value.getHexString()}`,
			};
		},
		get enabled() {
			return rig.visible;
		},
		dispose() {
			enable(false);
			rig.removeFromParent();
			shadow.dispose();
		},
	};
}
