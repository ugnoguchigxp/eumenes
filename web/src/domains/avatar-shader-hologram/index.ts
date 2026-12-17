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
import { createHologramPost, type HologramPost } from "./post";
import { hologramFragmentBody, hologramSurface } from "./shader";

function injectBindNormal(shader: WebGLProgramParametersWithUniforms): void {
	shader.vertexShader =
		"varying vec3 vBindNormal;\n" +
		shader.vertexShader.replace(
			"#include <beginnormal_vertex>",
			`#include <beginnormal_vertex>
			vBindNormal = length(objectNormal) > 0.0 ? normalize(objectNormal) : vec3(0.0, 1.0, 0.0);`,
		);
}

export const hologramAvatarShader: AvatarShaderPlugin = {
	id: "hologram",
	label: "ホログラム",
	footShadow({ rx, ry, x, feet, strength }) {
		const inner = rgbaHex("7ceeff", 0.42 * strength);
		const mid = rgbaHex("28b8ff", 0.18 * strength);
		return `radial-gradient(ellipse ${rx * 1.15}% ${ry * 1.25}% at ${x}% ${feet}%, ${inner}, ${mid} 50%, transparent 72%)`;
	},
	createSession({ materials, moodUniforms }) {
		const holoUniforms = { uHoloTime: { value: 0 } };
		let post: HologramPost | undefined;
		const onBeforeCompile: Material["onBeforeCompile"] = (shader) => {
			Object.assign(shader.uniforms, holoUniforms);
			injectBindPosition(shader, hologramSurface);
			injectBindNormal(shader);
			if (shader.defines?.AVATAR_PART_MAID_SKIN) injectMaidNose(shader);
			const withShadowMask = injectShadowAndMood(shader, moodUniforms);
			shader.fragmentShader = replacePbrFragment(
				withShadowMask,
				hologramFragmentBody,
			);
		};

		return {
			activate() {
				for (const [material, original] of materials) {
					const part = classifyAvatarMaterial(material.name);
					const defines: Record<string, unknown> = {
						...original.defines,
						AVATAR_HOLOGRAM: 1,
					};
					if (part) defines[avatarPartDefine(part)] = 1;
					material.defines = defines;
					material.onBeforeCompile = onBeforeCompile;
					material.needsUpdate = true;
				}
			},
			deactivate() {},
			render(args) {
				holoUniforms.uHoloTime.value = args.time;
				post ??= createHologramPost();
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
