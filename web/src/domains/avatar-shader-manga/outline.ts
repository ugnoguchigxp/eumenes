import {
	BackSide,
	Box3,
	BufferGeometry,
	EdgesGeometry,
	Float32BufferAttribute,
	LineSegments,
	Mesh,
	MeshStandardMaterial,
	Points,
	ShaderMaterial,
	SkinnedMesh,
	Vector2,
	Vector3,
	type Object3D,
} from "three";
import {
	classifyAvatarMaterial,
	disposeLayerGeometry,
	isBlushStroke,
	smoothVertexNormals,
} from "../avatar-shader-core";

export type MangaUniforms = {
	uMangaViewport: { value: Vector2 };
	uMangaPixelRatio: { value: number };
	uMangaPixelsPerMm: { value: number };
	uMangaAnchor: { value: Vector2 };
};

export function createMangaUniforms(): MangaUniforms {
	return {
		uMangaViewport: { value: new Vector2(1000, 800) },
		uMangaPixelRatio: { value: 1 },
		uMangaPixelsPerMm: { value: 1 },
		uMangaAnchor: { value: new Vector2(500, 400) },
	};
}

const EXCLUDED_OUTLINE_MESH =
	/^(Lash|FanLash|OuterLash|LowerLash|Flick|Vellus|Polaris|Spark|Crease|Smile|NoseLight|Brows|Arch_filaments|Arc_|Lash_roots|Mouth_)/;

const CHEST_ACCENT_MESH = /^(Brooch|TieBar)/;

const trackerVertexShader = /* glsl */ `
void main() {
	gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
	gl_PointSize = 1.0;
}
`;

const trackerFragmentShader = /* glsl */ `
void main() {
	// WebGL requires a colour output even for the offscreen tracker point.
	gl_FragColor = vec4(0.0);
}
`;

const outlineVertexShader = /* glsl */ `
#include <common>
#include <morphtarget_pars_vertex>
#include <skinning_pars_vertex>
attribute vec3 aOutlineNormal;
uniform float uOutlineWidth;
uniform float uDepthBias;
uniform vec2 uMangaViewport;
uniform float uMangaPixelRatio;
uniform float uMangaPixelsPerMm;

void main() {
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
	float widthPx = uOutlineWidth * uMangaPixelRatio * clamp(uMangaPixelsPerMm * 0.72, 0.52, 1.15);
	gl_Position.xy += extrudeDir * (widthPx * 2.0 / max(uMangaViewport, vec2(1.0))) * gl_Position.w;
	#ifdef MANGA_EDGE
		// Behind all of the figure: it shows only round the whole of it, and before what stands farther back.
		vec4 behind = projectionMatrix * vec4(mvPosition.xy, mvPosition.z - 0.4, 1.0);
		gl_Position.z = min(behind.z / behind.w, 0.99999) * gl_Position.w;
	#else
		// Push behind the main surface so interior back-faces of DoubleSide meshes are depth-rejected.
		gl_Position.z -= uDepthBias * projectionMatrix[2][2];
	#endif
}
`;

const outlineFragmentShader = /* glsl */ `
void main() {
	#ifdef MANGA_EDGE
		gl_FragColor = vec4(0.90, 0.885, 0.845, 1.0);
	#else
		gl_FragColor = vec4(0.006, 0.006, 0.009, 1.0);
	#endif
	#include <colorspace_fragment>
}
`;

/** How far the white edge reaches out from under the pen's outline, in the page's pixels. */
const EDGE_WIDTH = 2.2;

/** The pen's lines on a prop lie a hair before its faces. */
const creaseVertexShader = /* glsl */ `
void main() {
	gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
	gl_Position.z -= 0.0004 * gl_Position.w;
}
`;

function outlineParams(meshName: string, materialName: string) {
	const part = classifyAvatarMaterial(materialName);
	if (part === "maid-skin" || part === "skin") {
		return { width: 1.15, bias: 0.0014 };
	}
	if (part === "hair") {
		return { width: 1.5, bias: 0.0012 };
	}
	if (CHEST_ACCENT_MESH.test(meshName)) {
		return { width: 1.25, bias: 0.001 };
	}
	return { width: 1.65, bias: 0.0014 };
}

