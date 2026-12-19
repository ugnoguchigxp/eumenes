import {
	Mesh,
	MeshStandardMaterial,
	type Material,
	type WebGLProgramParametersWithUniforms,
} from "three";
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
	addMangaOutlines,
	addMangaTracker,
	createMangaUniforms,
} from "./outline";
import { mangaFragmentBody, mangaSurface } from "./shader";

const COLOR_EYE_MATERIAL = /^(deep_Iris|ice$|Eyes  \||36  \|  Slate iris)/;
const SPARK_MATERIAL = /^(Pearl lights|snow|38  \|  Catchlight)$/;
const WHITE_EYE_MATERIAL =
	/^(snow_Sclera|Enamel  \|  internal arch|35  \|  Sclera)/;
const INK_ACCENT_MATERIAL =
	/^(brow$|lashes_Velvet$|rimskin$|Rosé • Smile$|Brow \||Orbital  \|  lash line|40  \|  Brows and lashes|31  \|  Mouth seam)/;
const CHEST_ACCENT_MESH = /^(Brooch|TieBar|03_+Gold_+tie_+slide)/;
const GOLD_MATERIAL = /^(Gold • vermeil|gold|champ|14  \|  Brushed brass)$/;

type AccentSwap = {
	mesh: Mesh;
	original: MeshStandardMaterial;
	clone: MeshStandardMaterial;
};

function applyMangaDefines(
	material: MeshStandardMaterial,
	originalDefines: Material["defines"],
	extraDefines?: Record<string, number>,
) {
	const part = classifyAvatarMaterial(material.name);
	const defines: Record<string, unknown> = {
		...originalDefines,
		AVATAR_MANGA: 1,
		...extraDefines,
	};
	if (part) defines[avatarPartDefine(part)] = 1;
	if (COLOR_EYE_MATERIAL.test(material.name)) defines.MANGA_COLOR_EYE = 1;
	if (SPARK_MATERIAL.test(material.name)) defines.MANGA_SPARK = 1;
	if (WHITE_EYE_MATERIAL.test(material.name)) defines.MANGA_WHITE_EYE = 1;
	if (INK_ACCENT_MATERIAL.test(material.name)) defines.MANGA_INK_ACCENT = 1;
	material.defines = defines;
}

export const mangaAvatarShader: AvatarShaderPlugin = {
	id: "manga",
	label: "漫画",
	footShadow({ rx, ry, x, feet, strength }) {
		const inner = rgbaHex("14151a", 0.52 * strength);
		const mid = rgbaHex("14151a", 0.24 * strength);
		return `radial-gradient(ellipse ${rx * 0.94}% ${ry * 0.94}% at ${x}% ${feet}%, ${inner}, ${mid} 50%, transparent 62%)`;
	},
	createSession({ model, materials, moodUniforms }) {
		const mangaUniforms = createMangaUniforms();
		let tracker: ReturnType<typeof addMangaTracker> | undefined;
		let outlines: ReturnType<typeof addMangaOutlines> | undefined;
		let accentSwaps: AccentSwap[] | undefined;

		const onBeforeCompile = (shader: WebGLProgramParametersWithUniforms) => {
			Object.assign(shader.uniforms, mangaUniforms);
			injectBindPosition(shader, mangaSurface);
			if (shader.defines?.AVATAR_PART_MAID_SKIN) injectMaidNose(shader);
			const withShadowMask = injectShadowAndMood(shader, moodUniforms);
			shader.fragmentShader = replacePbrFragment(
				withShadowMask,
				mangaFragmentBody,
			);
		};

		const buildAccentSwaps = () => {
			const swaps: AccentSwap[] = [];
			const clonesByOriginal = new Map<
				MeshStandardMaterial,
				MeshStandardMaterial
			>();
			model.traverse((node) => {
				if (!(node instanceof Mesh) || !CHEST_ACCENT_MESH.test(node.name)) {
					return;
				}
				const mat = node.material;
				if (
					!(mat instanceof MeshStandardMaterial) ||
					!GOLD_MATERIAL.test(mat.name)
				) {
					return;
				}
				let clone = clonesByOriginal.get(mat);
				if (!clone) {
					clone = mat.clone();
					clonesByOriginal.set(mat, clone);
					const disposed = clone;
					mat.addEventListener("dispose", function release() {
						mat.removeEventListener("dispose", release);
						disposed.dispose();
					});
				}
				swaps.push({ mesh: node, original: mat, clone });
			});
			return swaps;
		};

		return {
			activate() {
				tracker ??= addMangaTracker(model, mangaUniforms);
				outlines ??= addMangaOutlines(model, mangaUniforms);
				accentSwaps ??= buildAccentSwaps();

				tracker.visible = true;
				for (const layer of outlines) layer.visible = true;

				const configuredClones = new Set<MeshStandardMaterial>();
				for (const swap of accentSwaps) {
					swap.mesh.material = swap.clone;
					if (!configuredClones.has(swap.clone)) {
						configuredClones.add(swap.clone);
						const originalState = materials.get(swap.original);
						applyMangaDefines(swap.clone, originalState?.defines, {
							MANGA_COLOR_ACCENT: 1,
						});
						swap.clone.onBeforeCompile = onBeforeCompile;
						swap.clone.needsUpdate = true;
					}
				}

				for (const [material, original] of materials) {
					applyMangaDefines(material, original.defines);
					material.onBeforeCompile = onBeforeCompile;
					material.needsUpdate = true;
				}
			},
			deactivate() {
				if (tracker) tracker.visible = false;
				if (outlines) {
					for (const layer of outlines) layer.visible = false;
				}
				if (accentSwaps) {
					for (const swap of accentSwaps) {
						swap.mesh.material = swap.original;
					}
				}
			},
		};
	},
};
