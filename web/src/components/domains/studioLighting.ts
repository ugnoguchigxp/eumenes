import * as T from "three";
import { RectAreaLightUniformsLib } from "three/examples/jsm/lights/RectAreaLightUniformsLib.js";

export const studioBackground = 0x4b5f82;

// In chat, soften the fill and rim lights and keep detail in dark fabrics.
const lighting = {
	studio: {
		exposure: 1.335,
		darkContrast: 0.3,
		main: 17,
		fill: 9,
		rim: 24,
		front: 6.1,
	},
	avatar: {
		exposure: 0.91,
		darkContrast: 0,
		main: 17,
		fill: 5,
		rim: 14,
		front: 2,
	},
} as const;

// The editor uses Z-up millimetres. GLB viewers use Y-up and may work in metres.
// Keep the same rig in each standalone build, with distances relative to the model.
const panels = [
	[0xffede5, "main", 1.78, -1.81, 2.16, 2.15, 0.36],
	[0xe5edff, "fill", 1.64, 1.86, 1.02, 1.85, 0.47],
	[0xffdcbf, "rim", 0.96, 1.07, 1.37, -0.86, 0.44],
	[0xcedcff, "rim", 1.07, -1.04, 1.32, -0.76, 0.48],
	[0xfff5f2, "front", 0.81, -0.07, 0.72, 1.24, 0.72],
] as const;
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
 vec3 contrast = vec3(1.45,1.495,1.49) + vec3(STUDIO_DARK_CONTRAST)*(1.0-smoothstep(0.07,0.58,gl_FragColor.r));
 gl_FragColor.rgb = pow(max(vec3(0.0),gl_FragColor.rgb),contrast);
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
	rig.add(key, key.target, new T.HemisphereLight(0xfff7f4, 0xffdbcd, 0.65));
	const boxes = panels.map(([color, role, width, x, y, z, aim]) => {
		const lamp = new T.RectAreaLight(color, settings[role]);
		rig.add(lamp);
		return { lamp, width, offset: new T.Vector3(x, y, z), aim };
	});
	scene.add(rig);
	const shadow = key.shadow;
	key.castShadow = true;
	const size = Math.min(resolution, renderer.capabilities.maxTextureSize);
	shadow.mapSize.setScalar(size);
	shadow.bias = -0.00023;
	shadow.radius = 4.6;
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
		key.position.set(-1.2, 1.8, 3.6).multiplyScalar(r).add(center);
		key.target.position.copy(center);
		const c = shadow.camera;
		c.top = c.right = r * 1.12;
		c.bottom = c.left = -c.top;
		c.near = r;
		c.far = 7 * r;
		c.updateProjectionMatrix();
		shadow.normalBias = (3.4 * r) / size;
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
					m.defines?.STUDIO_DARK_CONTRAST !== settings.darkContrast
				) {
					m.defines = {
						...m.defines,
						STUDIO_DARK_CONTRAST: settings.darkContrast,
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
