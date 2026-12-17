import {
	BackSide,
	Box3,
	BufferGeometry,
	Float32BufferAttribute,
	Mesh,
	MeshStandardMaterial,
	Points,
	ShaderMaterial,
	SkinnedMesh,
	Vector2,
	Vector3,
	type BufferAttribute,
	type InterleavedBufferAttribute,
	type Object3D,
} from "three";
import { classifyAvatarMaterial } from "../avatar-shader-core";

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
	discard;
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
	// Push behind the main surface so interior back-faces of DoubleSide meshes are depth-rejected.
	gl_Position.z -= uDepthBias * projectionMatrix[2][2];
}
`;

const outlineFragmentShader = /* glsl */ `
void main() {
	gl_FragColor = vec4(0.006, 0.006, 0.009, 1.0);
	#include <colorspace_fragment>
}
`;

type PositionLike = BufferAttribute | InterleavedBufferAttribute;

function computeSmoothNormals(
	position: PositionLike,
	normal: PositionLike,
): Float32BufferAttribute {
	const count = position.count;
	const leader = new Int32Array(count);
	const firstByKey = new Map<number, number>();
	const out = new Float32Array(count * 3);

	for (let i = 0; i < count; i++) {
		const qx = Math.round(position.getX(i) * 1e4) + 32768;
		const qy = Math.round(position.getY(i) * 1e4) + 32768;
		const qz = Math.round(position.getZ(i) * 1e4) + 32768;
		const key = (qx * 65536 + qy) * 65536 + qz;
		let first = firstByKey.get(key);
		if (first === undefined) {
			first = i;
			firstByKey.set(key, i);
		}
		leader[i] = first;
		const offset = first * 3;
		out[offset] = (out[offset] ?? 0) + normal.getX(i);
		out[offset + 1] = (out[offset + 1] ?? 0) + normal.getY(i);
		out[offset + 2] = (out[offset + 2] ?? 0) + normal.getZ(i);
	}

	for (let i = 0; i < count; i++) {
		const first = leader[i] ?? i;
		const offset = i * 3;
		if (first === i) {
			const nx = out[offset] ?? 0;
			const ny = out[offset + 1] ?? 0;
			const nz = out[offset + 2] ?? 0;
			const len = Math.hypot(nx, ny, nz);
			if (len > 1e-6) {
				out[offset] = nx / len;
				out[offset + 1] = ny / len;
				out[offset + 2] = nz / len;
			} else {
				out[offset] = normal.getX(i);
				out[offset + 1] = normal.getY(i);
				out[offset + 2] = normal.getZ(i);
			}
		} else {
			const src = first * 3;
			out[offset] = out[src] ?? 0;
			out[offset + 1] = out[src + 1] ?? 0;
			out[offset + 2] = out[src + 2] ?? 0;
		}
	}

	return new Float32BufferAttribute(out, 3);
}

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

export function addMangaOutlines(
	model: Object3D,
	uniforms: MangaUniforms,
): Mesh[] {
	const layers: Mesh[] = [];
	model.traverse((node) => {
		if (
			!(node instanceof SkinnedMesh) ||
			!(node.material instanceof MeshStandardMaterial)
		) {
			return;
		}
		if (!shouldOutlineMesh(node.name, node.material.name)) return;
		const source = node.geometry;
		const pos = source.attributes.position;
		const norm = source.attributes.normal;
		if (!pos || !norm) return;

		const smoothNormal = computeSmoothNormals(pos, norm);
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
		const material = new ShaderMaterial({
			defines: { USE_SKINNING: 1 },
			uniforms: {
				bindMatrix: { value: node.bindMatrix },
				bindMatrixInverse: { value: node.bindMatrixInverse },
				boneTexture: { value: skeleton.boneTexture },
				uOutlineWidth: { value: width },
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
		layer.renderOrder = 1;
		layer.morphTargetInfluences = node.morphTargetInfluences;
		node.add(layer);

		source.addEventListener("dispose", function release() {
			source.removeEventListener("dispose", release);
			layer.removeFromParent();
			geometry.dispose();
			material.dispose();
		});
		layers.push(layer);
	});
	return layers;
}