function shouldOutlineMesh(meshName: string, materialName: string): boolean {
	if (EXCLUDED_OUTLINE_MESH.test(meshName)) return false;
	// The blush strokes are drawn as faint lines of their own, never traced in ink.
	if (isBlushStroke(materialName)) return false;
	const part = classifyAvatarMaterial(materialName);
	return part !== "eye" && part !== "skin-accent" && part !== "detail";
}

export function addMangaTracker(
	model: Object3D,
	uniforms: MangaUniforms,
): Points {
	const bounds = new Box3();
	const meshBox = new Box3();
	model.updateMatrixWorld(true);
	model.traverse((node) => {
		if (!(node instanceof Mesh)) return;
		const geom = node.geometry;
		if (!geom?.attributes.position) return;
		if (!geom.boundingBox) geom.computeBoundingBox();
		if (!geom.boundingBox) return;
		meshBox.copy(geom.boundingBox).applyMatrix4(node.matrixWorld);
		bounds.union(meshBox);
	});
	const anchorLocal = bounds.isEmpty()
		? new Vector3(0, 1.1, 0)
		: model.worldToLocal(
				new Vector3(
					bounds.getCenter(new Vector3()).x,
					bounds.min.y + bounds.getSize(new Vector3()).y * 0.72,
					bounds.getCenter(new Vector3()).z,
				),
			);
	const worldAnchor = new Vector3();

	const geometry = new BufferGeometry();
	geometry.setAttribute("position", new Float32BufferAttribute([0, 0, 0], 3));
	const material = new ShaderMaterial({
		vertexShader: trackerVertexShader,
		fragmentShader: trackerFragmentShader,
		colorWrite: false,
		depthWrite: false,
		depthTest: false,
	});
	const tracker = new Points(geometry, material);
	tracker.renderOrder = -10;
	tracker.frustumCulled = false;

	tracker.onBeforeRender = (renderer, _scene, camera) => {
		const width = Math.max(1, renderer.domElement.width);
		const height = Math.max(1, renderer.domElement.height);
		uniforms.uMangaViewport.value.set(width, height);
		uniforms.uMangaPixelRatio.value = renderer.getPixelRatio();
		uniforms.uMangaPixelsPerMm.value =
			0.0005 * (camera.projectionMatrix.elements[5] ?? 1) * height;
		worldAnchor
			.copy(anchorLocal)
			.applyMatrix4(model.matrixWorld)
			.project(camera);
		uniforms.uMangaAnchor.value.set(
			(0.5 * worldAnchor.x + 0.5) * width,
			(0.5 * worldAnchor.y + 0.5) * height,
		);
	};

	let releaseOwner: SkinnedMesh | undefined;
	model.traverse((node) => {
		if (!releaseOwner && node instanceof SkinnedMesh) {
			releaseOwner = node;
		}
	});
	// Attach to releaseOwner so disposeObject()'s traversal of model never mutates model.children mid-loop.
	(releaseOwner ?? model).add(tracker);
	releaseOwner?.geometry.addEventListener("dispose", function release() {
		releaseOwner?.geometry.removeEventListener("dispose", release);
		tracker.removeFromParent();
		geometry.dispose();
		material.dispose();
	});

	return tracker;
}

/** The meshes of the model that the pen goes round. */
function outlinedMeshes(model: Object3D) {
	const meshes: SkinnedMesh<BufferGeometry, MeshStandardMaterial>[] = [];
	model.traverse((node) => {
		if (
			!(node instanceof SkinnedMesh) ||
			!(node.material instanceof MeshStandardMaterial) ||
			// A skinned mesh hung under another mesh is some shader's helper layer, not part of the avatar.
			node.parent instanceof SkinnedMesh
		) {
			return;
		}
		if (!shouldOutlineMesh(node.name, node.material.name)) return;
		const { position, normal } = node.geometry.attributes;
		if (position && normal) meshes.push(node);
	});
	return meshes;
}

const smoothed = new WeakMap<BufferGeometry, Float32BufferAttribute>();
/** They take long to work out, and are the same in every look. */
function smoothNormalsOf(geometry: BufferGeometry) {
	let normals = smoothed.get(geometry);
	if (!normals) {
		const { position, normal } = geometry.attributes;
		normals = smoothVertexNormals(position!, normal!);
		smoothed.set(geometry, normals);
	}
	return normals;
}

