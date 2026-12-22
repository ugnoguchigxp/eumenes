import {
	BufferAttribute,
	BufferGeometry,
	DoubleSide,
	Mesh,
	ShaderMaterial,
	type IUniform,
} from "three";
import type { ShadowMap } from "../sun-shadows";
import { pathFragment, pathVertex } from "./glsl";
import type { FootpathShape, Paving, RoadShape } from "./kinds";
import type { LaidPath } from "./lay";

/**
 * Paths of one shape for a three.js scene. `uniforms` holds the land's light (../climate/three.ts), the
 * sky's map and the shadows' values; `pavings` what its ways for feet may be laid with: only those are in
 * the shader (a footpath's own, if not said). `beside` is the theme's own GLSL for the ground beside it (see `pathFragment`).
 * `build` answers a mesh for what `layPath` (./lay.ts) has laid; `clear` gives it back.
 */
export function createScenePaths(
	options: {
		uniforms: Record<string, IUniform>;
		beside: string;
		shadow: ShadowMap;
	} & (
		| { shape: RoadShape; pavings: readonly Paving[] }
		| { shape: FootpathShape; pavings?: readonly Paving[] }
	),
) {
	const { shape, beside, shadow } = options;
	const laid =
		options.pavings ?? (shape.kind === "footpath" ? [shape.paving] : []);
	const material = new ShaderMaterial({
		uniforms: options.uniforms,
		vertexShader: pathVertex,
		fragmentShader: pathFragment({ shape, pavings: laid, beside, shadow }),
		side: DoubleSide,
	});
	const meshes = new Set<Mesh>();
	function clear(mesh: Mesh) {
		mesh.geometry.dispose();
		mesh.removeFromParent();
		meshes.delete(mesh);
	}
	return {
		material,
		build(path: LaidPath) {
			const geometry = new BufferGeometry();
			const set = (name: string, values: Float32Array, size: number) =>
				geometry.setAttribute(name, new BufferAttribute(values, size));
			set("position", path.position, 3);
			set("normal", path.normal, 3);
			set("aRoad", path.road, 4);
			set("aEdge", path.edge, 4);
			geometry.setIndex(new BufferAttribute(path.index, 1));
			geometry.computeBoundingSphere();
			const mesh = new Mesh(geometry, material);
			meshes.add(mesh);
			return mesh;
		},
		clear,
		dispose() {
			for (const mesh of meshes) clear(mesh);
			material.dispose();
		},
	};
}

export type ScenePaths = ReturnType<typeof createScenePaths>;
