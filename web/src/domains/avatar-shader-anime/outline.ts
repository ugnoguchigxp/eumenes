import {
	BackSide,
	BufferGeometry,
	Color,
	Matrix3,
	Mesh,
	MeshStandardMaterial,
	ShaderMaterial,
	SkinnedMesh,
	Vector2,
	Vector3,
	type Camera,
	type Object3D,
	type WebGLRenderer,
} from "three";
import {
	classifyAvatarMaterial,
	disposeLayerGeometry,
	isBlushStroke,
	smoothVertexNormals,
} from "../avatar-shader-core";

export type AnimeInkUniforms = {
	uInkViewport: { value: Vector2 };
	uInkPixelRatio: { value: number };
	uInkPixelsPerMm: { value: number };
};

export function createAnimeInkUniforms(): AnimeInkUniforms {
	return {
		uInkViewport: { value: new Vector2(1000, 800) },
		uInkPixelRatio: { value: 1 },
		uInkPixelsPerMm: { value: 1 },
	};
}

/** Keeps the line width in screen pixels as the canvas, pixel ratio and zoom change. */
export function updateAnimeInkUniforms(
	uniforms: AnimeInkUniforms,
	renderer: WebGLRenderer,
	camera: Camera,
): void {
	const size = renderer.getDrawingBufferSize(uniforms.uInkViewport.value);
	uniforms.uInkPixelRatio.value = renderer.getPixelRatio();
	uniforms.uInkPixelsPerMm.value =
		0.0005 * (camera.projectionMatrix.elements[5] ?? 1) * Math.max(1, size.y);
}

// Drawn features that are lines themselves, or lie flush on the face.
const EXCLUDED_OUTLINE_MESH =
	/^(Lash|FanLash|OuterLash|LowerLash|Flick|Vellus|Polaris|Spark|Crease|Smile|NoseLight|Brows|Arch_filaments|Arc_|Lash_roots|Mouth_)/;

const outlineVertexShader = /* glsl */ `
#include <common>
#include <morphtarget_pars_vertex>
#include <skinning_pars_vertex>
attribute vec3 aOutlineNormal;
uniform float uOutlineWidth;
uniform float uDepthBias;
uniform vec2 uInkViewport;
uniform float uInkPixelRatio;
uniform float uInkPixelsPerMm;
varying vec3 vInkColor;
#ifdef INK_VERTEX_COLOR
	attribute vec4 color;
#endif
#ifdef INK_MAP
	uniform mat3 uInkMapTransform;
	varying vec2 vInkUv;
#endif

void main() {
	vInkColor = vec3(1.0);
	#ifdef INK_VERTEX_COLOR
		vInkColor = color.rgb;
	#endif
	#ifdef INK_MAP
		vInkUv = (uInkMapTransform * vec3(uv, 1.0)).xy;
	#endif
	vec3 objectNormal = vec3(aOutlineNormal);
	#include <skinbase_vertex>
	#include <skinnormal_vertex>
	#include <begin_vertex>
	#include <morphtarget_vertex>
	#include <skinning_vertex>
	#include <project_vertex>

	vec3 viewNormal = normalMatrix * objectNormal;
	vec2 dir = viewNormal.xy;
	float len = length(dir);
	vec2 extrudeDir = len > 1e-4 ? dir / len : vec2(0.0);
	// Lines thin out a little on the full-body view so they do not swallow small features.
	float widthPx = uOutlineWidth * uInkPixelRatio * clamp(uInkPixelsPerMm * 0.72, 0.55, 1.15);
	gl_Position.xy += extrudeDir * (widthPx * 2.0 / max(uInkViewport, vec2(1.0))) * gl_Position.w;
	// Push behind the main surface so interior back-faces of DoubleSide meshes are depth-rejected.
	gl_Position.z -= uDepthBias * projectionMatrix[2][2];
}
`;

const outlineFragmentShader = /* glsl */ `
uniform vec3 uInkBase;
uniform vec3 uInkTint;
uniform vec3 uInkFloor;
varying vec3 vInkColor;
#ifdef INK_MAP
	uniform sampler2D uInkMap;
	varying vec2 vInkUv;
#endif

void main() {
	// Colour trace: the line is a darker, deeper version of the surface it borders.
	vec3 base = uInkBase * vInkColor;
	#ifdef INK_MAP
		base *= texture2D(uInkMap, vInkUv).rgb;
	#endif
	gl_FragColor = vec4(base * uInkTint + uInkFloor, 1.0);
	#include <colorspace_fragment>
}
`;

