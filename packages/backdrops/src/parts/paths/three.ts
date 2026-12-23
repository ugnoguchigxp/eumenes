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
 * `build` answers a mesh for what `layPath` (./lay.ts) has laid, with the theme's own four numbers for each
 * place along it if the paths are `strewn`; `clear` gives it back.
 */
export function createScenePaths(
	options: {
		uniforms: Record<string, IUniform>;
		beside: string;
		shadow: ShadowMap;
		strewn?: boolean;
	} & (
		| { shape: RoadShape; pavings: readonly Paving[] }
		| { shape: FootpathShape; pavings?: readonly Paving[] }
	),
) {
	const { shape, beside, shadow, strewn = false } = options;
	const laid =
		options.pavings ?? (shape.kind === "footpath" ? [shape.paving] : []);
	const material = new ShaderMaterial({
		uniforms: options.uniforms,
		vertexShader: pathVertex,
		fragmentShader: pathFragment({
			shape,
			pavings: laid,
			beside,
			shadow,
			strewn,
		}),
		defines: strewn ? { STREWN: "" } : {},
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
		build(
			path: LaidPath,
			own?: (along: number) => readonly [number, number, number, number],
		) {
			const geometry = new BufferGeometry();
			const set = (name: string, values: Float32Array, size: number) =>
				geometry.setAttribute(name, new BufferAttribute(values, size));
			set("position", path.position, 3);
			set("normal", path.normal, 3);
			set("aRoad", path.road, 4);
			set("aEdge", path.edge, 4);
			if (own) {
				const count = path.road.length / 4;
				const given = new Float32Array(count * 4);
				for (let k = 0; k < count; k++)
					given.set(own(path.road[k * 4 + 1]!), k * 4);
				set("aOwn", given, 4);
			}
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
