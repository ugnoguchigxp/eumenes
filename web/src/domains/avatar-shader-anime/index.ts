import type { Material } from "three";
import {
	avatarPartDefine,
	classifyAvatarMaterial,
	injectBindPosition,
	injectMaidNose,
	injectShadowAndMood,
	isBlushStroke,
	replacePbrFragment,
	rgbaHex,
	type AvatarShaderPlugin,
} from "../avatar-shader-core";
import {
	addAnimeOutlines,
	createAnimeInkUniforms,
	updateAnimeInkUniforms,
} from "./outline";
import { animeFragmentBody } from "./shader";

export const animeAvatarShader: AvatarShaderPlugin = {
	id: "anime",
	label: "アニメ",
	footShadow({ rx, ry, x, feet, strength }) {
		const inner = rgbaHex("161228", 0.48 * strength);
		const mid = rgbaHex("161228", 0.28 * strength);
		return `radial-gradient(ellipse ${rx * 0.96}% ${ry * 0.96}% at ${x}% ${feet}%, ${inner}, ${mid} 56%, transparent 64%)`;
	},
	createSession({ model, materials, moodUniforms }) {
		const inkUniforms = createAnimeInkUniforms();
		const hiddenStrokes = new Set<Material>();
		let outlines: ReturnType<typeof addAnimeOutlines> | undefined;
		const onBeforeCompile: Material["onBeforeCompile"] = (shader) => {
			if (
				shader.defines?.AVATAR_PART_HAIR ||
				shader.defines?.AVATAR_PART_MAID_SKIN
			)
				injectBindPosition(shader);
			if (shader.defines?.AVATAR_PART_MAID_SKIN) injectMaidNose(shader);
			const withShadowMask = injectShadowAndMood(shader, moodUniforms);
			shader.fragmentShader = replacePbrFragment(
				withShadowMask,
				animeFragmentBody,
			);
		};

		return {
			activate() {
				outlines ??= addAnimeOutlines(model, inkUniforms);
				for (const layer of outlines) layer.visible = true;
				for (const [material, original] of materials) {
					const part = classifyAvatarMaterial(material.name);
					const defines: Record<string, unknown> = {
						...original.defines,
						AVATAR_ANIME: 1,
					};
					if (part) defines[avatarPartDefine(part)] = 1;
					if (isBlushStroke(material.name)) {
						defines.AVATAR_BLUSH_STROKE = 1;
						// The anime pass draws the strokes on the face. Submitting
						// an all-discard fragment shader can invalidate a WebGL draw.
						if (material.visible) hiddenStrokes.add(material);
						material.visible = false;
					}
					material.defines = defines;
					material.onBeforeCompile = onBeforeCompile;
					material.needsUpdate = true;
				}
			},
			deactivate() {
				for (const material of hiddenStrokes) material.visible = true;
				hiddenStrokes.clear();
				if (outlines) for (const layer of outlines) layer.visible = false;
			},
			render({ renderer, scene, camera }) {
				updateAnimeInkUniforms(inkUniforms, renderer, camera);
				renderer.render(scene, camera);
			},
		};
	},
};