type InkStyle = {
	/** Line width in CSS pixels at chest-up framing. */
	width: number;
	bias: number;
	tint: Vector3;
	floor: Vector3;
};

function inkStyle(materialName: string): InkStyle | undefined {
	// The blush strokes are drawn as faint lines of their own, never traced in ink.
	if (isBlushStroke(materialName)) return;
	const part = classifyAvatarMaterial(materialName);
	if (part === "eye" || part === "skin-accent" || part === "detail") return;
	if (part === "maid-skin" || part === "skin") {
		// Warm sepia line on skin, as in cel painting.
		return {
			width: 1.1,
			bias: 0.0014,
			tint: new Vector3(0.46, 0.22, 0.2),
			floor: new Vector3(0.03, 0.012, 0.012),
		};
	}
	if (part === "hair") {
		// Hair is built from many overlapping strands: a thinner, softer line keeps it from filling with ink.
		return {
			width: 0.9,
			bias: 0.0012,
			tint: new Vector3(0.36, 0.29, 0.31),
			floor: new Vector3(0.012, 0.009, 0.012),
		};
	}
	return {
		width: 1.55,
		bias: 0.0014,
		tint: new Vector3(0.2, 0.18, 0.27),
		floor: new Vector3(0.016, 0.011, 0.026),
	};
}

/** Adds one hidden colour-traced inverted-hull line layer per eligible skinned mesh. */
export function addAnimeOutlines(
	model: Object3D,
	uniforms: AnimeInkUniforms,
): Mesh[] {
	const layers: Mesh[] = [];
	model.traverse((node) => {
		if (
			!(node instanceof SkinnedMesh) ||
			!(node.material instanceof MeshStandardMaterial) ||
			// A skinned mesh hung under another mesh is some shader's helper layer, not part of the avatar.
			node.parent instanceof SkinnedMesh ||
			EXCLUDED_OUTLINE_MESH.test(node.name)
		) {
			return;
		}
		const surface = node.material;
		const style = inkStyle(surface.name);
		const source = node.geometry;
		const pos = source.attributes.position;
		const norm = source.attributes.normal;
		if (!style || !pos || !norm) return;

		const geometry = new BufferGeometry();
		geometry.attributes = {
			...source.attributes,
			aOutlineNormal: smoothVertexNormals(pos, norm),
		};
		geometry.index = source.index;
		geometry.morphAttributes = source.morphAttributes;
		geometry.morphTargetsRelative = source.morphTargetsRelative;

		const { skeleton } = node;
		if (!skeleton.boneTexture) skeleton.computeBoneTexture();

		const map = source.attributes.uv ? surface.map : null;
		map?.updateMatrix();
		const defines: Record<string, number> = { USE_SKINNING: 1 };
		if (surface.vertexColors && source.attributes.color) {
			defines.INK_VERTEX_COLOR = 1;
		}
		if (map) defines.INK_MAP = 1;
		const material = new ShaderMaterial({
			defines,
			uniforms: {
				bindMatrix: { value: node.bindMatrix },
				bindMatrixInverse: { value: node.bindMatrixInverse },
				boneTexture: { value: skeleton.boneTexture },
				uOutlineWidth: { value: style.width },
				uDepthBias: { value: style.bias },
				uInkBase: { value: new Color().copy(surface.color) },
				uInkTint: { value: style.tint },
				uInkFloor: { value: style.floor },
				uInkMap: { value: map },
				uInkMapTransform: { value: map ? map.matrix : new Matrix3() },
				...uniforms,
			},
			side: BackSide,
			depthWrite: false,
			depthTest: true,
			transparent: false,
			vertexShader: outlineVertexShader,
			fragmentShader: outlineFragmentShader,
		});

		// Use Mesh (not SkinnedMesh) so disposing the avatar never double-disposes the skeleton.
		const layer = new Mesh(geometry, material);
		layer.frustumCulled = false;
		layer.castShadow = false;
		layer.receiveShadow = false;
		layer.renderOrder = 1;
		layer.visible = false;
		layer.morphTargetInfluences = node.morphTargetInfluences;
		node.add(layer);

		source.addEventListener("dispose", function release() {
			source.removeEventListener("dispose", release);
			layer.removeFromParent();
			disposeLayerGeometry(geometry, "aOutlineNormal");
			material.dispose();
		});
		layers.push(layer);
	});
	return layers;
}
