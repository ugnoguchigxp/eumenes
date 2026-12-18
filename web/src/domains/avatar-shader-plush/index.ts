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
	addPlushPile,
	createPlushPileUniforms,
	injectPileShell,
	plushFabric,
	plushPileScale,
	type PlushPile,
} from "./pile";
import { plushFragmentBody, plushHard, plushSurface } from "./shader";

export const plushAvatarShader: AvatarShaderPlugin = {
	id: "plush",
	label: "ぬいぐるみ",
	footShadow({ rx, ry, x, feet, strength }) {
		const inner = rgbaHex("1a1314", 0.42 * strength);
		const mid = rgbaHex("1a1314", 0.2 * strength);
		return `radial-gradient(ellipse ${rx * 1.12}% ${ry * 1.18}% at ${x}% ${feet}%, ${inner}, ${mid} 52%, transparent)`;
	},
	createSession({ model, materials, moodUniforms }) {
		const pileUniforms = createPlushPileUniforms();
		let pile: PlushPile | undefined;
		const onBeforeCompile: Material["onBeforeCompile"] = (shader) => {
			injectBindPosition(shader, plushSurface);
			if (shader.defines?.PLUSH_PILE_SHELL) {
				injectPileShell(shader, pileUniforms);
			}
			if (shader.defines?.AVATAR_PART_MAID_SKIN) injectMaidNose(shader);
			const withShadowMask = injectShadowAndMood(shader, moodUniforms);
			shader.fragmentShader = replacePbrFragment(
				withShadowMask,
				plushFragmentBody,
			);
		};
		const configure = (
			material: Material,
			originalDefines: Material["defines"],
			extra?: Record<string, unknown>,
		) => {
			const part = classifyAvatarMaterial(material.name);
			const defines: Record<string, unknown> = {
				...originalDefines,
				AVATAR_PLUSH: 1,
				...extra,
			};
			if (part) defines[avatarPartDefine(part)] = 1;
			if (plushFabric.test(material.name)) defines.PLUSH_FABRIC = 1;
			if (!part && plushHard.test(material.name)) defines.PLUSH_HARD = 1;
			if (material.name === "deep_Iris") defines.PLUSH_IRIS = 1;
			material.defines = defines;
			material.onBeforeCompile = onBeforeCompile;
			material.needsUpdate = true;
		};

		return {
			activate() {
				pile ??= addPlushPile(model, pileUniforms);
				for (const layer of pile.layers) layer.visible = true;
				for (const [material, original] of materials) {
					configure(material, original.defines);
					const shell = pile.materials.get(material);
					if (shell) {
						configure(shell, original.defines, {
							PLUSH_PILE_SHELL: 1,
							PLUSH_PILE_SCALE: plushPileScale(material.name),
						});
					}
				}
			},
			deactivate() {
				if (pile) for (const layer of pile.layers) layer.visible = false;
			},
			render({ renderer, scene, camera }) {
				pile?.fit(renderer, camera);
				renderer.render(scene, camera);
			},
		};
	},
};
