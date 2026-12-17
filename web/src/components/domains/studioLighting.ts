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

let initialized = false;

// Area lights don't cast shadows in WebGL. Attenuate their fill with the
// directional light's filtered visibility, then grade the AgX result.
const grade: T.Material["onBeforeCompile"] = (shader) => {
	shader.fragmentShader = shader.fragmentShader
		.replace(
			"#include <shadowmap_pars_fragment>",
			`#include <shadowmap_pars_fragment>
#include <shadowmask_pars_fragment>`,
		)
		.replace(
			"#include <tonemapping_fragment>",
			`
#ifdef TONE_MAPPING
 gl_FragColor.rgb *= mix(vec3(0.40,0.33,0.325),vec3(1.0),getShadowMask());
 #include <tonemapping_fragment>
 float darkRegion = 1.0 - smoothstep(0.02, 0.22, max3(gl_FragColor.rgb));
 vec3 contrast = vec3(1.45,1.495,1.49)
  + vec3(STUDIO_DARK_CONTRAST)*(1.0-smoothstep(0.07,0.58,gl_FragColor.r))
  - vec3(STUDIO_SHADOW_LIFT)*darkRegion;
 gl_FragColor.rgb = pow(max(vec3(0.0),gl_FragColor.rgb),contrast);
#if STUDIO_AVATAR_RIM
 float rimFacing = clamp(1.0 - abs(dot(normal, geometryViewDir)), 0.0, 1.0);
 gl_FragColor.rgb += vec3(0.064,0.078,0.114) * float(STUDIO_SHADOW_LIFT) * pow(rimFacing, 2.8) * darkRegion;
#endif
#endif`,
		);
};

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
		return { lamp, width, offset: new T.Vector3(x, y, z), aim };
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
	function fit(bounds: T.Box3) {
		const r = Math.max(bounds.getSize(new T.Vector3()).length() / 2, 1e-6);
		const center = bounds.getCenter(new T.Vector3());
		if (up === "z") center.set(center.x, center.z, -center.y);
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
		key.position.fromArray(settings.key).multiplyScalar(r).add(center);
		key.target.position.copy(center);
		const c = shadow.camera;
		c.top = c.right = r * 1.12;
		c.bottom = c.left = -c.top;
		c.near = r;
		c.far = 7 * r;
		c.updateProjectionMatrix();
		shadow.normalBias = (settings.shadow.normalBias * r) / size;
		renderer.shadowMap.needsUpdate = true;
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
				if (
					m.onBeforeCompile !== grade ||
					m.defines?.STUDIO_DARK_CONTRAST !== settings.darkContrast ||
					m.defines?.STUDIO_SHADOW_LIFT !== settings.shadowLift ||
					m.defines?.STUDIO_AVATAR_RIM !== settings.avatarRim
				) {
					m.defines = {
						...m.defines,
						STUDIO_DARK_CONTRAST: settings.darkContrast,
						STUDIO_SHADOW_LIFT: settings.shadowLift,
						STUDIO_AVATAR_RIM: settings.avatarRim,
					};
					m.onBeforeCompile = grade;
					m.needsUpdate = true;
				}
			}
		});
	}
	return {
		fit,
		enable,
		prepare,
		setBackgroundColor(color: string | null) {
			// Mix from the authored colours every time so dragging never accumulates tint.
			ambient.color.setHex(0xfff7f4);
			ambient.groundColor.setHex(0xffdbcd);
			if (color) {
				const reflected = new T.Color(color);
				ambient.color.lerp(reflected, 0.14);
				ambient.groundColor.lerp(reflected, 0.32);
			}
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
