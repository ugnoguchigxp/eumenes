import type { Vision } from "@eumenes/backdrops/parts/vision/kinds";
import {
	MeshBasicMaterial,
	PerspectiveCamera,
	Vector2,
	Vector3,
	type Material,
	type Object3D,
	type WebGLProgramParametersWithUniforms,
} from "three";
import {
	avatarPartDefine,
	classifyAvatarMaterial,
	injectBindPosition,
	injectShadowAndMood,
	replacePbrFragment,
	rgbaHex,
	type AvatarShaderPlugin,
	type AvatarShaderRenderArgs,
} from "../avatar-shader-core";
import { createBlocksPost, createGlowPost } from "./post";
import { visionShaders } from "./shader";
import { createWires } from "./wires";

/** The fire burns around the figure and leaves it as it is. */
export type FigureVision = Exclude<Vision, "none" | "flame">;
const labels: Record<FigureVision, string> = {
	wireframe: "ワイヤーフレーム",
	code: "Code",
	pixel: "ドット絵",
	voxel: "ボクセル",
};
/** What a face is drawn with, dark on it as it is: light where the face itself is dark. */
const strokes = /^(Lashes|Lower lash|Brows|Lip)\b|Brows and lashes|Mouth seam/;
/** What of the figure falls on the ground under it: its light, or else its shadow; of mere lines, nothing. */
const light: Record<
	FigureVision,
	readonly [inner: string, outer: string] | null | undefined
> = {
	wireframe: null,
	code: ["4fd37e", "1b7a3c"],
	pixel: undefined,
	voxel: undefined,
};

const place = new Vector3();
const eye = new Vector3();
/** How many of the page's pixels a metre is where the figure stands. */
function metreAt(
	figure: Object3D,
	{ renderer, camera }: AvatarShaderRenderArgs,
) {
	const { height } = renderer.getSize(new Vector2());
	const away =
		camera instanceof PerspectiveCamera
			? figure.getWorldPosition(place).distanceTo(camera.getWorldPosition(eye))
			: 1;
	return (height * camera.projectionMatrix.elements[5]!) / (2 * away);
}

/** The figure in one of the visions, with all that belongs to it: its props are dressed alike. */
function visionShader(vision: FigureVision): AvatarShaderPlugin {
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
		createSession({ roots, everything, materials, moodUniforms }) {
			const { surface, body } = visionShaders[vision];
			const uniforms = {
				uCodeTime: { value: 0 },
				uCodePixel: { value: 1 },
			};
			const own = vision === "code" ? uniforms : {};
			const compile = (shader: WebGLProgramParametersWithUniforms) => {
				Object.assign(shader.uniforms, own);
				injectBindPosition(shader, surface);
				shader.vertexShader =
					"varying vec3 vBindNormal;\n" +
					shader.vertexShader.replace(
						"#include <begin_vertex>",
						"#include <begin_vertex>\n\tvBindNormal = normal;",
					);
				shader.fragmentShader = replacePbrFragment(
					injectShadowAndMood(shader, moodUniforms),
					body,
				);
			};
			const wires = vision === "wireframe" ? createWires(roots) : undefined;
			const offsets = new Map<Material, boolean>();
			let post: ReturnType<typeof createGlowPost> | undefined;
			return {
				activate() {
					for (const [material, original] of everything) {
						const part = classifyAvatarMaterial(material.name);
						material.defines = {
							...original.defines,
							[`AVATAR_VISION_${vision.toUpperCase()}`]: 1,
							...(part && { [avatarPartDefine(part)]: 1 }),
							...(material instanceof MeshBasicMaterial && { VISION_UNLIT: 1 }),
							...(strokes.test(material.name) && { VISION_STROKE: 1 }),
						};
						material.onBeforeCompile = compile;
						material.needsUpdate = true;
						if (!wires) continue;
						// The faces stand back a little for the lines on them.
						offsets.set(material, material.polygonOffset);
						material.polygonOffset = true;
						material.polygonOffsetFactor = 1;
						material.polygonOffsetUnits = 4;
					}
				},
				deactivate() {
					post?.rest();
					for (const [material, offset] of offsets) {
						material.polygonOffset = offset;
						material.polygonOffsetFactor = 0;
						material.polygonOffsetUnits = 0;
					}
					offsets.clear();
					// The other shadings dress the figure's lit materials only: the rest is given back.
					for (const [material, original] of everything) {
						if (materials.has(material as never)) continue;
						material.defines = original.defines;
						material.onBeforeCompile = original.onBeforeCompile;
						material.needsUpdate = true;
					}
				},
				prepare: wires?.prepare,
				render(args) {
					uniforms.uCodeTime.value = args.time;
					uniforms.uCodePixel.value = Math.max(
						1,
						args.renderer.getPixelRatio(),
					);
					if (!wires) {
						post ??=
							vision === "code"
								? createGlowPost(args.renderer)
								: createBlocksPost(args.renderer, vision as "pixel" | "voxel");
						post.render(args, roots[0]!);
						return;
					}
					wires.show(metreAt(roots[0]!, args));
					try {
						args.renderer.render(args.scene, args.camera);
					} finally {
						wires.hide();
					}
				},
				dispose() {
					wires?.dispose();
					post?.dispose();
					post = undefined;
				},
			};
		},
	};
}

/** The shader's id of a vision: never one of the shadings to choose from. */
export function visionShaderId(vision: FigureVision) {
	return `vision-${vision}`;
}

/** The figure's side of the visions; the backdrops' is @eumenes/backdrops/parts/vision. */
export const visionAvatarShaders: readonly AvatarShaderPlugin[] = (
	Object.keys(labels) as FigureVision[]
).map(visionShader);
