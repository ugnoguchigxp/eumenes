import type { Material, WebGLProgramParametersWithUniforms } from "three";
import {
	avatarPartDefine,
	classifyAvatarMaterial,
	injectBindPosition,
	injectMaidNose,
	injectShadowAndMood,
	replacePbrFragment,
	rgbaHex,
	type AvatarShaderPlugin,
} from "../avatar-shader-core";
import { createClayPost, type ClayPost } from "./post";
import { clayAccent, clayFragmentBody, claySurface } from "./shader";

/**
 * Passes bind-space X and Y basis vectors into view space after skinning so
 * analytical 3D clay gradients perturb normals coherently with the active pose.
 */
export function injectClayAxes(
	shader: WebGLProgramParametersWithUniforms,
): void {
	shader.vertexShader =
		"varying vec3 vClayAxisX;\nvarying vec3 vClayAxisY;\n" +
		shader.vertexShader.replace(
			"#include <skinnormal_vertex>",
			`#include <skinnormal_vertex>
			#ifdef USE_SKINNING
				vClayAxisX = normalMatrix * (skinMatrix * vec4(1.0, 0.0, 0.0, 0.0)).xyz;
				vClayAxisY = normalMatrix * (skinMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz;
			#else
				vClayAxisX = normalMatrix * vec3(1.0, 0.0, 0.0);
				vClayAxisY = normalMatrix * vec3(0.0, 1.0, 0.0);
			#endif`,
		);
}

export const clayAvatarShader: AvatarShaderPlugin = {
	id: "clay",
	label: "クレイ",
	footShadow({ rx, ry, x, feet, strength }) {
		const inner = rgbaHex("1b1512", 0.48 * strength);
		const mid = rgbaHex("1b1512", 0.22 * strength);
		return `radial-gradient(ellipse ${rx * 1.06}% ${ry * 1.12}% at ${x}% ${feet}%, ${inner}, ${mid} 50%, transparent 68%)`;
	},
	createSession({ materials, moodUniforms }) {
		let post: ClayPost | undefined;
		const onBeforeCompile: Material["onBeforeCompile"] = (shader) => {
			injectBindPosition(shader, claySurface);
			injectClayAxes(shader);
			if (shader.defines?.AVATAR_PART_MAID_SKIN) injectMaidNose(shader);
			const withShadowMask = injectShadowAndMood(shader, moodUniforms);
			shader.fragmentShader = replacePbrFragment(
				withShadowMask,
				clayFragmentBody,
			);
		};

		return {
			activate() {
				for (const [material, original] of materials) {
					const part = classifyAvatarMaterial(material.name);
					const defines: Record<string, unknown> = {
						...original.defines,
						AVATAR_CLAY: 1,
					};
					if (part) defines[avatarPartDefine(part)] = 1;
					if (!part && clayAccent.test(material.name)) defines.CLAY_ACCENT = 1;
					material.defines = defines;
					material.onBeforeCompile = onBeforeCompile;
					material.needsUpdate = true;
				}
			},
			deactivate() {},
			render(args) {
				post ??= createClayPost();
				post.render(args);
			},
			resize(width, height) {
				post?.resize(width, height);
			},
			dispose() {
				post?.dispose();
				post = undefined;
			},
		};
	},
};
