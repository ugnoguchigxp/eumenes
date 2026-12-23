import {
	Mesh,
	MeshBasicMaterial,
	MeshStandardMaterial,
	SkinnedMesh,
	type BufferGeometry,
	type Object3D,
	type Material,
	type WebGLProgramParametersWithUniforms,
} from "three";
import {
	avatarPartDefine,
	classifyAvatarMaterial,
	isBlushStroke,
	injectBindPosition,
	injectMaidNose,
	injectShadowAndMood,
	replacePbrFragment,
	rgbaHex,
	type AvatarShaderPlugin,
} from "../avatar-shader-core";
import {
	addMangaCreases,
	addMangaOutlines,
	addMangaTracker,
	createMangaUniforms,
	prepareMangaOutlines,
	type MangaUniforms,
} from "./outline";
import { mangaFragmentBody, mangaPaintFragment, mangaSurface } from "./shader";

const IRIS_MATERIAL = /^(deep_Iris|ice$|Eyes  \||36  \|  Slate iris)/;
const SPARK_MATERIAL = /^(Pearl lights|snow|38  \|  Catchlight)$/;
const WHITE_EYE_MATERIAL =
	/^(snow_Sclera|Enamel  \|  internal arch|35  \|  Sclera)/;
/**
 * The mouth line is drawn in solid ink: it is reddish, so toning it by its
 * brightness left a faint dotted line on batler's face.
 */
const MOUTH_LINE_MATERIAL = /^31  \|  Mouth seam$/;
const INK_ACCENT_MATERIAL =
	/^(brow$|lashes_Velvet$|rimskin$|Rosé • Smile$|Brow \||Orbital  \|  lash line|40  \|  Brows and lashes)/;
/** The unlit iris of the AI maid; its other unlit eye parts are drawn as paper. */
const UNLIT_IRIS_MATERIAL = /^Iris • /;

type PaintState = Pick<Material, "defines" | "onBeforeCompile">;

/**
 * Bind-pose height range (mm) of every iris material, so the drawn iris can go
 * from ink at the top to paper at the bottom and move with the eye.
 */
export function irisHeightRanges(
	model: Object3D,
	isIris: (material: Material) => boolean,
): Map<Material, { bottom: number; top: number }> {
	const ranges = new Map<Material, { bottom: number; top: number }>();
	model.traverse((mesh) => {
		if (!(mesh instanceof Mesh)) return;
		const geometry = mesh.geometry as BufferGeometry;
		const position = geometry.attributes.position;
		if (!position) return;
		const index = geometry.index;
		const count = index ? index.count : position.count;
		const list = [mesh.material].flat() as Material[];
		const groups = geometry.groups.length
			? geometry.groups
			: [{ start: 0, count, materialIndex: 0 }];
		for (const group of groups) {
			const material = list[group.materialIndex ?? 0];
			if (!material || !isIris(material)) continue;
			const range = ranges.get(material) ?? {
				bottom: Infinity,
				top: -Infinity,
			};
			const end = Math.min(group.start + group.count, count);
			for (let i = group.start; i < end; i++) {
				const y = position.getY(index ? index.getX(i) : i) * 1000;
				if (y < range.bottom) range.bottom = y;
				if (y > range.top) range.top = y;
			}
			if (range.top > range.bottom) ranges.set(material, range);
		}
	});
	return ranges;
}

function irisDefines(range: { bottom: number; top: number } | undefined) {
	return range
		? {
				MANGA_IRIS_BOTTOM_MM: range.bottom.toFixed(3),
				MANGA_IRIS_TOP_MM: range.top.toFixed(3),
			}
		: {};
}

function applyMangaDefines(
	material: MeshStandardMaterial,
	originalDefines: Material["defines"],
	irisRange?: { bottom: number; top: number },
) {
	const part = classifyAvatarMaterial(material.name);
	const defines: Record<string, unknown> = {
		...originalDefines,
		AVATAR_MANGA: 1,
	};
	if (part) defines[avatarPartDefine(part)] = 1;
	if (IRIS_MATERIAL.test(material.name)) {
		defines.MANGA_IRIS = 1;
		Object.assign(defines, irisDefines(irisRange));
	}
	if (isBlushStroke(material.name)) defines.AVATAR_BLUSH_STROKE = 1;
	if (SPARK_MATERIAL.test(material.name)) defines.MANGA_SPARK = 1;
	if (WHITE_EYE_MATERIAL.test(material.name)) defines.MANGA_WHITE_EYE = 1;
	if (MOUTH_LINE_MATERIAL.test(material.name)) defines.MANGA_MOUTH_LINE = 1;
	else if (INK_ACCENT_MATERIAL.test(material.name))
		defines.MANGA_INK_ACCENT = 1;
	material.defines = defines;
}

const footShadow: AvatarShaderPlugin["footShadow"] = ({
	rx,
	ry,
	x,
	feet,
	strength,
}) => {
	const inner = rgbaHex("14151a", 0.52 * strength);
	const mid = rgbaHex("14151a", 0.24 * strength);
	return `radial-gradient(ellipse ${rx * 0.94}% ${ry * 0.94}% at ${x}% ${feet}%, ${inner}, ${mid} 50%, transparent 62%)`;
};

