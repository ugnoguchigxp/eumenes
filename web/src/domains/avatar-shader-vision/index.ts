import { elements } from "@eumenes/backdrops/parts/elements/kinds";
import type { Vision } from "@eumenes/backdrops/parts/vision/kinds";
import {
	MeshBasicMaterial,
	type WebGLProgramParametersWithUniforms,
	type WebGLRenderer,
} from "three";
import {
	avatarPartDefine,
	classifyAvatarMaterial,
	injectBindPosition,
	injectShadowAndMood,
	replacePbrFragment,
	rgbaHex,
	type AvatarShaderPlugin,
} from "../avatar-shader-core";
import { createMetalSession } from "./metal";
import { createGlowPost, createPaintedPost } from "./post";
import { createRustSession } from "./rust";
import { visionShaders } from "./shader";
import { createStatue } from "./statue";
import { isMouth } from "./surfaces";
import { createWires } from "./wires";

/** For a film's cel and a projection the figure has shadings of its own, which know its materials. */
export type FigureVision = Exclude<Vision, "none" | "anime" | "hologram">;
/** Those made here: the manga's is a shading of its own (../avatar-shader-manga). */
type OwnVision = Exclude<FigureVision, "manga">;
/** The painted visions use bind-space patterns. Rust and metal dress the materials separately. */
type PaintedVision = Exclude<OwnVision, "rust" | "metal">;
const labels: Record<OwnVision, string> = {
	wireframe: "ワイヤーフレーム",
	code: "Code",
	pixel: "ドット絵",
	voxel: "ボクセル",
	rust: "錆",
	metal: "メタル",
	flame: "火",
	water: "水",
	earth: "土",
	wind: "風",
	thunder: "雷",
	dark: "闇",
	light: "光",
};
/** What the mouth is drawn with, dark on a face as it is: light where the face itself is dark. */
const strokes = /^Lip\b|Mouth seam/;
/** What of the figure falls on the ground under it: its light, or else its shadow; of mere lines, nothing. */
const light: Record<
	PaintedVision,
	readonly [inner: string, outer: string] | null | undefined
> = {
	wireframe: null,
	code: ["4fd37e", "1b7a3c"],
	flame: ["ff9a3c", "b3300a"],
	light: ["f3dfae", "c9a35a"],
	pixel: undefined,
	voxel: undefined,
	water: undefined,
	earth: undefined,
	wind: undefined,
	thunder: ["9aa6d8", "4a5590"],
	dark: undefined,
};
/** Those drawn apart first, and then laid over what is there with their glow, their dots or what rises from them. */
const posts: Partial<
	Record<
		PaintedVision,
		(renderer: WebGLRenderer) => ReturnType<typeof createPaintedPost>
	>
> = {
	code: createGlowPost,
	pixel: (renderer) => createPaintedPost(renderer, "pixel"),
	...Object.fromEntries(
		elements.map((element) => [
			element,
			(renderer: WebGLRenderer) => createPaintedPost(renderer, element),
		]),
	),
};

