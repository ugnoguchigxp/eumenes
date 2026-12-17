import type { Material } from "three";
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
import {
	impressionistFragmentBody,
	impressionistMapFragment,
	impressionistSurface,
} from "./shader";

export const impressionistHard =
	/^(gold|champ|Buckle • brass|gem|glow_Ruby|milk$|horn$|edge$)/;

export const impressionistAvatarShader: AvatarShaderPlugin = {
	id: "impressionist",
	label: "印象派",
	footShadow({ rx, ry, x, feet, strength }) {
		const inner = rgbaHex("221e36", 0.42 * strength);
		const mid = rgbaHex("221e36", 0.2 * strength);
		return `radial-gradient(ellipse ${rx * 1.08}% ${ry * 1.12}% at ${x}% ${feet}%, ${inner}, ${mid} 52%, transparent)`;
	},
	createSession({ materials, moodUniforms }) {
		const onBeforeCompile: Material["onBeforeCompile"] = (shader) => {
			injectBindPosition(shader, impressionistSurface);
			shader.vertexShader =
				"varying vec3 vBindNormal;\n" +
				shader.vertexShader.replace(
					"#include <beginnormal_vertex>",
					`#include <beginnormal_vertex>
			vBindNormal = length(objectNormal) > 0.0001 ? normalize(objectNormal) : vec3(0.0, 0.0, 1.0);`,
				);
			if (shader.defines?.AVATAR_PART_MAID_SKIN) injectMaidNose(shader);
			const withMap = shader.fragmentShader.replace(
				"#include <map_fragment>",
				impressionistMapFragment,
			);
			shader.fragmentShader = withMap;
			const withShadowMask = injectShadowAndMood(shader, moodUniforms);
			shader.fragmentShader = replacePbrFragment(
				withShadowMask,
				impressionistFragmentBody,
			);
		};

		return {
			activate() {
				for (const [material, original] of materials) {
					const part = classifyAvatarMaterial(material.name);
					const defines: Record<string, unknown> = {
						...original.defines,
						AVATAR_IMPRESSIONIST: 1,
					};
					if (part) defines[avatarPartDefine(part)] = 1;
					if (!part && impressionistHard.test(material.name))
						defines.IMPRESSIONIST_ACCENT_HARD = 1;
					material.defines = defines;
					material.onBeforeCompile = onBeforeCompile;
					material.needsUpdate = true;
				}
			},
			deactivate() {},
		};
	},
};