const materialsOf = (root: Object3D) => {
	const found = new Set<Material>();
	root.traverse((mesh) => {
		if (mesh instanceof Mesh)
			for (const material of [mesh.material as Material | Material[]].flat())
				found.add(material);
	});
	return found;
};
/** What moves by bones is a figure; the ship and the projector are not. */
function isProp(root: Object3D) {
	let skinned = false;
	root.traverse((node) => {
		skinned ||= node instanceof SkinnedMesh;
	});
	return !skinned;
}

/**
 * Where the dots lie on a figure, for both ways of drawing it: their programs are the same, and three.js
 * goes on with the values a material was first given, whichever of the two it is drawn in later.
 */
const uniformsOf = new WeakMap<Object3D, MangaUniforms>();

/**
 * The figure drawn in ink and tone. `whole`: as one of the visions, with a white edge round it, since
 * all behind it is ink and tone as well, and with the ship or the projector it stands in or on.
 */
const mangaShader = (id: string, whole: boolean): AvatarShaderPlugin => ({
	id,
	label: "漫画",
	...(whole && { whole }),
	footShadow,
	createSession({ model, roots, materials, everything, moodUniforms }) {
		const mangaUniforms = uniformsOf.get(model) ?? createMangaUniforms();
		uniformsOf.set(model, mangaUniforms);
		let tracker: ReturnType<typeof addMangaTracker> | undefined;
		let outlines: ReturnType<typeof addMangaOutlines> | undefined;
		let creases: ReturnType<typeof addMangaCreases> | undefined;
		const props = whole ? roots.filter(isProp) : [];
		const ofProps = new Set(props.flatMap((prop) => [...materialsOf(prop)]));
		const own = materialsOf(model);
		const lit = new Map<MeshStandardMaterial, PaintState>(materials);
		// Unlit face paint is not in `materials`, so the session converts and restores it.
		const paint = new Map<MeshBasicMaterial, PaintState>();
		for (const [material, original] of everything) {
			if (!whole && !own.has(material)) continue;
			if (material instanceof MeshBasicMaterial) paint.set(material, original);
			else lit.set(material, original);
		}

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

		const irisRanges = irisHeightRanges(
			model,
			(material) =>
				(material instanceof MeshBasicMaterial &&
					UNLIT_IRIS_MATERIAL.test(material.name)) ||
				IRIS_MATERIAL.test(material.name),
		);

		const paintHook = (shader: WebGLProgramParametersWithUniforms) => {
			Object.assign(shader.uniforms, mangaUniforms);
			injectBindPosition(shader, mangaSurface);
			// The surfaces' manga pass skips tone mapping, so the paint must too, or
			// its paper white would sink to grey next to the face.
			shader.fragmentShader = shader.fragmentShader
				.replace("#include <opaque_fragment>", mangaPaintFragment)
				.replace("#include <tonemapping_fragment>", "");
		};

		return {
			activate() {
				tracker ??= addMangaTracker(model, mangaUniforms);
				outlines ??= addMangaOutlines(model, mangaUniforms, whole);
				creases ??= addMangaCreases(props);
				tracker.visible = true;
				for (const layer of outlines) layer.visible = true;
				creases.show(true);

				for (const [material, original] of lit) {
					applyMangaDefines(
						material,
						original.defines,
						irisRanges.get(material),
					);
					if (ofProps.has(material))
						material.defines = { ...material.defines, MANGA_PROP: 1 };
					material.onBeforeCompile = onBeforeCompile;
					material.needsUpdate = true;
				}
				for (const [material, original] of paint) {
					const defines: Record<string, unknown> = {
						...original.defines,
						AVATAR_MANGA: 1,
					};
					if (UNLIT_IRIS_MATERIAL.test(material.name)) {
						defines.MANGA_IRIS = 1;
						Object.assign(defines, irisDefines(irisRanges.get(material)));
					} else if (classifyAvatarMaterial(material.name) === "eye") {
						defines.MANGA_WHITE_EYE = 1;
					}
					material.defines = defines;
					material.onBeforeCompile = paintHook;
					material.needsUpdate = true;
				}
			},
			deactivate() {
				if (tracker) tracker.visible = false;
				if (outlines) {
					for (const layer of outlines) layer.visible = false;
				}
				creases?.show(false);

				// The other shadings dress `materials` themselves: the rest is given back.
				for (const [material, original] of [...lit, ...paint]) {
					if (materials.has(material as MeshStandardMaterial)) continue;
					material.defines = original.defines;
					material.onBeforeCompile = original.onBeforeCompile;
					material.needsUpdate = true;
				}
			},
			...(whole && {
				prepare: () => prepareMangaOutlines(model),
				dispose() {
					creases?.dispose();
					if (!tracker) return;
					tracker.removeFromParent();
					tracker.geometry.dispose();
					(tracker.material as Material).dispose();
				},
			}),
		};
	},
});

/** One of the shadings to choose from. */
export const mangaAvatarShader = mangaShader("manga", false);
/** The figure's side of the vision of that name; the backdrops' is @eumenes/backdrops/parts/vision/manga. */
export const mangaVisionShader = mangaShader("vision-manga", true);