/** The figure in one of the visions, with all that belongs to it: its props are dressed alike. */
function visionShader(vision: PaintedVision): AvatarShaderPlugin {
	const footShadow: AvatarShaderPlugin["footShadow"] = ({
		rx,
		ry,
		x,
		feet,
		strength,
	}) => {
		const colours = light[vision];
		if (!colours) return "none";
		const at = `at ${x}% ${feet}%`;
		const [inner, outer] = colours;
		return `radial-gradient(ellipse ${rx * 1.2}% ${ry * 1.2}% ${at}, ${rgbaHex(inner, 0.34 * strength)}, ${rgbaHex(outer, 0.18 * strength)} 50%, transparent 78%)`;
	};
	return {
		id: visionShaderId(vision),
		label: labels[vision],
		whole: true,
		// Without one it throws the shadow it always does.
		...(light[vision] !== undefined && { footShadow }),
		createSession({ roots, everything, materials, pose, moodUniforms }) {
			const { surface, body } = visionShaders[vision];
			const uniforms = {
				uTime: { value: 0 },
				uCodePixel: { value: 1 },
			};
			const compile = (shader: WebGLProgramParametersWithUniforms) => {
				Object.assign(shader.uniforms, uniforms);
				injectBindPosition(shader, surface);
				shader.vertexShader =
					"varying vec3 vBindNormal;\nvarying vec3 vSeenAt;\n" +
					shader.vertexShader
						.replace(
							"#include <begin_vertex>",
							"#include <begin_vertex>\n\tvBindNormal = normal;",
						)
						.replace(
							"#include <project_vertex>",
							"#include <project_vertex>\n\tvSeenAt = mvPosition.xyz;",
						);
				shader.fragmentShader = replacePbrFragment(
					injectShadowAndMood(shader, moodUniforms),
					body,
				);
			};
			const wires =
				vision === "wireframe" ? createWires(roots, pose) : undefined;
			const statue = vision === "voxel" ? createStatue(roots, pose) : undefined;
			let post: ReturnType<typeof createPaintedPost> | undefined;
			let active = false;
			let dressed = false;
			function undress(kept?: ReadonlyMap<unknown, unknown>) {
				for (const [material, original] of everything) {
					if (kept?.has(material)) continue;
					material.defines = original.defines;
					material.onBeforeCompile = original.onBeforeCompile;
					material.needsUpdate = true;
				}
			}
			/** Of a statue that is not built yet, the figure is seen as it is. */
			function dress() {
				if (!active || dressed || (statue && !statue.built)) return;
				dressed = true;
				for (const [material, original] of everything) {
					if (statue?.spares(material)) continue;
					const part = classifyAvatarMaterial(material.name);
					material.defines = {
						...original.defines,
						[`AVATAR_VISION_${vision.toUpperCase()}`]: 1,
						...(part && { [avatarPartDefine(part)]: 1 }),
						...(material instanceof MeshBasicMaterial && { VISION_UNLIT: 1 }),
						...(isMouth(material.name) && { VISION_MOUTH: 1 }),
						...(strokes.test(material.name) && { VISION_STROKE: 1 }),
					};
					material.onBeforeCompile = compile;
					material.needsUpdate = true;
				}
			}
			return {
				activate() {
					active = true;
					statue?.show(true);
					if (statue && !statue.built) undress();
					dress();
				},
				deactivate() {
					active = dressed = false;
					statue?.show(false);
					post?.rest();
					// The other shadings dress the figure's lit materials only: the rest is given back.
					undress(materials);
				},
				prepare:
					wires?.prepare ?? (statue && (() => statue.prepare().then(dress))),
				render(args) {
					uniforms.uTime.value = args.time;
					uniforms.uCodePixel.value = Math.max(
						1,
						args.renderer.getPixelRatio(),
					);
					if (statue) {
						statue.render(args);
						return;
					}
					if (wires) {
						wires.show(true);
						try {
							args.renderer.render(args.scene, args.camera);
						} finally {
							wires.show(false);
						}
						return;
					}
					post ??= posts[vision]?.(args.renderer);
					if (post) post.render(args, roots[0]!);
					else args.renderer.render(args.scene, args.camera);
				},
				dispose() {
					wires?.dispose();
					statue?.dispose();
					post?.dispose();
					post = undefined;
				},
			};
		},
	};
}

/** The shader's id of a vision: the manga's is not that of the shading of the same name. */
export function visionShaderId(vision: FigureVision) {
	return `vision-${vision}`;
}

/** Those made here, to choose from beside the shadings. */
export const figureVisions = (Object.keys(labels) as OwnVision[]).map(
	(vision) => ({ id: vision, label: labels[vision], vision }),
);

/** The figure's side of the visions; the backdrops' is @eumenes/backdrops/parts/vision. */
export const visionAvatarShaders: readonly AvatarShaderPlugin[] = (
	Object.keys(labels) as OwnVision[]
).map((vision) =>
	vision === "rust" || vision === "metal"
		? {
				id: visionShaderId(vision),
				label: labels[vision],
				whole: true,
				createSession:
					vision === "metal" ? createMetalSession : createRustSession,
			}
		: visionShader(vision),
);
