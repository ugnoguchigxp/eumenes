import {
	BufferGeometry,
	DoubleSide,
	Float32BufferAttribute,
	Mesh,
	ShaderMaterial,
	type IUniform,
} from "three";
import type { RockName } from "../rocks/kinds";
import { cragFragment, cragVertex } from "./glsl";
import type { Crag } from "./shape";

/**
 * Big bare rock (./shape.ts) for a three.js scene. `light` is GLSL that has `vec3 lit(Rock rock, vec3 world)`,
 * as `weatheringGlsl` in ./glsl.ts, with all it needs. The caller gives a mesh's geometry back.
 */
export function createSceneCrags(options: {
	uniforms: Record<string, IUniform>;
	kind: RockName;
	soft: number;
	light: string;
}) {
	const { uniforms, kind, soft, light } = options;
	const material = new ShaderMaterial({
		uniforms,
		vertexShader: cragVertex,
		fragmentShader: cragFragment(kind, soft, light),
		side: DoubleSide,
	});
	return {
		build(crag: Crag) {
			const geometry = new BufferGeometry();
			const set = (name: string, values: number[], size: number) =>
				geometry.setAttribute(name, new Float32BufferAttribute(values, size));
			set("position", crag.position, 3);
			set("normal", crag.normal, 3);
			set("aRock", crag.rock, 4);
			geometry.setIndex(crag.index);
			geometry.computeBoundingSphere();
			return new Mesh(geometry, material);
		},
		dispose: () => material.dispose(),
	};
}