/** Works out what the outlines need a mesh at a time, so that the page goes on. */
export async function prepareMangaOutlines(model: Object3D) {
	for (const { geometry } of outlinedMeshes(model)) {
		if (smoothed.has(geometry)) continue;
		smoothNormalsOf(geometry);
		await new Promise((resolve) => setTimeout(resolve, 4));
	}
}

/** `edged`: with a white edge round the whole figure as well, outside the pen's outline. */
export function addMangaOutlines(
	model: Object3D,
	uniforms: MangaUniforms,
	edged = false,
): Mesh[] {
	const layers: Mesh[] = [];
	for (const node of outlinedMeshes(model)) {
		const source = node.geometry;
		const smoothNormal = smoothNormalsOf(source);
		const geometry = new BufferGeometry();
		geometry.attributes = {
			...source.attributes,
			aOutlineNormal: smoothNormal,
		};
		geometry.index = source.index;
		geometry.morphAttributes = source.morphAttributes;
		geometry.morphTargetsRelative = source.morphTargetsRelative;

		const { skeleton } = node;
		if (!skeleton.boneTexture) skeleton.computeBoneTexture();

		const { width, bias } = outlineParams(node.name, node.material.name);
		const own = (edge: boolean) => {
			const material = new ShaderMaterial({
				defines: { USE_SKINNING: 1, ...(edge && { MANGA_EDGE: 1 }) },
				uniforms: {
					bindMatrix: { value: node.bindMatrix },
					bindMatrixInverse: { value: node.bindMatrixInverse },
					boneTexture: { value: skeleton.boneTexture },
					uOutlineWidth: { value: width + (edge ? EDGE_WIDTH : 0) },
					uDepthBias: { value: bias },
					uMangaViewport: uniforms.uMangaViewport,
					uMangaPixelRatio: uniforms.uMangaPixelRatio,
					uMangaPixelsPerMm: uniforms.uMangaPixelsPerMm,
				},
				side: BackSide,
				depthWrite: false,
				depthTest: true,
				transparent: false,
				vertexShader: outlineVertexShader,
				fragmentShader: outlineFragmentShader,
			});

			// Use Mesh (not SkinnedMesh) so GlbAvatarBackground.dispose() never double-disposes skeleton.
			const layer = new Mesh(geometry, material);
			layer.frustumCulled = false;
			layer.castShadow = false;
			layer.receiveShadow = false;
			// The figure, its white edge, and the pen's outline over that.
			layer.renderOrder = edge ? 0.5 : 1;
			layer.morphTargetInfluences = node.morphTargetInfluences;
			node.add(layer);
			return layer;
		};
		const added = edged ? [own(true), own(false)] : [own(false)];

		source.addEventListener("dispose", function release() {
			source.removeEventListener("dispose", release);
			disposeLayerGeometry(geometry, "aOutlineNormal");
			for (const layer of added) {
				layer.removeFromParent();
				layer.material.dispose();
			}
		});
		layers.push(...added);
	}
	return layers;
}

/** The pen's lines on props of flat faces: where two of those meet at more than a slight angle. */
export function addMangaCreases(props: readonly Object3D[]) {
	const material = new ShaderMaterial({
		vertexShader: creaseVertexShader,
		fragmentShader: outlineFragmentShader,
	});
	const lines: { line: LineSegments; of: Mesh }[] = [];
	for (const prop of props)
		prop.traverse((node) => {
			if (
				node instanceof Mesh &&
				node.material instanceof MeshStandardMaterial
			) {
				const line = new LineSegments(
					new EdgesGeometry(node.geometry as BufferGeometry, 18),
					material,
				);
				lines.push({ line, of: node });
			}
		});
	// Hung on their meshes only now: the way through those goes on over what is added.
	for (const { line, of } of lines) of.add(line);
	return {
		show(visible: boolean) {
			for (const { line } of lines) line.visible = visible;
		},
		dispose() {
			for (const { line } of lines) {
				line.removeFromParent();
				line.geometry.dispose();
			}
			material.dispose();
		},
	};
}
