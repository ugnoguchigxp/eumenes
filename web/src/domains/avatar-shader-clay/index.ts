import {
	Mesh,
	MeshBasicMaterial,
	type BufferAttribute,
	type BufferGeometry,
	type Material,
	type WebGLProgramParametersWithUniforms,
} from "three";
import {
	avatarPartDefine,
	classifyAvatarMaterial,
	injectBindPosition,
	injectMaidNose,
	injectShadowAndMood,
	isBlushStroke,
	replacePbrFragment,
	rgbaHex,
	smoothVertexNormals,
	type AvatarShaderPlugin,
} from "../avatar-shader-core";
import { createClayPost, type ClayPost } from "./post";
import {
	clayAccent,
	clayFragmentBody,
	clayLumpDisplace,
	clayLumpVertex,
	clayPaintFragment,
	clayPaintNormalVertex,
	clayPaintVertexHeader,
	claySurface,
} from "./shader";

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

/** Warps the bind pose by a smooth field so silhouettes look hand-modelled. */
export function injectClayLumps(
	shader: WebGLProgramParametersWithUniforms,
): void {
	shader.vertexShader =
		clayLumpVertex +
		shader.vertexShader.replace(
			"#include <begin_vertex>",
			`#include <begin_vertex>
			${clayLumpDisplace}`,
		);
}

/**
 * How far each part swells along its smoothed normal, in millimetres. Thin hair
 * locks fatten and merge, sharp cloth edges and ruffles round off, as on a puppet
 * modelled from plasticine. The face and everything drawn on it move together
 * by one small amount, so the eyes and mouth stay in place on the face.
 */
const CLAY_FACE_SWELL_MM = 1.0;

export function claySwellMm(
	part: ReturnType<typeof classifyAvatarMaterial>,
	accent: boolean,
): number {
	if (part === "hair") return 6.0;
	if (part === "detail") return 3.0;
	if (part === "eye" || part === "skin-accent") return CLAY_FACE_SWELL_MM;
	if (part === "skin" || part === "maid-skin") return CLAY_FACE_SWELL_MM;
	return accent ? 2.0 : 4.0;
}

/**
 * Blush strokes and lacquer lie on the face and nails. The shared classifier
 * files the blush strokes with the hair, which would swell them like a lock and
 * dye them hair-brown, so clay treats them as paint on the skin.
 */
const clayFacePaint = /^Blush/;

export function clayPart(
	name: string,
): ReturnType<typeof classifyAvatarMaterial> {
	return clayFacePaint.test(name)
		? "skin-accent"
		: classifyAvatarMaterial(name);
}

/** Moves each vertex out along `aClayNormal` by `CLAY_SWELL_MM`. */
export function injectClaySwell(
	shader: WebGLProgramParametersWithUniforms,
): void {
	shader.vertexShader =
		"attribute vec3 aClayNormal;\n" +
		shader.vertexShader.replace(
			"#include <begin_vertex>",
			`#include <begin_vertex>
			transformed += aClayNormal * (float(CLAY_SWELL_MM) * 0.001);`,
		);
}

/** Lights unlit face paint like the clay under it; see `clayPaintFragment`. */
export function injectClayPaint(
	shader: WebGLProgramParametersWithUniforms,
): void {
	shader.vertexShader =
		clayPaintVertexHeader +
		shader.vertexShader.replace(
			"#include <project_vertex>",
			`#include <project_vertex>
			${clayPaintNormalVertex}`,
		);
	shader.fragmentShader =
		clayPaintVertexHeader +
		shader.fragmentShader.replace(
			"#include <opaque_fragment>",
			clayPaintFragment,
		);
}

const paintHook: Material["onBeforeCompile"] = (shader) => {
	injectClaySwell(shader);
	injectClayLumps(shader);
	injectClayPaint(shader);
};

type PaintState = Pick<Material, "defines" | "onBeforeCompile">;

export const clayAvatarShader: AvatarShaderPlugin = {
	id: "clay",
	label: "クレイ",
	footShadow({ rx, ry, x, feet, strength }) {
		const inner = rgbaHex("1b1512", 0.48 * strength);
		const mid = rgbaHex("1b1512", 0.22 * strength);
		return `radial-gradient(ellipse ${rx * 1.06}% ${ry * 1.12}% at ${x}% ${feet}%, ${inner}, ${mid} 50%, transparent 68%)`;
	},
	createSession({ model, materials, moodUniforms }) {
		let post: ClayPost | undefined;
		// Unlit face paint sits on the clay face, so it must warp and light with it.
		const paint = new Map<MeshBasicMaterial, PaintState>();
		model.traverse((mesh) => {
			if (!(mesh instanceof Mesh)) return;
			for (const material of [mesh.material].flat())
				if (material instanceof MeshBasicMaterial && !paint.has(material))
					paint.set(material, {
						defines: material.defines,
						onBeforeCompile: material.onBeforeCompile,
					});
		});
		// Smoothed normals to swell along, built once and attached only while clay is active.
		const swellNormals = new Map<BufferGeometry, BufferAttribute>();
		model.traverse((mesh) => {
			if (!(mesh instanceof Mesh)) return;
			const geometry = mesh.geometry as BufferGeometry;
			const { position, normal } = geometry.attributes;
			if (!position || !normal || swellNormals.has(geometry)) return;
			swellNormals.set(geometry, smoothVertexNormals(position, normal));
		});
		const onBeforeCompile: Material["onBeforeCompile"] = (shader) => {
			injectBindPosition(shader, claySurface);
			injectClaySwell(shader);
			injectClayAxes(shader);
			injectClayLumps(shader);
			if (shader.defines?.AVATAR_PART_MAID_SKIN) injectMaidNose(shader);
			const withShadowMask = injectShadowAndMood(shader, moodUniforms);
			shader.fragmentShader = replacePbrFragment(
				withShadowMask,
				clayFragmentBody,
			);
		};

		return {
			activate() {
				for (const [geometry, smoothed] of swellNormals)
					geometry.setAttribute("aClayNormal", smoothed);
				for (const [material, original] of materials) {
					const part = clayPart(material.name);
					const accent = !part && clayAccent.test(material.name);
					const defines: Record<string, unknown> = {
						...original.defines,
						AVATAR_CLAY: 1,
						CLAY_SWELL_MM: claySwellMm(part, accent).toFixed(2),
					};
					if (part) defines[avatarPartDefine(part)] = 1;
					if (accent) defines.CLAY_ACCENT = 1;
					if (isBlushStroke(material.name)) defines.AVATAR_BLUSH_STROKE = 1;
					material.defines = defines;
					material.onBeforeCompile = onBeforeCompile;
					material.needsUpdate = true;
				}
				for (const [material, original] of paint) {
					const defines: Record<string, unknown> = {
						...original.defines,
						AVATAR_CLAY: 1,
						CLAY_SWELL_MM: CLAY_FACE_SWELL_MM.toFixed(2),
					};
					if (classifyAvatarMaterial(material.name) === "eye")
						defines.CLAY_PAINT_EYE = 1;
					material.defines = defines;
					material.onBeforeCompile = paintHook;
					material.needsUpdate = true;
				}
			},
			deactivate() {
				for (const geometry of swellNormals.keys())
					geometry.deleteAttribute("aClayNormal");
				// Other shaders leave unlit materials alone, so clay restores them itself.
				for (const [material, original] of paint) {
					material.defines = original.defines;
					material.onBeforeCompile = original.onBeforeCompile;
					material.needsUpdate = true;
				}
			},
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
